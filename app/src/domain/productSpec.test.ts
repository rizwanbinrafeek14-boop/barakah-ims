import { describe, expect, it } from 'vitest';
import { mainImage, moveItem, withoutFields012 } from './productSpec';

describe('product editor helpers', () => {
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
});
