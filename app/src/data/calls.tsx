import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { must, sb } from '@/lib/supabase';
import { useAuth } from '@/lib/auth';
import { sendMessage, ck } from '@/data/chat';

/** In-app voice and video calls (WebRTC). The "ringing" messages travel over Supabase realtime broadcast; voice and video go
 *  directly between the two phones/computers, encrypted. A relay (TURN) can be added with VITE_TURN_* if some networks block it.
 *  Every call carries one video slot from the start, so turning the camera on, sharing the screen or switching between them
 *  just swaps what goes into that slot — no reconnecting. The caller's app writes each call to `call_logs` (migration 009). */
export type CallKind = 'voice' | 'video';
export type CallState = { phase: 'idle' } | { phase: 'calling' | 'incoming' | 'connecting' | 'live'; peer: string; peerName: string; room: string; kind: CallKind; since?: number };
export type Quality = 'good' | 'fair' | 'poor';
export type CallStatus = 'ringing' | 'answered' | 'missed' | 'declined' | 'busy' | 'cancelled' | 'failed';
export interface CallLog { id: string; call_id: string; room_id: string | null; caller_id: string; callee_id: string; kind: CallKind; status: CallStatus; started_at: string; answered_at: string | null; ended_at: string | null; duration_s: number | null; seen_at: string | null }
/** Camera and screen-share state. For you (`mine`): camera on / sharing. For them (`theirs`): what they're sending now. */
export interface MediaFlags { video: boolean; screen: boolean }

type Sig = { type: 'invite' | 'accept' | 'decline' | 'cancel' | 'busy' | 'hangup' | 'offer' | 'answer' | 'ice' | 'media'; from: string; fromName?: string; room?: string; kind?: CallKind; call: string; data?: unknown };
type EndReason = 'declined' | 'missed' | 'busy' | 'failed';

const turn = import.meta.env.VITE_TURN_URL as string | undefined;
const ICE: RTCConfiguration = {
  iceServers: [
    { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] },
    ...(turn ? [{ urls: turn.split(','), username: import.meta.env.VITE_TURN_USER as string, credential: import.meta.env.VITE_TURN_PASS as string }] : []),
  ],
};
const MIC: MediaTrackConstraints = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };
const CAM: MediaTrackConstraints = { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } };
const NO_MEDIA: MediaFlags = { video: false, screen: false };
/** Chrome, Edge and Firefox can send call audio to a chosen speaker or headset; Safari on iPhone can't. */
export const canPickSpeaker = typeof HTMLMediaElement !== 'undefined' && 'setSinkId' in HTMLMediaElement.prototype;
/** Screen sharing works in desktop browsers only (phones don't offer it to websites). */
export const canShareScreen = typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getDisplayMedia && !/Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);

export const callKeys = { history: ['calls', 'history'] as const, missed: ['calls', 'missed'] as const };

interface Ctx {
  state: CallState; muted: boolean; supported: boolean;
  quality: Quality | null; mics: MediaDeviceInfo[]; speakers: MediaDeviceInfo[]; cams: MediaDeviceInfo[]; micId: string; speakerId: string;
  /** Your outgoing picture (camera or screen) for the preview, and the other person's picture. */
  localVideo: MediaStream | null; remoteVideo: MediaStream | null; mine: MediaFlags; theirs: MediaFlags; facingUser: boolean;
  start(peer: string, peerName: string, room: string, kind?: CallKind): Promise<void>; accept(withVideo?: boolean): Promise<void>; decline(): void; hangup(): void; toggleMute(): void;
  toggleCamera(): Promise<void>; flipCamera(): Promise<void>; toggleScreen(): Promise<void>;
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
  const [cams, setCams] = useState<MediaDeviceInfo[]>([]);
  const [micId, setMicId] = useState('');
  const [speakerId, setSpeakerId] = useState('');
  const [localVideo, setLocalVideo] = useState<MediaStream | null>(null);
  const [remoteVideo, setRemoteVideo] = useState<MediaStream | null>(null);
  const [mine, setMine] = useState<MediaFlags>(NO_MEDIA);
  const [theirs, setTheirs] = useState<MediaFlags>(NO_MEDIA);
  const [facingUser, setFacingUser] = useState(true);
  const st = useRef<CallState>(state); st.current = state;
  const pc = useRef<RTCPeerConnection | null>(null);
  const local = useRef<MediaStream | null>(null);
  const cam = useRef<MediaStreamTrack | null>(null);
  const scr = useRef<MediaStreamTrack | null>(null);
  const videoSender = useRef<RTCRtpSender | null>(null);
  const callId = useRef('');
  const outgoing = useRef(false);
  const answered = useRef(false);
  const logged = useRef(false);
  const pendingIce = useRef<RTCIceCandidateInit[]>([]);
  const pendingOffer = useRef<RTCSessionDescriptionInit | null>(null);
  const out = useRef(new Map<string, ReturnType<typeof sb.channel>>());
  const audio = useRef<HTMLAudioElement | null>(null);
  const speakerRef = useRef(''); speakerRef.current = speakerId;
  const mutedRef = useRef(false); mutedRef.current = muted;
  const timeout = useRef<ReturnType<typeof setTimeout> | null>(null);
  const supported = typeof RTCPeerConnection !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;

