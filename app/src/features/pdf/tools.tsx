import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { ArrowLeft, ArrowRight, Copy, Loader2, Minimize2, RotateCcw, RotateCw, ScanText, Trash2, Undo2 } from 'lucide-react';
import { Button, Card, Checkbox, Field, Input, Segmented, Select } from '@/components/ui';
import { logActivity } from '@/lib/auth';
import { cn, errMsg } from '@/lib/utils';
import {
  fmtBytes, imagesToPdf, isImage, isPdf, mergeFiles, openPdf, organisePdf, pageCount, pageThumb, pdfToImages, splitPdf,
  type Orientation, type PageSize, type PdfView,
} from './pdf-core';
import { baseName, parsePageList, parseRangeGroups } from './ranges';
import { FileDrop, FileList, Progress, Results, type OutFile } from './parts';
import { runOcr, type OcrLang } from './ocr';
import { LEVELS, compressPdf, type CompressLevel } from './compress';

type Prog = { done: number; total: number; label: string } | null;

function onlyPdfs(files: File[]) {
  const ok = files.filter(isPdf);
  if (ok.length < files.length) toast.error('Only PDF files can be used here', { description: `${files.length - ok.length} file(s) skipped` });
  return ok;
}
function onlyImages(files: File[]) {
  const ok = files.filter(isImage);
  if (ok.length < files.length) toast.error('Only images can be used here', { description: `${files.length - ok.length} file(s) skipped` });
  return ok;
}

function Options({ children }: { children: React.ReactNode }) {
  return <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{children}</div>;
}

/** The chosen PDF, with its page count, plus a "change file" button. */
function ChosenPdf({ file, pages, onClear }: { file: File; pages: number | null; onClear(): void }) {
  return (
    <Card className="flex items-center gap-3 p-3">
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold text-ink">{file.name}</p>
        <p className="text-xs text-muted">{pages === null ? 'Reading…' : `${pages} page${pages === 1 ? '' : 's'}`}</p>
      </div>
      <Button size="sm" variant="ghost" onClick={onClear}>Change file</Button>
    </Card>
  );
}

/** Pick one PDF and read its page count; clears itself if the PDF can't be opened. */
function useOnePdf() {
  const [file, setFile] = useState<File | null>(null);
  const [pages, setPages] = useState<number | null>(null);
  const choose = async (files: File[]) => {
    const f = onlyPdfs(files)[0];
    if (!f) return;
    setFile(f); setPages(null);
    try { setPages(await pageCount(f)); }
    catch (e) { toast.error('Could not open this PDF', { description: errMsg(e) }); setFile(null); }
  };
  return { file, pages, choose, clear: () => { setFile(null); setPages(null); } };
}

/* ═════════════ PDF → Images ═════════════ */

export function PdfToImagesTool() {
  const { file, pages, choose, clear } = useOnePdf();
  const [format, setFormat] = useState<'jpeg' | 'png'>('jpeg');
  const [dpi, setDpi] = useState('150');
  const [range, setRange] = useState('');
  const [prog, setProg] = useState<Prog>(null);
  const [out, setOut] = useState<OutFile[] | null>(null);
  const reset = () => { clear(); setOut(null); setRange(''); };

  const run = async () => {
    if (!file || pages === null) return;
    let list: number[];
    try { list = parsePageList(range, pages); } catch (e) { toast.error(errMsg(e)); return; }
    setProg({ done: 0, total: list.length, label: 'Converting pages' });
    try {
      const imgs = await pdfToImages(file, { pages: list, format, dpi: Number(dpi) }, (done, total) => setProg({ done, total, label: 'Converting pages' }));
      setOut(imgs);
      logActivity('pdf_tools', `PDF → images: ${file.name} (${imgs.length} page${imgs.length === 1 ? '' : 's'})`);
    } catch (e) { toast.error('Conversion failed', { description: errMsg(e) }); }
    finally { setProg(null); }
  };

  if (out && file) return <Results files={out} zipName={`${baseName(file.name)}-images.zip`} onReset={reset} />;
  if (!file) return <FileDrop accept="application/pdf,.pdf" onFiles={choose} label="Choose a PDF" />;
  return (
    <div className="grid gap-4">
      <ChosenPdf file={file} pages={pages} onClear={reset} />
      <Options>
        <Field label="Image format"><Segmented value={format} onChange={setFormat} options={[{ value: 'jpeg', label: 'JPG' }, { value: 'png', label: 'PNG' }]} /></Field>
        <Field label="Quality" hint="Higher quality makes bigger files">
          <Select value={dpi} onChange={(e) => setDpi(e.target.value)}>
            <option value="96">Screen (96 dpi)</option><option value="150">Standard (150 dpi)</option><option value="300">Print (300 dpi)</option>
          </Select>
        </Field>
        <Field label="Pages" hint="Leave empty for all pages. Example: 1-3, 5"><Input value={range} onChange={(e) => setRange(e.target.value)} placeholder="All pages" /></Field>
      </Options>
      {prog ? <Progress {...prog} /> : <div><Button variant="primary" disabled={pages === null} onClick={run}>Convert to images</Button></div>}
    </div>
  );
}

