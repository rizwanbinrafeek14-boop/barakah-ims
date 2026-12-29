import { describe, expect, it } from 'vitest';
import { kgPerMetre, PIPES, SHAPES } from './steelWeight';

const kg = (key: string, dims: Record<string, number>, size = '', density = 7850) => kgPerMetre(SHAPES.find((s) => s.key === key)!, dims, size, density);

describe('steel weight', () => {
  it('matches the published ASME B36.10 pipe weights', () => {
    const published: [string, number, number][] = [['2"', 1, 5.44], ['6"', 1, 28.26], ['12"', 2, 132.08], ['10"', 3, 172.33], ['24"', 3, 808.22]];
    for (const [nps, sch, want] of published) expect(Math.abs(kg('pipe', { od: PIPES[nps][0], t: PIPES[nps][sch] })! / want - 1)).toBeLessThan(0.003);
  });
  it('works out plates, bars, angles and hollow sections', () => {
    expect(kg('plate', { w: 1000, t: 10 })).toBeCloseTo(78.5, 5);
    expect(kg('round', { d: 20 })).toBeCloseTo(2.466, 3);
    expect(kg('angle', { a: 50, t: 5 })).toBeCloseTo(3.73, 2);
    const shs = kg('shs', { w: 100, t: 5 })!; // EN 10219: 14.4, EN 10210: 14.7
    expect(shs).toBeGreaterThan(14.4);
    expect(shs).toBeLessThan(14.7);
  });
  it('reads standard sections from the table and scales by material', () => {
    expect(kg('ipe', {}, '200')).toBe(22.4);
    expect(kg('ipe', {}, '200', 7930)).toBeCloseTo(22.63, 2);
  });
  it('gives nothing for missing or impossible dimensions', () => {
    expect(kg('pipe', { od: 60.3, t: NaN })).toBeNull();
    expect(kg('pipe', { od: 60.3, t: 31 })).toBeNull();
    expect(kg('rhs', { w: 40, h: 100, t: 20 })).toBeNull();
    expect(kg('angle', { a: 50, t: -5 })).toBeNull();
    expect(kg('ipe', {}, '')).toBeNull();
  });
});
