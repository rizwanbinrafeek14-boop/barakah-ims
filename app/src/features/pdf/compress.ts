/**
 * Compress PDF.
 * - "keep" mode re-encodes the pictures inside the PDF (smaller and lower quality) and leaves text,
 *   lines and fonts untouched, so the text stays sharp and selectable.
 * - "scan" mode redraws every page as a JPEG: the smallest result for scanned paperwork, but text
 *   becomes part of the picture (run Scan to text afterwards to make it searchable again).
 */
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber, PDFRawStream, PDFRef, decodePDFRawStream } from 'pdf-lib';
import { canvasBlob, freeCanvas, openPdf, renderPage } from './pdf-core';

export type CompressLevel = 'light' | 'balanced' | 'strong';
export const LEVELS: Record<CompressLevel, { label: string; hint: string; maxEdge: number; quality: number; dpi: number }> = {
  light: { label: 'Light', hint: 'Best quality, smaller saving', maxEdge: 2600, quality: 0.82, dpi: 150 },
  balanced: { label: 'Balanced', hint: 'Good for email and WhatsApp', maxEdge: 1800, quality: 0.7, dpi: 120 },
  strong: { label: 'Strong', hint: 'Smallest file, lower quality', maxEdge: 1200, quality: 0.55, dpi: 96 },
};

export interface CompressResult { blob: Blob; before: number; after: number; images: number; recompressed: number }

const name = (d: PDFDict, key: string) => { const v = d.get(PDFName.of(key)); return v instanceof PDFName ? v.decodeText() : undefined; };
const num = (d: PDFDict, key: string) => { const v = d.get(PDFName.of(key)); return v instanceof PDFNumber ? v.asNumber() : undefined; };

/** Number of colour channels for the colour spaces we can safely re-encode (RGB / grey, plain or ICC). */
function channels(doc: PDFDocument, d: PDFDict): 1 | 3 | null {
  let cs = d.get(PDFName.of('ColorSpace'));
  if (cs instanceof PDFRef) cs = doc.context.lookup(cs);
  if (cs instanceof PDFName) { const n = cs.decodeText(); return n === 'DeviceRGB' ? 3 : n === 'DeviceGray' ? 1 : null; }
  if (cs instanceof PDFArray && cs.size() === 2 && cs.get(0) instanceof PDFName && (cs.get(0) as PDFName).decodeText() === 'ICCBased') {
    const icc = doc.context.lookup(cs.get(1));
    const dict = icc instanceof PDFRawStream ? icc.dict : null;
    const n = dict ? num(dict, 'N') : undefined;
    return n === 3 ? 3 : n === 1 ? 1 : null;
  }
  return null;
}

async function decodeToBitmap(doc: PDFDocument, s: PDFRawStream): Promise<ImageBitmap | null> {
  const d = s.dict;
  if (d.get(PDFName.of('ImageMask')) || d.get(PDFName.of('Mask')) || d.get(PDFName.of('Decode'))) return null;
  if (num(d, 'BitsPerComponent') !== 8) return null;
  const filter = d.get(PDFName.of('Filter'));
  const f = filter instanceof PDFName ? filter.decodeText() : filter instanceof PDFArray && filter.size() === 1 ? (filter.get(0) as PDFName).decodeText?.() : filter ? 'other' : 'none';
  const ch = channels(doc, d);
  if (!ch) return null;
  const w = num(d, 'Width'), h = num(d, 'Height');
  if (!w || !h) return null;

  if (f === 'DCTDecode') {
    try { return await createImageBitmap(new Blob([s.contents as BlobPart], { type: 'image/jpeg' })); } catch { return null; }
  }
  if (f === 'FlateDecode' || f === 'none') {
    const parms = d.get(PDFName.of('DecodeParms'));
    if (parms instanceof PDFDict && (num(parms, 'Predictor') ?? 1) > 1) return null; // predictors aren't decoded here
    let raw: Uint8Array;
    try { raw = f === 'none' ? s.contents : decodePDFRawStream(s).decode(); } catch { return null; }
    if (raw.length < w * h * ch) return null;
    const rgba = new Uint8ClampedArray(w * h * 4);
    for (let i = 0, j = 0; i < w * h; i++, j += ch) {
      const o = i * 4;
      if (ch === 3) { rgba[o] = raw[j]; rgba[o + 1] = raw[j + 1]; rgba[o + 2] = raw[j + 2]; }
      else { rgba[o] = rgba[o + 1] = rgba[o + 2] = raw[j]; }
      rgba[o + 3] = 255;
    }
    return createImageBitmap(new ImageData(rgba, w, h));
  }
  return null;
}

