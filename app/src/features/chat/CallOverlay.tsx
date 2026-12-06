import { useEffect, useState } from 'react';
import { ChevronDown, Maximize2, Mic, MicOff, Phone, PhoneOff, Settings2, Signal, SignalLow, SignalMedium } from 'lucide-react';
import { useCall, type Quality } from '@/data/calls';
import { cn } from '@/lib/utils';

const mmss = (s: number) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
const initialsOf = (s: string) => s.split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();
const Q: Record<Quality, { label: string; cls: string; Icon: typeof Signal }> = {
  good: { label: 'Good connection', cls: 'text-green-400', Icon: Signal },
  fair: { label: 'Fair connection', cls: 'text-amber-400', Icon: SignalMedium },
  poor: { label: 'Poor connection', cls: 'text-red-400', Icon: SignalLow },
};

function QualityBadge({ q, compact }: { q: Quality | null; compact?: boolean }) {
  if (!q) return null;
  const { label, cls, Icon } = Q[q];
  return <span className={cn('inline-flex items-center gap-1 text-xs font-semibold', cls)} title={label}><Icon className="size-4" aria-hidden />{compact ? <span className="sr-only">{label}</span> : label}</span>;
}

/** Ringing, answering and the live call. Full screen by default; during a call it can shrink to a floating bar
 *  so you can keep using the app. Mounted once at the top of the app, so it stays across pages. */