  const refreshLists = useCallback((delay = 0) => {
    setTimeout(() => { void qc.invalidateQueries({ queryKey: callKeys.history }); void qc.invalidateQueries({ queryKey: callKeys.missed }); }, delay);
  }, [qc]);

  // ── Call history (best-effort: a call still works if migration 009 isn't run) ──
  const logStart = async (peer: string, room: string, kind: CallKind) => {
    logged.current = false;
    const r = await sb.from('call_logs').insert({ call_id: callId.current, room_id: room || null, caller_id: me, callee_id: peer, kind, status: 'ringing' });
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

  // ── The video slot ──
  /** Tell the other side what we're sending, so they show or hide our picture. */
  const sendMedia = useCallback(() => {
    const s = st.current; if (s.phase === 'idle') return;
    const flags: MediaFlags = { video: !!cam.current && !scr.current, screen: !!scr.current };
    setMine({ video: !!cam.current, screen: !!scr.current });
    void send(s.peer, { type: 'media', call: callId.current, data: flags });
  }, [send]);
  /** Put the screen, else the camera, else nothing into the video slot, and update the preview. */
  const applyVideo = useCallback(async () => {
    const t = scr.current || cam.current;
    if (videoSender.current) await videoSender.current.replaceTrack(t).catch(() => undefined);
    setLocalVideo(t ? new MediaStream([t]) : null);
    sendMedia();
  }, [sendMedia]);

  const listDevices = useCallback(async () => {
    try {
      const all = await navigator.mediaDevices.enumerateDevices();
      setMics(all.filter((d) => d.kind === 'audioinput' && d.deviceId));
      setSpeakers(canPickSpeaker ? all.filter((d) => d.kind === 'audiooutput' && d.deviceId) : []);
      setCams(all.filter((d) => d.kind === 'videoinput' && d.deviceId));
    } catch { /* not allowed */ }
  }, []);

  const openCamera = async (constraints: MediaTrackConstraints = { ...CAM, facingMode: 'user' }) => {
    const s = await navigator.mediaDevices.getUserMedia({ video: constraints });
    const t = s.getVideoTracks()[0];
    const f = t.getSettings().facingMode;
    setFacingUser(!f || f === 'user');
    t.onended = () => { if (cam.current === t) { cam.current = null; void applyVideo(); } };
    return t;
  };

  const cleanup = useCallback(() => {
    ring(false);
    if (timeout.current) { clearTimeout(timeout.current); timeout.current = null; }
    pc.current?.close(); pc.current = null; videoSender.current = null;
    local.current?.getTracks().forEach((t) => t.stop()); local.current = null;
    cam.current?.stop(); cam.current = null; scr.current?.stop(); scr.current = null;
    if (audio.current) { audio.current.srcObject = null; audio.current.remove(); audio.current = null; }
    pendingIce.current = []; pendingOffer.current = null; callId.current = ''; outgoing.current = false; answered.current = false; logged.current = false;
    setMuted(false); setQuality(null); setLocalVideo(null); setRemoteVideo(null); setMine(NO_MEDIA); setTheirs(NO_MEDIA);
    setState({ phase: 'idle' });
  }, []);

  const mic = async () => {
    const s = await navigator.mediaDevices.getUserMedia({ audio: micId ? { ...MIC, deviceId: { ideal: micId } } : MIC });
    local.current = s;
    setMicId(s.getAudioTracks()[0]?.getSettings().deviceId || '');
    void listDevices();
    return s;
  };
  /** For a video call: try the camera too, but carry on as a voice call if it's refused or missing. */
  const tryCamera = async () => {
    try { cam.current = await openCamera(); setLocalVideo(new MediaStream([cam.current])); setMine({ video: true, screen: false }); void listDevices(); }
    catch { toast('Camera not available — continuing with voice. You can turn the camera on during the call.'); }
  };

  const makePc = useCallback((peer: string, asCaller: boolean) => {
    const p = new RTCPeerConnection(ICE);
    local.current?.getTracks().forEach((t) => p.addTrack(t, local.current!));
    // The caller opens the video slot; the person answering picks it up from the offer (see takeVideoSlot).
    if (asCaller) videoSender.current = p.addTransceiver(scr.current || cam.current || 'video', { direction: 'sendrecv' }).sender;
    p.onicecandidate = (e) => { if (e.candidate) void send(peer, { type: 'ice', call: callId.current, data: e.candidate.toJSON() }); };
    p.ontrack = (e) => {
      if (e.track.kind === 'video') { setRemoteVideo(new MediaStream([e.track])); return; }
      if (!audio.current) {
        const a = document.createElement('audio'); a.autoplay = true; a.setAttribute('playsinline', ''); document.body.appendChild(a); audio.current = a;
        if (speakerRef.current && canPickSpeaker) void (a as HTMLAudioElement & { setSinkId(id: string): Promise<void> }).setSinkId(speakerRef.current).catch(() => undefined);
      }
      audio.current.srcObject = new MediaStream([e.track]); void audio.current.play().catch(() => undefined);
    };
    p.onconnectionstatechange = () => {
      if (p.connectionState === 'connected') {
        ring(false); sendMedia();
        setState((s) => (s.phase === 'idle' ? s : { ...s, phase: 'live', since: s.phase === 'live' ? s.since : Date.now() } as CallState));
      }
      if (p.connectionState === 'failed') { toast.error('Call connection failed. The network may be blocking calls — try another Wi-Fi or mobile data.'); void end(false, 'failed'); }
    };
    pc.current = p; return p;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [send, sendMedia]);

  /** Answering side: after reading the offer, claim its video slot so we can send our camera or screen too. */
  const takeVideoSlot = async (p: RTCPeerConnection) => {
    const tr = p.getTransceivers().find((t) => t.receiver.track?.kind === 'video' && t.currentDirection !== 'stopped');
    if (!tr) return; // the caller's app is older and has no video slot
    tr.direction = 'sendrecv'; videoSender.current = tr.sender;
    const t = scr.current || cam.current; if (t) await tr.sender.replaceTrack(t).catch(() => undefined);
  };
  const answerOffer = async (p: RTCPeerConnection, offer: RTCSessionDescriptionInit, peer: string) => {
    await p.setRemoteDescription(offer); await takeVideoSlot(p); await flushIce();
    const a = await p.createAnswer(); await p.setLocalDescription(a); await send(peer, { type: 'answer', call: callId.current, data: a });
  };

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
      const icon = s.kind === 'video' ? '🎥' : '📞', what = s.kind === 'video' ? 'Video call' : 'Voice call';
      await logCall(s.room, dur ? `${icon} ${what} · ${mm}:${ss}` : reason === 'declined' ? `${icon} Call declined` : `${icon} Missed ${what.toLowerCase()}`);
    } else refreshLists(1500); // the caller writes the outcome; pick it up shortly
    cleanup();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [send, logCall, cleanup, refreshLists]);

