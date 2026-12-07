import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown, Maximize, Maximize2, Mic, MicOff, Minimize, MonitorUp, MonitorX, Phone, PhoneOff, Settings2, Signal, SignalLow, SignalMedium,
  SwitchCamera, UserPlus, Users, Video, VideoOff, X,
} from 'lucide-react';
import { MAX_PEOPLE, canShareScreen, nameList, useCall, type PeerView, type Quality } from '@/data/calls';
import { useProfiles } from '@/data/queries';
import { UserAvatar } from '@/components/UserAvatar';
import { useAuth } from '@/lib/auth';
import { useLive } from '@/lib/realtime';
import { cn } from '@/lib/utils';

const mmss = (s: number) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
const Q: Record<Quality, { label: string; cls: string; Icon: typeof Signal }> = {
  good: { label: 'Good connection', cls: 'text-green-400', Icon: Signal },
  fair: { label: 'Fair connection', cls: 'text-amber-400', Icon: SignalMedium },
  poor: { label: 'Poor connection', cls: 'text-red-400', Icon: SignalLow },
};
const fsOk = typeof document !== 'undefined' && !!document.fullscreenEnabled;
const showsVideo = (p: PeerView) => p.status === 'live' && !!p.video && (p.theirs.video || p.theirs.screen);

function QualityBadge({ q, compact }: { q: Quality | null; compact?: boolean }) {
  if (!q) return null;
  const { label, cls, Icon } = Q[q];
  return <span className={cn('inline-flex items-center gap-1 text-xs font-semibold', cls)} title={label}><Icon className="size-4" aria-hidden />{compact ? <span className="sr-only">{label}</span> : label}</span>;
}

function VideoView({ stream, mirror, fit = 'cover', className }: { stream: MediaStream; mirror?: boolean; fit?: 'cover' | 'contain'; className?: string }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => { const v = ref.current; if (!v) return; v.srcObject = stream; void v.play().catch(() => undefined); }, [stream]);
  return <video ref={ref} autoPlay playsInline muted className={cn('bg-black', fit === 'cover' ? 'object-cover' : 'object-contain', mirror && '-scale-x-100', className)} />;
}

function RoundBtn({ on, danger, size = 'lg', label, onClick, children }: { on?: boolean; danger?: boolean; size?: 'sm' | 'lg'; label: string; onClick(): void; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} aria-label={label} title={label} aria-pressed={on}
      className={cn('flex shrink-0 items-center justify-center rounded-full transition [&_svg]:shrink-0',
        size === 'lg' ? 'size-14 [&_svg]:size-6' : 'size-9 [&_svg]:size-4',
        danger ? 'bg-red-600 text-white hover:bg-red-700' : on ? 'bg-white text-navy' : 'bg-white/15 text-white hover:bg-white/25')}>
      {children}
    </button>
  );
}

/** One person in the call: their video, or their initials when the camera is off. */
function Tile({ name, avatar, photo, stream, mirror, screen, muted, status, small, className }: { name: string; avatar?: string; photo?: string | null; stream: MediaStream | null; mirror?: boolean; screen?: boolean; muted?: boolean; status?: string; small?: boolean; className?: string }) {
  return (
    <div className={cn('relative grid min-h-0 place-items-center overflow-hidden rounded-2xl bg-[#16294d] ring-1 ring-white/10', className)}>
      {stream ? <VideoView stream={stream} mirror={mirror} fit={screen ? 'contain' : 'cover'} className="absolute inset-0 size-full" /> : (
        <UserAvatar name={avatar || name} url={photo} className={cn('bg-gold text-navy', small ? 'size-12 text-base' : 'size-20 text-2xl sm:size-24 sm:text-3xl', status === 'Ringing…' && 'animate-pulse')} />
      )}
      <span className="absolute start-2 bottom-2 flex max-w-[calc(100%-1rem)] items-center gap-1.5 rounded-lg bg-black/55 px-2 py-0.5 text-xs font-semibold text-white">
        {muted && <MicOff className="size-3.5 shrink-0 text-red-400" aria-label="Muted" />}
        <span className="truncate">{name}{screen ? ' · screen' : ''}</span>
      </span>
      {status && <span className="absolute inset-x-0 top-2 text-center text-xs font-semibold text-white/70">{status}</span>}
    </div>
  );
}

