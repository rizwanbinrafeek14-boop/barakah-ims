import { describe, expect, it } from 'vitest';
import type { Product } from './types';
import { duplicateGroups, sameItemKey } from './duplicates';

const p = (id: string, o: Partial<Product>): Product => ({ id, name: '', code: null, material: null, category: null, sub_type: null, unit: 'PCS', size: null, brand: null, description: null, price: null, qty_bv: 0, qty_is: 0, qty_sw: 0, min_qty: null, photo_url: null, ...o });

describe('duplicates', () => {
  it('the same item under two codes, with or without the size saved', () => {
    const gs = duplicateGroups([
      p('a', { name: 'CPVC COUPLING S/80 1/2"', code: 'CPCUS80-004' }),
      p('b', { name: 'CPVC COUPLING S/80 1/2"', code: 'CPCU80-004', size: '1/2"' }),
      p('c', { name: 'CPVC COUPLING S/80 1"', code: 'CPCU80-006', size: '1"' }),
      p('d', { name: 'Gate Valve', size: '2"' }), p('e', { name: 'Gate Valve', size: '3"' }),
      p('f', { name: 'Other', code: 'cpcu80-006' }),
    ]);
    expect(gs.map((g) => [g.reason, g.items.map((x) => x.id)])).toEqual([['Same name and size', ['a', 'b']], ['Same code “CPCU80-006”', ['c', 'f']]]);
  });
  it('a size inside the name is not added twice, a different size is', () => {
    expect(sameItemKey({ name: 'Tee 1/2"', size: '1/2"' })).toBe(sameItemKey({ name: 'tee  1/2"' }));
    expect(sameItemKey({ name: 'Tee 1/2"', size: '1"' })).not.toBe(sameItemKey({ name: 'Tee 1/2"' }));
  });
});