async function keepTextCompress(file: File, level: CompressLevel, onProgress: (done: number, total: number) => void): Promise<Omit<CompressResult, 'before' | 'after'> & { blob: Blob }> {
  const { maxEdge, quality } = LEVELS[level];
  const doc = await PDFDocument.load(await file.arrayBuffer());
  const targets: [PDFRef, PDFRawStream][] = [];
  for (const [ref, obj] of doc.context.enumerateIndirectObjects()) {
    if (obj instanceof PDFRawStream && name(obj.dict, 'Subtype') === 'Image') targets.push([ref, obj]);
  }
  let recompressed = 0;
  for (let i = 0; i < targets.length; i++) {
    const [ref, s] = targets[i];
    onProgress(i + 1, targets.length);
    if (s.contents.length < 20_000) continue; // small pictures (logos, icons) aren't worth it
    const bmp = await decodeToBitmap(doc, s);
    if (!bmp) continue;
    const k = Math.min(1, maxEdge / Math.max(bmp.width, bmp.height));
    const w = Math.max(1, Math.round(bmp.width * k)), h = Math.max(1, Math.round(bmp.height * k));
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);
    ctx.drawImage(bmp, 0, 0, w, h);
    bmp.close();
    const jpeg = new Uint8Array(await (await canvasBlob(c, 'image/jpeg', quality)).arrayBuffer());
    freeCanvas(c);
    if (jpeg.length > s.contents.length * 0.9) continue; // not worth replacing
    const d = s.dict;
    const dict: Record<string, unknown> = { Type: 'XObject', Subtype: 'Image', Width: w, Height: h, ColorSpace: 'DeviceRGB', BitsPerComponent: 8, Filter: 'DCTDecode' };
    for (const key of ['SMask', 'Interpolate', 'Intent', 'OC', 'Metadata']) { const v = d.get(PDFName.of(key)); if (v) dict[key] = v; }
    doc.context.assign(ref, doc.context.stream(jpeg, dict as Parameters<typeof doc.context.stream>[1]));
    recompressed++;
  }
  const bytes = await doc.save({ useObjectStreams: true });
  return { blob: new Blob([bytes as BlobPart], { type: 'application/pdf' }), images: targets.length, recompressed };
}

async function scanCompress(file: File, level: CompressLevel, onProgress: (done: number, total: number) => void): Promise<Blob> {
  const { dpi, quality } = LEVELS[level];
  const view = await openPdf(file);
  const out = await PDFDocument.create();
  try {
    for (let i = 0; i < view.numPages; i++) {
      const page = await view.getPage(i + 1);
      const vp = page.getViewport({ scale: 1 });
      const canvas = await renderPage(view, i, dpi / 72);
      const jpg = await out.embedJpg(new Uint8Array(await (await canvasBlob(canvas, 'image/jpeg', quality)).arrayBuffer()));
      freeCanvas(canvas);
      out.addPage([vp.width, vp.height]).drawImage(jpg, { x: 0, y: 0, width: vp.width, height: vp.height });
      onProgress(i + 1, view.numPages);
    }
  } finally { void view.loadingTask.destroy(); }
  return new Blob([(await out.save()) as BlobPart], { type: 'application/pdf' });
}

export async function compressPdf(file: File, opts: { mode: 'keep' | 'scan'; level: CompressLevel }, onProgress: (done: number, total: number) => void): Promise<CompressResult> {
  if (opts.mode === 'scan') {
    const blob = await scanCompress(file, opts.level, onProgress);
    return { blob, before: file.size, after: blob.size, images: 0, recompressed: 0 };
  }
  const r = await keepTextCompress(file, opts.level, onProgress);
  return { ...r, before: file.size, after: r.blob.size };
}
