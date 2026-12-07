import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { ArrowDown, ArrowUp, Download, FileArchive, FileText, FolderPlus, GripVertical, Image as ImageIcon, PencilLine, Share2, Trash2, Upload, X } from 'lucide-react';
import { Badge, Button, Card, Dialog, Field, Select } from '@/components/ui';
import { ProductPicker } from '@/features/products/StockDialogs';
import { useInvalidate, useProducts, qk } from '@/data/queries';
import { uploadPublic } from '@/data/mutations';
import { must, sb } from '@/lib/supabase';
import { logActivity, useAuth, usePerms } from '@/lib/auth';
import { cn, errMsg } from '@/lib/utils';
import { downloadBlob, fmtBytes, zipFiles } from './pdf-core';

export interface OutFile { name: string; blob: Blob }

/* ───────────── File picker ───────────── */

export function FileDrop({ accept, multiple, onFiles, label, hint }: { accept: string; multiple?: boolean; onFiles(f: File[]): void; label: string; hint?: string }) {
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  return (
    <label
      onDragOver={(e) => { e.preventDefault(); setOver(true); }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); const f = Array.from(e.dataTransfer.files); if (f.length) onFiles(multiple ? f : f.slice(0, 1)); }}
      className={cn('flex cursor-pointer flex-col items-center gap-2 rounded-2xl border-2 border-dashed p-8 text-center transition', over ? 'border-gold bg-gold-soft' : 'border-line-strong hover:border-gold')}>
      <span className="grid size-12 place-items-center rounded-2xl bg-gold-soft text-gold-ink"><Upload className="size-6" /></span>
      <span className="text-sm font-semibold text-ink-2">{label}</span>
      <span className="text-xs text-muted">{hint || 'Click to choose, or drag files here'}</span>
      <input ref={input} type="file" accept={accept} multiple={multiple} className="hidden"
        onChange={(e) => { const f = Array.from(e.target.files || []); if (f.length) onFiles(f); if (input.current) input.current.value = ''; }} />
    </label>
  );
}

/* ───────────── Ordered file list ───────────── */

const fileIcon = (f: File) => (f.type.startsWith('image/') ? ImageIcon : FileText);

export function FileList({ files, onChange, ordered = true }: { files: File[]; onChange(f: File[]): void; ordered?: boolean }) {
  const [drag, setDrag] = useState<number | null>(null);
  const thumbs = useMemo(() => files.map((f) => (f.type.startsWith('image/') ? URL.createObjectURL(f) : null)), [files]);
  useEffect(() => () => thumbs.forEach((u) => u && URL.revokeObjectURL(u)), [thumbs]);
  const move = (from: number, to: number) => {
    if (to < 0 || to >= files.length || from === to) return;
    const next = [...files]; const [f] = next.splice(from, 1); next.splice(to, 0, f); onChange(next);
  };
  return (
    <ul className="grid gap-2">
      {files.map((f, i) => {
        const Icon = fileIcon(f);
        return (
          <li key={`${f.name}-${f.size}-${f.lastModified}-${i}`}
            draggable={ordered}
            onDragStart={() => setDrag(i)}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => { e.preventDefault(); if (drag !== null) move(drag, i); setDrag(null); }}
            className={cn('flex items-center gap-3 rounded-xl border border-line bg-surface p-2.5', drag === i && 'opacity-50')}>
            {ordered && <GripVertical className="hidden size-4 shrink-0 cursor-grab text-muted sm:block" />}
            <span className="grid size-10 shrink-0 place-items-center overflow-hidden rounded-lg bg-gold-soft text-gold-ink">
              {thumbs[i] ? <img src={thumbs[i]!} alt="" className="size-full object-cover" /> : <Icon className="size-5" />}
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-[13.5px] font-semibold text-ink">{ordered && <span className="me-1.5 text-muted">{i + 1}.</span>}{f.name}</p>
              <p className="text-[11px] text-muted">{fmtBytes(f.size)}</p>
            </div>
            {ordered && <>
              <Button size="icon-sm" variant="ghost" disabled={i === 0} onClick={() => move(i, i - 1)} aria-label="Move up"><ArrowUp /></Button>
              <Button size="icon-sm" variant="ghost" disabled={i === files.length - 1} onClick={() => move(i, i + 1)} aria-label="Move down"><ArrowDown /></Button>
            </>}
            <Button size="icon-sm" variant="ghost" className="text-bad" onClick={() => onChange(files.filter((_, j) => j !== i))} aria-label="Remove"><X /></Button>
          </li>
        );
      })}
    </ul>
  );
}

/* ───────────── Progress ───────────── */

export function Progress({ done, total, label, rounded }: { done: number; total: number; label: string; rounded?: boolean }) {
  const pct = total ? Math.round((done / total) * 100) : 0;
  return (
    <div className="grid gap-1.5">
      <div className="flex justify-between text-xs font-semibold text-muted"><span>{label}</span><span>{rounded ? `${pct}%` : `${done} / ${total}`}</span></div>
      <div className="h-2 overflow-hidden rounded-full bg-surface-2"><div className="h-full rounded-full bg-gold transition-[width]" style={{ width: `${pct}%` }} /></div>
    </div>
  );
}

/* ───────────── Results ───────────── */

function canShareFiles(files: File[]) {
  try { return typeof navigator.share === 'function' && typeof navigator.canShare === 'function' && navigator.canShare({ files }); }
  catch { return false; }
}

