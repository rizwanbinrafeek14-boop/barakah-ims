import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { must, sb } from '@/lib/supabase';
import { notifyCall, showNotification } from '@/lib/push';
import { useAuth } from '@/lib/auth';
import { sendMessage, ck } from '@/data/chat';

/** In-app voice and video calls (WebRTC), one-to-one or in a group of up to 4.
 *
 *  Signalling travels over Supabase realtime broadcast; voice and video go directly between the phones/computers, encrypted.
 *  A group call is a "mesh": everyone connects straight to everyone else (fine for up to 4 people, no server needed).
 *  - Ringing: the person who invites sends `invite` to the person's own channel (`call-<userId>`); they `accept`, `decline` or are `busy`.
 *  - Joining: whoever joins says `hello` on the call's own channel (`callroom-<callId>`); everyone already there connects to them.
 *    The inviter also connects on `accept`, which keeps one-to-one calls working with the previous version of the app.
 *  - Each connection carries one audio track and one video slot, so camera/screen are swapped in without reconnecting.
 *  The person who invites writes a `call_logs` row per person invited (migration 009) for the history and missed-call badge.
 *  A relay (TURN) can be added with VITE_TURN_* if some networks block calls. */
export type CallKind = 'voice' | 'video';
export const MAX_PEOPLE = 4; // including you
export type CallState =
  | { phase: 'idle' }
  | { phase: 'incoming'; from: string; fromName: string; room: string; kind: CallKind; others: string[]; group: string }
  | { phase: 'calling' | 'connecting' | 'live'; room: string; kind: CallKind; title: string; since?: number };
export type Quality = 'good' | 'fair' | 'poor';
export type CallStatus = 'ringing' | 'answered' | 'missed' | 'declined' | 'busy' | 'cancelled' | 'failed';
export interface CallLog { id: string; call_id: string; room_id: string | null; caller_id: string; callee_id: string; kind: CallKind; status: CallStatus; started_at: string; answered_at: string | null; ended_at: string | null; duration_s: number | null; seen_at: string | null }
/** Camera / screen / mic state. For you (`mine`): camera on, sharing, muted. For others: what they're sending now. */
export interface MediaFlags { video: boolean; screen: boolean; muted?: boolean }
export type PeerStatus = 'ringing' | 'connecting' | 'live';
export interface PeerView { id: string; name: string; status: PeerStatus; video: MediaStream | null; theirs: MediaFlags }
export interface Person { id: string; name: string }

type Sig = {
  type: 'invite' | 'accept' | 'decline' | 'cancel' | 'busy' | 'hangup' | 'offer' | 'answer' | 'ice' | 'media' | 'hello' | 'bye';
  from: string; fromName?: string; call: string; room?: string; kind?: CallKind; others?: string[]; group?: string; data?: unknown;
};
type EndReason = 'declined' | 'missed' | 'busy' | 'failed';

interface Peer {
  id: string; name: string; status: PeerStatus;
  pc: RTCPeerConnection | null; videoSender: RTCRtpSender | null; audio: HTMLAudioElement | null;
  video: MediaStream | null; theirs: MediaFlags;
  invitedByMe: boolean; answeredAt?: number; ringTimer?: ReturnType<typeof setTimeout>;
  stats?: { lost: number; recv: number };
}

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
const RING_MS = 60_000; // long enough to hear the alert, unlock the phone and open the app
const REPEAT_MS = 3_000; // the invite is repeated, so an app opened while it rings still gets the call
const ALERT_EVERY = 4; // and every 4th time (12 s) their phone gets the alert again
/** Say why the microphone failed, so people know what to fix. */
export function micError(e: unknown, action: string) {
  const n = (e as { name?: string })?.name;
  if (n === 'NotAllowedError' || n === 'SecurityError') return `Microphone blocked. Tap the lock icon next to the address (or the app's ⋯ menu → App info) and allow the microphone, then reload to ${action}.`;
  if (n === 'NotFoundError' || n === 'OverconstrainedError') return `No microphone found. Connect a microphone or headset to ${action}.`;
  if (n === 'NotReadableError' || n === 'AbortError') return `The microphone is busy in another app (Teams, Zoom, WhatsApp…). Close it, then try again to ${action}.`;
  return `Couldn’t use the microphone to ${action}: ${(e as Error)?.message || n || 'unknown error'}`;
}
/** Chrome, Edge and Firefox can send call audio to a chosen speaker or headset; Safari on iPhone can't. */
export const canPickSpeaker = typeof HTMLMediaElement !== 'undefined' && 'setSinkId' in HTMLMediaElement.prototype;
/** Screen sharing works in desktop browsers only (phones don't offer it to websites). */
export const canShareScreen = typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getDisplayMedia && !/Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);

