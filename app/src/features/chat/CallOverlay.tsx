import { useEffect, useRef, useState } from 'react';
import {
  ChevronDown, Maximize, Maximize2, Mic, MicOff, Minimize, MonitorUp, MonitorX, Phone, PhoneOff, Settings2, Signal, SignalLow, SignalMedium,
  SwitchCamera, Video, VideoOff,
} from 'lucide-react';
import { canShareScreen, useCall, type Quality } from '@/data/calls';
import { cn } from '@/lib/utils';

const mmss = (s: number) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
const initialsOf = (s: string) => s.split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();
const Q: Record<Quality, { label: string; cls: string; Icon: typeof Signal }> = {
  good: { label: 'Good connection', cls: 'text-green-400', Icon: Signal },
  fair: { label: 'Fair connection', cls: 'text-amber-400', Icon: SignalMedium },
  poor: { label: 'Poor connection', cls: 'text-red-400', Icon: SignalLow },
};
const fsOk = typeof document !== 'undefined' && !!document.fullscreenEnabled;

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

/** Ringing, answering and the live call (voice or video). Full screen by default; during a call it can shrink to a floating
 *  bar so you can keep using the app. Mounted once at the top of the app, so it stays across pages. */
export function CallOverlay() {
  const c = useCall();
  const { state, muted, quality, mics, speakers, cams, micId, speakerId, localVideo, remoteVideo, mine, theirs, facingUser } = c;
  const [now, setNow] = useState(Date.now());
  const [mini, setMini] = useState(false);
  const [devices, setDevices] = useState(false);
  const [full, setFull] = useState(false);
  const stage = useRef<HTMLDivElement>(null);
  useEffect(() => { if (state.phase !== 'live') return; const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, [state.phase]);
  useEffect(() => { if (state.phase === 'idle' || state.phase === 'incoming') { setMini(false); setDevices(false); } }, [state.phase]);
  useEffect(() => { const f = () => setFull(!!document.fullscreenElement); document.addEventListener('fullscreenchange', f); return () => document.removeEventListener('fullscreenchange', f); }, []);
  useEffect(() => { if ((state.phase === 'idle' || mini) && document.fullscreenElement) void document.exitFullscreen().catch(() => undefined); }, [state.phase, mini]);
  // Esc shrinks the call to the floating bar (never while it's ringing for you; in full-screen view Esc leaves full screen first).
  useEffect(() => {
    if (state.phase === 'idle' || state.phase === 'incoming' || mini) return;
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape' && !document.fullscreenElement) setMini(true); };
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k);
  }, [state.phase, mini]);
  if (state.phase === 'idle') return null;

  const video = state.kind === 'video';
  const label = { calling: 'Calling…', incoming: video ? 'Incoming video call' : 'Incoming voice call', connecting: 'Connecting…', live: mmss(Math.max(0, Math.round((now - (state.since || now)) / 1000))) }[state.phase];
  const initials = initialsOf(state.peerName);
  const seeThem = !!remoteVideo && (theirs.video || theirs.screen) && state.phase === 'live';
  const stageMode = seeThem || !!localVideo; // someone is sending a picture → video layout
  const toggleFull = () => { if (document.fullscreenElement) void document.exitFullscreen(); else void stage.current?.requestFullscreen().catch(() => undefined); };

  if (mini) {
    return (
      <div className="fixed end-3 bottom-[calc(5.5rem+env(safe-area-inset-bottom))] z-[200] flex max-w-[calc(100vw-1.5rem)] flex-col items-end gap-2 lg:end-6 lg:bottom-6">
        {seeThem && (
          <button type="button" onClick={() => setMini(false)} aria-label="Open call screen" className="overflow-hidden rounded-2xl shadow-2xl ring-1 ring-white/15">
            <VideoView stream={remoteVideo!} fit={theirs.screen ? 'contain' : 'cover'} className="aspect-video w-48 sm:w-60" />
          </button>
        )}
        <div role="region" aria-label={`Call with ${state.peerName}`} className="flex items-center gap-2.5 rounded-full bg-[#16294d] py-1.5 ps-1.5 pe-2 text-white shadow-2xl ring-1 ring-white/15">
          <button type="button" onClick={() => setMini(false)} aria-label="Open call screen" className="flex min-w-0 items-center gap-2.5 rounded-full text-start">
            <span className="relative grid size-9 shrink-0 place-items-center rounded-full bg-gold text-[13px] font-bold text-navy">
              {initials}
              {state.phase === 'live' && <span className="absolute -end-0.5 -bottom-0.5 size-3 rounded-full border-2 border-[#16294d] bg-green-500" />}
            </span>
            <span className="min-w-0">
              <span className="block max-w-36 truncate text-[13px] leading-tight font-semibold">{state.peerName}</span>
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

  // ── Ringing for you ──
  if (state.phase === 'incoming') {
    return (
      <div role="dialog" aria-modal="true" aria-label={label} className="fixed inset-0 z-[200] flex items-center justify-center bg-navy/90 p-6 backdrop-blur-sm">
        <div className="flex w-full max-w-sm flex-col items-center gap-3 rounded-3xl bg-[#16294d] p-8 text-center text-white shadow-2xl ring-1 ring-white/10">
          <div className="flex size-24 animate-pulse items-center justify-center rounded-full bg-gold text-3xl font-bold text-navy">{initials}</div>
          <p className="text-xl font-bold">{state.peerName}</p>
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
      {stageMode && fsOk && <button type="button" onClick={toggleFull} aria-label={full ? 'Exit full screen' : 'Full screen'} title={full ? 'Exit full screen' : 'Full screen'} className={topBtn}>{full ? <Minimize className="size-5" /> : <Maximize className="size-5" />}</button>}
      {(mics.length > 1 || speakers.length > 1) && <button type="button" onClick={() => setDevices(!devices)} aria-label="Microphone and speaker" aria-expanded={devices} title="Microphone and speaker" className={cn(topBtn, devices && 'bg-white/10 text-white')}><Settings2 className="size-5" /></button>}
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
    return (
      <div ref={stage} role="dialog" aria-modal="true" aria-label={video ? 'Video call' : 'Call'} className="fixed inset-0 z-[200] flex flex-col bg-[#0b1426] text-white">
        <div className="relative min-h-0 flex-1">
          {seeThem ? <VideoView stream={remoteVideo!} fit={theirs.screen ? 'contain' : 'cover'} className="absolute inset-0 size-full" /> : (
            <div className="absolute inset-0 grid place-items-center">
              <div className="flex flex-col items-center gap-3 text-center">
                <div className={cn('flex size-28 items-center justify-center rounded-full bg-gold text-4xl font-bold text-navy', state.phase === 'calling' && 'animate-pulse')}>{initials}</div>
                <p className="text-xl font-bold">{state.peerName}</p>
                <p className="text-sm text-white/60">{state.phase === 'live' ? 'Camera off' : label}</p>
              </div>
            </div>
          )}
          {/* top bar */}
          <div className="absolute inset-x-0 top-0 flex items-center gap-2 bg-gradient-to-b from-black/60 to-transparent p-3 pb-8">
            {top}
          </div>
          <div className="pointer-events-none absolute inset-x-0 top-3 flex justify-center">
            <div className="flex flex-col items-center rounded-2xl bg-black/30 px-3 py-1 text-center backdrop-blur-sm">
              <span className="max-w-[50vw] truncate text-sm font-semibold">{state.peerName}{theirs.screen && seeThem ? ' · sharing screen' : ''}</span>
              <span className="tabular flex items-center gap-2 text-xs text-white/70" aria-live="polite">{label}{state.phase === 'live' && <QualityBadge q={quality} compact />}</span>
            </div>
          </div>
          {devices && <div className="absolute end-3 top-14 w-72 max-w-[calc(100%-1.5rem)]">{devicePanel}</div>}
          {/* your own picture */}
          {localVideo && (
            <div className="absolute end-3 bottom-3 w-28 overflow-hidden rounded-2xl shadow-2xl ring-2 ring-white/20 sm:w-48">
              <VideoView stream={localVideo} mirror={!mine.screen && facingUser} fit={mine.screen ? 'contain' : 'cover'} className="aspect-[3/4] w-full sm:aspect-video" />
              {mine.screen && <span className="absolute inset-x-0 bottom-0 bg-black/60 py-0.5 text-center text-[10.5px] font-semibold">Your screen</span>}
            </div>
          )}
          {mine.screen && (
            <div className="absolute start-3 bottom-3 flex items-center gap-2 rounded-full bg-gold px-3 py-1.5 text-xs font-bold text-navy shadow-lg">
              <MonitorUp className="size-4" />You’re sharing your screen
              <button type="button" onClick={() => void c.toggleScreen()} className="rounded-full bg-navy px-2 py-0.5 text-white">Stop</button>
            </div>
          )}
        </div>
        <div className="safe-bottom shrink-0 bg-[#0b1426] px-4 py-4">{controls}</div>
      </div>
    );
  }

  return (
    <div role="dialog" aria-modal="true" aria-label={video ? 'Video call' : 'Voice call'} className="fixed inset-0 z-[200] flex items-center justify-center bg-navy/90 p-6 backdrop-blur-sm">
      <div className="relative flex w-full max-w-sm flex-col items-center gap-3 rounded-3xl bg-[#16294d] px-6 py-8 text-center text-white shadow-2xl ring-1 ring-white/10">
        <div className="absolute inset-x-3 top-3 flex items-center gap-2">{top}</div>
        <div className={cn('mt-2 flex size-24 items-center justify-center rounded-full bg-gold text-3xl font-bold text-navy', state.phase === 'calling' && 'animate-pulse')}>{initials}</div>
        <p className="text-xl font-bold">{state.peerName}</p>
        <p className="tabular text-sm text-white/70" aria-live="polite">{label}</p>
        {state.phase === 'live' && <QualityBadge q={quality} />}
        {devicePanel}
        <div className="mt-5">{controls}</div>
      </div>
    </div>
  );
}
