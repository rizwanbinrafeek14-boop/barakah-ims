import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { sb } from '@/lib/supabase';
import { useAuth } from '@/lib/auth';
import { sendMessage, ck } from '@/data/chat';

/** In-app voice calls (WebRTC). The "ringing" messages travel over Supabase realtime broadcast; the voice itself goes
 *  directly between the two phones/computers, encrypted. A relay (TURN) can be added with VITE_TURN_* if some networks block it. */
export type CallState = { phase: 'idle' } | { phase: 'calling' | 'incoming' | 'connecting' | 'live'; peer: string; peerName: string; room: string; since?: number };

type Sig = { type: 'invite' | 'accept' | 'decline' | 'cancel' | 'busy' | 'hangup' | 'offer' | 'answer' | 'ice'; from: string; fromName?: string; room?: string; call: string; data?: unknown };

const turn = import.meta.env.VITE_TURN_URL as string | undefined;
const ICE: RTCConfiguration = {
  iceServers: [
    { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] },
    ...(turn ? [{ urls: turn.split(','), username: import.meta.env.VITE_TURN_USER as string, credential: import.meta.env.VITE_TURN_PASS as string }] : []),
  ],
};

interface Ctx { state: CallState; muted: boolean; start(peer: string, peerName: string, room: string): Promise<void>; accept(): Promise<void>; decline(): void; hangup(): void; toggleMute(): void; supported: boolean }
const C = createContext<Ctx | null>(null);
export const useCall = () => useContext(C)!;

let ringTimer: ReturnType<typeof setInterval> | null = null;
function ring(on: boolean) {
  if (ringTimer) { clearInterval(ringTimer); ringTimer = null; }
  if (!on) return;
  const tone = () => { try { const a = new AudioContext(); const o = a.createOscillator(); const g = a.createGain(); o.frequency.value = 440; g.gain.value = 0.06; o.connect(g); g.connect(a.destination); o.start(); setTimeout(() => { o.stop(); void a.close(); }, 700); } catch { /* ignore */ } };
  tone(); ringTimer = setInterval(tone, 2200);
}

