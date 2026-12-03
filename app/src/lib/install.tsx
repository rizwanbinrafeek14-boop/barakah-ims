import { useEffect, useState } from 'react';
import { Download, Share, X } from 'lucide-react';
import { Button } from '@/components/ui';
import { safeLocal } from './utils';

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
    <div className="mb-4 flex items-center gap-3 rounded-2xl border border-gold/30 bg-gradient-to-r from-gold-soft to-surface p-3 shadow-card animate-fade-up">
      <img src="/icon-192.png" alt="" className="size-10 rounded-xl" />
      <div className="min-w-0 flex-1 text-sm">
        <p className="font-bold text-ink">Install Barakah IMS</p>
        <p className="text-xs text-muted">{evt ? 'Opens full-screen like an app, with a home-screen icon.' : <>Tap <Share className="inline size-3.5" /> Share, then “Add to Home Screen”.</>}</p>
      </div>
      {evt && <Button size="sm" variant="primary" onClick={async () => { await evt.prompt(); setEvt(null); dismiss(); }}><Download />Install</Button>}
      <Button size="icon-sm" variant="ghost" onClick={dismiss} aria-label="Dismiss"><X /></Button>
    </div>
  );
}
