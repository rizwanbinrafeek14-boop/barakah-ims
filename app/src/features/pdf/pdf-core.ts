/**
 * Browser-only PDF operations used by PDF Tools. Nothing here uploads anything:
 * files are read, changed and handed back as Blobs on the employee's own device.
 */
import { PDFDocument, degrees, popGraphicsState, pushGraphicsState, type PDFPage } from 'pdf-lib';
import * as pdfjs from 'pdfjs-dist';
import PdfWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?worker';
import JSZip from 'jszip';
import { baseName } from './ranges';

// Vite builds the worker as an ordinary .js file. Loading the package's .mjs file by URL failed on the
// live server, which sends .mjs with a type browsers refuse to run as a script.
pdfjs.GlobalWorkerOptions.workerPort ??= new PdfWorker();

/** iOS Safari refuses canvases above ~16.7 megapixels; stay under it. */
const MAX_CANVAS_PIXELS = 16_000_000;

export const isPdf = (f: File) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name);
export const isImage = (f: File) => f.type.startsWith('image/') || /\.(png|jpe?g|webp|gif|bmp|heic|heif)$/i.test(f.name);

const pdfBlob = (bytes: Uint8Array) => new Blob([bytes as BlobPart], { type: 'application/pdf' });

function friendly(e: unknown): Error {
  const name = (e as { name?: string })?.name || '';
  const msg = (e as { message?: string })?.message || String(e);
  if (name === 'PasswordException' || /encrypt|password/i.test(msg)) return new Error('This PDF is password-protected. Remove the password first, then try again.');
  if (name === 'InvalidPDFException' || /invalid pdf|failed to parse|No PDF header/i.test(msg)) return new Error('This file is not a valid PDF or it is damaged.');
  return e instanceof Error ? e : new Error(msg);
}

/** Load with pdf-lib for editing. */
async function loadLib(file: File | Blob): Promise<PDFDocument> {
  try { return await PDFDocument.load(await file.arrayBuffer()); }
  catch (e) { throw friendly(e); }
}

/* ───────────── Viewing / rendering (pdf.js) ───────────── */

export type PdfView = pdfjs.PDFDocumentProxy;

export async function openPdf(file: File | Blob): Promise<PdfView> {
  try { return await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise; }
  catch (e) { throw friendly(e); }
}

export async function renderPage(doc: PdfView, index: number, scale: number, background = '#ffffff'): Promise<HTMLCanvasElement> {
  const page = await doc.getPage(index + 1);
  let viewport = page.getViewport({ scale });
  const px = viewport.width * viewport.height;
  if (px > MAX_CANVAS_PIXELS) viewport = page.getViewport({ scale: scale * Math.sqrt(MAX_CANVAS_PIXELS / px) });
  const canvas = document.createElement('canvas');
  canvas.width = Math.floor(viewport.width);
  canvas.height = Math.floor(viewport.height);
  await page.render({ canvas, viewport, background }).promise;
  page.cleanup();
  return canvas;
}

export function canvasBlob(canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Blob> {
  return new Promise((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error('Could not create the image'))), type, quality));
}
export function freeCanvas(c: HTMLCanvasElement) { c.width = 0; c.height = 0; }

/** Small preview image of a page, as an object URL (revoke when done). */
export async function pageThumb(doc: PdfView, index: number, width = 180): Promise<string> {
  const page = await doc.getPage(index + 1);
  const base = page.getViewport({ scale: 1 });
  const canvas = await renderPage(doc, index, (width * (window.devicePixelRatio > 1 ? 2 : 1)) / base.width);
  const blob = await canvasBlob(canvas, 'image/jpeg', 0.8);
  freeCanvas(canvas);
  return URL.createObjectURL(blob);
}

export interface RenderedImage { name: string; blob: Blob }

/** PDF -> images. `dpi` 72 is the PDF's own size; 150 suits screens, 300 suits print. */
export async function pdfToImages(
  file: File, opts: { pages: number[]; format: 'png' | 'jpeg'; dpi: number; quality?: number },
  onProgress?: (done: number, total: number) => void,
): Promise<RenderedImage[]> {
  const doc = await openPdf(file);
  const base = baseName(file.name);
  const ext = opts.format === 'png' ? 'png' : 'jpg';
  const pad = String(doc.numPages).length;
  const out: RenderedImage[] = [];
  try {
    for (let i = 0; i < opts.pages.length; i++) {
      const p = opts.pages[i];
      const canvas = await renderPage(doc, p, opts.dpi / 72);
      const blob = await canvasBlob(canvas, `image/${opts.format}`, opts.format === 'jpeg' ? (opts.quality ?? 0.9) : undefined);
      freeCanvas(canvas);
      out.push({ name: `${base}-page-${String(p + 1).padStart(pad, '0')}.${ext}`, blob });
      onProgress?.(i + 1, opts.pages.length);
    }
  } finally { void doc.loadingTask.destroy(); }
  return out;
}

/* ───────────── Images -> PDF (pdf-lib) ───────────── */

export type PageSize = 'fit' | 'a4' | 'letter';
export type Orientation = 'auto' | 'portrait' | 'landscape';
const SIZES = { a4: [595.28, 841.89], letter: [612, 792] } as const;

/**
 * Decode an image the way the browser shows it (phone photos carry an EXIF rotation that
 * pdf-lib would ignore), then re-encode: PNG stays PNG so transparency and sharp text survive,
 * everything else becomes JPEG. `maxEdge` shrinks very large photos to keep the PDF small.
 */