export function CallOverlay() {
  const { state, muted, quality, mics, speakers, micId, speakerId, accept, decline, hangup, toggleMute, setMic, setSpeaker } = useCall();
  const [now, setNow] = useState(Date.now());
  const [mini, setMini] = useState(false);
  const [devices, setDevices] = useState(false);
  useEffect(() => { if (state.phase !== 'live') return; const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, [state.phase]);
  useEffect(() => { if (state.phase === 'idle' || state.phase === 'incoming') { setMini(false); setDevices(false); } }, [state.phase]);
  // Esc shrinks the call to the floating bar (never while it's ringing for you).
  useEffect(() => {
    if (state.phase === 'idle' || state.phase === 'incoming' || mini) return;
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') setMini(true); };
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k);
  }, [state.phase, mini]);
  if (state.phase === 'idle') return null;

  const label = { calling: 'Calling…', incoming: 'Incoming voice call', connecting: 'Connecting…', live: mmss(Math.max(0, Math.round((now - (state.since || now)) / 1000))) }[state.phase];
  const initials = initialsOf(state.peerName);
  const muteBtn = (size: 'sm' | 'lg') => (
    <button type="button" onClick={toggleMute} aria-label={muted ? 'Unmute microphone' : 'Mute microphone'} aria-pressed={muted}
      className={cn('flex items-center justify-center rounded-full transition', size === 'lg' ? 'size-14' : 'size-9', muted ? 'bg-white text-navy' : 'bg-white/15 text-white hover:bg-white/25')}>
      {muted ? <MicOff className={size === 'lg' ? 'size-6' : 'size-4'} /> : <Mic className={size === 'lg' ? 'size-6' : 'size-4'} />}
    </button>
  );
  const endBtn = (size: 'sm' | 'lg') => (
    <button type="button" onClick={hangup} aria-label="End call" className={cn('flex items-center justify-center rounded-full bg-red-600 text-white transition hover:bg-red-700', size === 'lg' ? 'size-16' : 'size-9')}>
      <PhoneOff className={size === 'lg' ? 'size-7' : 'size-4'} />
    </button>
  );

  if (mini) {
    return (
      <div role="region" aria-label={`Call with ${state.peerName}`}
        className="fixed end-3 bottom-[calc(5.5rem+env(safe-area-inset-bottom))] z-[200] flex max-w-[calc(100vw-1.5rem)] items-center gap-2.5 rounded-full bg-[#16294d] py-1.5 ps-1.5 pe-2 text-white shadow-2xl ring-1 ring-white/15 lg:end-6 lg:bottom-6">
        <button type="button" onClick={() => setMini(false)} aria-label="Open call screen" className="flex min-w-0 items-center gap-2.5 rounded-full text-start">
          <span className="relative grid size-9 shrink-0 place-items-center rounded-full bg-gold text-[13px] font-bold text-navy">
            {initials}
            {state.phase === 'live' && <span className="absolute -end-0.5 -bottom-0.5 size-3 rounded-full border-2 border-[#16294d] bg-green-500" />}
          </span>
          <span className="min-w-0">
            <span className="block max-w-36 truncate text-[13px] leading-tight font-semibold">{state.peerName}</span>
            <span className="tabular flex items-center gap-1.5 text-[11.5px] text-white/70" aria-live="polite">{label}{state.phase === 'live' && <QualityBadge q={quality} compact />}</span>
          </span>
        </button>
        {muteBtn('sm')}
        <button type="button" onClick={() => setMini(false)} aria-label="Open call screen" className="hidden size-9 items-center justify-center rounded-full bg-white/15 hover:bg-white/25 sm:flex"><Maximize2 className="size-4" /></button>
        {endBtn('sm')}
      </div>
    );
  }

  const inCall = state.phase !== 'incoming';
  const sel = 'h-10 w-full rounded-xl border border-white/15 bg-white/10 px-3 text-sm text-white [&>option]:text-ink';
  return (
    <div role="dialog" aria-modal="true" aria-label="Voice call" className="fixed inset-0 z-[200] flex items-center justify-center bg-navy/90 p-6 backdrop-blur-sm">
      <div className="relative flex w-full max-w-sm flex-col items-center gap-3 rounded-3xl bg-[#16294d] p-8 text-center text-white shadow-2xl ring-1 ring-white/10">
        {inCall && (
          <div className="absolute inset-x-3 top-3 flex justify-between">
            <button type="button" onClick={() => setMini(true)} aria-label="Minimise call" title="Minimise (Esc) — keep using the app" className="flex size-9 items-center justify-center rounded-full text-white/70 hover:bg-white/10 hover:text-white"><ChevronDown className="size-5" /></button>
            {(mics.length > 1 || speakers.length > 1) && (
              <button type="button" onClick={() => setDevices(!devices)} aria-label="Microphone and speaker" aria-expanded={devices} title="Microphone and speaker" className={cn('flex size-9 items-center justify-center rounded-full hover:bg-white/10 hover:text-white', devices ? 'bg-white/10 text-white' : 'text-white/70')}><Settings2 className="size-5" /></button>
            )}
          </div>
        )}
        <div className={cn('mt-2 flex size-24 items-center justify-center rounded-full bg-gold text-3xl font-bold text-navy', (state.phase === 'incoming' || state.phase === 'calling') && 'animate-pulse')}>{initials}</div>
        <p className="text-xl font-bold">{state.peerName}</p>
        <p className="tabular text-sm text-white/70" aria-live="polite">{label}</p>
        {state.phase === 'live' && <QualityBadge q={quality} />}
        {devices && inCall && (
          <div className="mt-1 grid w-full gap-2.5 rounded-2xl bg-white/5 p-3 text-start">
            {mics.length > 1 && (
              <label className="grid gap-1 text-xs font-semibold text-white/70">Microphone
                <select className={sel} value={micId} onChange={(e) => void setMic(e.target.value)}>{mics.map((d, i) => <option key={d.deviceId} value={d.deviceId}>{d.label || `Microphone ${i + 1}`}</option>)}</select>
              </label>
            )}
            {speakers.length > 1 && (
              <label className="grid gap-1 text-xs font-semibold text-white/70">Speaker
                <select className={sel} value={speakerId || 'default'} onChange={(e) => void setSpeaker(e.target.value)}>{speakers.map((d, i) => <option key={d.deviceId} value={d.deviceId}>{d.label || `Speaker ${i + 1}`}</option>)}</select>
              </label>
            )}
          </div>
        )}
        <div className="mt-5 flex items-center gap-5">
          {state.phase === 'incoming' ? (
            <>
              <button type="button" onClick={decline} aria-label="Decline call" className="flex size-16 items-center justify-center rounded-full bg-red-600 text-white"><PhoneOff className="size-7" /></button>
              <button type="button" onClick={() => void accept()} aria-label="Answer call" className="flex size-16 items-center justify-center rounded-full bg-green-600 text-white"><Phone className="size-7" /></button>
            </>
          ) : <>{muteBtn('lg')}{endBtn('lg')}</>}
        </div>
      </div>
    </div>
  );
}
