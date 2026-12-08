import { describe, expect, it } from 'vitest';
import { cleanSpecs, duplicateOf, mainImage, moveItem, withoutFields012 } from './productSpec';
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
});
