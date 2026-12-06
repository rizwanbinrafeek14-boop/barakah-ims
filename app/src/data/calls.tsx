import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { must, sb } from '@/lib/supabase';
import { useAuth } from '@/lib/auth';
import { sendMessage, ck } from '@/data/chat';

/** In-app voice calls (WebRTC). The "ringing" messages travel over Supabase realtime broadcast; the voice itself goes
 *  directly between the two phones/computers, encrypted. A relay (TURN) can be added with VITE_TURN_* if some networks block it.
 *  The caller's app also writes each call to `call_logs` (migration 009) for the call history and the missed-call badge. */
export type CallState = { phase: 'idle' } | { phase: 'calling' | 'incoming' | 'connecting' | 'live'; peer: string; peerName: string; room: string; since?: number };
export type Quality = 'good' | 'fair' | 'poor';
export type CallStatus = 'ringing' | 'answered' | 'missed' | 'declined' | 'busy' | 'cancelled' | 'failed';
export interface CallLog { id: string; call_id: string; room_id: string | null; caller_id: string; callee_id: string; kind: 'voice' | 'video'; status: CallStatus; started_at: string; answered_at: string | null; ended_at: string | null; duration_s: number | null; seen_at: string | null }

type Sig = { type: 'invite' | 'accept' | 'decline' | 'cancel' | 'busy' | 'hangup' | 'offer' | 'answer' | 'ice'; from: string; fromName?: string; room?: string; call: string; data?: unknown };
type EndReason = 'declined' | 'missed' | 'busy' | 'failed';

const turn = import.meta.env.VITE_TURN_URL as string | undefined;
const ICE: RTCConfiguration = {
  iceServers: [
    { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] },
    ...(turn ? [{ urls: turn.split(','), username: import.meta.env.VITE_TURN_USER as string, credential: import.meta.env.VITE_TURN_PASS as string }] : []),
  ],
};
const MIC: MediaTrackConstraints = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };
/** Chrome, Edge and Firefox can send call audio to a chosen speaker or headset; Safari on iPhone can't. */
export const canPickSpeaker = typeof HTMLMediaElement !== 'undefined' && 'setSinkId' in HTMLMediaElement.prototype;

export const callKeys = { history: ['calls', 'history'] as const, missed: ['calls', 'missed'] as const };

interface Ctx {
  state: CallState; muted: boolean; supported: boolean;
  quality: Quality | null; mics: MediaDeviceInfo[]; speakers: MediaDeviceInfo[]; micId: string; speakerId: string;
  start(peer: string, peerName: string, room: string): Promise<void>; accept(): Promise<void>; decline(): void; hangup(): void; toggleMute(): void;
  setMic(id: string): Promise<void>; setSpeaker(id: string): Promise<void>;
}
const C = createContext<Ctx | null>(null);
export const useCall = () => useContext(C)!;

let ringTimer: ReturnType<typeof setInterval> | null = null;
function ring(on: boolean) {
  if (ringTimer) { clearInterval(ringTimer); ringTimer = null; }
  if (!on) return;
  const tone = () => { try { const a = new AudioContext(); const o = a.createOscillator(); const g = a.createGain(); o.frequency.value = 440; g.gain.value = 0.06; o.connect(g); g.connect(a.destination); o.start(); setTimeout(() => { o.stop(); void a.close(); }, 700); } catch { /* ignore */ } };
  tone(); ringTimer = setInterval(tone, 2200);
}

/** Your calls, newest first. Errors (e.g. migration 009 not run yet) surface to the page. */
export function useCallHistory() {
  return useQuery({
    queryKey: callKeys.history,
    queryFn: async () => must(await sb.from('call_logs').select('*').order('started_at', { ascending: false }).limit(300)) as CallLog[],
    retry: false,
  });
}
/** Missed calls you haven't looked at yet (the sidebar badge). Quietly 0 if the database update isn't there. */
export function useMissedCalls() {
  const { profile } = useAuth();
  return useQuery({
    queryKey: callKeys.missed, enabled: !!profile,
    queryFn: async () => { const r = await sb.rpc('call_missed_count'); return r.error ? 0 : Number(r.data) || 0; },
    retry: false, refetchInterval: 120_000,
  });
}
/** Seen from your side: was this a call you missed? (Mirrors call_is_missed in migration 009.) */
export function isMissed(c: CallLog) {
  return ['missed', 'cancelled', 'busy'].includes(c.status) || (c.status === 'ringing' && Date.now() - new Date(c.started_at).getTime() > 120_000);
}