  const start: Ctx['start'] = async (peer, peerName, room, kind = 'voice') => {
    if (!supported) return void toast.error('Calls need a newer browser (Chrome, Edge, Safari or Firefox) and HTTPS.');
    if (st.current.phase !== 'idle') return void toast('You are already in a call');
    try { await mic(); } catch { return void toast.error('Allow the microphone to make calls.'); }
    if (kind === 'video') await tryCamera();
    callId.current = crypto.randomUUID(); outgoing.current = true; answered.current = false;
    setState({ phase: 'calling', peer, peerName, room, kind }); ring(true);
    void logStart(peer, room, kind).then(() => refreshLists());
    await send(peer, { type: 'invite', call: callId.current, room, kind });
    timeout.current = setTimeout(() => { toast('No answer'); void end(true, 'missed'); }, 45000);
  };

  const accept: Ctx['accept'] = async (withVideo = false) => {
    const s = st.current; if (s.phase !== 'incoming') return;
    try { await mic(); } catch { toast.error('Allow the microphone to answer calls.'); return void end(true, 'declined'); }
    if (withVideo) await tryCamera();
    ring(false); answered.current = true; setState({ ...s, phase: 'connecting' });
    if (timeout.current) { clearTimeout(timeout.current); timeout.current = null; }
    const p = makePc(s.peer, false);
    await send(s.peer, { type: 'accept', call: callId.current });
    if (pendingOffer.current) { const o = pendingOffer.current; pendingOffer.current = null; await answerOffer(p, o, s.peer); } // the offer arrived while we were still ringing
  };

  const decline = () => void end(true, 'declined');
  const hangup = () => void end(true);
  const toggleMute = () => { const t = local.current?.getAudioTracks()[0]; if (!t) return; t.enabled = !t.enabled; setMuted(!t.enabled); };