/* ═════════════ Images → PDF ═════════════ */

export function ImagesToPdfTool() {
  const [files, setFiles] = useState<File[]>([]);
  const [size, setSize] = useState<PageSize>('a4');
  const [orientation, setOrientation] = useState<Orientation>('auto');
  const [margin, setMargin] = useState('24');
  const [quality, setQuality] = useState<'balanced' | 'original'>('balanced');
  const [name, setName] = useState('');
  const [prog, setProg] = useState<Prog>(null);
  const [out, setOut] = useState<OutFile[] | null>(null);
  const reset = () => { setFiles([]); setOut(null); setName(''); };

  const run = async () => {
    if (!files.length) return;
    setProg({ done: 0, total: files.length, label: 'Adding images' });
    try {
      const blob = await imagesToPdf(files, { size, orientation, margin: Number(margin), maxEdge: quality === 'balanced' ? 2500 : null },
        (done, total) => setProg({ done, total, label: 'Adding images' }));
      const fname = `${(name.trim() || baseName(files[0].name)).replace(/\.pdf$/i, '')}.pdf`;
      setOut([{ name: fname, blob }]);
      logActivity('pdf_tools', `Images → PDF: ${files.length} image(s) into ${fname}`);
    } catch (e) { toast.error('Could not create the PDF', { description: errMsg(e) }); }
    finally { setProg(null); }
  };

  if (out) return <Results files={out} zipName="images.zip" onReset={reset} />;
  return (
    <div className="grid gap-4">
      <FileDrop accept="image/*" multiple onFiles={(f) => setFiles((cur) => [...cur, ...onlyImages(f)])} label={files.length ? 'Add more images' : 'Choose images'} hint="JPG, PNG, WEBP… — phone photos work too" />
      {files.length > 0 && <>
        <FileList files={files} onChange={setFiles} />
        <Options>
          <Field label="Page size">
            <Select value={size} onChange={(e) => setSize(e.target.value as PageSize)}>
              <option value="a4">A4</option><option value="letter">Letter</option><option value="fit">Same as image</option>
            </Select>
          </Field>
          {size !== 'fit' && (
            <Field label="Orientation">
              <Select value={orientation} onChange={(e) => setOrientation(e.target.value as Orientation)}>
                <option value="auto">Automatic</option><option value="portrait">Portrait</option><option value="landscape">Landscape</option>
              </Select>
            </Field>
          )}
          <Field label="Margin">
            <Select value={margin} onChange={(e) => setMargin(e.target.value)}>
              <option value="0">None</option><option value="24">Small</option><option value="48">Large</option>
            </Select>
          </Field>
          <Field label="Image quality" hint="Balanced keeps the PDF small enough for WhatsApp and email">
            <Segmented value={quality} onChange={setQuality} options={[{ value: 'balanced', label: 'Balanced' }, { value: 'original', label: 'Original' }]} />
          </Field>
          <Field label="File name"><Input value={name} onChange={(e) => setName(e.target.value)} placeholder={baseName(files[0].name)} /></Field>
        </Options>
        {prog ? <Progress {...prog} /> : <div><Button variant="primary" onClick={run}>Create PDF</Button></div>}
      </>}
    </div>
  );
}

/* ═════════════ Merge ═════════════ */