export function CallProvider({ children }: { children: ReactNode }) {
  const { profile } = useAuth();
  const qc = useQueryClient();
  const me = profile?.id;
  const myName = profile?.full_name || profile?.username || 'Someone';
  const [state, setState] = useState<CallState>({ phase: 'idle' });
  const [muted, setMuted] = useState(false);
  const [quality, setQuality] = useState<Quality | null>(null);
  const [mics, setMics] = useState<MediaDeviceInfo[]>([]);
  const [speakers, setSpeakers] = useState<MediaDeviceInfo[]>([]);
  const [micId, setMicId] = useState('');
  const [speakerId, setSpeakerId] = useState('');
  const st = useRef<CallState>(state); st.current = state;
  const pc = useRef<RTCPeerConnection | null>(null);
  const local = useRef<MediaStream | null>(null);
  const callId = useRef('');
  const outgoing = useRef(false);
  const answered = useRef(false);
  const logged = useRef(false);
  const pendingIce = useRef<RTCIceCandidateInit[]>([]);
  const pendingOffer = useRef<RTCSessionDescriptionInit | null>(null);
  const out = useRef(new Map<string, ReturnType<typeof sb.channel>>());
  const audio = useRef<HTMLAudioElement | null>(null);
  const speakerRef = useRef(''); speakerRef.current = speakerId;
  const timeout = useRef<ReturnType<typeof setTimeout> | null>(null);
  const supported = typeof RTCPeerConnection !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;

  const refreshLists = useCallback((delay = 0) => {
    setTimeout(() => { void qc.invalidateQueries({ queryKey: callKeys.history }); void qc.invalidateQueries({ queryKey: callKeys.missed }); }, delay);
  }, [qc]);

  // ── Call history (best-effort: a call still works if migration 009 isn't run) ──
  const logStart = async (peer: string, room: string) => {
    logged.current = false;
    const r = await sb.from('call_logs').insert({ call_id: callId.current, room_id: room || null, caller_id: me, callee_id: peer, kind: 'voice', status: 'ringing' });
    logged.current = !r.error;
  };
  const logUpdate = async (id: string, patch: Partial<CallLog>) => {
    if (!logged.current || !id) return;
    await sb.from('call_logs').update(patch).eq('call_id', id).eq('caller_id', me!);
    refreshLists();
  };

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
    if (!me || !room) return;
    try { await sendMessage({ room, sender: me, body: text }); void qc.invalidateQueries({ queryKey: ck.msgs(room) }); void qc.invalidateQueries({ queryKey: ck.rooms }); } catch { /* chat log is best-effort */ }
  }, [me, qc]);

  const cleanup = useCallback(() => {
    ring(false);
    if (timeout.current) { clearTimeout(timeout.current); timeout.current = null; }
    pc.current?.close(); pc.current = null;
    local.current?.getTracks().forEach((t) => t.stop()); local.current = null;
    if (audio.current) { audio.current.srcObject = null; audio.current.remove(); audio.current = null; }
    pendingIce.current = []; pendingOffer.current = null; callId.current = ''; outgoing.current = false; answered.current = false; logged.current = false;
    setMuted(false); setQuality(null);
    setState({ phase: 'idle' });
  }, []);

  const listDevices = useCallback(async () => {
    try {
      const all = await navigator.mediaDevices.enumerateDevices();
      setMics(all.filter((d) => d.kind === 'audioinput' && d.deviceId));
      setSpeakers(canPickSpeaker ? all.filter((d) => d.kind === 'audiooutput' && d.deviceId) : []);
    } catch { /* not allowed */ }
  }, []);

  const mic = async () => {
    const s = await navigator.mediaDevices.getUserMedia({ audio: micId ? { ...MIC, deviceId: { ideal: micId } } : MIC });
    local.current = s;
    setMicId(s.getAudioTracks()[0]?.getSettings().deviceId || '');
    void listDevices();
    return s;
  };

  const makePc = useCallback((peer: string) => {
    const p = new RTCPeerConnection(ICE);
    local.current?.getTracks().forEach((t) => p.addTrack(t, local.current!));
    p.onicecandidate = (e) => { if (e.candidate) void send(peer, { type: 'ice', call: callId.current, data: e.candidate.toJSON() }); };
    p.ontrack = (e) => {
      if (!audio.current) {
        const a = document.createElement('audio'); a.autoplay = true; a.setAttribute('playsinline', ''); document.body.appendChild(a); audio.current = a;
        if (speakerRef.current && canPickSpeaker) void (a as HTMLAudioElement & { setSinkId(id: string): Promise<void> }).setSinkId(speakerRef.current).catch(() => undefined);
      }
      audio.current.srcObject = e.streams[0]; void audio.current.play().catch(() => undefined);
    };
    p.onconnectionstatechange = () => {
      if (p.connectionState === 'connected') { ring(false); setState((s) => (s.phase === 'idle' ? s : { ...s, phase: 'live', since: s.phase === 'live' ? s.since : Date.now() } as CallState)); }
      if (p.connectionState === 'failed') { toast.error('Call connection failed. The network may be blocking calls — try another Wi-Fi or mobile data.'); void end(false, 'failed'); }
    };
    pc.current = p; return p;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [send]);

  const flushIce = async () => { const p = pc.current; if (!p?.remoteDescription) return; for (const c of pendingIce.current.splice(0)) await p.addIceCandidate(c).catch(() => undefined); };

  /** Ends the call. `tell` = notify the other side. The caller's app writes the outcome to the history and the chat. */
  const end = useCallback(async (tell: boolean, reason?: EndReason) => {
    const s = st.current; if (s.phase === 'idle') return;
    const dur = s.phase === 'live' && s.since ? Math.round((Date.now() - s.since) / 1000) : 0;
    if (tell) void send(s.peer, { type: s.phase === 'calling' ? 'cancel' : s.phase === 'incoming' ? 'decline' : 'hangup', call: callId.current });
    if (outgoing.current) {
      const status: CallStatus = answered.current ? 'answered' : reason === 'declined' ? 'declined' : reason === 'busy' ? 'busy' : reason === 'failed' ? 'failed' : reason === 'missed' ? 'missed' : 'cancelled';
      void logUpdate(callId.current, { status, ended_at: new Date().toISOString(), duration_s: dur || null });
      const mm = String(Math.floor(dur / 60)).padStart(2, '0'), ss = String(dur % 60).padStart(2, '0');
      await logCall(s.room, dur ? `📞 Voice call · ${mm}:${ss}` : reason === 'declined' ? '📞 Call declined' : '📞 Missed call');
    } else refreshLists(1500); // the caller writes the outcome; pick it up shortly
    cleanup();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [send, logCall, cleanup, refreshLists]);

  const start: Ctx['start'] = async (peer, peerName, room) => {
    if (!supported) return void toast.error('Calls need a newer browser (Chrome, Edge, Safari or Firefox) and HTTPS.');
    if (st.current.phase !== 'idle') return void toast('You are already in a call');
    try { await mic(); } catch { return void toast.error('Allow the microphone to make calls.'); }
    callId.current = crypto.randomUUID(); outgoing.current = true; answered.current = false;
    setState({ phase: 'calling', peer, peerName, room }); ring(true);
    void logStart(peer, room).then(() => refreshLists());
    await send(peer, { type: 'invite', call: callId.current, room });
    timeout.current = setTimeout(() => { toast('No answer'); void end(true, 'missed'); }, 45000);
  };

  const accept: Ctx['accept'] = async () => {
    const s = st.current; if (s.phase !== 'incoming') return;
    try { await mic(); } catch { toast.error('Allow the microphone to answer calls.'); return void end(true, 'declined'); }
    ring(false); answered.current = true; setState({ ...s, phase: 'connecting' });
    if (timeout.current) { clearTimeout(timeout.current); timeout.current = null; }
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

  /** Switch microphone mid-call without dropping it. */
  const setMic: Ctx['setMic'] = async (id) => {
    if (!local.current) { setMicId(id); return; }
    try {
      const s = await navigator.mediaDevices.getUserMedia({ audio: { ...MIC, deviceId: { exact: id } } });
      const track = s.getAudioTracks()[0]; track.enabled = !muted;
      const sender = pc.current?.getSenders().find((x) => x.track?.kind === 'audio');
      if (sender) await sender.replaceTrack(track);
      local.current.getTracks().forEach((t) => t.stop());
      local.current = s; setMicId(id);
    } catch { toast.error('Could not switch to that microphone'); }
  };
  /** Send the other person's voice to another speaker or headset. */
  const setSpeaker: Ctx['setSpeaker'] = async (id) => {
    setSpeakerId(id);
    const a = audio.current as (HTMLAudioElement & { setSinkId?(id: string): Promise<void> }) | null;
    if (a?.setSinkId) await a.setSinkId(id).catch(() => toast.error('Could not switch to that speaker'));
  };

  // Devices plugged in or out during a call.
  useEffect(() => {
    if (state.phase === 'idle' || !navigator.mediaDevices?.addEventListener) return;
    navigator.mediaDevices.addEventListener('devicechange', listDevices);
    return () => navigator.mediaDevices.removeEventListener('devicechange', listDevices);
  }, [state.phase, listDevices]);

  // Connection quality from the round-trip time and lost packets, every 2 seconds.
  useEffect(() => {
    if (state.phase !== 'live') return;
    let prev: { lost: number; recv: number } | null = null;
    const t = setInterval(async () => {
      const p = pc.current; if (!p) return;
      try {
        const stats = await p.getStats();
        let rtt = 0, lost = 0, recv = 0;
        stats.forEach((r) => {
          if (r.type === 'candidate-pair' && r.state === 'succeeded' && (r.nominated || r.selected) && typeof r.currentRoundTripTime === 'number') rtt = r.currentRoundTripTime;
          if (r.type === 'inbound-rtp' && r.kind === 'audio') { lost += r.packetsLost || 0; recv += r.packetsReceived || 0; }
        });
        if (prev) {
          const dl = Math.max(0, lost - prev.lost), dr = Math.max(0, recv - prev.recv);
          const loss = dl + dr ? dl / (dl + dr) : 1;
          setQuality(dr === 0 || rtt > 0.6 || loss > 0.1 ? 'poor' : rtt > 0.3 || loss > 0.03 ? 'fair' : 'good');
        }
        prev = { lost, recv };
      } catch { /* stats unavailable */ }
    }, 2000);
    return () => clearInterval(t);
  }, [state.phase]);

  useEffect(() => {
    if (!me) return;
    const ch = sb.channel(`call-${me}`, { config: { broadcast: { self: false } } }).on('broadcast', { event: 'sig' }, async ({ payload }) => {
      const m = payload as Sig; const s = st.current;
      if (m.from === me) return;
      if (m.type === 'invite') {
        if (s.phase !== 'idle') return void send(m.from, { type: 'busy', call: m.call });
        callId.current = m.call; outgoing.current = false; answered.current = false;
        setState({ phase: 'incoming', peer: m.from, peerName: m.fromName || 'Someone', room: m.room || '' }); ring(true);
        if (document.hidden && typeof Notification !== 'undefined' && Notification.permission === 'granted') { const n = new Notification(`${m.fromName || 'Someone'} is calling`, { tag: 'call', icon: '/icon-192.png' }); n.onclick = () => { window.focus(); n.close(); }; }
        timeout.current = setTimeout(() => { cleanup(); refreshLists(1500); }, 45000);
        return;
      }
      if (m.call !== callId.current) return;
      if (m.type === 'accept' && s.phase === 'calling') {
        if (timeout.current) { clearTimeout(timeout.current); timeout.current = null; }
        ring(false); answered.current = true; setState({ ...s, phase: 'connecting' });
        void logUpdate(m.call, { status: 'answered', answered_at: new Date().toISOString() });
        const p = makePc(m.from); const o = await p.createOffer(); await p.setLocalDescription(o);
        await send(m.from, { type: 'offer', call: m.call, data: o });
      } else if (m.type === 'offer') {
        const offer = m.data as RTCSessionDescriptionInit;
        if (pc.current) { await pc.current.setRemoteDescription(offer); await flushIce(); const a = await pc.current.createAnswer(); await pc.current.setLocalDescription(a); await send(m.from, { type: 'answer', call: m.call, data: a }); }
        else pendingOffer.current = offer;
      } else if (m.type === 'answer') { await pc.current?.setRemoteDescription(m.data as RTCSessionDescriptionInit); await flushIce(); }
      else if (m.type === 'ice') { const c = m.data as RTCIceCandidateInit; if (pc.current?.remoteDescription) await pc.current.addIceCandidate(c).catch(() => undefined); else pendingIce.current.push(c); }
      else if (m.type === 'decline') { toast(`${s.phase !== 'idle' ? s.peerName : 'They'} declined the call`); await end(false, 'declined'); }
      else if (m.type === 'busy') { toast(`${s.phase !== 'idle' ? s.peerName : 'They'} is on another call`); await end(false, 'busy'); }
      else if (m.type === 'cancel') { if (s.phase === 'incoming' && s.room && s.peer) toast(`Missed call from ${s.peerName}`); cleanup(); refreshLists(1500); }
      else if (m.type === 'hangup') { await end(false); }
    }).subscribe();
    // The missed-call badge also updates when a caller's app writes a row for you.
    const logs = sb.channel(`call-logs-${me}`).on('postgres_changes', { event: '*', schema: 'public', table: 'call_logs', filter: `callee_id=eq.${me}` }, () => refreshLists(300)).subscribe();
    const outs = out.current;
    return () => { void sb.removeChannel(ch); void sb.removeChannel(logs); outs.forEach((c) => void sb.removeChannel(c)); outs.clear(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [me]);

  useEffect(() => () => cleanup(), [cleanup]);

  const value = useMemo(() => ({ state, muted, supported, quality, mics, speakers, micId, speakerId, start, accept, decline, hangup, toggleMute, setMic, setSpeaker }),
    [state, muted, supported, quality, mics, speakers, micId, speakerId]); // eslint-disable-line react-hooks/exhaustive-deps
  return <C.Provider value={value}>{children}</C.Provider>;
}
