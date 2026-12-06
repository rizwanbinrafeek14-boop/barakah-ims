import { useEffect, useState } from 'react';
import { Mic, MicOff, Phone, PhoneOff } from 'lucide-react';
import { useCall } from '@/data/calls';

const mmss = (s: number) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;

/** Full-screen call card: ringing, answering and the live call. Shown above everything, on any page. */
export function CallOverlay() {
  const { state, muted, accept, decline, hangup, toggleMute } = useCall();
  const [now, setNow] = useState(Date.now());
  useEffect(() => { if (state.phase !== 'live') return; const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, [state.phase]);
  if (state.phase === 'idle') return null;
  const label = { calling: 'Calling…', incoming: 'Incoming voice call', connecting: 'Connecting…', live: mmss(Math.max(0, Math.round((now - (state.since || now)) / 1000))) }[state.phase];
  const initials = state.peerName.split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();
  return (
    <div role="dialog" aria-modal="true" aria-label="Voice call" className="fixed inset-0 z-[200] flex items-center justify-center bg-navy/90 p-6 backdrop-blur-sm">
      <div className="flex w-full max-w-sm flex-col items-center gap-3 rounded-3xl bg-[#16294d] p-8 text-center text-white shadow-2xl ring-1 ring-white/10">
        <div className={`flex size-24 items-center justify-center rounded-full bg-gold text-3xl font-bold text-navy ${state.phase === 'incoming' || state.phase === 'calling' ? 'animate-pulse' : ''}`}>{initials}</div>
        <p className="text-xl font-bold">{state.peerName}</p>
        <p className="tabular text-sm text-white/70" aria-live="polite">{label}</p>
        <div className="mt-5 flex items-center gap-5">
          {state.phase === 'incoming' ? (
            <>
              <button type="button" onClick={decline} aria-label="Decline call" className="flex size-16 items-center justify-center rounded-full bg-red-600 text-white"><PhoneOff className="size-7" /></button>
              <button type="button" onClick={() => void accept()} aria-label="Answer call" className="flex size-16 items-center justify-center rounded-full bg-green-600 text-white"><Phone className="size-7" /></button>
            </>
          ) : (
            <>
              <button type="button" onClick={toggleMute} aria-label={muted ? 'Unmute microphone' : 'Mute microphone'} aria-pressed={muted} className={`flex size-14 items-center justify-center rounded-full ${muted ? 'bg-white text-navy' : 'bg-white/15 text-white'}`}>{muted ? <MicOff className="size-6" /> : <Mic className="size-6" />}</button>
              <button type="button" onClick={hangup} aria-label="End call" className="flex size-16 items-center justify-center rounded-full bg-red-600 text-white"><PhoneOff className="size-7" /></button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
