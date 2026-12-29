import { useEffect, useRef, useState } from 'react';
import { CameraOff, Flashlight, Keyboard } from 'lucide-react';
import { Button, Input } from '@/components/ui';

type Detector = { detect(src: CanvasImageSource): Promise<{ rawValue: string }[]> };

/**
 * Live camera scanner for QR codes and common barcodes (Code 128, EAN, etc.).
 * Uses the browser's built-in BarcodeDetector when available (Android Chrome), otherwise ZXing.
 * Always offers manual entry as a fallback.
 */
export function CameraScanner({ onResult, paused }: { onResult(text: string): void; paused?: boolean }) {
  const video = useRef<HTMLVideoElement>(null);
  const [err, setErr] = useState('');
  const [manual, setManual] = useState('');
  const [torch, setTorch] = useState(false);
  const streamRef = useRef<MediaStream | null>(null);
  const pausedRef = useRef(paused);
  const lastRef = useRef({ text: '', at: 0 });
  pausedRef.current = paused;
  const resultRef = useRef(onResult); // the products refreshing must not restart the camera
  resultRef.current = onResult;

  useEffect(() => {
    let stop = false;
    let zxingControls: { stop(): void } | null = null;
    const emit = (text: string) => {
      const now = Date.now();
      if (pausedRef.current || (text === lastRef.current.text && now - lastRef.current.at < 2500)) return;
      lastRef.current = { text, at: now };
      try { navigator.vibrate?.(60); } catch { /* ignore */ }
      resultRef.current(text.trim());
    };
    (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error('This browser cannot use the camera. Type the code below instead.');
        const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 } }, audio: false });
        if (stop) { stream.getTracks().forEach((t) => t.stop()); return; }
        streamRef.current = stream;
        const v = video.current!;
        v.srcObject = stream; await v.play();
        if (stop) return;
        const BD = (window as unknown as { BarcodeDetector?: new (o: { formats: string[] }) => Detector }).BarcodeDetector;
        if (BD) {
          const det = new BD({ formats: ['qr_code', 'code_128', 'code_39', 'ean_13', 'ean_8', 'upc_a', 'data_matrix'] });
          const loop = async () => {
            if (stop) return;
            try { const r = await det.detect(v); if (r[0]?.rawValue) emit(r[0].rawValue); } catch { /* frame not ready */ }
            setTimeout(loop, 180);
          };
          void loop();
        } else {
          const { BrowserMultiFormatReader } = await import('@zxing/browser');
          if (stop) return;
          const reader = new BrowserMultiFormatReader();
          zxingControls = await reader.decodeFromVideoElement(v, (res) => { if (res) emit(res.getText()); });
          if (stop) zxingControls.stop(); // closed while it was starting
        }
      } catch (e) {
        if (stop) return;
        const m = (e as Error).message || String(e);
        setErr(/denied|notallowed|permission/i.test(m) ? 'Camera permission was refused. Allow camera access for this site, or type the code below.' : /not ?found|device/i.test(m) ? 'No camera found on this device. Type the code below, or plug in a USB barcode scanner.' : m);
      }
    })();
    return () => { stop = true; zxingControls?.stop(); streamRef.current?.getTracks().forEach((t) => t.stop()); };
  }, []);

  const toggleTorch = async () => {
    const track = streamRef.current?.getVideoTracks()[0];
    try { await track?.applyConstraints({ advanced: [{ torch: !torch } as MediaTrackConstraintSet] }); setTorch(!torch); } catch { /* not supported */ }
  };

  return (
    <div className="grid gap-3">
      <div className="relative aspect-[4/3] overflow-hidden rounded-2xl bg-navy">
        {err ? (
          <div className="grid size-full place-items-center p-6 text-center text-sm text-white/80"><div><CameraOff className="mx-auto mb-2 size-8 text-white/50" />{err}</div></div>
        ) : (
          <>
            <video ref={video} playsInline muted className="size-full object-cover" />
            <div className="pointer-events-none absolute inset-0 grid place-items-center">
              <div className="relative size-[62%] rounded-3xl border-2 border-white/70 shadow-[0_0_0_9999px_rgba(0,0,0,.45)]">
                <span className="absolute inset-x-4 top-1/2 h-0.5 animate-pulse bg-gold-2" />
              </div>
            </div>
            <Button size="icon-sm" variant="secondary" className="absolute end-3 bottom-3" onClick={toggleTorch} aria-label="Torch"><Flashlight /></Button>
          </>
        )}
      </div>
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (manual.trim()) { onResult(manual.trim()); setManual(''); } }}>
        <div className="relative flex-1"><Keyboard className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted" /><Input value={manual} onChange={(e) => setManual(e.target.value)} placeholder="Or type / use a USB scanner…" className="ps-9 font-mono" /></div>
        <Button type="submit">Find</Button>
      </form>
    </div>
  );
}

/** Label payload → product lookup key. Labels encode the product code, or BIMS:<id> when there's no code. */
export function parseScan(text: string): { code?: string; id?: string } {
  const t = text.trim();
  const m = t.match(/^BIMS:(.+)$/i);
  if (m) return { id: m[1] };
  return { code: t };
}
