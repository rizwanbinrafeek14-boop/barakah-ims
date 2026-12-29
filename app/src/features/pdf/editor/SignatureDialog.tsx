import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Eraser, Trash2, Upload } from 'lucide-react';
import { Button, Checkbox, Dialog, Field, Input, Segmented } from '@/components/ui';
import { cn } from '@/lib/utils';

export interface Picked { src: string; w: number; h: number }
type Mode = 'signature' | 'stamp';

/* ───────────── Image helpers ───────────── */

const MAX_EDGE = 900;

function loadImg(src: string): Promise<HTMLImageElement> {
  return new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('Could not read the image')); i.src = src; });
}

/** Crop away fully transparent edges. */
function trim(canvas: HTMLCanvasElement, pad = 6): HTMLCanvasElement {
  const ctx = canvas.getContext('2d')!;
  const { width: w, height: h } = canvas;
  const d = ctx.getImageData(0, 0, w, h).data;
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (d[(y * w + x) * 4 + 3] > 8) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (x1 < 0) return canvas;
  x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad); x1 = Math.min(w - 1, x1 + pad); y1 = Math.min(h - 1, y1 + pad);
  const out = document.createElement('canvas');
  out.width = x1 - x0 + 1; out.height = y1 - y0 + 1;
  out.getContext('2d')!.drawImage(canvas, x0, y0, out.width, out.height, 0, 0, out.width, out.height);
  return out;
}

/** Downscale, optionally turn a white/paper background transparent, and return a PNG data URL. */
async function prepareImage(src: string, removeWhite: boolean): Promise<Picked> {
  const img = await loadImg(src);
  const k = Math.min(1, MAX_EDGE / Math.max(img.naturalWidth, img.naturalHeight));
  let c = document.createElement('canvas');
  c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
  const ctx = c.getContext('2d')!;
  ctx.drawImage(img, 0, 0, c.width, c.height);
  if (removeWhite) {
    const data = ctx.getImageData(0, 0, c.width, c.height);
    const d = data.data;
    for (let i = 0; i < d.length; i += 4) {
      const light = Math.min(d[i], d[i + 1], d[i + 2]);
      // Paper (light, unsaturated) fades out smoothly so ink edges stay soft.
      if (light > 200) d[i + 3] = Math.round(d[i + 3] * Math.max(0, (235 - light) / 35));
    }
    ctx.putImageData(data, 0, 0);
    c = trim(c);
  }
  return { src: c.toDataURL('image/png'), w: c.width, h: c.height };
}

/** A rubber-stamp style label: coloured text in a double border. */
function makeStamp(text: string, hex: string): Picked {
  const s = 4, size = 22 * s, padX = 14 * s, padY = 8 * s;
  const c = document.createElement('canvas');
  const ctx = c.getContext('2d')!;
  ctx.font = `bold ${size}px Helvetica, Arial, sans-serif`;
  const tw = ctx.measureText(text).width;
  c.width = Math.ceil(tw + padX * 2); c.height = Math.ceil(size * 1.2 + padY * 2);
  ctx.strokeStyle = hex; ctx.fillStyle = hex;
  ctx.lineWidth = 3 * s; ctx.strokeRect(1.5 * s, 1.5 * s, c.width - 3 * s, c.height - 3 * s);
  ctx.lineWidth = 1 * s; ctx.strokeRect(5 * s, 5 * s, c.width - 10 * s, c.height - 10 * s);
  ctx.font = `bold ${size}px Helvetica, Arial, sans-serif`;
  ctx.textBaseline = 'middle'; ctx.textAlign = 'center';
  ctx.fillText(text, c.width / 2, c.height / 2 + s);
  return { src: c.toDataURL('image/png'), w: c.width, h: c.height };
}

/* ───────────── Saved items (this device) ───────────── */

const KEY = (m: Mode) => `pdfEditor.saved.${m}`;
function loadSaved(m: Mode): Picked[] {
  try { return JSON.parse(localStorage.getItem(KEY(m)) || '[]'); } catch { return []; }
}
function storeSaved(m: Mode, items: Picked[]) {
  try { localStorage.setItem(KEY(m), JSON.stringify(items.slice(0, 8))); }
  catch { toast.error('Not enough space to save it on this device', { description: 'It will still be added to this PDF.' }); }
}

/* ───────────── Drawing pad ───────────── */