export const callKeys = { history: ['calls', 'history'] as const, missed: ['calls', 'missed'] as const };

interface Ctx {
  state: CallState; peers: PeerView[]; muted: boolean; supported: boolean;
  quality: Quality | null; mics: MediaDeviceInfo[]; speakers: MediaDeviceInfo[]; cams: MediaDeviceInfo[]; micId: string; speakerId: string;
  /** Your outgoing picture (camera or screen) for the preview. */
  localVideo: MediaStream | null; mine: MediaFlags; facingUser: boolean;
  /** Start a call with 1–3 people from a chat. `title` names a group call (e.g. the group's name). */
  start(o: { room: string; kind?: CallKind; people: Person[]; title?: string }): Promise<void>;
  /** Ring more people into the call you're in (up to 4 people in all). */
  invite(people: Person[]): Promise<void>;
  accept(withVideo?: boolean): Promise<void>; decline(): void; hangup(): void; toggleMute(): void;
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
/** "Aisha", "Aisha and Bilal", "Aisha, Bilal and Chen". */
export const nameList = (names: string[]) => (names.length <= 1 ? names[0] || '' : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`);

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
  const [peerViews, setPeerViews] = useState<PeerView[]>([]);
  const [muted, setMuted] = useState(false);
  const [quality, setQuality] = useState<Quality | null>(null);
  const [mics, setMics] = useState<MediaDeviceInfo[]>([]);
  const [speakers, setSpeakers] = useState<MediaDeviceInfo[]>([]);
  const [cams, setCams] = useState<MediaDeviceInfo[]>([]);
  const [micId, setMicId] = useState('');
  const [speakerId, setSpeakerId] = useState('');
  const [localVideo, setLocalVideo] = useState<MediaStream | null>(null);
  const [mine, setMine] = useState<MediaFlags>(NO_MEDIA);
  const [facingUser, setFacingUser] = useState(true);

  const st = useRef<CallState>(state); st.current = state;
  const peers = useRef(new Map<string, Peer>());
  const pendingIce = useRef(new Map<string, RTCIceCandidateInit[]>());
  const pendingOffers = useRef(new Map<string, { offer: RTCSessionDescriptionInit; name: string }>()); // offers that arrive while it's still ringing for you
  const local = useRef<MediaStream | null>(null);
  const cam = useRef<MediaStreamTrack | null>(null);
  const scr = useRef<MediaStreamTrack | null>(null);
  const callId = useRef('');
  const originator = useRef(false); // you started this call (you write the chat line)
  const everGroup = useRef(false);
  const logged = useRef(new Set<string>()); // people whose call_logs row you wrote
  const roomCh = useRef<ReturnType<typeof sb.channel> | null>(null);
  const out = useRef(new Map<string, ReturnType<typeof sb.channel>>());
  const speakerRef = useRef(''); speakerRef.current = speakerId;
  const mutedRef = useRef(false);
  const ended = useRef({ call: '', at: 0 }); // the call that just ended here
  const incomingTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const joinTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const supported = typeof RTCPeerConnection !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;

  const refreshLists = useCallback((delay = 0) => {
    setTimeout(() => { void qc.invalidateQueries({ queryKey: callKeys.history }); void qc.invalidateQueries({ queryKey: callKeys.missed }); }, delay);
  }, [qc]);

  /** Copy the peers into React state and work out the overall phase. */
  const sync = useCallback(() => {
    const all = [...peers.current.values()];
    setPeerViews(all.map((p) => ({ id: p.id, name: p.name, status: p.status, video: p.video, theirs: p.theirs })));
    if (all.length > 1) everGroup.current = true;
    setState((s) => {
      if (s.phase !== 'calling' && s.phase !== 'connecting' && s.phase !== 'live') return s;
      const phase = all.some((p) => p.status === 'live') || s.phase === 'live' ? 'live' : all.some((p) => p.status === 'connecting') ? 'connecting' : 'calling';
      const since = phase === 'live' ? s.since || Date.now() : s.since;
      return phase === s.phase && since === s.since ? s : { ...s, phase, since };
    });
  }, []);

  // ── Call history (best-effort: a call still works if migration 009 isn't run) ──
  const logInvite = async (peer: string, room: string, kind: CallKind) => {
    const id = callId.current;
    const r = await sb.from('call_logs').insert({ call_id: id, room_id: room || null, caller_id: me, callee_id: peer, kind, status: 'ringing' });
    refreshLists();
    if (r.error || !id || callId.current !== id) return;
    logged.current.add(peer);
    const why = await notifyCall(id, peer, 'ring');
    const p = peers.current.get(peer);
    if (!why || callId.current !== id || p?.status !== 'ringing') return;
    if (why === 'no-devices') toast(`${p.name} has not turned on call alerts`, { description: 'It only rings if their app is open. They can turn alerts on in My profile.' });
    else toast('Call alerts are not set up yet', { description: 'It only rings if their app is open. An admin must deploy the team-actions function (see DEPLOY.md).' });
  };
  const logUpdate = (peer: string, patch: Partial<CallLog>) => {
    const id = callId.current;
    if (!logged.current.has(peer) || !id) return;
    void sb.from('call_logs').update(patch).eq('call_id', id).eq('callee_id', peer).eq('caller_id', me!).then((r) => {
      refreshLists();
      // Their phone rang while the app was closed: turn that into a missed-call notification.
      if (!r.error && (patch.status === 'missed' || patch.status === 'cancelled')) void notifyCall(id, peer, 'missed');
    });
  };
  const logEnd = (p: Peer) => {
    if (p.invitedByMe && p.answeredAt) logUpdate(p.id, { ended_at: new Date().toISOString(), duration_s: Math.round((Date.now() - p.answeredAt) / 1000) || null });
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
  const shout = (s: Omit<Sig, 'from' | 'fromName'>) => void roomCh.current?.send({ type: 'broadcast', event: 'sig', payload: { ...s, from: me, fromName: myName } });

  const logCall = useCallback(async (room: string, text: string) => {
    if (!me || !room) return;
    try { await sendMessage({ room, sender: me, body: text }); void qc.invalidateQueries({ queryKey: ck.msgs(room) }); void qc.invalidateQueries({ queryKey: ck.rooms }); } catch { /* chat log is best-effort */ }
  }, [me, qc]);

  // ── Your camera / screen / mic → everyone ──
  const sendMedia = useCallback((only?: string) => {
    if (!callId.current) return;
    setMine({ video: !!cam.current, screen: !!scr.current, muted: mutedRef.current });
    const f: MediaFlags = { video: !!cam.current && !scr.current, screen: !!scr.current, muted: mutedRef.current };
    for (const p of peers.current.values()) if (p.pc && (!only || p.id === only)) void send(p.id, { type: 'media', call: callId.current, data: f });
  }, [send]);
  /** Lower the video bitrate in group calls (everyone uploads one copy per person). */
  const tuneBitrate = useCallback(() => {
    const group = [...peers.current.values()].filter((p) => p.pc).length > 1;
    for (const p of peers.current.values()) {
      const s = p.videoSender; if (!s) continue;
      const params = s.getParameters(); if (!params.encodings?.length) continue;
      if (group) params.encodings[0].maxBitrate = 600_000; else delete params.encodings[0].maxBitrate;
      void s.setParameters(params).catch(() => undefined);
    }
  }, []);
  /** Put the screen, else the camera, else nothing into everyone's video slot, and update the preview. */
  const applyVideo = useCallback(async () => {
    const t = scr.current || cam.current;
    await Promise.all([...peers.current.values()].map((p) => p.videoSender?.replaceTrack(t).catch(() => undefined)));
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
  const mic = async () => {
    if (local.current) return local.current;
    const s = await navigator.mediaDevices.getUserMedia({ audio: micId ? { ...MIC, deviceId: { ideal: micId } } : MIC });
    local.current = s;
    setMicId(s.getAudioTracks()[0]?.getSettings().deviceId || '');
    void listDevices();
    return s;
  };
  /** For a video call: try the camera too, but carry on with voice if it's refused or missing. */
  const tryCamera = async () => {
    try { cam.current = await openCamera(); setLocalVideo(new MediaStream([cam.current])); setMine({ video: true, screen: false }); void listDevices(); }
    catch { toast('Camera not available — continuing with voice. You can turn the camera on during the call.'); }
  };

  // ── Connections ──
  const ensurePeer = (id: string, name: string, invitedByMe = false): Peer => {
    let p = peers.current.get(id);
    if (!p) { p = { id, name, status: 'connecting', pc: null, videoSender: null, audio: null, video: null, theirs: NO_MEDIA, invitedByMe }; peers.current.set(id, p); }
    if (name && name !== 'Someone') p.name = name;
    return p;
  };
  const closePeer = (p: Peer) => {
    if (p.ringTimer) { clearTimeout(p.ringTimer); p.ringTimer = undefined; }
    p.pc?.close(); p.pc = null; p.videoSender = null;
    if (p.audio) { p.audio.srcObject = null; p.audio.remove(); p.audio = null; }
  };

  const makePc = (p: Peer, asOfferer: boolean) => {
    const pc = new RTCPeerConnection(ICE);
    local.current?.getTracks().forEach((t) => pc.addTrack(t, local.current!));
    // The offerer opens the video slot; the answerer picks it up from the offer (see takeVideoSlot).
    if (asOfferer) p.videoSender = pc.addTransceiver(scr.current || cam.current || 'video', { direction: 'sendrecv' }).sender;
    pc.onicecandidate = (e) => { if (e.candidate) void send(p.id, { type: 'ice', call: callId.current, data: e.candidate.toJSON() }); };
    pc.ontrack = (e) => {
      if (e.track.kind === 'video') { p.video = new MediaStream([e.track]); sync(); return; }
      if (!p.audio) {
        const a = document.createElement('audio'); a.autoplay = true; a.setAttribute('playsinline', ''); document.body.appendChild(a); p.audio = a;
        if (speakerRef.current && canPickSpeaker) void (a as HTMLAudioElement & { setSinkId(id: string): Promise<void> }).setSinkId(speakerRef.current).catch(() => undefined);
      }
      p.audio.srcObject = new MediaStream([e.track]); void p.audio.play().catch(() => undefined);
    };
    pc.onconnectionstatechange = () => {
      if (p.pc !== pc) return;
      if (pc.connectionState === 'connected' && p.status !== 'live') { p.status = 'live'; ring(false); sync(); sendMedia(p.id); tuneBitrate(); }
      if (pc.connectionState === 'failed') {
        toast.error(`Couldn’t connect to ${p.name}. The network may be blocking calls — try another Wi-Fi or mobile data.`);
        void dropPeer(p.id, 'failed');
      }
    };
    p.pc = pc;
    return pc;
  };
  const flushIce = async (p: Peer) => {
    if (!p.pc?.remoteDescription) return;
    for (const c of pendingIce.current.get(p.id)?.splice(0) || []) await p.pc.addIceCandidate(c).catch(() => undefined);
  };
  /** Connect to someone by sending them an offer (does nothing if already connected). */
  const connectTo = async (id: string, name: string) => {
    const p = ensurePeer(id, name);
    if (p.pc) return;
    if (p.ringTimer) { clearTimeout(p.ringTimer); p.ringTimer = undefined; }
    p.status = 'connecting'; sync();
    const pc = makePc(p, true);
    const o = await pc.createOffer(); await pc.setLocalDescription(o);
    await send(id, { type: 'offer', call: callId.current, data: o });
  };
  /** Answering side: after reading the offer, claim its video slot so we can send our camera or screen too. */
  const takeVideoSlot = async (p: Peer) => {
    const tr = p.pc?.getTransceivers().find((t) => t.receiver.track?.kind === 'video' && t.currentDirection !== 'stopped');
    if (!tr) return; // their app is older and has no video slot
    tr.direction = 'sendrecv'; p.videoSender = tr.sender;
    const t = scr.current || cam.current; if (t) await tr.sender.replaceTrack(t).catch(() => undefined);
  };
  const answerOffer = async (id: string, name: string, offer: RTCSessionDescriptionInit) => {
    const p = ensurePeer(id, name);
    if (p.pc) {
      // Both sides offered at once: the lower user id's offer wins.
      if (p.pc.signalingState === 'have-local-offer' && me! < id) return;
      closePeer(p);
    }
    if (p.ringTimer) { clearTimeout(p.ringTimer); p.ringTimer = undefined; }
    p.status = 'connecting'; sync();
    const pc = makePc(p, false);
    await pc.setRemoteDescription(offer); await takeVideoSlot(p); await flushIce(p);
    const a = await pc.createAnswer(); await pc.setLocalDescription(a);
    await send(id, { type: 'answer', call: callId.current, data: a });
    tuneBitrate();
  };

  const cleanup = useCallback(() => {
    ring(false);
    for (const t of [incomingTimer, joinTimer]) if (t.current) { clearTimeout(t.current); t.current = null; }
    for (const p of peers.current.values()) closePeer(p);
    peers.current.clear(); pendingIce.current.clear(); pendingOffers.current.clear(); logged.current.clear();
    if (roomCh.current) { void sb.removeChannel(roomCh.current); roomCh.current = null; }
    local.current?.getTracks().forEach((t) => t.stop()); local.current = null;
    cam.current?.stop(); cam.current = null; scr.current?.stop(); scr.current = null;
    if (callId.current) ended.current = { call: callId.current, at: Date.now() };
    callId.current = ''; originator.current = false; everGroup.current = false; mutedRef.current = false;
    setMuted(false); setQuality(null); setLocalVideo(null); setMine(NO_MEDIA); setPeerViews([]);
    setState({ phase: 'idle' });
  }, []);

  /** You leave the call (or it ends because everyone else left). */
  const end = useCallback(async (reason?: EndReason) => {
    const s = st.current; if (s.phase === 'idle' || !callId.current) return;
    if (s.phase === 'incoming') { void send(s.from, { type: 'decline', call: callId.current }); cleanup(); refreshLists(1500); return; }
    const dur = s.since ? Math.round((Date.now() - s.since) / 1000) : 0;
    for (const p of peers.current.values()) {
      if (p.status === 'ringing') {
        if (p.invitedByMe) { void send(p.id, { type: 'cancel', call: callId.current }); logUpdate(p.id, { status: reason === 'missed' ? 'missed' : 'cancelled', ended_at: new Date().toISOString() }); }
      } else { void send(p.id, { type: 'hangup', call: callId.current }); logEnd(p); }
    }
    shout({ type: 'bye', call: callId.current });
    if (originator.current) {
      const icon = s.kind === 'video' ? '🎥' : '📞', what = everGroup.current ? 'Group call' : s.kind === 'video' ? 'Video call' : 'Voice call';
      const mm = String(Math.floor(dur / 60)).padStart(2, '0'), ss = String(dur % 60).padStart(2, '0');
      await logCall(s.room, dur ? `${icon} ${what} · ${mm}:${ss}` : reason === 'declined' ? `${icon} Call declined` : `${icon} Missed ${what.toLowerCase()}`);
    }
    refreshLists(1500);
    cleanup();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [send, logCall, cleanup, refreshLists]);

  /** Someone left, declined, didn't answer or couldn't connect. The call ends when nobody else is left. */
  const dropPeer = useCallback(async (id: string, why: 'left' | EndReason) => {
    const p = peers.current.get(id); if (!p) return;
    if (p.invitedByMe) {
      if (why === 'declined' || why === 'busy' || why === 'missed') logUpdate(id, { status: why, ended_at: new Date().toISOString() });
      else if (why === 'failed' && !p.answeredAt) logUpdate(id, { status: 'failed', ended_at: new Date().toISOString() });
      else logEnd(p);
    }
    closePeer(p); peers.current.delete(id); pendingIce.current.delete(id);
    sync(); tuneBitrate();
    if (!peers.current.size) await end(why === 'left' ? undefined : why);
    else if (![...peers.current.values()].some((x) => x.status === 'ringing')) ring(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sync, tuneBitrate, end]);

  /** Messages on the call's own channel: someone joined (connect to them) or left. */
  const onRoomSig = async (m: Sig) => {
    if (m.from === me || m.call !== callId.current) return;
    if (m.type === 'hello') { if (!peers.current.get(m.from)?.pc) await connectTo(m.from, m.fromName || 'Someone'); }
    else if (m.type === 'bye') await dropPeer(m.from, 'left');
  };
  const joinRoomChannel = async (id: string) => {
    const ch = sb.channel(`callroom-${id}`, { config: { broadcast: { self: false, ack: false } } });
    ch.on('broadcast', { event: 'sig' }, ({ payload }) => void onRoomSig(payload as Sig));
    roomCh.current = ch;
    await new Promise<void>((res) => { ch.subscribe((status) => { if (status === 'SUBSCRIBED' || status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') res(); }); setTimeout(res, 4000); });
  };

  /** Ring people (from start or "Add person"). */
  const ringPeople = async (people: Person[], room: string, kind: CallKind, group: string) => {
    const room4 = Math.max(0, MAX_PEOPLE - 1 - peers.current.size);
    const wanted = people.filter((x) => x.id !== me && !peers.current.has(x.id));
    const fresh = wanted.slice(0, room4);
    if (fresh.length < wanted.length) toast(`A call can have up to ${MAX_PEOPLE} people.`);
    if (!fresh.length) return;
    for (const x of fresh) {
      const p = ensurePeer(x.id, x.name, true); p.status = 'ringing';
      p.ringTimer = setTimeout(() => {
        if (peers.current.get(x.id)?.status !== 'ringing') return;
        toast(`No answer from ${p.name}`); void send(x.id, { type: 'cancel', call: callId.current }); void dropPeer(x.id, 'missed');
      }, RING_MS);
    }
    sync();
    if (st.current.phase !== 'live') ring(true);
    await Promise.all(fresh.map(async (x) => {
      void logInvite(x.id, room, kind);
      const call = callId.current, p = peers.current.get(x.id);
      const sendInvite = () => send(x.id, { type: 'invite', call, room, kind, group, others: [...peers.current.values()].filter((o) => o.id !== x.id).map((o) => o.name) });
      let n = 0;
      const again = setInterval(() => {
        if (callId.current !== call || peers.current.get(x.id) !== p || p?.status !== 'ringing') { clearInterval(again); return; }
        void sendInvite();
        if (++n % ALERT_EVERY === 0 && logged.current.has(x.id)) void notifyCall(call, x.id, 'ring');
      }, REPEAT_MS);
      await sendInvite();
    }));
  };

  /** The microphone or camera opened too late: the call ended, or another one came in, while the browser was asking. */
  const releaseMedia = () => {
    local.current?.getTracks().forEach((t) => t.stop()); local.current = null;
    cam.current?.stop(); cam.current = null; setLocalVideo(null); setMine(NO_MEDIA);
  };
  const opening = useRef(false); // a second tap while the browser asks for the microphone must not start twice
  const once = async (fn: () => Promise<void>) => { if (opening.current) return; opening.current = true; try { await fn(); } finally { opening.current = false; } };

  const start: Ctx['start'] = async (o) => once(() => startCall(o));
  const startCall: Ctx['start'] = async ({ room, kind = 'voice', people, title }) => {
    if (!supported) return void toast.error('Calls need a newer browser (Chrome, Edge, Safari or Firefox) and HTTPS.');
    if (st.current.phase !== 'idle') return void toast('You are already in a call');
    const who = people.filter((x) => x.id !== me);
    if (!who.length) return;
    try { await mic(); } catch (e) { return void toast.error(micError(e, 'make calls')); }
    if (kind === 'video') await tryCamera();
    if (callId.current) { releaseMedia(); return; } // someone rang you meanwhile
    const id = crypto.randomUUID();
    callId.current = id; originator.current = true;
    const group = who.length > 1 ? title || 'Group call' : '';
    setState({ phase: 'calling', room, kind, title: group || who[0].name });
    await joinRoomChannel(id);
    if (callId.current !== id) return; // hung up already
    await ringPeople(who, room, kind, group);
  };
  const invite: Ctx['invite'] = async (people) => {
    const s = st.current; if (s.phase === 'idle' || s.phase === 'incoming') return;
    const title = peers.current.size > 1 ? s.title : 'Group call';
    if (s.title !== title) setState({ ...s, title });
    await ringPeople(people, s.room, s.kind, title);
  };

  const accept: Ctx['accept'] = async (withVideo = false) => once(() => acceptCall(withVideo));
  const acceptCall = async (withVideo: boolean) => {
    const s = st.current; if (s.phase !== 'incoming') return;
    const id = callId.current;
    const over = () => callId.current !== id; // the caller hung up while the browser was asking
    try { await mic(); } catch (e) { if (over()) return; toast.error(micError(e, 'answer calls')); return void end('declined'); }
    if (withVideo && !over()) await tryCamera();
    if (over()) { releaseMedia(); return; }
    ring(false);
    if (incomingTimer.current) { clearTimeout(incomingTimer.current); incomingTimer.current = null; }
    setState({ phase: 'connecting', room: s.room, kind: s.kind, title: s.group || s.fromName });
    ensurePeer(s.from, s.fromName); sync();
    await joinRoomChannel(id);
    if (over()) return;
    await send(s.from, { type: 'accept', call: id });
    if (over()) return;
    shout({ type: 'hello', call: id }); // everyone else already in the call connects to you
    for (const [who, o] of [...pendingOffers.current]) { if (over()) return; pendingOffers.current.delete(who); await answerOffer(who, o.name, o.offer); }
    if (over()) return;
    // Safety net: if nobody connects (e.g. the call ended just as you answered), give up after a while.
    joinTimer.current = setTimeout(() => { if (![...peers.current.values()].some((p) => p.status === 'live')) { toast('The call ended before it connected.'); void end(); } }, 30_000);
  };

  const decline = () => void end('declined');
  const hangup = () => void end();
  const toggleMute = () => {
    const t = local.current?.getAudioTracks()[0]; if (!t) return;
    t.enabled = !t.enabled; mutedRef.current = !t.enabled; setMuted(!t.enabled); sendMedia();
  };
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
      await Promise.all([...peers.current.values()].map((p) => p.pc?.getSenders().find((x) => x.track?.kind === 'audio')?.replaceTrack(track)));
      local.current.getTracks().forEach((t) => t.stop());
      local.current = s; setMicId(id);
    } catch { toast.error('Could not switch to that microphone'); }
  };
  /** Send everyone's voice to another speaker or headset. */
  const setSpeaker: Ctx['setSpeaker'] = async (id) => {
    setSpeakerId(id);
    for (const p of peers.current.values()) {
      const a = p.audio as (HTMLAudioElement & { setSinkId?(id: string): Promise<void> }) | null;
      if (a?.setSinkId) await a.setSinkId(id).catch(() => toast.error('Could not switch to that speaker'));
    }
  };

  // Devices plugged in or out during a call.
  useEffect(() => {
    if (state.phase === 'idle' || !navigator.mediaDevices?.addEventListener) return;
    navigator.mediaDevices.addEventListener('devicechange', listDevices);
    return () => navigator.mediaDevices.removeEventListener('devicechange', listDevices);
  }, [state.phase, listDevices]);

  // Connection quality (the worst of your connections), from round-trip time and lost audio packets, every 2 seconds.
  useEffect(() => {
    if (state.phase !== 'live') return;
    const rank: Quality[] = ['good', 'fair', 'poor'];
    const t = setInterval(async () => {
      let worst: Quality | null = null;
      for (const p of peers.current.values()) {
        if (!p.pc || p.status !== 'live') continue;
        try {
          const stats = await p.pc.getStats();
          let rtt = 0, lost = 0, recv = 0;
          stats.forEach((r) => {
            if (r.type === 'candidate-pair' && r.state === 'succeeded' && (r.nominated || r.selected) && typeof r.currentRoundTripTime === 'number') rtt = r.currentRoundTripTime;
            if (r.type === 'inbound-rtp' && r.kind === 'audio') { lost += r.packetsLost || 0; recv += r.packetsReceived || 0; }
          });
          if (p.stats) {
            const dl = Math.max(0, lost - p.stats.lost), dr = Math.max(0, recv - p.stats.recv);
            const loss = dl + dr ? dl / (dl + dr) : 1;
            const q: Quality = dr === 0 || rtt > 0.6 || loss > 0.1 ? 'poor' : rtt > 0.3 || loss > 0.03 ? 'fair' : 'good';
            if (!worst || rank.indexOf(q) > rank.indexOf(worst)) worst = q;
          }
          p.stats = { lost, recv };
        } catch { /* stats unavailable */ }
      }
      setQuality(worst);
    }, 2000);
    return () => clearInterval(t);
  }, [state.phase]);

  // Your own channel: invitations, and messages addressed to you by the others in the call.
  useEffect(() => {
    if (!me) return;
    const ch = sb.channel(`call-${me}`, { config: { broadcast: { self: false } } }).on('broadcast', { event: 'sig' }, async ({ payload }) => {
      const m = payload as Sig; const s = st.current;
      if (m.from === me) return;
      if (m.type === 'invite') {
        if (s.phase !== 'idle') { if (m.call !== callId.current) void send(m.from, { type: 'busy', call: m.call }); return; }
        if (m.call === ended.current.call && Date.now() - ended.current.at < REPEAT_MS) return; // a repeat that crossed your decline
        callId.current = m.call;
        const kind: CallKind = m.kind === 'video' ? 'video' : 'voice';
        setState({ phase: 'incoming', from: m.from, fromName: m.fromName || 'Someone', room: m.room || '', kind, others: m.others || [], group: m.group || '' });
        ring(true);
        if (document.hidden) showNotification(`${m.fromName || 'Someone'} is ${kind === 'video' ? 'video ' : ''}calling${m.others?.length ? ` (with ${nameList(m.others)})` : ''}`, { tag: 'call' });
        incomingTimer.current = setTimeout(() => { cleanup(); refreshLists(1500); }, RING_MS);
        return;
      }
      if (m.call !== callId.current || s.phase === 'idle') return;
      const name = m.fromName || 'Someone';
      if (s.phase === 'incoming') {
        // Still ringing for you: keep offers from the people already in the call until you answer.
        if (m.type === 'offer') pendingOffers.current.set(m.from, { offer: m.data as RTCSessionDescriptionInit, name });
        else if (m.type === 'ice') pendingIce.current.set(m.from, [...(pendingIce.current.get(m.from) || []), m.data as RTCIceCandidateInit]);
        else if (m.type === 'cancel' && m.from === s.from) { toast(`Missed call from ${s.fromName}`); cleanup(); refreshLists(1500); }
        return;
      }
      if (m.type === 'accept') {
        const p = peers.current.get(m.from); if (!p) return;
        if (p.invitedByMe && !p.answeredAt) { p.answeredAt = Date.now(); logUpdate(m.from, { status: 'answered', answered_at: new Date().toISOString() }); }
        if (p.status === 'ringing') { p.status = 'connecting'; if (p.ringTimer) { clearTimeout(p.ringTimer); p.ringTimer = undefined; } sync(); }
        if (![...peers.current.values()].some((x) => x.status === 'ringing')) ring(false);
        if (!p.pc) await connectTo(m.from, p.name);
      } else if (m.type === 'offer') await answerOffer(m.from, name, m.data as RTCSessionDescriptionInit);
      else if (m.type === 'answer') { const p = peers.current.get(m.from); if (p?.pc?.signalingState === 'have-local-offer') { await p.pc.setRemoteDescription(m.data as RTCSessionDescriptionInit); await flushIce(p); } }
      else if (m.type === 'ice') {
        const p = peers.current.get(m.from), c = m.data as RTCIceCandidateInit;
        if (p?.pc?.remoteDescription) await p.pc.addIceCandidate(c).catch(() => undefined);
        else pendingIce.current.set(m.from, [...(pendingIce.current.get(m.from) || []), c]);
      } else if (m.type === 'media') {
        const p = peers.current.get(m.from); const f = (m.data || {}) as Partial<MediaFlags>;
        if (p) { p.theirs = { video: !!f.video, screen: !!f.screen, muted: !!f.muted }; sync(); }
      } else if (m.type === 'decline') { const p = peers.current.get(m.from); if (p) { toast(`${p.name} declined the call`); await dropPeer(m.from, 'declined'); } }
      else if (m.type === 'busy') { const p = peers.current.get(m.from); if (p) { toast(`${p.name} is on another call`); await dropPeer(m.from, 'busy'); } }
      else if (m.type === 'hangup' || m.type === 'cancel') await dropPeer(m.from, 'left');
    }).subscribe();
    // The missed-call badge also updates when a caller's app writes a row for you.
    const logs = sb.channel(`call-logs-${me}`).on('postgres_changes', { event: '*', schema: 'public', table: 'call_logs', filter: `callee_id=eq.${me}` }, () => refreshLists(300)).subscribe();
    const outs = out.current;
    return () => { void sb.removeChannel(ch); void sb.removeChannel(logs); outs.forEach((c) => void sb.removeChannel(c)); outs.clear(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [me]);

  useEffect(() => () => cleanup(), [cleanup]);

  const value = useMemo(() => ({
    state, peers: peerViews, muted, supported, quality, mics, speakers, cams, micId, speakerId, localVideo, mine, facingUser,
    start, invite, accept, decline, hangup, toggleMute, toggleCamera, flipCamera, toggleScreen, setMic, setSpeaker,
  }), [state, peerViews, muted, supported, quality, mics, speakers, cams, micId, speakerId, localVideo, mine, facingUser]); // eslint-disable-line react-hooks/exhaustive-deps
  return <C.Provider value={value}>{children}</C.Provider>;
}
