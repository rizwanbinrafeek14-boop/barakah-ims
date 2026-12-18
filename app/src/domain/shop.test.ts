import { describe, expect, it } from 'vitest';
import type { Product } from './types';
import { angleOf, baseName, cardSlides, galleryByProduct, facetCounts, familyOf, groupFamilies, groupProducts, lineOf, sizeBuckets, sizeRank, type ShopFilter } from './shop';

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

  it('sorts by the size in the name when the Size field is empty', () => {
    const names = ['BMI CAP 150 BIS NPT 1 1/2"', 'BMI CAP 150 BIS NPT 1/2"', 'BMI CAP 150 CH NPT 2"', 'BMI CAP 150 CH NPT 1"', 'BMI CAP 150 BIS NPT 3/4"', 'BMI CAP 150 BIS NPT 11/4"'];
    const [f] = groupFamilies(names.map((name, i) => p(String(i), { name, material: 'BMI', size: null })));
    expect(f.items.map((x) => x.name)).toEqual(['BMI CAP 150 BIS NPT 1/2"', 'BMI CAP 150 BIS NPT 3/4"', 'BMI CAP 150 CH NPT 1"', 'BMI CAP 150 BIS NPT 11/4"', 'BMI CAP 150 BIS NPT 1 1/2"', 'BMI CAP 150 CH NPT 2"']);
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

  it('elbows: one heading per angle, 45° before 90°, each by size', () => {
    const e = (id: string, name: string, size: string | null) => p(id, { name, material: 'CPVC', size });
    const [f] = groupFamilies([e('a', 'CPVC ELBOW 90° S/80 1/2"', '1/2"'), e('b', 'CPVC ELBOW S/80 90° BRASS THRD 3/4"', '3/4"'), e('c', 'CPVC ELBOW 45° S/80 3/4"', null), e('d', 'CPVC ELBOW 45° S/80 1/2"', '1/2"'), e('x', 'CPVC ELBOW S/80 1"', '1"')]);
    expect(f.subs!.map((s) => [s.title, s.items.map((x) => x.id)])).toEqual([['CPVC ELBOW 45°', ['d', 'c']], ['CPVC ELBOW 90°', ['a', 'b']], ['CPVC ELBOW', ['x']]]);
    // one angle only: no headings
    expect(groupFamilies([e('a', 'CPVC ELBOW 90° 1"', '1"'), e('b', 'CPVC ELBOW 90° 2"', '2"')])[0].subs).toBeUndefined();
    expect([angleOf('ELBOW 45 DEG 1"'), angleOf('22.5° BEND'), angleOf('CPVC TEE 1"')]).toEqual([45, 22.5, null]);
  });

  it('families: spelling, missing material and cards', () => {
    const k = (name: string, material: string | null = 'CPVC') => familyOf({ name, material, brand: null, size: null }).key;
    expect(k('CPVC MALE ADAPTOR S/80 1 1/4"')).toBe(k('CPVC MALE ADAPTER SCH80 1"'));
    expect(k('CPVC MALE ADAPTOR S/80 1 1/4"', null)).toBe(k('CPVC MALE ADAPTOR 1"'));
    expect(k('CPVC TEE 1"')).not.toBe(k('CPVC MALE ADAPTOR 1"'));
    const fs = groupFamilies([p('a', { name: 'CPVC SOCKET 1"', material: 'CPVC', card_id: 'a', sub_type: 'CPVC Coupling' }), p('b', { name: 'CPVC COUPLER 2"', material: 'CPVC', card_id: 'a', sub_type: 'CPVC Coupling' }), p('c', { name: 'CPVC SOCKET 2"', material: 'CPVC' })]);
    // the loose CPVC SOCKET 2" is the same line as the card's CPVC SOCKET 1", so it joins the card
    expect(fs.map((f) => [f.title, f.items.map((x) => x.id), f.subs])).toEqual([['CPVC Coupling', ['a', 'b', 'c'], undefined]]);
    const one = groupFamilies([p('a', { name: 'CPVC SOCKET 1"', material: 'CPVC', card_id: 'a', sub_type: 'CPVC Coupling' })]);
    expect([one[0].key, one[0].title, one[0].subs]).toEqual(['card:a', 'CPVC Coupling', undefined]);
  });

  it('schedule cards sit under one family: CS CON RED holds S/40, S/80 and S/XXS', () => {
    const r = (id: string, name: string, card: string | null) => p(id, { name, material: 'CS', size: null, card_id: card, sub_type: card && name.replace(/ \d.*$/, '') });
    const fs = groupFamilies([r('a', 'CS CON RED S/80 BW 2"X1"', 'c80'), r('b', 'CS CON RED S/40 BW 2"X1"', 'c40'), r('c', 'CS CON RED S/XXS BW ASTM A234 WPB 6"X5"', null), r('d', 'CS ECC RED S/160 BW 3"X2"', null), r('e', 'CS CON RED S/40 BW 3"X2"', 'c40')]);
    expect(fs.map((f) => [f.title, f.items.length])).toEqual([['CS CON RED', 4], ['CS ECC RED', 1]]);
    expect(fs[0].subs!.map((f) => [f.title, f.items.map((x) => x.id)])).toEqual([['CS CON RED S/40 BW', ['b', 'e']], ['CS CON RED S/80 BW', ['a']], ['CS CON RED', ['c']]]);
    expect(familyOf({ name: 'CPVC MALE ADAPTER SCH 80 1"', material: 'CPVC', brand: null, size: null }).title).toBe('CPVC MALE ADAPTER');
  });

  it('a product on no card joins the card of its line; the rest of a line get their own group', () => {
    expect(lineOf({ name: 'CS CON RED S/80 BW A234 WPB 1 1/4"X1/2"', brand: null, size: null }).title).toBe('CS CON RED S/80 BW A234 WPB');
    expect(lineOf({ name: 'CS FLANGE WNRF 300 S/80 ANSI ASTM A105 B16.5 1/2"', brand: null, size: '1/2"' }).key).toBe('cs flange wnrf 300 s/80 a105 b16.5');
    expect(lineOf({ name: 'CS ELBOW 45° LR S/XXS BW A234 WPB 3"', brand: null, size: null }).title).toBe('CS ELBOW 45° LR S/XXS BW A234 WPB');
    const c = (id: string, name: string, card: string | null, sub?: string) => p(id, { name, material: 'CS', size: null, card_id: card, sub_type: sub ?? null });
    const fs = groupFamilies([
      c('r1', 'CS CON RED S/80 BW A234 WPB 3/4"X1/2"', 'c80', 'CS CON RED S/80 BW'),
      c('r2', 'CS CON RED S/80 BW A234 WPB 2"X1 1/2"', 'c80', 'CS CON RED S/80 BW'),
      c('r3', 'CS CON RED S/80 BW A234 WPB 1 1/4"X1/2"', null), // same line as the card: joins it
      c('r4', 'CS CON RED S/80 BW ASTM A234 WPB 2 1/2"X1 1/2"', null), // ASTM spelt out: still the same line
      c('x1', 'CS CON RED S/XXS BW A234 WPB 2"X1"', null), // two of a line with no card: a group of their own
      c('x2', 'CS CON RED S/XXS BW A234 WPB 2"X1/2"', null),
      c('s1', 'CS CON RED S/160 BW A234 WPB 3"X2"', null), // alone: stays a single row
    ]);
    expect(fs).toHaveLength(1);
    expect(fs[0].subs!.map((f) => [f.title, f.items.map((x) => x.id).sort()])).toEqual([
      ['CS CON RED S/80 BW', ['r1', 'r2', 'r3', 'r4']], ['CS CON RED S/XXS BW A234 WPB', ['x1', 'x2']], ['CS CON RED', ['s1']],
    ]);
    // a family with no cards keeps one list (sizes from several brands sit together)
    expect(groupFamilies([c('a', 'CS CAP S/80 BW 1"', null), c('b', 'CS CAP S/40 BW 1"', null)])[0].subs).toBeUndefined();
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