function DrawPad({ color, onChange }: { color: string; onChange(c: HTMLCanvasElement | null): void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const last = useRef<[number, number] | null>(null);
  const drawn = useRef(false);
  useEffect(() => {
    const c = ref.current!; const r = c.getBoundingClientRect();
    c.width = Math.round(r.width * 2); c.height = Math.round(r.height * 2);
  }, []);
  const pos = (e: React.PointerEvent) => { const r = ref.current!.getBoundingClientRect(); return [(e.clientX - r.left) * 2, (e.clientY - r.top) * 2] as [number, number]; };
  const line = (a: [number, number], b: [number, number]) => {
    const ctx = ref.current!.getContext('2d')!;
    ctx.strokeStyle = color; ctx.lineWidth = 5; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.beginPath(); ctx.moveTo(...a); ctx.lineTo(...b); ctx.stroke();
  };
  const lift = () => { if (last.current) { last.current = null; drawn.current = true; onChange(ref.current); } };
  const clear = () => { const c = ref.current!; c.getContext('2d')!.clearRect(0, 0, c.width, c.height); drawn.current = false; onChange(null); };
  return (
    <div className="grid gap-2">
      <canvas ref={ref}
        className="h-44 w-full touch-none rounded-xl border-2 border-dashed border-line-strong bg-white"
        onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); last.current = pos(e); line(last.current, last.current); }}
        onPointerMove={(e) => { if (!last.current) return; const p = pos(e); line(last.current, p); last.current = p; }}
        onPointerUp={lift} onPointerCancel={lift} />
      <div className="flex items-center justify-between text-xs text-muted">
        <span>Sign with your mouse, finger or pen</span>
        <Button size="sm" variant="ghost" onClick={clear}><Eraser />Clear</Button>
      </div>
    </div>
  );
}

/* ───────────── Dialog ───────────── */

const INK = ['#111827', '#1d4ed8'];
const STAMPS: [string, string][] = [['APPROVED', '#15803d'], ['RECEIVED', '#1d4ed8'], ['PAID', '#15803d'], ['CHECKED', '#1d4ed8'], ['REJECTED', '#dc2626'], ['COPY', '#6b7280'], ['ORIGINAL', '#7c3aed'], ['URGENT', '#dc2626']];
const SCRIPT_FONT = '"Segoe Script", "Brush Script MT", "Lucida Handwriting", "Apple Chancery", cursive';