export function MergeTool() {
  const [files, setFiles] = useState<File[]>([]);
  const [name, setName] = useState('');
  const [prog, setProg] = useState<Prog>(null);
  const [out, setOut] = useState<OutFile[] | null>(null);
  const reset = () => { setFiles([]); setOut(null); setName(''); };

  const add = (f: File[]) => {
    const ok = f.filter((x) => isPdf(x) || isImage(x));
    if (ok.length < f.length) toast.error('Only PDFs and images can be merged', { description: `${f.length - ok.length} file(s) skipped` });
    setFiles((cur) => [...cur, ...ok]);
  };
  const run = async () => {
    if (files.length < 2) { toast.error('Add at least two files'); return; }
    setProg({ done: 0, total: files.length, label: 'Merging' });
    try {
      const blob = await mergeFiles(files, (done, total) => setProg({ done, total, label: 'Merging' }));
      const fname = `${(name.trim() || `${baseName(files[0].name)}-merged`).replace(/\.pdf$/i, '')}.pdf`;
      setOut([{ name: fname, blob }]);
      logActivity('pdf_tools', `Merged ${files.length} files into ${fname}`);
    } catch (e) { toast.error('Merge failed', { description: errMsg(e) }); }
    finally { setProg(null); }
  };

  if (out) return <Results files={out} zipName="merged.zip" onReset={reset} />;
  return (
    <div className="grid gap-4">
      <FileDrop accept="application/pdf,.pdf,image/*" multiple onFiles={add} label={files.length ? 'Add more files' : 'Choose PDFs to merge'} hint="You can mix in images — each becomes an A4 page" />
      {files.length > 0 && <>
        <p className="text-xs text-muted">Files are joined top to bottom. Drag or use the arrows to change the order.</p>
        <FileList files={files} onChange={setFiles} />
        <Options><Field label="File name"><Input value={name} onChange={(e) => setName(e.target.value)} placeholder={`${baseName(files[0].name)}-merged`} /></Field></Options>
        {prog ? <Progress {...prog} /> : <div><Button variant="primary" disabled={files.length < 2} onClick={run}>Merge {files.length} files</Button></div>}
      </>}
    </div>
  );
}

/* ═════════════ Split ═════════════ */

type SplitMode = 'each' | 'ranges' | 'extract';

export function SplitTool() {
  const { file, pages, choose, clear } = useOnePdf();
  const [mode, setMode] = useState<SplitMode>('ranges');
  const [range, setRange] = useState('');
  const [busy, setBusy] = useState(false);
  const [out, setOut] = useState<OutFile[] | null>(null);
  const reset = () => { clear(); setOut(null); setRange(''); };

  const run = async () => {
    if (!file || pages === null) return;
    let groups: number[][];
    try {
      groups = mode === 'each' ? Array.from({ length: pages }, (_, i) => [i])
        : mode === 'ranges' ? parseRangeGroups(range, pages)
        : [parsePageList(range, pages)];
      if (mode === 'extract' && !range.trim()) throw new Error('Enter the pages to extract');
    } catch (e) { toast.error(errMsg(e)); return; }
    setBusy(true);
    try {
      const blobs = await splitPdf(file, groups);
      const base = baseName(file.name);
      const label = (g: number[]) => (g.length === 1 ? `page-${g[0] + 1}` : `pages-${g[0] + 1}-${g[g.length - 1] + 1}`);
      const files = blobs.map((blob, i) => ({ name: mode === 'extract' ? `${base}-extract.pdf` : `${base}-${label(groups[i])}.pdf`, blob }));
      setOut(files);
      logActivity('pdf_tools', `Split ${file.name} into ${files.length} file(s)`);
    } catch (e) { toast.error('Split failed', { description: errMsg(e) }); }
    finally { setBusy(false); }
  };

  if (out && file) return <Results files={out} zipName={`${baseName(file.name)}-split.zip`} onReset={reset} />;
  if (!file) return <FileDrop accept="application/pdf,.pdf" onFiles={choose} label="Choose a PDF to split" />;
  return (
    <div className="grid gap-4">
      <ChosenPdf file={file} pages={pages} onClear={reset} />
      <Field label="How to split">
        <Segmented value={mode} onChange={setMode} className="flex-wrap" options={[
          { value: 'ranges', label: 'By ranges' }, { value: 'each', label: 'Every page' }, { value: 'extract', label: 'Extract pages' },
        ]} />
      </Field>
      {mode === 'ranges' && <Field label="Ranges" hint="Each range becomes its own PDF. Example: 1-3, 4-6, 7-"><Input value={range} onChange={(e) => setRange(e.target.value)} placeholder="1-3, 4-6, 7-" /></Field>}
      {mode === 'extract' && <Field label="Pages to keep" hint="These pages go into one new PDF, in this order. Example: 1, 3, 5-7"><Input value={range} onChange={(e) => setRange(e.target.value)} placeholder="1, 3, 5-7" /></Field>}
      {mode === 'each' && pages !== null && <p className="text-sm text-muted">This makes {pages} separate PDF{pages === 1 ? '' : 's'}, one per page.</p>}
      <div><Button variant="primary" loading={busy} disabled={pages === null} onClick={run}>Split PDF</Button></div>
    </div>
  );
}

