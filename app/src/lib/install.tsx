import { useEffect, useState } from 'react';
import { BellRing, Download, Share, X } from 'lucide-react';
import { Button } from '@/components/ui';
import { toast } from 'sonner';
import { useCanSee } from './access';
import { enablePush, pushState, type PushState } from './push';
import { errMsg, safeLocal } from './utils';

type BIP = Event & { prompt(): Promise<void>; userChoice: Promise<{ outcome: string }> };

/** "Install the app" banner — Android/desktop use the native prompt, iPhone gets Share → Add to Home Screen. */
export function InstallBanner() {
  const [evt, setEvt] = useState<BIP | null>(null);
  const [hidden, setHidden] = useState(() => safeLocal('bims_install_dismissed') === '1');
  const standalone = typeof window !== 'undefined' && (matchMedia('(display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone);
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  useEffect(() => {
    const h = (e: Event) => { e.preventDefault(); setEvt(e as BIP); };
    window.addEventListener('beforeinstallprompt', h);
    return () => window.removeEventListener('beforeinstallprompt', h);
  }, []);
  if (hidden || standalone || (!evt && !ios)) return null;
  const dismiss = () => { safeLocal('bims_install_dismissed', '1'); setHidden(true); };
  return (
    <div className="mb-4 flex items-center gap-3 rounded-2xl border border-line bg-surface p-3 shadow-card">
      <img src="/icon-192.png" alt="" className="size-10 rounded-xl" />
      <div className="min-w-0 flex-1 text-sm">
        <p className="font-semibold text-ink">Install Barakah IMS</p>
        <p className="text-xs text-muted">{evt ? 'Opens full-screen like an app, with a home-screen icon.' : <>Tap <Share className="inline size-3.5" /> Share, then “Add to Home Screen”.</>}</p>
      </div>
      {evt && <Button size="sm" variant="primary" onClick={async () => { await evt.prompt(); setEvt(null); dismiss(); }}><Download />Install</Button>}
      <Button size="icon-sm" variant="ghost" onClick={dismiss} aria-label="Dismiss"><X /></Button>
    </div>
  );
}

/** Asks for call alerts on a device that has them off: without them a closed app never rings. Back on the next visit if closed. */
export function CallAlertsBanner() {
  const canCall = useCanSee()({ key: 'calls' });
  const [state, setState] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (canCall) void pushState().then(setState); }, [canCall]);
  if (!canCall || (state !== 'off' && state !== 'blocked')) return null;
  const turnOn = async () => {
    setBusy(true);
    try { await enablePush(); toast.success('Call alerts are on for this device'); } catch (e) { toast.error(errMsg(e)); }
    setBusy(false); setState(await pushState());
  };
  return (
    <div className="flex items-center gap-3 rounded-2xl border border-line bg-surface p-3 shadow-card">
      <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-gold-soft text-gold-ink"><BellRing className="size-5" /></span>
      <div className="min-w-0 flex-1 text-sm">
        <p className="font-semibold text-ink">{state === 'off' ? 'Turn on call alerts' : 'Call alerts are blocked'}</p>
        <p className="text-xs text-muted">{state === 'off' ? 'So this device rings when a teammate calls and the app is closed.' : 'Allow notifications for Barakah IMS in your phone or browser settings, then open the app again.'}</p>
      </div>
      {state === 'off' && <Button size="sm" variant="primary" loading={busy} onClick={turnOn}>Turn on</Button>}
      <Button size="icon-sm" variant="ghost" onClick={() => setState(null)} aria-label="Close call alerts message"><X /></Button>
    </div>
  );
}
