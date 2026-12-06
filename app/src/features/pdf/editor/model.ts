/**
 * PDF editor data model. Every annotation is stored in "display points": the page as the
 * viewer sees it (after the page's own rotation), at 100% zoom, origin top-left, y down.
 * Export maps these to PDF user space with `toPdf`.
 */

export type FontKey = 'helv' | 'times' | 'courier';
export type RectStyle = 'whiteout' | 'highlight' | 'box';

interface Base { id: string; page: number }
export interface TextAnn extends Base { kind: 'text'; x: number; y: number; text: string; size: number; color: string; font: FontKey; bold: boolean }
export interface RectAnn extends Base { kind: 'rect'; style: RectStyle; x: number; y: number; w: number; h: number; color: string; stroke: number }
export interface LineAnn extends Base { kind: 'line'; x1: number; y1: number; x2: number; y2: number; color: string; stroke: number; arrow: boolean }
export interface PenAnn extends Base { kind: 'pen'; points: [number, number][]; color: string; stroke: number }
export interface ImageAnn extends Base { kind: 'image'; x: number; y: number; w: number; h: number; src: string }
export type Ann = TextAnn | RectAnn | LineAnn | PenAnn | ImageAnn;

export const uid = () => Math.random().toString(36).slice(2, 10);

/* ───────────── Fonts ───────────── */

export const FONT_CSS: Record<FontKey, string> = {
  helv: 'Helvetica, Arial, "Noto Sans Arabic", "Segoe UI", Tahoma, sans-serif',
  times: '"Times New Roman", Times, "Noto Naskh Arabic", serif',
  courier: '"Courier New", Courier, monospace',
};
export const FONT_LABEL: Record<FontKey, string> = { helv: 'Sans', times: 'Serif', courier: 'Mono' };
export const LINE_HEIGHT = 1.2;
/** Distance from the top of a line box (line-height 1.2) to the baseline, in ems, matching how browsers lay out these fonts. */
export const BASELINE: Record<FontKey, number> = { helv: 0.947, times: 0.937, courier: 0.867 };

export const cssFont = (a: Pick<TextAnn, 'size' | 'font' | 'bold'>, scale = 1) => `${a.bold ? 'bold ' : ''}${a.size * scale}px ${FONT_CSS[a.font]}`;

/** Characters the 14 standard PDF fonts can draw (WinAnsi). Anything else (Arabic, Urdu…) is exported as a picture of the text. */
export const isWinAnsi = (s: string) => /^[\n\x20-\x7E\xA0-\xFF\u20AC\u201A\u0192\u201E\u2026\u2020\u2021\u02C6\u2030\u0160\u2039\u0152\u017D\u2018\u2019\u201C\u201D\u2022\u2013\u2014\u02DC\u2122\u0161\u203A\u0153\u017E\u0178]*$/.test(s);
export const isRtl = (s: string) => /^[^A-Za-z\u00C0-\u024F]*[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/.test(s);

let measureCtx: CanvasRenderingContext2D | null = null;
/** Width/height of a text annotation in display points. */
export function measureText(a: Pick<TextAnn, 'text' | 'size' | 'font' | 'bold'>): { w: number; h: number } {
  measureCtx ??= document.createElement('canvas').getContext('2d');
  const lines = (a.text || ' ').split('\n');
  let w = 0;
  if (measureCtx) { measureCtx.font = cssFont(a); for (const l of lines) w = Math.max(w, measureCtx.measureText(l).width); }
  else w = Math.max(...lines.map((l) => l.length)) * a.size * 0.55;
  return { w: Math.ceil(w) + 2, h: lines.length * a.size * LINE_HEIGHT };
}

/* ───────────── Geometry ───────────── */

export interface Box { x: number; y: number; w: number; h: number }

export function bounds(a: Ann): Box {
  switch (a.kind) {
    case 'text': { const m = measureText(a); return { x: a.x, y: a.y, w: m.w, h: m.h }; }
    case 'rect': case 'image': return { x: a.x, y: a.y, w: a.w, h: a.h };
    case 'line': return { x: Math.min(a.x1, a.x2), y: Math.min(a.y1, a.y2), w: Math.abs(a.x2 - a.x1), h: Math.abs(a.y2 - a.y1) };
    case 'pen': {
      const xs = a.points.map((p) => p[0]), ys = a.points.map((p) => p[1]);
      const x = Math.min(...xs), y = Math.min(...ys);
      return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
    }
  }
}

export function moveBy(a: Ann, dx: number, dy: number): Ann {
  switch (a.kind) {
    case 'line': return { ...a, x1: a.x1 + dx, y1: a.y1 + dy, x2: a.x2 + dx, y2: a.y2 + dy };
    case 'pen': return { ...a, points: a.points.map(([x, y]) => [x + dx, y + dy] as [number, number]) };
    default: return { ...a, x: a.x + dx, y: a.y + dy };
  }
}

/** Drop points closer than `min` to the previous one, so long pen strokes stay light. */
export function thin(points: [number, number][], min = 0.8): [number, number][] {
  const out: [number, number][] = [];
  for (const p of points) {
    const q = out[out.length - 1];
    if (!q || Math.hypot(p[0] - q[0], p[1] - q[1]) >= min) out.push(p);
  }
  return out;
}

/** A PDF page's crop box (unrotated) and its /Rotate, as pdf-lib reports them. */
export interface PageGeom { bx: number; by: number; W: number; H: number; rotate: number }

/** Size of the page as displayed (rotation applied). */
export const displaySize = (g: PageGeom) => (g.rotate % 180 === 0 ? { w: g.W, h: g.H } : { w: g.H, h: g.W });

/** Display point (top-left origin, y down) -> PDF user-space point. */
export function toPdf(x: number, y: number, g: PageGeom): [number, number] {
  switch (((g.rotate % 360) + 360) % 360) {
    case 90: return [g.bx + y, g.by + x];
    case 180: return [g.bx + g.W - x, g.by + y];
    case 270: return [g.bx + g.W - y, g.by + g.H - x];
    default: return [g.bx + x, g.by + g.H - y];
  }
}

/* ───────────── Colours ───────────── */

export function hexToRgb01(hex: string): [number, number, number] {
  const h = hex.replace('#', '');
  const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h.padEnd(6, '0');
  const n = parseInt(full.slice(0, 6), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

export const SWATCHES = ['#111827', '#1d4ed8', '#dc2626', '#15803d', '#ea580c', '#7c3aed', '#ffffff'];
export const HIGHLIGHTS = ['#fde047', '#86efac', '#93c5fd', '#f9a8d4', '#fdba74'];