export function SignatureDialog({ open, mode, onOpenChange, onPick }: { open: boolean; mode: Mode; onOpenChange(v: boolean): void; onPick(p: Picked): void }) {
  type Tab = 'saved' | 'draw' | 'type' | 'upload' | 'stamps';
  const [tab, setTab] = useState<Tab>('saved');
  const [saved, setSaved] = useState<Picked[]>([]);
  const [ink, setInk] = useState(INK[0]);
  const [pad, setPad] = useState<HTMLCanvasElement | null>(null);
  const [typed, setTyped] = useState('');
  const [upload, setUpload] = useState<string | null>(null);
  const [removeWhite, setRemoveWhite] = useState(true);
  const [keep, setKeep] = useState(true);
  const [stampText, setStampText] = useState('');

  useEffect(() => {
    if (!open) return;
    const s = loadSaved(mode);
    setSaved(s); setPad(null); setTyped(''); setUpload(null); setStampText('');
    setTab(s.length ? 'saved' : mode === 'signature' ? 'draw' : 'stamps');
  }, [open, mode]);

  const finish = (p: Picked, remember: boolean) => {
    if (remember && !saved.some((s) => s.src === p.src)) storeSaved(mode, [p, ...saved]);
    onPick(p); onOpenChange(false);
  };

  const useCurrent = async () => {
    try {
      if (tab === 'draw') {
        if (!pad) { toast.error('Draw your signature first'); return; }
        const t = trim(pad);
        finish({ src: t.toDataURL('image/png'), w: t.width, h: t.height }, keep);
      } else if (tab === 'type') {
        if (!typed.trim()) { toast.error('Type your name first'); return; }
        const c = document.createElement('canvas'); const ctx = c.getContext('2d')!;
        const size = 96; ctx.font = `${size}px ${SCRIPT_FONT}`;
        c.width = Math.ceil(ctx.measureText(typed).width + 40); c.height = Math.ceil(size * 1.6);
        ctx.font = `${size}px ${SCRIPT_FONT}`; ctx.fillStyle = ink; ctx.textBaseline = 'middle'; ctx.fillText(typed, 20, c.height / 2);
        const t = trim(c);
        finish({ src: t.toDataURL('image/png'), w: t.width, h: t.height }, keep);
      } else if (tab === 'upload') {
        if (!upload) { toast.error('Choose an image first'); return; }
        finish(await prepareImage(upload, removeWhite), keep);
      } else if (tab === 'stamps') {
        if (!stampText.trim()) { toast.error('Type the stamp text, or pick one above'); return; }
        finish(makeStamp(stampText.trim().toUpperCase(), '#dc2626'), keep);
      }
    } catch (e) { toast.error((e as Error).message); }
  };

  const tabs: { value: Tab; label: string }[] = [
    ...(saved.length ? [{ value: 'saved' as Tab, label: 'Saved' }] : []),
    ...(mode === 'signature' ? [{ value: 'draw' as Tab, label: 'Draw' }, { value: 'type' as Tab, label: 'Type' }] : [{ value: 'stamps' as Tab, label: 'Stamps' }]),
    { value: 'upload', label: 'Upload image' },
  ];
  const removeSaved = (i: number) => { const next = saved.filter((_, j) => j !== i); setSaved(next); storeSaved(mode, next); };

  return (
    <Dialog open={open} onOpenChange={onOpenChange} size="lg"
      title={mode === 'signature' ? 'Add a signature' : 'Add a stamp or image'}
      description={mode === 'signature' ? 'Then tap the page where it should go.' : 'Company stamp, logo or a ready-made stamp. Then tap the page where it should go.'}
      footer={tab === 'saved' ? <Button onClick={() => onOpenChange(false)}>Cancel</Button> : <>
        <Checkbox checked={keep} onChange={setKeep} label="Save on this device" className="me-auto" />
        <Button onClick={() => onOpenChange(false)}>Cancel</Button>
        <Button variant="primary" onClick={useCurrent}>Use this</Button>
      </>}>
      <div className="grid gap-4">
        <Segmented value={tab} onChange={setTab} options={tabs} className="flex-wrap" />

        {tab === 'saved' && (
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {saved.map((s, i) => (
              <div key={i} className="group relative">
                <button onClick={() => finish(s, false)} className="grid h-24 w-full place-items-center rounded-xl border border-line bg-white p-2 hover:border-gold">
                  <img src={s.src} alt="" className="max-h-full max-w-full object-contain" />
                </button>
                <Button size="icon-sm" variant="ghost" className="absolute end-1 top-1 bg-surface/80 text-bad" onClick={() => removeSaved(i)} aria-label="Remove saved item"><Trash2 /></Button>
              </div>
            ))}
          </div>
        )}

        {tab === 'draw' && <>
          <InkPicker value={ink} onChange={(c) => { if (c !== ink) { setInk(c); setPad(null); } }} />
          <DrawPad key={ink} color={ink} onChange={setPad} />
        </>}

        {tab === 'type' && <>
          <InkPicker value={ink} onChange={setInk} />
          <Input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Your full name" autoFocus />
          <div className="grid h-28 place-items-center overflow-hidden rounded-xl border border-line bg-white px-4">
            <span className="truncate text-4xl" style={{ fontFamily: SCRIPT_FONT, color: ink }}>{typed || 'Your name'}</span>
          </div>
        </>}

        {tab === 'stamps' && <>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {STAMPS.map(([t, c]) => (
              <button key={t} onClick={() => finish(makeStamp(t, c), false)}
                className="rounded-xl border border-line bg-white px-2 py-3 text-sm font-extrabold tracking-wide hover:border-gold" style={{ color: c }}>{t}</button>
            ))}
            <button onClick={async () => { try { finish(await prepareImage('/brand/logo-navy.png', false), false); } catch (e) { toast.error((e as Error).message); } }}
              className="grid place-items-center rounded-xl border border-line bg-white p-2 hover:border-gold"><img src="/brand/logo-navy.png" alt="Company logo" className="h-8 object-contain" /></button>
          </div>
          <Field label="Or your own stamp text"><Input value={stampText} onChange={(e) => setStampText(e.target.value)} placeholder="e.g. DELIVERED" /></Field>
        </>}

        {tab === 'upload' && <>
          <label className={cn('grid min-h-36 cursor-pointer place-items-center rounded-xl border-2 border-dashed border-line-strong p-3 hover:border-gold', upload && 'bg-[repeating-conic-gradient(#f1f5f9_0_25%,#fff_0_50%)] bg-[length:16px_16px]')}>
            {upload ? <img src={upload} alt="" className="max-h-48 object-contain" /> : <span className="flex flex-col items-center gap-1 text-sm font-semibold text-ink-2"><Upload className="size-5 text-gold" />Choose a photo or scan</span>}
            <input type="file" accept="image/*" className="hidden" onChange={(e) => {
              const f = e.target.files?.[0]; if (!f) return;
              const r = new FileReader(); r.onload = () => setUpload(String(r.result)); r.readAsDataURL(f);
            }} />
          </label>
          <Checkbox checked={removeWhite} onChange={setRemoveWhite} label="Remove white paper background (best for photographed stamps and signatures)" />
        </>}
      </div>
    </Dialog>
  );
}

function InkPicker({ value, onChange }: { value: string; onChange(v: string): void }) {
  return (
    <div className="flex items-center gap-2 text-xs font-semibold text-muted">Ink
      {INK.map((c) => <button key={c} onClick={() => onChange(c)} aria-label={c === INK[0] ? 'Black ink' : 'Blue ink'} className={cn('size-7 rounded-full border-2', value === c ? 'border-gold' : 'border-transparent')} style={{ background: c }} />)}
    </div>
  );
}
