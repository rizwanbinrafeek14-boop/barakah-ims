// Stock take sheet: what the system held before the reset, as a printable A4 PDF. Loaded only when downloaded.
import { PDFDocument, StandardFonts, rgb, type PDFFont } from 'pdf-lib';
import type { Product } from '@/domain/types';
import { COMPANIES } from '@/domain/types';
import { COMPANY_NAMES } from '@/domain/companies';
import { qtyOf, stockSheetRows, totalQty } from '@/domain/stock';

const W = 595, H = 842, M = 36, ROW = 13, SIZE = 8.5;
// right edges of the number columns
const NUM = [430, 475, 520, 559];

export async function stockSheetPdf(products: Product[], when = new Date()): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const ok = new Map<string, boolean>();
  // the standard fonts only know WinAnsi; anything else (Arabic, emoji) prints as ?
  const safe = (t: string) => [...t].map((ch) => { if (!ok.has(ch)) { try { font.encodeText(ch); ok.set(ch, true); } catch { ok.set(ch, false); } } return ok.get(ch) ? ch : '?'; }).join('');
  const fit = (t: string, f: PDFFont, w: number) => { let s = safe(t); if (f.widthOfTextAtSize(s, SIZE) <= w) return s; while (s && f.widthOfTextAtSize(s + '...', SIZE) > w) s = s.slice(0, -1); return s + '...'; };

  const rows = stockSheetRows(products);
  const stamp = when.toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
  const pages: ReturnType<typeof doc.addPage>[] = [];
  let page = doc.addPage([W, H]); let y = 0;
  const text = (s: string, x: number, f = font, size = SIZE, color = rgb(0, 0, 0)) => page.drawText(s, { x, y, size, font: f, color });
  const right = (s: string, x: number, f = font) => text(s, x - f.widthOfTextAtSize(s, SIZE), f);
  const header = () => {
    pages.push(page); y = H - M;
    if (pages.length === 1) {
      text('Stock before stock take', M, bold, 15); y -= 16;
      text(`${stamp}  -  ${rows.length} products holding stock`, M, font, 9, rgb(0.35, 0.35, 0.35)); y -= 20;
    }
    text('Code', M, bold); text('Product', 118, bold); text('Unit', 372, bold);
    ['BV', 'IS', 'SW', 'Total'].forEach((h, i) => right(h, NUM[i], bold));
    y -= 4; page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 0.6 }); y -= ROW - 2;
  };
  const room = (n: number) => { if (y - n * ROW < M + 14) { page = doc.addPage([W, H]); header(); } };
  header();

  let cat: string | undefined;
  for (const p of rows) {
    const c = p.category || 'No category';
    if (c !== cat) { room(2); y -= 3; text(fit(c, bold, W - 2 * M), M, bold); y -= ROW; cat = c; }
    room(1);
    text(fit(p.code || '', font, 78), M); text(fit(p.name, font, 250), 118); text(fit(p.unit || '', font, 40), 372);
    [...COMPANIES.map((co) => qtyOf(p, co)), totalQty(p)].forEach((q, i) => right(q ? q.toLocaleString('en-US') : '-', NUM[i], i === 3 ? bold : font));
    y -= ROW;
  }

  room(COMPANIES.length + 3);
  y -= 2; page.drawLine({ start: { x: M, y: y + ROW - 3 }, end: { x: W - M, y: y + ROW - 3 }, thickness: 0.6 });
  const sums = COMPANIES.map((co) => rows.reduce((a, p) => a + qtyOf(p, co), 0));
  text('Total units', 118, bold); [...sums, sums.reduce((a, b) => a + b, 0)].forEach((q, i) => right(q.toLocaleString('en-US'), NUM[i], bold)); y -= ROW * 1.6;
  COMPANIES.forEach((co, i) => { text(`${co.toUpperCase()} = ${COMPANY_NAMES[co]}: ${sums[i].toLocaleString('en-US')} units`, M); y -= ROW; });

  pages.forEach((pg, i) => { const s = `Page ${i + 1} of ${pages.length}`; pg.drawText(s, { x: W - M - font.widthOfTextAtSize(s, 8), y: M - 16, size: 8, font, color: rgb(0.45, 0.45, 0.45) }); });
  return doc.save();
}