export function CallProvider({ children }: { children: ReactNode }) {
  const { profile } = useAuth();
  const qc = useQueryClient();
  const me = profile?.id;
  const myName = profile?.full_name || profile?.username || 'Someone';
  const [state, setState] = useState<CallState>({ phase: 'idle' });
  const [muted, setMuted] = useState(false);
  const st = useRef<CallState>(state); st.current = state;
  const pc = useRef<RTCPeerConnection | null>(null);
  const local = useRef<MediaStream | null>(null);
  const callId = useRef('');
  const outgoing = useRef(false);
  const pendingIce = useRef<RTCIceCandidateInit[]>([]);
  const pendingOffer = useRef<RTCSessionDescriptionInit | null>(null);
  const out = useRef(new Map<string, ReturnType<typeof sb.channel>>());
  const audio = useRef<HTMLAudioElement | null>(null);
  const timeout = useRef<ReturnType<typeof setTimeout> | null>(null);
  const supported = typeof RTCPeerConnection !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;

  const send = useCallback(async (to: string, s: Omit<Sig, 'from' | 'fromName'>) => {
    if (!me) return;
    let ch = out.current.get(to);
    if (!ch) {
      ch = sb.channel(`call-${to}`, { config: { broadcast: { self: false, ack: false } } });
      out.current.set(to, ch);
      await new Promise<void>((res) => { ch!.subscribe((status) => { if (status === 'SUBSCRIBED' || status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') res(); }); setTimeout(res, 4000); });
    }
    await ch.send({ type: 'broadcast', event: 'sig', payload: { ...s, from: me, fromName: myName } });
  }, [me, myName]);

  const logCall = useCallback(async (room: string, text: string) => {
    if (!me) return;
    try { await sendMessage({ room, sender: me, body: text }); void qc.invalidateQueries({ queryKey: ck.msgs(room) }); void qc.invalidateQueries({ queryKey: ck.rooms }); } catch { /* chat log is best-effort */ }
  }, [me, qc]);

  const cleanup = useCallback(() => {
    ring(false);
    if (timeout.current) { clearTimeout(timeout.current); timeout.current = null; }
    pc.current?.close(); pc.current = null;
    local.current?.getTracks().forEach((t) => t.stop()); local.current = null;
    if (audio.current) { audio.current.srcObject = null; audio.current.remove(); audio.current = null; }
    pendingIce.current = []; pendingOffer.current = null; callId.current = ''; outgoing.current = false; setMuted(false);
    setState({ phase: 'idle' });
  }, []);

  const mic = async () => {
    const s = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    local.current = s; return s;
  };

  const makePc = useCallback((peer: string) => {
    const p = new RTCPeerConnection(ICE);
    local.current?.getTracks().forEach((t) => p.addTrack(t, local.current!));
    p.onicecandidate = (e) => { if (e.candidate) void send(peer, { type: 'ice', call: callId.current, data: e.candidate.toJSON() }); };
    p.ontrack = (e) => {
      if (!audio.current) { const a = document.createElement('audio'); a.autoplay = true; a.setAttribute('playsinline', ''); document.body.appendChild(a); audio.current = a; }
      audio.current.srcObject = e.streams[0]; void audio.current.play().catch(() => undefined);
    };
    p.onconnectionstatechange = () => {
      if (p.connectionState === 'connected') { ring(false); setState((s) => (s.phase === 'idle' ? s : { ...s, phase: 'live', since: s.phase === 'live' ? s.since : Date.now() } as CallState)); }
      if (p.connectionState === 'failed') { toast.error('Call connection failed. The network may be blocking calls — ask your admin about a relay server.'); void end(false); }
    };
    pc.current = p; return p;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [send]);

  const flushIce = async () => { const p = pc.current; if (!p?.remoteDescription) return; for (const c of pendingIce.current.splice(0)) await p.addIceCandidate(c).catch(() => undefined); };

  /** Ends the call. `tell` = notify the other side. Caller writes the call line into the chat. */
  const end = useCallback(async (tell: boolean, reason?: 'declined' | 'cancel' | 'missed') => {
    const s = st.current; if (s.phase === 'idle') return;
    const dur = s.phase === 'live' && s.since ? Math.round((Date.now() - s.since) / 1000) : 0;
    if (tell) void send(s.peer, { type: s.phase === 'calling' ? 'cancel' : s.phase === 'incoming' ? 'decline' : 'hangup', call: callId.current });
    if (outgoing.current) {
      const mm = String(Math.floor(dur / 60)).padStart(2, '0'), ss = String(dur % 60).padStart(2, '0');
      await logCall(s.room, dur ? `📞 Voice call · ${mm}:${ss}` : reason === 'declined' ? '📞 Call declined' : '📞 Missed call');
    }
    cleanup();
  }, [send, logCall, cleanup]);

  const start: Ctx['start'] = async (peer, peerName, room) => {
    if (!supported) return void toast.error('Calls need a newer browser (Chrome, Edge, Safari or Firefox) and HTTPS.');
    if (st.current.phase !== 'idle') return void toast('You are already in a call');
    try { await mic(); } catch { return void toast.error('Allow the microphone to make calls.'); }
    callId.current = crypto.randomUUID(); outgoing.current = true;
    setState({ phase: 'calling', peer, peerName, room }); ring(true);
    await send(peer, { type: 'invite', call: callId.current, room });
    timeout.current = setTimeout(() => { toast('No answer'); void end(true, 'missed'); }, 45000);
  };

  const accept: Ctx['accept'] = async () => {
    const s = st.current; if (s.phase !== 'incoming') return;
    try { await mic(); } catch { toast.error('Allow the microphone to answer calls.'); return void end(true, 'declined'); }
    ring(false); setState({ ...s, phase: 'connecting' });
    const p = makePc(s.peer);
    await send(s.peer, { type: 'accept', call: callId.current });
    if (pendingOffer.current) { // the offer arrived while we were still ringing
      await p.setRemoteDescription(pendingOffer.current); pendingOffer.current = null; await flushIce();
      const a = await p.createAnswer(); await p.setLocalDescription(a); await send(s.peer, { type: 'answer', call: callId.current, data: a });
    }
  };

  const decline = () => void end(true, 'declined');
  const hangup = () => void end(true);
  const toggleMute = () => { const t = local.current?.getAudioTracks()[0]; if (!t) return; t.enabled = !t.enabled; setMuted(!t.enabled); };

  useEffect(() => {
    if (!me) return;
    const ch = sb.channel(`call-${me}`, { config: { broadcast: { self: false } } }).on('broadcast', { event: 'sig' }, async ({ payload }) => {
      const m = payload as Sig; const s = st.current;
      if (m.from === me) return;
      if (m.type === 'invite') {
        if (s.phase !== 'idle') return void send(m.from, { type: 'busy', call: m.call });
        callId.current = m.call; outgoing.current = false;
        setState({ phase: 'incoming', peer: m.from, peerName: m.fromName || 'Someone', room: m.room || '' }); ring(true);
        if (document.hidden && typeof Notification !== 'undefined' && Notification.permission === 'granted') { const n = new Notification(`${m.fromName || 'Someone'} is calling`, { tag: 'call', icon: '/icon-192.png' }); n.onclick = () => { window.focus(); n.close(); }; }
        timeout.current = setTimeout(() => cleanup(), 45000);
        return;
      }
      if (m.call !== callId.current) return;
      if (m.type === 'accept' && s.phase === 'calling') {
        if (timeout.current) { clearTimeout(timeout.current); timeout.current = null; }
        ring(false); setState({ ...s, phase: 'connecting' });
        const p = makePc(m.from); const o = await p.createOffer(); await p.setLocalDescription(o);
        await send(m.from, { type: 'offer', call: m.call, data: o });
      } else if (m.type === 'offer') {
        const offer = m.data as RTCSessionDescriptionInit;
        if (pc.current) { await pc.current.setRemoteDescription(offer); await flushIce(); const a = await pc.current.createAnswer(); await pc.current.setLocalDescription(a); await send(m.from, { type: 'answer', call: m.call, data: a }); }
        else pendingOffer.current = offer;
      } else if (m.type === 'answer') { await pc.current?.setRemoteDescription(m.data as RTCSessionDescriptionInit); await flushIce(); }
      else if (m.type === 'ice') { const c = m.data as RTCIceCandidateInit; if (pc.current?.remoteDescription) await pc.current.addIceCandidate(c).catch(() => undefined); else pendingIce.current.push(c); }
      else if (m.type === 'decline') { toast(`${s.phase !== 'idle' ? s.peerName : 'They'} declined the call`); await end(false, 'declined'); }
      else if (m.type === 'busy') { toast(`${s.phase !== 'idle' ? s.peerName : 'They'} is on another call`); await end(false, 'missed'); }
      else if (m.type === 'cancel') { if (s.phase === 'incoming' && s.room && s.peer) toast(`Missed call from ${s.peerName}`); cleanup(); }
      else if (m.type === 'hangup') { await end(false); }
    }).subscribe();
    const outs = out.current;
    return () => { void sb.removeChannel(ch); outs.forEach((c) => void sb.removeChannel(c)); outs.clear(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [me]);

  useEffect(() => () => cleanup(), [cleanup]);

  const value = useMemo(() => ({ state, muted, start, accept, decline, hangup, toggleMute, supported }), [state, muted, supported]); // eslint-disable-line react-hooks/exhaustive-deps
  return <C.Provider value={value}>{children}</C.Provider>;
}