export function Results({ files, zipName, onReset, note, onBack }: { files: OutFile[]; zipName: string; onReset(): void; note?: ReactNode; onBack?: () => void }) {
  const perms = usePerms();
  const [save, setSave] = useState(false);
  const [zipping, setZipping] = useState(false);
  const asFiles = useMemo(() => files.map((f) => new File([f.blob], f.name, { type: f.blob.type })), [files]);
  const previews = useMemo(() => files.map((f) => (f.blob.type.startsWith('image/') ? URL.createObjectURL(f.blob) : null)), [files]);
  useEffect(() => () => previews.forEach((u) => u && URL.revokeObjectURL(u)), [previews]);
  const total = files.reduce((s, f) => s + f.blob.size, 0);

  const downloadAll = async () => {
    if (files.length === 1) { downloadBlob(files[0].blob, files[0].name); return; }
    setZipping(true);
    try { downloadBlob(await zipFiles(files), zipName); }
    catch (e) { toast.error('Could not build the ZIP', { description: errMsg(e) }); }
    finally { setZipping(false); }
  };
  const share = async () => {
    try { await navigator.share({ files: asFiles, title: files.length === 1 ? files[0].name : zipName }); }
    catch (e) { if ((e as Error)?.name !== 'AbortError') toast.error('Sharing failed', { description: errMsg(e) }); }
  };

  return (
    <Card className="grid gap-4 p-4">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone="ok" dot>Done</Badge>
        <span className="text-sm font-semibold text-ink">{files.length} file{files.length === 1 ? '' : 's'} ready</span>
        <span className="text-xs text-muted">· {fmtBytes(total)}</span>
      </div>
      {note}
      <ul className="grid max-h-80 gap-2 overflow-y-auto sm:grid-cols-2">
        {files.map((f, i) => (
          <li key={f.name + i} className="flex items-center gap-3 rounded-xl border border-line p-2">
            <span className="grid size-10 shrink-0 place-items-center overflow-hidden rounded-lg bg-gold-soft text-gold-ink">
              {previews[i] ? <img src={previews[i]!} alt="" className="size-full object-cover" /> : <FileText className="size-5" />}
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-[13px] font-semibold text-ink">{f.name}</p>
              <p className="text-[11px] text-muted">{fmtBytes(f.blob.size)}</p>
            </div>
            <Button size="icon-sm" variant="ghost" onClick={() => downloadBlob(f.blob, f.name)} aria-label={`Download ${f.name}`}><Download /></Button>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-2">
        <Button variant="primary" loading={zipping} onClick={downloadAll}>{files.length > 1 ? <FileArchive /> : <Download />}{files.length > 1 ? 'Download all (ZIP)' : 'Download'}</Button>
        {canShareFiles(asFiles) && <Button onClick={share}><Share2 />Share</Button>}
        {perms.canEdit && <Button onClick={() => setSave(true)}><FolderPlus />Save to Documents</Button>}
        {onBack && <Button onClick={onBack}><PencilLine />Keep editing</Button>}
        <Button variant="ghost" onClick={onReset}><Trash2 />Start over</Button>
      </div>
      <SaveToDocsDialog open={save} onOpenChange={setSave} files={asFiles} />
    </Card>
  );
}

/* ───────────── Save to product Documents ───────────── */

const DOC_TYPES = [['datasheet', 'Datasheet'], ['mtc', 'Mill test cert.'], ['photo', 'Photo'], ['other', 'Other']] as const;

function SaveToDocsDialog({ open, onOpenChange, files }: { open: boolean; onOpenChange(v: boolean): void; files: File[] }) {
  const { data: products = [] } = useProducts();
  const { profile } = useAuth();
  const invalidate = useInvalidate();
  const [pid, setPid] = useState('');
  const allImages = files.every((f) => f.type.startsWith('image/'));
  const [dtype, setDtype] = useState<string>(allImages ? 'photo' : 'datasheet');
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) setDtype(allImages ? 'photo' : 'datasheet'); }, [open, allImages]);

  const save = async () => {
    if (!pid) { toast.error('Choose a product'); return; }
    setBusy(true);
    try {
      for (const f of files) {
        const url = await uploadPublic('product-docs', `docs/${pid}/${Date.now()}_${f.name.replace(/[^\w.-]+/g, '_')}`, f);
        must(await sb.from('product_documents').insert({ product_id: pid, name: f.name, type: dtype, file_url: url, file_size: f.size, uploaded_by: profile?.id ?? null }));
      }
      const product = products.find((p) => p.id === pid);
      logActivity('pdf_tools', `Saved ${files.length} file(s) from PDF Tools to ${product?.name || 'a product'}`, { product_id: pid });
      await invalidate(qk.documents);
      toast.success(`Saved ${files.length} file(s) to Documents`);
      onOpenChange(false); setPid('');
    } catch (e) { toast.error('Save failed', { description: errMsg(e) }); }
    finally { setBusy(false); }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="Save to Documents" description={`Attach ${files.length} file${files.length === 1 ? '' : 's'} to a product.`}
      footer={<><Button onClick={() => onOpenChange(false)}>Cancel</Button><Button variant="primary" loading={busy} onClick={save}>Save</Button></>}>
      <div className="grid gap-3">
        <Field label="Product" required><ProductPicker value={pid} onChange={setPid} products={products} /></Field>
        <Field label="Type"><Select value={dtype} onChange={(e) => setDtype(e.target.value)}>{DOC_TYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select></Field>
      </div>
    </Dialog>
  );
}
