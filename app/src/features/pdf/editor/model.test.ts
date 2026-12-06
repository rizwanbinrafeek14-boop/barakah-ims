import { describe, expect, it } from 'vitest';
import { displaySize, hexToRgb01, isRtl, isWinAnsi, moveBy, thin, toPdf, type PageGeom } from './model';

const g = (rotate: number): PageGeom => ({ bx: 10, by: 20, W: 600, H: 800, rotate });

describe('toPdf', () => {
  it('maps display corners for an unrotated page', () => {
    expect(toPdf(0, 0, g(0))).toEqual([10, 820]);
    expect(toPdf(600, 800, g(0))).toEqual([610, 20]);
  });
  it('maps every rotation so the display corners hit the crop box corners', () => {
    for (const r of [90, 180, 270]) {
      const { w, h } = displaySize(g(r));
      const corners = [toPdf(0, 0, g(r)), toPdf(w, 0, g(r)), toPdf(w, h, g(r)), toPdf(0, h, g(r))].map((p) => p.join(',')).sort();
      expect(corners).toEqual(['10,20', '10,820', '610,20', '610,820']);
    }
  });
  it('treats -90 like 270', () => {
    expect(toPdf(5, 7, g(-90))).toEqual(toPdf(5, 7, g(270)));
  });
  it('swaps the display size on quarter turns', () => {
    expect(displaySize(g(90))).toEqual({ w: 800, h: 600 });
  });
});

describe('text helpers', () => {
  it('detects text the standard fonts cannot draw', () => {
    expect(isWinAnsi('Invoice #12 — Total: €1,200')).toBe(true);
    expect(isWinAnsi('شركة البركة')).toBe(false);
  });
  it('detects right-to-left text', () => {
    expect(isRtl('مرحبا')).toBe(true);
    expect(isRtl('123 مرحبا')).toBe(true);
    expect(isRtl('Hello مرحبا')).toBe(false);
  });
});

describe('geometry helpers', () => {
  it('moves lines and pen strokes', () => {
    expect(moveBy({ id: 'a', page: 0, kind: 'line', x1: 0, y1: 0, x2: 5, y2: 5, color: '#000', stroke: 1, arrow: false }, 2, 3)).toMatchObject({ x1: 2, y1: 3, x2: 7, y2: 8 });
    expect(moveBy({ id: 'b', page: 0, kind: 'pen', points: [[1, 1]], color: '#000', stroke: 1 }, 1, 1)).toMatchObject({ points: [[2, 2]] });
  });
  it('thins close points', () => {
    expect(thin([[0, 0], [0.1, 0], [2, 0]])).toEqual([[0, 0], [2, 0]]);
  });
  it('parses colours', () => {
    expect(hexToRgb01('#ff0000')).toEqual([1, 0, 0]);
    expect(hexToRgb01('#fff')).toEqual([1, 1, 1]);
  });
});