/* ═════════════ Organise: rotate · delete · reorder ═════════════ */

interface Tile { key: number; index: number; rotate: number }

export function OrganiseTool() {
  const [file, setFile] = useState<File | null>(null);
  const [tiles, setTiles] = useState<Tile[]>([]);
  const [thumbs, setThumbs] = useState<Record<number, string>>({});
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [drag, setDrag] = useState<number | null>(null);
  const [out, setOut] = useState<OutFile[] | null>(null);
  const viewRef = useRef<{ doc: PdfView; cancelled: boolean } | null>(null);
  const urls = useRef<string[]>([]);

  const cleanup = () => {
    if (viewRef.current) { viewRef.current.cancelled = true; void viewRef.current.doc.loadingTask.destroy(); viewRef.current = null; }
    urls.current.forEach((u) => URL.revokeObjectURL(u)); urls.current = [];
  };
  useEffect(() => cleanup, []);
  const reset = () => { cleanup(); setFile(null); setTiles([]); setThumbs({}); setOut(null); };

  const choose = async (files: File[]) => {
    const f = onlyPdfs(files)[0];
    if (!f) return;
    cleanup(); setOut(null); setThumbs({}); setLoading(true);
    try {
      const doc = await openPdf(f);
      const ref = { doc, cancelled: false };
      viewRef.current = ref;
      setFile(f);
      setTiles(Array.from({ length: doc.numPages }, (_, i) => ({ key: i, index: i, rotate: 0 })));
      setLoading(false);
      for (let i = 0; i < doc.numPages && !ref.cancelled; i++) {
        const url = await pageThumb(doc, i).catch(() => '');
        if (ref.cancelled) { if (url) URL.revokeObjectURL(url); break; }
        if (url) { urls.current.push(url); setThumbs((t) => ({ ...t, [i]: url })); }
      }
    } catch (e) { toast.error('Could not open this PDF', { description: errMsg(e) }); setLoading(false); setFile(null); }
  };

  const update = (key: number, fn: (t: Tile) => Tile | null) => setTiles((ts) => ts.flatMap((t) => (t.key === key ? (fn(t) ? [fn(t)!] : []) : [t])));
  const move = (from: number, to: number) => setTiles((ts) => {
    if (to < 0 || to >= ts.length || from === to) return ts;
    const next = [...ts]; const [t] = next.splice(from, 1); next.splice(to, 0, t); return next;
  });
  const rotateAll = (deg: number) => setTiles((ts) => ts.map((t) => ({ ...t, rotate: t.rotate + deg })));
  const restore = () => setTiles((ts) => Array.from({ length: viewRef.current?.doc.numPages ?? ts.length }, (_, i) => ({ key: i, index: i, rotate: 0 })));

  const run = async () => {
    if (!file) return;
    if (!tiles.length) { toast.error('Keep at least one page'); return; }
    setBusy(true);
    try {
      const blob = await organisePdf(file, tiles.map((t) => ({ index: t.index, rotate: ((t.rotate % 360) + 360) % 360 })));
      setOut([{ name: `${baseName(file.name)}-edited.pdf`, blob }]);
      logActivity('pdf_tools', `Organised pages of ${file.name} (${tiles.length} page${tiles.length === 1 ? '' : 's'} kept)`);
    } catch (e) { toast.error('Could not save the PDF', { description: errMsg(e) }); }
    finally { setBusy(false); }
  };

  if (out && file) return <Results files={out} zipName="edited.zip" onReset={reset} />;
  if (loading) return <Card className="flex items-center gap-2 p-6 text-sm text-muted"><Loader2 className="size-4 animate-spin" />Opening PDF…</Card>;
  if (!file) return <FileDrop accept="application/pdf,.pdf" onFiles={choose} label="Choose a PDF to organise" hint="Rotate, delete and reorder pages" />;

  const total = viewRef.current?.doc.numPages ?? tiles.length;
  return (
    <div className="grid gap-4">
      <Card className="flex flex-wrap items-center gap-2 p-3">
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-ink">{file.name}</p>
          <p className="text-xs text-muted">{tiles.length} of {total} pages kept · drag pages to reorder</p>
        </div>
        <Button size="sm" onClick={() => rotateAll(-90)}><RotateCcw />All</Button>
        <Button size="sm" onClick={() => rotateAll(90)}><RotateCw />All</Button>
        <Button size="sm" variant="ghost" onClick={restore}><Undo2 />Reset</Button>
        <Button size="sm" variant="ghost" onClick={reset}>Change file</Button>
      </Card>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-6">
        {tiles.map((t, pos) => (
          <div key={t.key} draggable
            onDragStart={() => setDrag(pos)} onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => { e.preventDefault(); if (drag !== null) move(drag, pos); setDrag(null); }}
            className={cn('flex flex-col gap-2 rounded-2xl border border-line bg-surface p-2 shadow-soft', drag === pos && 'opacity-50')}>
            <div className="grid aspect-[3/4] cursor-grab place-items-center overflow-hidden rounded-xl bg-surface-2">
              {thumbs[t.index]
                ? <img src={thumbs[t.index]} alt={`Page ${t.index + 1}`} draggable={false} className="max-h-full max-w-full object-contain shadow transition-transform" style={{ transform: `rotate(${t.rotate}deg)${t.rotate % 180 ? ' scale(0.75)' : ''}` }} />
                : <Loader2 className="size-5 animate-spin text-muted" />}
            </div>
            <p className="text-center text-[11px] font-semibold text-muted">{pos + 1}{t.index !== pos ? ` (was ${t.index + 1})` : ''}</p>
            <div className="flex justify-center gap-0.5">
              <Button size="icon-sm" variant="ghost" disabled={pos === 0} onClick={() => move(pos, pos - 1)} aria-label="Move earlier"><ArrowLeft /></Button>
              <Button size="icon-sm" variant="ghost" onClick={() => update(t.key, (x) => ({ ...x, rotate: x.rotate - 90 }))} aria-label="Rotate left"><RotateCcw /></Button>
              <Button size="icon-sm" variant="ghost" onClick={() => update(t.key, (x) => ({ ...x, rotate: x.rotate + 90 }))} aria-label="Rotate right"><RotateCw /></Button>
              <Button size="icon-sm" variant="ghost" className="text-bad" onClick={() => update(t.key, () => null)} aria-label="Delete page"><Trash2 /></Button>
              <Button size="icon-sm" variant="ghost" disabled={pos === tiles.length - 1} onClick={() => move(pos, pos + 1)} aria-label="Move later"><ArrowRight /></Button>
            </div>
          </div>
        ))}
      </div>
      <div><Button variant="primary" loading={busy} disabled={!tiles.length} onClick={run}>Save PDF</Button></div>
    </div>
  );
}

