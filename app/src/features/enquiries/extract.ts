import { parseText, type EnquiryItem } from '@/domain/enquiryParse';
import { sb } from '@/lib/supabase';
import { errMsg } from '@/lib/utils';

export const isImage = (f: File) => f.type.startsWith('image/') || /\.(png|jpe?g|webp|bmp|gif|heic)$/i.test(f.name);
export const isPdf = (f: File) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name);
export const isSheet = (f: File) => /\.(xlsx|xls|csv)$/i.test(f.name);

export interface ExtractedItem extends EnquiryItem { unsure?: boolean }
export interface Extracted { items: ExtractedItem[]; client?: string | null; reference?: string | null; reply_by?: string | null; source: 'ai' | 'ocr'; notice?: string }

export interface SheetData { name: string; rows: unknown[][] }
export async function readSheets(file: File): Promise<SheetData[]> {
  const XLSX = await import('xlsx');
  const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' });
  return wb.SheetNames.map((name) => ({ name, rows: XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[name], { header: 1, blankrows: false, defval: '' }) })).filter((s) => s.rows.length);
}

const toBase64 = (buf: ArrayBuffer) => { let s = ''; const b = new Uint8Array(buf); for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); return btoa(s); };

/** Shrink phone photos (long side 2000px, JPEG) so they upload fast and read well. */
async function prepareImage(f: File): Promise<{ media_type: string; data: string }> {
  try {
    const bmp = await createImageBitmap(f);
    const k = Math.min(1, 2000 / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    const ctx = c.getContext('2d')!; ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height); ctx.drawImage(bmp, 0, 0, c.width, c.height);
    const blob: Blob = await new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('image'))), 'image/jpeg', 0.85));
    return { media_type: 'image/jpeg', data: toBase64(await blob.arrayBuffer()) };
  } catch {
    return { media_type: f.type || 'image/jpeg', data: toBase64(await f.arrayBuffer()) };
  }
}

async function viaAI(files: File[]): Promise<Extracted> {
  const payload = [];
  for (const f of files) payload.push(isPdf(f) ? { media_type: 'application/pdf', data: toBase64(await f.arrayBuffer()) } : await prepareImage(f));
  const { data, error } = await sb.functions.invoke('extract-enquiry', { body: { files: payload } });
  if (error) {
    const status = (error as { context?: Response }).context?.status;
    let msg = errMsg(error);
    try { const j = await (error as { context?: Response }).context?.json(); if (j?.message) msg = j.message; else if (j?.error) msg = j.error; } catch { /* keep msg */ }
    throw Object.assign(new Error(msg), { status });
  }
  return { items: data.items || [], client: data.client, reference: data.reference, reply_by: data.reply_by, source: 'ai' };
}

async function viaOcr(images: File[], onStatus: (s: string) => void): Promise<ExtractedItem[]> {
  const { createWorker } = await import('tesseract.js');
  let i = 0; const all: ExtractedItem[] = [];
  const worker = await createWorker('eng', 1, {
    workerPath: '/ocr/worker.min.js', corePath: '/ocr', langPath: '/ocr', gzip: true,
    logger: (m) => onStatus(m.status === 'recognizing text' ? `Basic reader: image ${i + 1}/${images.length}… ${Math.round(m.progress * 100)}%` : 'Loading basic text reader…'),
  });
  try { for (; i < images.length; i++) all.push(...parseText((await worker.recognize(images[i])).data.text).map((x) => ({ ...x, unsure: true }))); } finally { await worker.terminate(); }
  return all;
}

/** Photos / screenshots / PDFs → items. Uses AI vision when the Edge Function is deployed, else the built-in basic reader. */
export async function extractVisual(files: File[], onStatus: (s: string) => void): Promise<Extracted> {
  onStatus('Reading with AI…');
  try { return await viaAI(files); } catch (e) {
    const status = (e as { status?: number }).status; const why = errMsg(e);
    if (status === 403) throw new Error('Only managers and admins can read enquiries.', { cause: e });
    const images = files.filter(isImage);
    if (!images.length) throw new Error(`PDF reading needs the AI reader (${status === 404 || status === 501 || !status ? 'not set up yet — see DEPLOY.md' : why}). Take a screenshot of the PDF instead, or type the items.`, { cause: e });
    const notConfigured = status === 404 || status === 501 || !status;
    const items = await viaOcr(images, onStatus);
    return { items, source: 'ocr', notice: `${notConfigured ? 'The AI reader is not set up yet' : `AI reading failed (${why})`}, so the basic text reader was used. Check every line carefully.` };
  }
}