/** Pick colleagues to ring into the call. */
function AddPeople({ inCall, slots, onPick, onClose }: { inCall: Set<string>; slots: number; onPick(p: { id: string; name: string }): void; onClose(): void }) {
  const { profile } = useAuth();
  const { data: profiles = [] } = useProfiles();
  const { online } = useLive();
  const [q, setQ] = useState('');
  const onlineIds = useMemo(() => new Set(online.map((o) => o.id)), [online]);
  const rows = profiles
    .filter((p) => p.id !== profile?.id && p.status !== 'inactive' && !inCall.has(p.id))
    .map((p) => ({ id: p.id, name: p.full_name || p.username || 'Unknown', role: p.role, on: onlineIds.has(p.id), photo: p.avatar_url }))
    .filter((p) => !q.trim() || p.name.toLowerCase().includes(q.trim().toLowerCase()))
    .sort((a, b) => Number(b.on) - Number(a.on) || a.name.localeCompare(b.name));
  return (
    <div role="dialog" aria-label="Add people to the call" className="flex max-h-[70vh] w-80 max-w-[calc(100vw-1.5rem)] flex-col overflow-hidden rounded-2xl bg-[#16294d] text-white shadow-2xl ring-1 ring-white/15">
      <div className="flex items-center gap-2 border-b border-white/10 p-3">
        <p className="flex-1 text-sm font-semibold">Add to call <span className="font-normal text-white/60">· {slots} more can join</span></p>
        <button type="button" onClick={onClose} aria-label="Close" className="flex size-8 items-center justify-center rounded-full hover:bg-white/10"><X className="size-4" /></button>
      </div>
      <div className="p-3 pb-2"><input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search people…" className="h-9 w-full rounded-xl border border-white/15 bg-white/10 px-3 text-sm text-white placeholder:text-white/40" /></div>
      <div className="min-h-0 flex-1 overflow-y-auto pb-2">
        {rows.map((p) => (
          <button key={p.id} type="button" onClick={() => onPick(p)} className="flex w-full items-center gap-3 px-3 py-2 text-start hover:bg-white/10">
            <UserAvatar name={p.name} url={p.photo} className="size-9 bg-gold text-xs text-navy">{p.on && <span className="absolute -end-0.5 -bottom-0.5 size-3 rounded-full border-2 border-[#16294d] bg-green-500" />}</UserAvatar>
            <span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold">{p.name}</span><span className="text-xs text-white/60 capitalize">{p.on ? 'Online' : p.role}</span></span>
            <Phone className="size-4 text-white/60" />
          </button>
        ))}
        {!rows.length && <p className="px-3 py-6 text-center text-sm text-white/60">Nobody else to add.</p>}
      </div>
    </div>
  );
}

/** Ringing, answering and the live call (voice or video, one-to-one or a group of up to 4). Full screen by default; during a
 *  call it can shrink to a floating bar so you can keep using the app. Mounted once at the top of the app, so it stays across pages. */