/* ═════════════ Scan to text (OCR) ═════════════ */

export function OcrTool() {
  const [files, setFiles] = useState<File[]>([]);
  const [lang, setLang] = useState<OcrLang>('eng');
  const [makePdf, setMakePdf] = useState(true);
  const [skip, setSkip] = useState(true);
  const [prog, setProg] = useState<{ page: number; pages: number; stage: string; pct: number } | null>(null);
  const [res, setRes] = useState<{ out: OutFile[]; text: string; confidence: number | null; read: number; skipped: number } | null>(null);
  const reset = () => { setFiles([]); setRes(null); };

  const add = (f: File[]) => {
    const pdfs = f.filter(isPdf), imgs = f.filter(isImage);
    if (pdfs.length && (imgs.length || pdfs.length > 1 || files.length)) { toast.error('Choose one PDF, or one or more photos'); return; }
    if (pdfs.length) { setFiles(pdfs.slice(0, 1)); return; }
    if (files.some(isPdf)) { toast.error('Choose one PDF, or one or more photos'); return; }
    if (imgs.length < f.length) toast.error('Only PDFs and images can be read', { description: `${f.length - imgs.length} file(s) skipped` });
    setFiles((cur) => [...cur, ...imgs]);
  };

  const run = async () => {
    if (!files.length) return;
    setProg({ page: 1, pages: 1, stage: 'Starting', pct: 0 });
    try {
      const r = await runOcr(files, { lang, skipTextPages: skip, makePdf }, setProg);
      const base = baseName(files[0].name);
      const text = r.pages.map((p) => (r.pages.length > 1 ? `— Page ${p.index + 1} —\n${p.text}` : p.text)).join('\n\n').trim();
      const read = r.pages.filter((p) => !p.skipped);
      const out: OutFile[] = [];
      if (r.pdf) out.push({ name: `${base}-searchable.pdf`, blob: r.pdf });
      out.push({ name: `${base}.txt`, blob: new Blob([text], { type: 'text/plain;charset=utf-8' }) });
      setRes({ out, text, read: read.length, skipped: r.pages.length - read.length, confidence: read.length ? Math.round(read.reduce((s, p) => s + p.confidence, 0) / read.length) : null });
      logActivity('pdf_tools', `Scan to text: ${files.length === 1 ? files[0].name : `${files.length} images`} (${r.pages.length} page${r.pages.length === 1 ? '' : 's'})`);
    } catch (e) { toast.error('Could not read the document', { description: errMsg(e) }); }
    finally { setProg(null); }
  };

  if (res) {
    return (
      <div className="grid gap-4">
        <Results files={res.out} zipName={`${baseName(files[0]?.name || 'scan')}-text.zip`} onReset={reset} note={
          <div className="grid gap-1 text-xs text-muted">
            <p>Read {res.read} page{res.read === 1 ? '' : 's'}{res.skipped ? `, skipped ${res.skipped} that already had text` : ''}.{res.confidence !== null && ` Reading confidence ${res.confidence}%.`}</p>
            {res.confidence !== null && res.confidence < 60 && <p className="font-semibold text-warn">The scan may be blurry, dark or tilted. Check the text carefully, or rescan at a higher quality.</p>}
            {makePdf && lang !== 'eng' && <p>Arabic text is in the .txt file. The searchable PDF can only search and copy English words.</p>}
            {lang === 'eng+ara' && <p>Pages that mix English and Arabic are read less reliably. Check names and numbers carefully.</p>}
          </div>} />
        <Card className="grid gap-2 p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm font-semibold text-ink">Text found</p>
            <Button size="sm" onClick={async () => { try { await navigator.clipboard.writeText(res.text); toast.success('Text copied'); } catch { toast.error('Copy failed — select the text and copy it instead'); } }}><Copy />Copy text</Button>
          </div>
          <textarea readOnly dir="auto" value={res.text || '(No text found)'} className="h-72 w-full resize-y rounded-xl border border-line bg-surface-2 p-3 font-mono text-[12.5px] text-ink" />
        </Card>
      </div>
    );
  }
  return (
    <div className="grid gap-4">
      <FileDrop accept="application/pdf,.pdf,image/*" multiple onFiles={add} label={files.length ? 'Add more photos' : 'Choose a scanned PDF or photos'} hint="Scans, phone photos of documents, screenshots" />
      {files.length > 0 && <>
        <FileList files={files} onChange={setFiles} ordered={!files.some(isPdf)} />
        <Options>
          <Field label="Document language">
            <Segmented value={lang} onChange={setLang} options={[{ value: 'eng', label: 'English' }, { value: 'ara', label: 'العربية' }, { value: 'eng+ara', label: 'Both' }]} />
          </Field>
          <div className="grid content-start gap-2 pt-1 sm:col-span-2">
            <Checkbox checked={makePdf} onChange={setMakePdf} label="Make a searchable PDF (pages look exactly the same, but the text can be searched and copied)" />
            {files.some(isPdf) && <Checkbox checked={skip} onChange={setSkip} label="Skip pages that already have text" />}
          </div>
        </Options>
        {prog ? <Progress done={prog.page - 1 + (prog.stage === 'Reading' ? prog.pct : 0)} total={prog.pages} label={`${prog.stage === 'Reading' ? `Reading page ${prog.page}` : prog.stage}…`} rounded /> : <div><Button variant="primary" onClick={run}><ScanText />Read text</Button></div>}
        <p className="text-xs text-muted">The first run downloads the text reader (about 4–6 MB); after that it is quick. Clear, straight, well-lit scans read best.</p>
      </>}
    </div>
  );
}

