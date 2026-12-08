import { describe, expect, it } from 'vitest';
import { batches, planEdit, planRename, rangeIds } from './productEdit';
import type { Product } from './types';

const p = (id: string, o: Partial<Product> = {}): Product => ({
  id, name: id, code: null, material: 'CS', category: 'Fittings', sub_type: 'CAP', unit: 'PCS', size: null, brand: null,
  description: null, price: 10, qty_bv: 0, qty_is: 0, qty_sw: 0, min_qty: 0, photo_url: null, ...o,
});

describe('planEdit', () => {
  it('only lists products that change, with before and after', () => {
    const c = planEdit([p('a'), p('b', { material: 'SS' })], { material: 'SS' });
    expect(c).toEqual([{ id: 'a', name: 'a', before: { material: 'CS' }, after: { material: 'SS' } }]);
  });
  it('sets, clears and raises by percent', () => {
    const c = planEdit([p('a', { photo_url: 'x' }), p('b', { price: null })], { photo_url: null, price: { mode: 'pct', value: 10 } });
    expect(c[0].after).toEqual({ photo_url: null, price: 11 });
    expect(c[1]).toBeUndefined(); // no photo and no price: nothing to change
  });
  it('never makes a price negative', () => {
    expect(planEdit([p('a')], { price: { mode: 'pct', value: -150 } })[0].after.price).toBe(0);
  });
});

describe('planRename', () => {
  it('matches case-insensitively and trims', () => {
    const c = planRename([p('a', { sub_type: ' cap ' }), p('b', { sub_type: 'Tee' })], 'sub_type', 'CAP', 'End Cap');
    expect(c.map((x) => [x.id, x.after.sub_type])).toEqual([['a', 'End Cap']]);
  });
});

describe('batches', () => {
  it('groups identical patches and undoes each product back', () => {
    const c = planEdit([p('a', { price: 10 }), p('b', { price: 20 }), p('c', { price: 10 })], { category: 'Valves' });
    expect(batches(c, 'after')).toEqual([{ ids: ['a', 'b', 'c'], patch: { category: 'Valves' } }]);
    const undo = batches(planEdit([p('a', { price: 10 }), p('b', { price: 20 })], { price: { mode: 'set', value: 5 } }), 'before');
    expect(undo).toEqual([{ ids: ['a'], patch: { price: 10 } }, { ids: ['b'], patch: { price: 20 } }]);
  });
});

it('rangeIds covers both directions', () => {
  const l = ['a', 'b', 'c', 'd'].map((id) => ({ id }));
  expect(rangeIds(l, 'd', 'b')).toEqual(['b', 'c', 'd']);
});
