import { describe, expect, it } from 'vitest';
import { matchScore, clearlyWrong } from './photoMatch';

describe('photo matching', () => {
  const elbow90ss = { name: 'Elbow 90 SS', sub_type: 'Elbow', material: 'SS' };
  it('matches same type/angle/material', () => { expect(matchScore('elbow 90 stainless steel', elbow90ss)).toBeGreaterThanOrEqual(5); });
  it('rejects wrong angle, type and material', () => {
    expect(matchScore('elbow 45 stainless', elbow90ss)).toBe(0);
    expect(matchScore('tee stainless', elbow90ss)).toBe(0);
    expect(matchScore('elbow 90 carbon steel', elbow90ss)).toBe(0);
  });
  it('tells eccentric from concentric reducers', () => {
    expect(matchScore('eccentric reducer', { name: 'Ecc Red CS', sub_type: 'Ecc Red', material: 'CS' })).toBeGreaterThan(0);
    expect(matchScore('eccentric reducer', { name: 'Con Red CS', sub_type: 'Con Red', material: 'CS' })).toBe(0);
  });
  it('never matches generic names', () => { expect(matchScore('image 7', elbow90ss)).toBe(0); expect(clearlyWrong('image 7', elbow90ss)).toBe(false); });
  it('flags wrong existing assignments', () => { expect(clearlyWrong('end cap black', elbow90ss)).toBe(true); });
});
