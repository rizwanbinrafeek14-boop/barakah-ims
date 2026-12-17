import { describe, expect, it } from 'vitest';
import { cleanSpecs, duplicateOf, mainImage, moveItem, sizeCodeOf, sizeVariantOf, withoutFields012 } from './productSpec';
import type { Product } from './types';

describe('product editor helpers', () => {
  it('cleans spec rows', () => {
    expect(cleanSpecs([{ key: ' Seat ', value: ' PTFE ' }, { key: '', value: 'x' }, { key: 'Trim', value: ' ' }, { key: 'Seat', value: 'Metal' }])).toEqual({ Seat: 'Metal' });
  });
  it('moves an item and ignores bad indexes', () => {
    expect(moveItem(['a', 'b', 'c'], 2, 0)).toEqual(['c', 'a', 'b']);
    expect(moveItem(['a', 'b'], 0, 5)).toEqual(['a', 'b']);
  });
  it('main image is the first gallery image, not a drawing', () => {
    expect(mainImage([{ kind: 'drawing', file_url: 'd', photo_id: null }, { kind: 'gallery', file_url: 'g', photo_id: null }])).toBe('g');
    expect(mainImage([{ kind: 'drawing', file_url: 'd', photo_id: null }])).toBeNull();
  });
  it('drops 012 columns for an old database', () => {
    expect(withoutFields012({ name: 'x', specs: {}, standard: 'API 6D', archived_at: null })).toEqual({ name: 'x' });
  });
  it('duplicates without identity or stock', () => {
    const p = { id: '1', name: 'Gate Valve', code: 'GV-1', qty_bv: 5, qty_is: 2, qty_sw: 1, archived_at: 'x', created_at: 'y', specs: { Seat: 'PTFE' } } as unknown as Product;
    const d = duplicateOf(p);
    expect(d).toMatchObject({ name: 'Gate Valve (copy)', code: null, qty_bv: 0, qty_is: 0, qty_sw: 0, specs: { Seat: 'PTFE' } });
    expect(d).not.toHaveProperty('id');
    expect(d).not.toHaveProperty('archived_at');
  });
  it('reads size codes', () => {
    expect(sizeCodeOf('1" x 1/2"')).toBe('006');
    expect(sizeCodeOf('1-1/2"')).toBe('008');
    expect(sizeCodeOf('1 1/2 inch')).toBe('008');
    expect(sizeCodeOf('DN50')).toBeNull();
  });
  it('makes the same product in another size', () => {
    const p = { id: '1', name: 'CPVC REDUCER BUSH SCH80 1” x 3/4”', code: 'CPVCRB006-005', size: '1" x 3/4"', qty_bv: 9 } as unknown as Product;
    const codes = ['CPVCRB006-004', 'CPVCRB006-005', 'CPVCRB009-002', 'CSGV2-030'];
    expect(sizeVariantOf(p, '2" x 1"', codes)).toMatchObject({ name: 'CPVC REDUCER BUSH SCH80 2" x 1"', size: '2" x 1"', code: 'CPVCRB009-006', qty_bv: 0 });
    // no size code in the item code: keep it, continue the sequence
    const cap = { id: '2', name: 'BMI CAP 150 NPT 1/2"', code: 'BICAP150-003', size: '1/2"' } as unknown as Product;
    expect(sizeVariantOf(cap, '3/4"', ['BICAP150-001', 'BICAP150-003'])).toMatchObject({ name: 'BMI CAP 150 NPT 3/4"', code: 'BICAP150-004' });
    // no code at all: left empty for the Next button
    expect(sizeVariantOf({ ...cap, code: null }, '1"', [])).toMatchObject({ code: null });
  });
});