async function normaliseImage(file: File, maxEdge: number | null): Promise<{ bytes: Uint8Array; png: boolean; w: number; h: number }> {
  let bmp: ImageBitmap;
  try { bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
  catch { throw new Error(`${file.name}: this image type can't be read by your browser. Save it as JPG or PNG and try again.`); }
  let { width: w, height: h } = bmp;
  const k = maxEdge && Math.max(w, h) > maxEdge ? maxEdge / Math.max(w, h) : 1;
  if (w * h * k * k > MAX_CANVAS_PIXELS) { const s = Math.sqrt(MAX_CANVAS_PIXELS / (w * h)); w = Math.floor(w * s); h = Math.floor(h * s); }
  else { w = Math.round(w * k); h = Math.round(h * k); }
  const png = file.type === 'image/png' || /\.png$/i.test(file.name);
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  if (!png) { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h); }
  ctx.drawImage(bmp, 0, 0, w, h);
  bmp.close();
  const blob = await canvasBlob(canvas, png ? 'image/png' : 'image/jpeg', png ? undefined : 0.9);
  freeCanvas(canvas);
  return { bytes: new Uint8Array(await blob.arrayBuffer()), png, w, h };
}

async function addImagePage(doc: PDFDocument, file: File, opts: { size: PageSize; orientation: Orientation; margin: number; maxEdge: number | null }) {
  const img = await normaliseImage(file, opts.maxEdge);
  const embedded = img.png ? await doc.embedPng(img.bytes) : await doc.embedJpg(img.bytes);
  // Image pixels -> points at 96 dpi, so a "fit" page has a sensible physical size.
  const iw = (img.w * 72) / 96, ih = (img.h * 72) / 96;
  let pw: number, ph: number;
  if (opts.size === 'fit') { pw = iw + opts.margin * 2; ph = ih + opts.margin * 2; }
  else {
    const [a, b] = SIZES[opts.size];
    const landscape = opts.orientation === 'landscape' || (opts.orientation === 'auto' && img.w > img.h);
    [pw, ph] = landscape ? [b, a] : [a, b];
  }
  const page = doc.addPage([pw, ph]);
  const boxW = pw - opts.margin * 2, boxH = ph - opts.margin * 2;
  const s = Math.min(boxW / iw, boxH / ih, opts.size === 'fit' ? 1 : Infinity);
  const dw = iw * s, dh = ih * s;
  page.drawImage(embedded, { x: (pw - dw) / 2, y: (ph - dh) / 2, width: dw, height: dh });
}

export async function imagesToPdf(
  files: File[], opts: { size: PageSize; orientation: Orientation; margin: number; maxEdge: number | null },
  onProgress?: (done: number, total: number) => void,
): Promise<Blob> {
  const doc = await PDFDocument.create();
  for (let i = 0; i < files.length; i++) { await addImagePage(doc, files[i], opts); onProgress?.(i + 1, files.length); }
  return pdfBlob(await doc.save());
}

/* ───────────── Merge / split / organise (pdf-lib) ───────────── */

/** Join PDFs (and images, each as an A4 page) in the given order. */
export async function mergeFiles(files: File[], onProgress?: (done: number, total: number) => void): Promise<Blob> {
  const out = await PDFDocument.create();
  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    if (isPdf(f)) {
      const src = await loadLib(f);
      const pages = await out.copyPages(src, src.getPageIndices());
      pages.forEach((p) => out.addPage(p));
    } else {
      await addImagePage(out, f, { size: 'a4', orientation: 'auto', margin: 24, maxEdge: 2500 });
    }
    onProgress?.(i + 1, files.length);
  }
  return pdfBlob(await out.save());
}

/** One new PDF per group of 0-based page indexes. */
export async function splitPdf(file: File, groups: number[][]): Promise<Blob[]> {
  const src = await loadLib(file);
  const out: Blob[] = [];
  for (const g of groups) {
    const doc = await PDFDocument.create();
    (await doc.copyPages(src, g)).forEach((p) => doc.addPage(p));
    out.push(pdfBlob(await doc.save()));
  }
  return out;
}

export interface PagePlan { index: number; rotate: number }

/** Rebuild a PDF from a plan: pages in this order, each turned by `rotate` degrees (multiple of 90). Missing pages are deleted. */
export async function organisePdf(file: File, plan: PagePlan[]): Promise<Blob> {
  if (!plan.length) throw new Error('Keep at least one page');
  const src = await loadLib(file);
  const doc = await PDFDocument.create();
  const pages = await doc.copyPages(src, plan.map((p) => p.index));
  pages.forEach((page, i) => {
    const turn = plan[i].rotate;
    if (turn) page.setRotation(degrees((((page.getRotation().angle + turn) % 360) + 360) % 360));
    doc.addPage(page);
  });
  return pdfBlob(await doc.save());
}

/**
 * Wrap a page's existing drawing in q … Q before adding to it. Some PDFs leave the coordinate
 * system moved or scaled at the end of a page; without this, anything added would land in the wrong place.
 * Call once per page, before the first addition.
 */
export function isolatePage(doc: PDFDocument, page: PDFPage) {
  const start = doc.context.register(doc.context.contentStream([pushGraphicsState()]));
  const end = doc.context.register(doc.context.contentStream([popGraphicsState()]));
  page.node.wrapContentStreams(start, end);
}

export async function pageCount(file: File): Promise<number> {
  return (await loadLib(file)).getPageCount();
}

/* ───────────── Output helpers ───────────── */

export async function zipFiles(items: { name: string; blob: Blob }[]): Promise<Blob> {
  const zip = new JSZip();
  const used = new Set<string>();
  for (const it of items) {
    let n = it.name, k = 2;
    while (used.has(n)) n = it.name.replace(/(\.[^.]+)?$/, `-${k++}$1`);
    used.add(n);
    zip.file(n, it.blob);
  }
  return zip.generateAsync({ type: 'blob' });
}

export function downloadBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export function fmtBytes(b: number) {
  return b > 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.ceil(b / 1024))} KB`;
}
