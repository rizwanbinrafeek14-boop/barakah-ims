/**
 * Writes editor annotations into the original PDF with pdf-lib. Latin text becomes real,
 * searchable PDF text; text the standard fonts can't draw (Arabic and other scripts) is
 * drawn by the browser — which shapes and orders it correctly — and embedded as a sharp image.
 */
import { BlendMode, PDFDocument, StandardFonts, degrees, rgb, type PDFFont, type PDFImage, type PDFPage } from 'pdf-lib';
import {
  BASELINE, LINE_HEIGHT, cssFont, hexToRgb01, isRtl, isWinAnsi, measureText, toPdf,
  type Ann, type FontKey, type PageGeom, type TextAnn,
} from './model';
import { isolatePage } from '../pdf-core';

const STD: Record<FontKey, [StandardFonts, StandardFonts]> = {
  helv: [StandardFonts.Helvetica, StandardFonts.HelveticaBold],
  times: [StandardFonts.TimesRoman, StandardFonts.TimesRomanBold],
  courier: [StandardFonts.Courier, StandardFonts.CourierBold],
};
const color = (hex: string) => rgb(...hexToRgb01(hex));
/** Pixels per point for text rendered as an image (≈ 290 dpi). */
const TEXT_IMG_SCALE = 4;

export function geomOf(page: PDFPage): PageGeom {
  const b = page.getCropBox();
  return { bx: b.x, by: b.y, W: b.width, H: b.height, rotate: ((page.getRotation().angle % 360) + 360) % 360 };
}

async function dataUrlBytes(src: string): Promise<{ bytes: Uint8Array; png: boolean }> {
  const blob = await (await fetch(src)).blob();
  return { bytes: new Uint8Array(await blob.arrayBuffer()), png: blob.type !== 'image/jpeg' };
}

function textToPng(a: TextAnn): Promise<Uint8Array> {
  const { w, h } = measureText(a);
  const s = TEXT_IMG_SCALE;
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(w * s); canvas.height = Math.ceil(h * s);
  const ctx = canvas.getContext('2d')!;
  ctx.font = cssFont(a, s);
  ctx.fillStyle = a.color;
  ctx.textBaseline = 'alphabetic';
  const rtl = isRtl(a.text);
  ctx.direction = rtl ? 'rtl' : 'ltr';
  ctx.textAlign = rtl ? 'right' : 'left';
  a.text.split('\n').forEach((line, i) => ctx.fillText(line, rtl ? canvas.width - s : s, (i * LINE_HEIGHT + BASELINE[a.font]) * a.size * s));
  return new Promise((res, rej) => canvas.toBlob(async (b) => (b ? res(new Uint8Array(await b.arrayBuffer())) : rej(new Error('Could not draw text'))), 'image/png'));
}

/** Draw an image so it appears upright at display box (x, y, w, h). */
function placeImage(page: PDFPage, img: PDFImage, g: PageGeom, x: number, y: number, w: number, h: number, opacity = 1) {
  const [px, py] = toPdf(x, y + h, g);
  page.drawImage(img, { x: px, y: py, width: w, height: h, rotate: degrees(g.rotate), opacity });
}

export async function exportAnnotations(file: File, anns: Ann[]): Promise<Blob> {
  const doc = await PDFDocument.load(await file.arrayBuffer());
  const pages = doc.getPages();
  const fonts = new Map<string, PDFFont>();
  const font = async (k: FontKey, bold: boolean) => {
    const name = STD[k][bold ? 1 : 0];
    if (!fonts.has(name)) fonts.set(name, await doc.embedFont(name));
    return fonts.get(name)!;
  };
  const images = new Map<string, PDFImage>();
  const image = async (src: string) => {
    if (!images.has(src)) {
      const { bytes, png } = await dataUrlBytes(src);
      images.set(src, png ? await doc.embedPng(bytes) : await doc.embedJpg(bytes));
    }
    return images.get(src)!;
  };

  const isolated = new Set<number>();
  for (const a of anns) {
    const page = pages[a.page];
    if (!page) continue;
    if (!isolated.has(a.page)) { isolatePage(doc, page); isolated.add(a.page); }
    const g = geomOf(page);
    const rot = degrees(g.rotate);

    switch (a.kind) {
      case 'rect': {
        const [px, py] = toPdf(a.x, a.y + a.h, g);
        const base = { x: px, y: py, width: a.w, height: a.h, rotate: rot };
        if (a.style === 'whiteout') page.drawRectangle({ ...base, color: color(a.color) });
        else if (a.style === 'highlight') page.drawRectangle({ ...base, color: color(a.color), opacity: 0.4, blendMode: BlendMode.Multiply });
        else page.drawRectangle({ ...base, borderColor: color(a.color), borderWidth: a.stroke });
        break;
      }
      case 'line': {
        const seg = (x1: number, y1: number, x2: number, y2: number) => {
          const [sx, sy] = toPdf(x1, y1, g), [ex, ey] = toPdf(x2, y2, g);
          page.drawLine({ start: { x: sx, y: sy }, end: { x: ex, y: ey }, thickness: a.stroke, color: color(a.color), lineCap: 1 });
        };
        seg(a.x1, a.y1, a.x2, a.y2);
        if (a.arrow) {
          const ang = Math.atan2(a.y2 - a.y1, a.x2 - a.x1), len = Math.max(8, a.stroke * 4);
          for (const d of [-0.5, 0.5]) seg(a.x2, a.y2, a.x2 - len * Math.cos(ang + d), a.y2 - len * Math.sin(ang + d));
        }
        break;
      }
      case 'pen': {
        const pts = a.points;
        if (pts.length === 1) {
          const [cx, cy] = toPdf(pts[0][0], pts[0][1], g);
          page.drawCircle({ x: cx, y: cy, size: a.stroke / 2, color: color(a.color) });
        }
        for (let i = 1; i < pts.length; i++) {
          const [sx, sy] = toPdf(pts[i - 1][0], pts[i - 1][1], g), [ex, ey] = toPdf(pts[i][0], pts[i][1], g);
          page.drawLine({ start: { x: sx, y: sy }, end: { x: ex, y: ey }, thickness: a.stroke, color: color(a.color), lineCap: 1 });
        }
        break;
      }
      case 'image': placeImage(page, await image(a.src), g, a.x, a.y, a.w, a.h); break;
      case 'text': {
        if (!a.text.trim()) break;
        if (isWinAnsi(a.text)) {
          const [px, py] = toPdf(a.x + 1, a.y + BASELINE[a.font] * a.size, g);
          page.drawText(a.text, { x: px, y: py, size: a.size, font: await font(a.font, a.bold), color: color(a.color), lineHeight: a.size * LINE_HEIGHT, rotate: rot });
        } else {
          const { w, h } = measureText(a);
          placeImage(page, await doc.embedPng(await textToPng(a)), g, a.x, a.y, Math.ceil(w * TEXT_IMG_SCALE) / TEXT_IMG_SCALE, Math.ceil(h * TEXT_IMG_SCALE) / TEXT_IMG_SCALE);
        }
        break;
      }
    }
  }
  const bytes = await doc.save();
  return new Blob([bytes as BlobPart], { type: 'application/pdf' });
}
