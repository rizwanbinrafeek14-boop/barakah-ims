import { describe, expect, it } from 'vitest';
import type { Product } from './types';
import { baseName, cardSlides, galleryByProduct, facetCounts, familyOf, groupProductTree, groupProducts, lineOf, similarProducts, sizeBuckets, sizeRank, typeOf, type ShopFilter } from './shop';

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
  });

  it('families: spelling, missing material and cards', () => {
    const k = (name: string, material: string | null = 'CPVC') => familyOf({ name, material, brand: null, size: null }).key;
    expect(k('CPVC MALE ADAPTOR S/80 1 1/4"')).toBe(k('CPVC MALE ADAPTER SCH80 1"'));
    expect(k('CPVC MALE ADAPTOR S/80 1 1/4"', null)).toBe(k('CPVC MALE ADAPTOR 1"'));
    expect(k('CPVC TEE 1"')).not.toBe(k('CPVC MALE ADAPTOR 1"'));
  });

  it('the product line is the name without its size or brand', () => {
    expect(lineOf({ name: 'CS CON RED S/80 BW A234 WPB 1 1/4"X1/2"', brand: null, size: null }).title).toBe('CS CON RED S/80 BW A234 WPB');
    expect(lineOf({ name: 'CS FLANGE WNRF 300 S/80 ANSI ASTM A105 B16.5 1/2"', brand: null, size: '1/2"' }).key).toBe('cs flange wnrf 300 s/80 a105 b16.5');
    expect(lineOf({ name: 'CS ELBOW 45° LR S/XXS BW A234 WPB 3"', brand: null, size: null }).title).toBe('CS ELBOW 45° LR S/XXS BW A234 WPB');
  });

  it('list tree: product, then brand, then schedule / type, sizes smallest first', () => {
    const c = (id: string, name: string, brand: string | null, size: string, sub = 'CAP') => p(id, { name, brand, size, material: 'BMI', sub_type: sub });
    const tree = groupProductTree([
      c('t', 'BMI EQL TEE 150 NPT CHINA', 'CHINA', '1"', 'EQUAL TEE'),
      c('a', 'BMI CAP 150 BIS NPT', 'BIS', '2"'),
      c('b', 'BMI CAP 150 BIS NPT', 'BIS', '1/2"'),
      c('c', 'BMI CAP 300 BIS NPT', 'BIS', '1"'),
      c('d', 'BMI CAP 150 CHINA NPT', 'CHINA', '1 1/2"'),
      c('e', 'BMI CAP 150 NPT', 'NO BRAND', '1/4"'),
    ], 'BMI');
    const show = (fs: { title: string; items: { id: string }[]; subs?: unknown[] }[]): unknown => fs.map((f) => [f.title, f.subs ? show(f.subs as never) : f.items.map((x) => x.id)]);
    expect(show(tree)).toEqual([
      ['CAP', [['BIS', [['150 NPT', ['b', 'a']], ['300 NPT', ['c']]]], ['CHINA', [['150 NPT', ['d']]]], ['', [['150 NPT', ['e']]]]]],
      ['EQUAL TEE', [['CHINA', [['150 NPT', ['t']]]]]],
    ]);
    // forged CS / malleable GI codes and the sub-category words are not part of the type
    expect(typeOf({ name: 'FCS RED TEE 3000 NPT A105 MEGA', material: 'CS', brand: 'MEGA', size: '3/4"X1/2"', sub_type: 'RED TEE' })).toBe('3000 NPT A105');
    expect(typeOf({ name: 'CS FLANGE SORF 900/1500 ANSI A105 B16.5', material: 'CS', brand: 'NO BRAND', size: '1"', sub_type: 'FLANGE - SLIP ON' })).toBe('SORF 900/1500 ANSI A105 B16.5');
  });

  it('similar products: replacements in the same size, then other sizes of the same item and material', () => {
    const v = (id: string, name: string, material: string, o: Partial<Product> = {}) => p(id, { name, material, category: 'Valves', sub_type: 'Gate Valve', ...o });
    const a = v('a', 'CS GATE VALVE 2" 150#', 'CS');
    const r = similarProducts(a, [a, v('ss', 'SS GATE VALVE 2"', 'SS', { qty_bv: 9 }), v('b0', 'CS GATE VALVE 2" 300#', 'CS'), v('b1', 'CS GATE VALVE 2" 600#', 'CS', { qty_is: 1 }),
      v('s4', 'CS GATE VALVE 4"', 'CS'), v('s3', 'CS GATE VALVE 3"', 'CS', { qty_sw: 2 }), v('ss3', 'SS GATE VALVE 3"', 'SS'), v('ball', 'CS BALL VALVE 2"', 'CS', { sub_type: 'Ball Valve' })]);
    expect(r.sameSize.map((x) => x.id)).toEqual(['b1', 'b0', 'ss']);
    expect(r.otherSizes.map((x) => x.id)).toEqual(['s3', 's4']);
    // a reducer's second size counts too, and a product with no size has no "same size"
    const red = (id: string, name: string, size: string | null = null) => p(id, { name, size, material: 'CS', sub_type: 'Con Red' });
    const q = [red('1', 'CS CON RED S/40 2"X1"'), red('2', 'CS CON RED S/80 2" X 1"'), red('3', 'CS CON RED S/40 2"X1/2"'), red('4', 'CS CON RED'), red('5', 'CS CON RED B')];
    expect(similarProducts(q[0], q).sameSize.map((x) => x.id)).toEqual(['2']);
    expect(similarProducts(q[3], q).sameSize).toEqual([]);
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

describe('product cards', () => {
  it('puts products an admin linked on one card, titled after the lead', () => {
    const gs = groupProducts([
      p('lead', { name: 'BMI 45° Elbow 1"', sub_type: '45° Elbow', category: 'Fittings', brand: 'BMI', card_id: 'lead' }),
      p('g', { name: 'GMI Street Elbow 1"', sub_type: 'Street Elbow', category: 'Fittings', brand: 'GMI', card_id: 'lead' }),
      p('x', { name: 'GMI Street Elbow 2"', sub_type: 'Street Elbow', category: 'Fittings', brand: 'GMI' }),
    ]);
    expect(gs).toHaveLength(2);
    const card = gs.find((g) => g.key === 'card:lead')!;
    expect(card.title).toBe('45° Elbow');
    expect(card.variants.map((v) => v.id).sort()).toEqual(['g', 'lead']);
    expect(card.brands).toEqual(['BMI', 'GMI']);
  });

  it('slides each variant\'s gallery images once, else its main photo', () => {
    const vs = [p('a', { name: 'A', brand: 'BMI', size: '1"', photo_url: 'a0' }), p('b', { name: 'B', photo_url: 'b0' }), p('c', { name: 'C' })];
    const imgs = [{ product_id: 'a', file_url: 'a1', kind: 'gallery' as const }, { product_id: 'a', file_url: 'a2', kind: 'gallery' as const },
      { product_id: 'a', file_url: 'd1', kind: 'drawing' as const }, { product_id: 'b', file_url: 'a1', kind: 'gallery' as const }];
    expect(cardSlides(vs, galleryByProduct(imgs))).toEqual([{ url: 'a1', label: 'BMI · 1"' }, { url: 'a2', label: 'BMI · 1"' }]);
    expect(cardSlides(vs).map((s) => s.url)).toEqual(['a0', 'b0']);
    expect(cardSlides([vs[0]])).toEqual([{ url: 'a0', label: undefined }]);
  });
});