export function CallOverlay() {
  const c = useCall();
  const { profile } = useAuth();
  const { state, peers, muted, quality, mics, speakers, cams, micId, speakerId, localVideo, mine, facingUser } = c;
  const { data: profiles = [] } = useProfiles();
  const photos = useMemo(() => new Map(profiles.map((p) => [p.id, p.avatar_url])), [profiles]);
  const photoOf = (id?: string) => (id ? photos.get(id) : null);
  const [now, setNow] = useState(Date.now());
  const [mini, setMini] = useState(false);
  const [devices, setDevices] = useState(false);
  const [adding, setAdding] = useState(false);
  const [full, setFull] = useState(false);
  const stage = useRef<HTMLDivElement>(null);
  useEffect(() => { if (state.phase !== 'live') return; const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, [state.phase]);
  useEffect(() => { if (state.phase === 'idle' || state.phase === 'incoming') { setMini(false); setDevices(false); setAdding(false); } }, [state.phase]);
  useEffect(() => { const f = () => setFull(!!document.fullscreenElement); document.addEventListener('fullscreenchange', f); return () => document.removeEventListener('fullscreenchange', f); }, []);
  useEffect(() => { if ((state.phase === 'idle' || mini) && document.fullscreenElement) void document.exitFullscreen().catch(() => undefined); }, [state.phase, mini]);
  // Esc closes a panel, else shrinks the call to the floating bar (never while it's ringing for you; in full screen Esc leaves full screen first).
  useEffect(() => {
    if (state.phase === 'idle' || state.phase === 'incoming' || mini) return;
    const k = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || document.fullscreenElement) return;
      if (adding) setAdding(false); else if (devices) setDevices(false); else setMini(true);
    };
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k);
  }, [state.phase, mini, adding, devices]);
  if (state.phase === 'idle') return null;

  const video = state.kind === 'video';

  // ── Ringing for you ──
  if (state.phase === 'incoming') {
    const title = state.group || state.fromName;
    const label = video ? 'Incoming video call' : 'Incoming voice call';
    return (
      <div role="dialog" aria-modal="true" aria-label={label} className="fixed inset-0 z-[200] flex items-center justify-center bg-navy/90 p-6 backdrop-blur-sm">
        <div className="flex w-full max-w-sm flex-col items-center gap-3 rounded-3xl bg-[#16294d] p-8 text-center text-white shadow-2xl ring-1 ring-white/10">
          {state.group ? <div className="flex size-24 animate-pulse items-center justify-center rounded-full bg-gold text-navy"><Users className="size-10" /></div>
            : <UserAvatar name={state.fromName} url={photoOf(state.from)} className="size-24 animate-pulse bg-gold text-3xl text-navy" />}
          <p className="text-xl font-semibold">{title}</p>
          {state.others.length > 0 && <p className="text-sm text-white/80">{state.group ? `${state.fromName} is calling` : 'Calling'} with {nameList(state.others)}</p>}
          <p className="flex items-center gap-1.5 text-sm text-white/70" aria-live="polite">{video ? <Video className="size-4" /> : <Phone className="size-4" />}{label}</p>
          <div className="mt-5 flex items-start gap-6">
            {[
              { k: 'decline', text: 'Decline', cls: 'bg-red-600', icon: <PhoneOff className="size-7" />, on: c.decline },
              { k: 'voice', text: video ? 'Voice only' : 'Answer', cls: 'bg-green-600', icon: <Phone className="size-7" />, on: () => void c.accept(false) },
              ...(video ? [{ k: 'video', text: 'Video', cls: 'bg-green-600', icon: <Video className="size-7" />, on: () => void c.accept(true) }] : []),
            ].map((b) => (
              <span key={b.k} className="flex flex-col items-center gap-1.5">
                <button type="button" onClick={b.on} aria-label={b.k === 'decline' ? 'Decline call' : b.k === 'video' ? 'Answer with video' : video ? 'Answer with voice only' : 'Answer call'} className={cn('flex size-16 items-center justify-center rounded-full text-white', b.cls)}>{b.icon}</button>
                <span className="text-xs text-white/70">{b.text}</span>
              </span>
            ))}
          </div>
        </div>
      </div>
    );
  }

  const timer = mmss(Math.max(0, Math.round((now - (state.since || now)) / 1000)));
  const label = state.phase === 'live' ? timer : state.phase === 'connecting' ? 'Connecting…' : 'Calling…';
  const group = peers.length > 1;
  const title = group ? state.title || 'Group call' : peers[0]?.name || state.title;
  const people = peers.length + 1;
  const canAdd = people < MAX_PEOPLE;
  const statusOf = (p: PeerView) => (p.status === 'ringing' ? 'Ringing…' : p.status === 'connecting' ? 'Connecting…' : undefined);
  const withVideo = peers.filter(showsVideo);
  const spotlight = peers.find((p) => showsVideo(p) && p.theirs.screen);
  const stageMode = group || withVideo.length > 0 || !!localVideo;
  const toggleFull = () => { if (document.fullscreenElement) void document.exitFullscreen(); else void stage.current?.requestFullscreen().catch(() => undefined); };
  const addPanel = adding && canAdd && (
    <AddPeople inCall={new Set(peers.map((p) => p.id))} slots={MAX_PEOPLE - people} onClose={() => setAdding(false)}
      onPick={(p) => { void c.invite([p]); if (people + 1 >= MAX_PEOPLE) setAdding(false); }} />
  );

  if (mini) {
    const thumb = spotlight || withVideo[0];
    return (
      <div className="fixed end-3 bottom-[calc(5.5rem+env(safe-area-inset-bottom))] z-[200] flex max-w-[calc(100vw-1.5rem)] flex-col items-end gap-2 lg:end-6 lg:bottom-6">
        {thumb && (
          <button type="button" onClick={() => setMini(false)} aria-label="Open call screen" className="overflow-hidden rounded-2xl shadow-2xl ring-1 ring-white/15">
            <VideoView stream={thumb.video!} fit={thumb.theirs.screen ? 'contain' : 'cover'} className="aspect-video w-48 sm:w-60" />
          </button>
        )}
        <div role="region" aria-label={`Call with ${group ? nameList(peers.map((p) => p.name)) : title}`} className="flex items-center gap-2.5 rounded-full bg-[#16294d] py-1.5 ps-1.5 pe-2 text-white shadow-2xl ring-1 ring-white/15">
          <button type="button" onClick={() => setMini(false)} aria-label="Open call screen" className="flex min-w-0 items-center gap-2.5 rounded-full text-start">
            {group ? (
              <span className="relative grid size-9 shrink-0 place-items-center rounded-full bg-gold text-navy"><Users className="size-4" />{state.phase === 'live' && <span className="absolute -end-0.5 -bottom-0.5 size-3 rounded-full border-2 border-[#16294d] bg-green-500" />}</span>
            ) : (
              <UserAvatar name={title} url={photoOf(peers[0]?.id)} className="size-9 bg-gold text-[13px] text-navy">
                {state.phase === 'live' && <span className="absolute -end-0.5 -bottom-0.5 size-3 rounded-full border-2 border-[#16294d] bg-green-500" />}
              </UserAvatar>
            )}
            <span className="min-w-0">
              <span className="block max-w-36 truncate text-[13px] leading-tight font-semibold">{title}{group ? ` (${people})` : ''}</span>
              <span className="tabular flex items-center gap-1.5 text-[11.5px] text-white/70" aria-live="polite">{mine.screen ? 'Sharing screen · ' : ''}{label}{state.phase === 'live' && <QualityBadge q={quality} compact />}</span>
            </span>
          </button>
          <RoundBtn size="sm" on={muted} label={muted ? 'Unmute microphone' : 'Mute microphone'} onClick={c.toggleMute}>{muted ? <MicOff /> : <Mic />}</RoundBtn>
          <span className="hidden sm:contents"><RoundBtn size="sm" label="Open call screen" onClick={() => setMini(false)}><Maximize2 /></RoundBtn></span>
          <RoundBtn size="sm" danger label="End call" onClick={c.hangup}><PhoneOff /></RoundBtn>
        </div>
      </div>
    );
  }

  // ── In a call ──
  const sel = 'h-10 w-full rounded-xl border border-white/15 bg-white/10 px-3 text-sm text-white [&>option]:text-ink';
  const devicePanel = devices && (
    <div className="grid w-full gap-2.5 rounded-2xl bg-[#16294d]/95 p-3 text-start ring-1 ring-white/10">
      {mics.length > 1 && (
        <label className="grid gap-1 text-xs font-semibold text-white/70">Microphone
          <select className={sel} value={micId} onChange={(e) => void c.setMic(e.target.value)}>{mics.map((d, i) => <option key={d.deviceId} value={d.deviceId}>{d.label || `Microphone ${i + 1}`}</option>)}</select>
        </label>
      )}
      {speakers.length > 1 && (
        <label className="grid gap-1 text-xs font-semibold text-white/70">Speaker
          <select className={sel} value={speakerId || 'default'} onChange={(e) => void c.setSpeaker(e.target.value)}>{speakers.map((d, i) => <option key={d.deviceId} value={d.deviceId}>{d.label || `Speaker ${i + 1}`}</option>)}</select>
        </label>
      )}
    </div>
  );
  const topBtn = 'flex size-9 items-center justify-center rounded-full text-white/80 hover:bg-white/10 hover:text-white';
  const top = (
    <>
      <button type="button" onClick={() => setMini(true)} aria-label="Minimise call" title="Minimise (Esc) — keep using the app" className={topBtn}><ChevronDown className="size-5" /></button>
      <span className="flex-1" />
      {canAdd && <button type="button" onClick={() => { setAdding(!adding); setDevices(false); }} aria-label="Add people" aria-expanded={adding} title={`Add people (up to ${MAX_PEOPLE} in a call)`} className={cn(topBtn, adding && 'bg-white/10 text-white')}><UserPlus className="size-5" /></button>}
      {stageMode && fsOk && <button type="button" onClick={toggleFull} aria-label={full ? 'Exit full screen' : 'Full screen'} title={full ? 'Exit full screen' : 'Full screen'} className={topBtn}>{full ? <Minimize className="size-5" /> : <Maximize className="size-5" />}</button>}
      {(mics.length > 1 || speakers.length > 1) && <button type="button" onClick={() => { setDevices(!devices); setAdding(false); }} aria-label="Microphone and speaker" aria-expanded={devices} title="Microphone and speaker" className={cn(topBtn, devices && 'bg-white/10 text-white')}><Settings2 className="size-5" /></button>}
    </>
  );
  const controls = (
    <div className="flex items-center justify-center gap-3 sm:gap-4">
      <RoundBtn on={muted} label={muted ? 'Unmute microphone' : 'Mute microphone'} onClick={c.toggleMute}>{muted ? <MicOff /> : <Mic />}</RoundBtn>
      <RoundBtn on={mine.video} label={mine.video ? 'Turn camera off' : 'Turn camera on'} onClick={() => void c.toggleCamera()}>{mine.video ? <Video /> : <VideoOff />}</RoundBtn>
      {mine.video && !mine.screen && cams.length > 1 && <RoundBtn label="Switch camera" onClick={() => void c.flipCamera()}><SwitchCamera /></RoundBtn>}
      {canShareScreen && <RoundBtn on={mine.screen} label={mine.screen ? 'Stop sharing screen' : 'Share your screen'} onClick={() => void c.toggleScreen()}>{mine.screen ? <MonitorX /> : <MonitorUp />}</RoundBtn>}
      <span className="contents [&>button]:size-16 [&_svg]:!size-7"><RoundBtn danger label="End call" onClick={c.hangup}><PhoneOff /></RoundBtn></span>
    </div>
  );

  if (stageMode) {
    const me = <Tile name="You" avatar={profile?.full_name || profile?.username || 'You'} photo={profile?.avatar_url} stream={localVideo} mirror={!mine.screen && facingUser} screen={mine.screen} muted={muted} small={!!spotlight} className={spotlight ? 'aspect-video w-40 shrink-0 sm:w-48' : undefined} />;
    const tileOf = (p: PeerView, small?: boolean) => <Tile key={p.id} name={p.name} photo={photoOf(p.id)} stream={showsVideo(p) ? p.video : null} screen={p.theirs.screen} muted={p.theirs.muted} status={statusOf(p)} small={small} className={small ? 'aspect-video w-40 shrink-0 sm:w-48' : undefined} />;
    const n = group ? people : 1; // in a group you get a tile too; one-to-one shows you in the corner
    return (
      <div ref={stage} role="dialog" aria-modal="true" aria-label={group ? 'Group call' : video ? 'Video call' : 'Call'} className="fixed inset-0 z-[200] flex flex-col bg-[#0b1426] text-white">
        <div className="relative flex shrink-0 items-center gap-2 p-3">
          {top}
          <div className="pointer-events-none absolute inset-x-0 top-3 flex justify-center">
            <div className="flex max-w-[55vw] flex-col items-center text-center">
              <span className="max-w-full truncate text-sm font-semibold">{title}{group ? ` · ${people} people` : ''}</span>
              <span className="tabular flex items-center gap-2 text-xs text-white/70" aria-live="polite">{label}{state.phase === 'live' && <QualityBadge q={quality} compact />}</span>
            </div>
          </div>
        </div>
        <div className="relative min-h-0 flex-1 px-3">
          {spotlight ? (
            <div className="flex size-full flex-col gap-3 lg:flex-row">
              <Tile name={spotlight.name} stream={spotlight.video} screen muted={spotlight.theirs.muted} className="min-h-0 flex-1" />
              <div className="flex shrink-0 gap-3 overflow-x-auto lg:flex-col lg:overflow-y-auto">
                {peers.filter((p) => p !== spotlight).map((p) => tileOf(p, true))}
                {me}
              </div>
            </div>
          ) : (
            <div className={cn('grid size-full gap-3', n === 1 ? 'grid-cols-1' : n === 2 ? 'grid-cols-1 grid-rows-2 sm:grid-cols-2 sm:grid-rows-1' : 'grid-cols-2 grid-rows-2')}>
              {peers.map((p) => tileOf(p))}
              {group && me}
            </div>
          )}
          {!group && !spotlight && localVideo && (
            <div className="absolute end-6 bottom-3 w-28 overflow-hidden rounded-2xl shadow-2xl ring-2 ring-white/20 sm:w-48">
              <VideoView stream={localVideo} mirror={!mine.screen && facingUser} fit={mine.screen ? 'contain' : 'cover'} className="aspect-[3/4] w-full sm:aspect-video" />
              {mine.screen && <span className="absolute inset-x-0 bottom-0 bg-black/60 py-0.5 text-center text-[10.5px] font-semibold">Your screen</span>}
            </div>
          )}
          {mine.screen && (
            <div className="absolute start-6 bottom-3 flex items-center gap-2 rounded-full bg-gold px-3 py-1.5 text-xs font-semibold text-navy shadow-lg">
              <MonitorUp className="size-4" />You’re sharing your screen
              <button type="button" onClick={() => void c.toggleScreen()} className="rounded-full bg-navy px-2 py-0.5 text-white">Stop</button>
            </div>
          )}
          {(devices || addPanel) && <div className="absolute end-3 top-0 z-10 w-80 max-w-[calc(100%-1.5rem)]">{addPanel || devicePanel}</div>}
        </div>
        <div className="safe-bottom shrink-0 px-4 py-4">{controls}</div>
      </div>
    );
  }

  return (
    <div role="dialog" aria-modal="true" aria-label={video ? 'Video call' : 'Voice call'} className="fixed inset-0 z-[200] flex items-center justify-center bg-navy/90 p-6 backdrop-blur-sm">
      <div className="relative flex w-full max-w-sm flex-col items-center gap-3 rounded-3xl bg-[#16294d] px-6 py-8 text-center text-white shadow-2xl ring-1 ring-white/10">
        <div className="absolute inset-x-3 top-3 flex items-center gap-2">{top}</div>
        {addPanel && <div className="absolute inset-x-3 top-14 z-10 flex justify-center">{addPanel}</div>}
        <UserAvatar name={title} url={photoOf(peers[0]?.id)} className={cn('mt-2 size-24 bg-gold text-3xl text-navy', state.phase === 'calling' && 'animate-pulse')} />
        <p className="text-xl font-semibold">{title}</p>
        <p className="tabular flex items-center gap-1.5 text-sm text-white/70" aria-live="polite">{peers[0]?.theirs.muted && state.phase === 'live' && <MicOff className="size-4 text-red-400" aria-label={`${title} is muted`} />}{label}</p>
        {state.phase === 'live' && <QualityBadge q={quality} />}
        {devicePanel}
        <div className="mt-5">{controls}</div>
      </div>
    </div>
  );
}