/* ═════════════ Compress ═════════════ */

export function CompressTool() {
  const { file, pages, choose, clear } = useOnePdf();
  const [mode, setMode] = useState<'keep' | 'scan'>('keep');
  const [level, setLevel] = useState<CompressLevel>('balanced');
  const [prog, setProg] = useState<Prog>(null);
  const [res, setRes] = useState<{ out: OutFile[]; before: number; after: number; recompressed: number; images: number } | null>(null);
  const reset = () => { clear(); setRes(null); };

  const run = async () => {
    if (!file) return;
    const label = mode === 'keep' ? 'Shrinking pictures' : 'Redrawing pages';
    setProg({ done: 0, total: 1, label });
    try {
      const r = await compressPdf(file, { mode, level }, (done, total) => setProg({ done, total, label }));
      setRes({ out: [{ name: `${baseName(file.name)}-compressed.pdf`, blob: r.blob }], before: r.before, after: r.after, recompressed: r.recompressed, images: r.images });
      logActivity('pdf_tools', `Compressed ${file.name}: ${fmtBytes(r.before)} → ${fmtBytes(r.after)}`);
    } catch (e) { toast.error('Could not compress this PDF', { description: errMsg(e) }); }
    finally { setProg(null); }
  };

  if (res && file) {
    const saved = Math.round((1 - res.after / res.before) * 100);
    return <Results files={res.out} zipName="compressed.zip" onReset={reset} note={
      saved >= 5
        ? <p className="text-sm"><span className="font-semibold text-ok">{saved}% smaller</span> <span className="text-muted">· {fmtBytes(res.before)} → {fmtBytes(res.after)}</span></p>
        : <p className="text-sm text-warn">
            This PDF is already compact ({fmtBytes(res.before)} → {fmtBytes(res.after)}).
            {mode === 'keep' ? (res.images ? ' Its pictures could not be made smaller. Try "Scanned document" or a stronger level.' : ' It has no pictures to shrink — it is mostly text, which is already small.') : ' Try a stronger level.'} Keep the original.
          </p>} />;
  }
  if (!file) return <FileDrop accept="application/pdf,.pdf" onFiles={choose} label="Choose a PDF to compress" />;
  return (
    <div className="grid gap-4">
      <ChosenPdf file={file} pages={pages} onClear={reset} />
      <p className="-mt-2 text-xs text-muted">Current size: {fmtBytes(file.size)}</p>
      <Field label="Type of document">
        <Segmented value={mode} onChange={setMode} className="flex-wrap" options={[{ value: 'keep', label: 'Normal (keep text sharp)' }, { value: 'scan', label: 'Scanned document (smallest)' }]} />
      </Field>
      <p className="-mt-2 text-xs text-muted">{mode === 'keep'
        ? 'Shrinks the photos and scans inside the PDF. Text and lines are not touched, so they stay sharp and searchable.'
        : 'Turns every page into a compressed picture. Best for scans and photos. Text can no longer be selected — use "Scan to text" afterwards if you need that.'}</p>
      <Field label="Compression">
        <Segmented value={level} onChange={setLevel} options={(Object.keys(LEVELS) as CompressLevel[]).map((k) => ({ value: k, label: LEVELS[k].label }))} />
      </Field>
      <p className="-mt-2 text-xs text-muted">{LEVELS[level].hint}</p>
      {prog ? <Progress {...prog} /> : <div><Button variant="primary" disabled={pages === null} onClick={run}><Minimize2 />Compress PDF</Button></div>}
    </div>
  );
}