  const toggleCamera: Ctx['toggleCamera'] = async () => {
    if (cam.current) { cam.current.stop(); cam.current = null; }
    else {
      try { cam.current = await openCamera(); void listDevices(); }
      catch { return void toast.error('Allow the camera to turn video on.'); }
      if (scr.current) toast('Your camera will show when you stop sharing your screen.');
    }
    await applyVideo();
  };
  /** Next camera (front ↔ back on phones). */
  const flipCamera: Ctx['flipCamera'] = async () => {
    const now = cam.current; if (!now) return;
    const cur = now.getSettings().deviceId;
    const i = cams.findIndex((d) => d.deviceId === cur);
    const next = cams[(i + 1) % cams.length];
    now.stop(); cam.current = null;
    try { cam.current = await openCamera(next ? { ...CAM, deviceId: { exact: next.deviceId } } : { ...CAM, facingMode: facingUser ? 'environment' : 'user' }); }
    catch { toast.error('Could not switch camera'); }
    await applyVideo();
  };
  const toggleScreen: Ctx['toggleScreen'] = async () => {
    if (scr.current) { scr.current.stop(); scr.current = null; return void applyVideo(); }
    try {
      const s = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { ideal: 15 } }, audio: false });
      const t = s.getVideoTracks()[0]; t.contentHint = 'detail';
      t.onended = () => { if (scr.current === t) { scr.current = null; void applyVideo(); } }; // the browser's own "Stop sharing" button
      scr.current = t;
    } catch { return; } // cancelled the picker
    await applyVideo();
  };

  /** Switch microphone mid-call without dropping it. */
  const setMic: Ctx['setMic'] = async (id) => {
    if (!local.current) { setMicId(id); return; }
    try {
      const s = await navigator.mediaDevices.getUserMedia({ audio: { ...MIC, deviceId: { exact: id } } });
      const track = s.getAudioTracks()[0]; track.enabled = !mutedRef.current;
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

  // Connection quality from the round-trip time and lost audio packets, every 2 seconds.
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
        const kind: CallKind = m.kind === 'video' ? 'video' : 'voice';
        setState({ phase: 'incoming', peer: m.from, peerName: m.fromName || 'Someone', room: m.room || '', kind }); ring(true);
        if (document.hidden && typeof Notification !== 'undefined' && Notification.permission === 'granted') { const n = new Notification(`${m.fromName || 'Someone'} is ${kind === 'video' ? 'video ' : ''}calling`, { tag: 'call', icon: '/icon-192.png' }); n.onclick = () => { window.focus(); n.close(); }; }
        timeout.current = setTimeout(() => { cleanup(); refreshLists(1500); }, 45000);
        return;
      }
      if (m.call !== callId.current) return;
      if (m.type === 'accept' && s.phase === 'calling') {
        if (timeout.current) { clearTimeout(timeout.current); timeout.current = null; }
        ring(false); answered.current = true; setState({ ...s, phase: 'connecting' });
        void logUpdate(m.call, { status: 'answered', answered_at: new Date().toISOString() });
        const p = makePc(m.from, true); const o = await p.createOffer(); await p.setLocalDescription(o);
        await send(m.from, { type: 'offer', call: m.call, data: o });
      } else if (m.type === 'offer') {
        const offer = m.data as RTCSessionDescriptionInit;
        if (pc.current) await answerOffer(pc.current, offer, m.from); else pendingOffer.current = offer;
      } else if (m.type === 'answer') { await pc.current?.setRemoteDescription(m.data as RTCSessionDescriptionInit); await flushIce(); }
      else if (m.type === 'ice') { const c = m.data as RTCIceCandidateInit; if (pc.current?.remoteDescription) await pc.current.addIceCandidate(c).catch(() => undefined); else pendingIce.current.push(c); }
      else if (m.type === 'media') { const f = (m.data || {}) as Partial<MediaFlags>; setTheirs({ video: !!f.video, screen: !!f.screen }); }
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

  const value = useMemo(() => ({
    state, muted, supported, quality, mics, speakers, cams, micId, speakerId, localVideo, remoteVideo, mine, theirs, facingUser,
    start, accept, decline, hangup, toggleMute, toggleCamera, flipCamera, toggleScreen, setMic, setSpeaker,
  }), [state, muted, supported, quality, mics, speakers, cams, micId, speakerId, localVideo, remoteVideo, mine, theirs, facingUser]); // eslint-disable-line react-hooks/exhaustive-deps
  return <C.Provider value={value}>{children}</C.Provider>;
}
