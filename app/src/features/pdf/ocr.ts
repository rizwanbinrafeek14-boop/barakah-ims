/**
 * Scan to text. Each page is rendered at high resolution and read with Tesseract (served from /ocr,
 * so nothing is uploaded). The searchable PDF keeps every original page exactly as it was and adds an
 * invisible text layer over the words, so text can be searched, selected and copied.
 */
import { PDFDocument, StandardFonts, TextRenderingMode, degrees, popGraphicsState, pushGraphicsState, setTextRenderingMode, type PDFFont } from 'pdf-lib';
import { canvasBlob, freeCanvas, imagesToPdf, isPdf, isolatePage, openPdf, renderPage } from './pdf-core';
import { isWinAnsi, toPdf } from './editor/model';
import { geomOf } from './editor/export';

export type OcrLang = 'eng' | 'ara' | 'eng+ara';

export interface OcrWord { text: string; x: number; y: number; w: number; h: number }
export interface OcrPage { index: number; text: string; words: OcrWord[]; skipped: boolean; confidence: number }
export interface OcrResult { pages: OcrPage[]; source: File; pdf: Blob | null }

export type OcrProgress = (p: { page: number; pages: number; stage: string; pct: number }) => void;

/** Text the PDF already has on a page (pages that came from Word/Excel need no reading). */
async function existingText(doc: Awaited<ReturnType<typeof openPdf>>, index: number) {
  const tc = await (await doc.getPage(index + 1)).getTextContent();
  return tc.items.map((i) => ('str' in i ? i.str : '')).join(' ').trim();
}

/**
 * Turn photos into a PDF first, so photos and scans go through the same steps. Returns the render
 * scale to read at: ~300 dpi for PDFs, and the photo's own pixel size for photos (imagesToPdf "fit"
 * lays photos out at 96 dpi). Enlarging photos makes the letters too big for the reader.
 */
async function asPdf(files: File[]): Promise<{ file: File; scale: number }> {
  if (files.length === 1 && isPdf(files[0])) return { file: files[0], scale: 300 / 72 };
  const blob = await imagesToPdf(files, { size: 'fit', orientation: 'auto', margin: 0, maxEdge: 3000 });
  return { file: new File([blob], `${files[0].name.replace(/\.[^.]+$/, '')}.pdf`, { type: 'application/pdf' }), scale: 96 / 72 };
}

export async function runOcr(files: File[], opts: { lang: OcrLang; skipTextPages: boolean; makePdf: boolean }, onProgress: OcrProgress): Promise<OcrResult> {
  const { file: source, scale: readScale } = await asPdf(files);
  const doc = await openPdf(source);
  const pages: OcrPage[] = [];
  const n = doc.numPages;
  const { createWorker } = await import('tesseract.js');
  let current = 0;
  onProgress({ page: 1, pages: n, stage: 'Loading text reader', pct: 0 });
  const worker = await createWorker(opts.lang, 1, {
    workerPath: '/ocr/worker.min.js', corePath: '/ocr', langPath: '/ocr', gzip: true,
    logger: (m: { status: string; progress: number }) => {
      if (m.status === 'recognizing text') onProgress({ page: current + 1, pages: n, stage: 'Reading', pct: m.progress });
    },
  });
  try {
    for (current = 0; current < n; current++) {
      if (opts.skipTextPages) {
        const t = await existingText(doc, current);
        if (t.length > 20) { pages.push({ index: current, text: t, words: [], skipped: true, confidence: 100 }); continue; }
      }
      onProgress({ page: current + 1, pages: n, stage: 'Preparing page', pct: 0 });
      const canvas = await renderPage(doc, current, readScale);
      const base = (await doc.getPage(current + 1)).getViewport({ scale: 1 });
      const s = canvas.width / base.width;
      const png = await canvasBlob(canvas, 'image/png');
      freeCanvas(canvas);
      const { data } = await worker.recognize(png, {}, { text: true, blocks: true });
      const words: OcrWord[] = [];
      for (const b of data.blocks || []) for (const p of b.paragraphs) for (const l of p.lines) for (const w of l.words) {
        const text = w.text.trim();
        if (!text || w.confidence < 30) continue;
        words.push({ text, x: w.bbox.x0 / s, y: w.bbox.y0 / s, w: (w.bbox.x1 - w.bbox.x0) / s, h: (w.bbox.y1 - w.bbox.y0) / s });
      }
      pages.push({ index: current, text: data.text.trim(), words, skipped: false, confidence: Math.round(data.confidence) });
    }
  } finally {
    await worker.terminate();
    void doc.loadingTask.destroy();
  }
  const pdf = opts.makePdf ? await addTextLayer(source, pages) : null;
  return { pages, source, pdf };
}

/** Invisible text (render mode 3) over each recognised word, sized to cover it. */
export async function addTextLayer(source: File, pages: OcrPage[]): Promise<Blob> {
  const doc = await PDFDocument.load(await source.arrayBuffer());
  const font: PDFFont = await doc.embedFont(StandardFonts.Helvetica);
  const all = doc.getPages();
  for (const p of pages) {
    const page = all[p.index];
    const words = p.words.filter((w) => isWinAnsi(w.text));
    if (!page || !words.length) continue;
    isolatePage(doc, page);
    const g = geomOf(page);
    page.pushOperators(pushGraphicsState(), setTextRenderingMode(TextRenderingMode.Invisible));
    for (const w of words) {
      const unit = font.widthOfTextAtSize(w.text, 1);
      if (unit <= 0) continue;
      const size = Math.max(1, Math.min(w.w / unit, w.h * 1.6));
      const [x, y] = toPdf(w.x, w.y + w.h * 0.82, g);
      page.drawText(w.text, { x, y, size, font, rotate: degrees(g.rotate) });
    }
    page.pushOperators(popGraphicsState());
  }
  const bytes = await doc.save();
  return new Blob([bytes as BlobPart], { type: 'application/pdf' });
}
