import { describe, expect, it } from 'vitest';
import type { Product } from './types';
import { baseName, facetCounts, familyOf, groupFamilies, groupProducts, sizeBuckets, sizeRank, type ShopFilter } from './shop';

const p = (id: string, o: Partial<Product>): Product => ({ id, name: '', code: null, material: null, category: null, sub_type: null, unit: 'PCS', size: null, brand: null, description: null, price: null, qty_bv: 0, qty_is: 0, qty_sw: 0, min_qty: null, photo_url: null, ...o });
const none: ShopFilter = { q: '', category: '', materials: [], brands: [], sizes: [] };

describe('shop grouping', () => {
  it('strips brand, material and size from the name', () => {
    expect(baseName({ name: 'BMI Elbow 1" NPT', material: 'BMI', size: '1"', brand: null })).toBe('Elbow NPT');
    expect(baseName({ name: 'Bothwell Forged Union 1/2"', material: 'SS', size: '1/2"', brand: 'BOTHWELL' })).toBe('Forged Union');
  });

  it('groups one item across brands and materials, keeps other items apart', () => {
    const gs = groupProducts([
      p('a', { name: 'Forged 90° Elbow 1/2"', sub_type: 'Elbow', category: 'Forged Fittings', brand: 'BOTHWELL', material: 'CS', size: '1/2"', price: 12 }),
      p('b', { name: 'Forged 90° Elbow 1"', sub_type: 'Elbow', category: 'Forged Steel Fittings', brand: 'JD Delcorte', material: 'SS', size: '1"', price: 9 }),
      p('c', { name: 'Forged Union', category: 'Forged Steel Fittings', brand: 'BOTHWELL', material: 'SS', size: '1"' }),
    ]);
    expect(gs).toHaveLength(2);
    const elbow = gs.find((g) => g.title === 'Elbow')!;
    expect(elbow.brands).toEqual(['BOTHWELL', 'JD Delcorte']);
    expect(elbow.materials).toEqual(['CS', 'SS']);
    expect(elbow.minPrice).toBe(9);
    expect(gs.find((g) => g.title === 'Forged Union')!.minPrice).toBeNull();
  });

  it('orders inch sizes by value', () => {
    expect(['1"', '1/8"', '1-1/2"', '3/8x1/4"', 'M12'].sort((a, b) => sizeRank(a) - sizeRank(b))).toEqual(['1/8"', '3/8x1/4"', '1"', '1-1/2"', 'M12']);
  });

  it('counts a facet without filtering on itself', () => {
    const ps = [p('a', { material: 'CS', brand: 'X' }), p('b', { material: 'SS', brand: 'X' }), p('c', { material: 'SS', brand: 'Y' })];
    expect(facetCounts(ps, { ...none, materials: ['CS'] }, 'materials')).toEqual([['CS', 1], ['SS', 2]]);
    expect(facetCounts(ps, { ...none, materials: ['SS'] }, 'brands')).toEqual([['X', 1], ['Y', 1]]);
  });

  it('families group by material and the item words before the first number', () => {
    expect(familyOf({ name: 'BMI CAP 150 NPT 1/4"', material: 'BMI', brand: null, size: '1/4"' }).title).toBe('BMI CAP');
    expect(familyOf({ name: 'BMI CAP 150 BIS NPT 1"', material: 'BMI', brand: null, size: '1"' }).key).toBe(familyOf({ name: 'BMI CAP 150 NPT 1/4"', material: 'BMI', brand: null, size: null }).key);
    expect(familyOf({ name: 'CPVC TRUE UNION BALL VALVE 1/2"', material: 'CPVC', brand: null, size: '1/2"' }).title).toBe('CPVC TRUE UNION BALL VALVE');
    expect(familyOf({ name: 'GI ELBOW 1"', material: 'GI', brand: null, size: '1"' }).key).not.toBe(familyOf({ name: 'BMI ELBOW 1"', material: 'BMI', brand: null, size: '1"' }).key);
    const fs = groupFamilies([p('a', { name: 'BMI CAP 150 NPT 1"', material: 'BMI', size: '1"' }), p('b', { name: 'BMI CAP 150 BIS NPT 1/8"', material: 'BMI', size: '1/8"' }), p('c', { name: 'BMI TEE 1"', material: 'BMI', size: '1"' })]);
    expect(fs.map((f) => [f.title, f.items.map((x) => x.id)])).toEqual([['BMI CAP', ['b', 'a']], ['BMI TEE', ['c']]]);
  });

  it('one family and one size bucket per item, size and specs, whatever the brand', () => {
    const v = (id: string, name: string, brand: string | null, size: string) => p(id, { name, brand, material: 'Brass', size });
    const items = [
      v('k1', 'KITZ BRASS BALL VALVE 1"', 'KITZ', '1"'),
      v('c1', 'BRASS BALL VALVE 1" Crane', 'Crane', '1"'),
      v('k2', 'KITZ BRASS BALL VALVE 2"', 'KITZ', '2"'),
      v('h1', 'BRASS BALL VALVE PN40 1"', null, '1"'),
    ];
    expect(new Set(items.map((x) => familyOf(x).key)).size).toBe(1);
    expect(familyOf(items[0]).title).toBe('BRASS BALL VALVE');
    expect(sizeBuckets(items).map((b) => [b.title, b.items.map((x) => x.id)])).toEqual([
      ['BRASS BALL VALVE 1"', ['c1', 'k1']],
      ['BRASS BALL VALVE PN40 1"', ['h1']],
      ['BRASS BALL VALVE 2"', ['k2']],
    ]);
  });
});
