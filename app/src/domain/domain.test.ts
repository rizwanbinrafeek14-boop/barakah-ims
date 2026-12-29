import { describe, expect, it } from 'vitest';
import { nextSequenceCode, typeCode, materialCode } from './codes';
import { isLowStock, isCritical, movementQty, movementDelta, analyseMovements, movementColumns, reservedStock, reservedOf, shortages, storeStock, stockElsewhere, stockSheetRows, isOpeningMove } from './stock';
import { totals, lineTotal } from './money';
import { normalizeCat, isCatEnabled, parseCatMatrix, parseMaterials, catalogueMaterials, productsForCatalogue, parseBrands, brandsFor } from './catalogue';
import { normalizeQuotStatus } from './status';
import { companyInfo } from './companies';
import type { Product, Quotation, StockMovement } from './types';

const P = (o: Partial<Product>): Product => ({
  id: 'x', name: 'n', code: null, material: null, category: null, sub_type: null, unit: null, size: null, brand: null,
  description: null, price: 0, qty_bv: 0, qty_is: 0, qty_sw: 0, min_qty: null, photo_url: null, ...o,
});

describe('product codes', () => {
  it('continues the sequence for the same type prefix', () => {
    const r = nextSequenceCode({ material: 'CS', category: 'Valves', subtype: 'Gate Valve', size: '40' }, ['CSGV40-007', 'CSGV20-008', 'SSGV40-020', null]);
    expect(r).toEqual({ code: 'CSGV40-009', previous: 8 });
  });
  it('starts at 001 for a new series', () => {
    expect(nextSequenceCode({ material: 'Brass', category: 'Valves', subtype: 'Ball Valve', size: '' }, [])?.code).toBe('BRSBV-001');
  });
  it('falls back to sub-type letters then category initials', () => {
    expect(typeCode('Valves', 'Knife Gate')).toBe('KNIF');
    expect(typeCode('Rods / Bars / Beams', '', true)).toBe('RBB');
    expect(typeCode('Rods / Bars / Beams', '')).toBe('');
  });
  it('returns null without material/category or type', () => {
    expect(nextSequenceCode({ material: '', category: '', subtype: '', size: '' }, [])).toBeNull();
  });
  it('unknown material uses first 3 letters', () => { expect(materialCode('Aluminium')).toBe('ALU'); });
});

describe('brands', () => {
  it('reads the saved list and offers each brand for its materials', () => {
    const b = parseBrands(JSON.stringify([{ name: 'HITACHI', logo: 'h.png', materials: ['BMI'] }, { name: ' BIS ', materials: [] }, { name: '' }, 'junk', { name: 'KITZ', materials: ['Brass'] }]));
    expect(b.map((x) => x.name)).toEqual(['HITACHI', 'BIS', 'KITZ']);
    expect(brandsFor(b, 'bmi').map((x) => x.name)).toEqual(['BIS', 'HITACHI']);
    expect(parseBrands('not json')).toEqual([]);
  });
});

describe('stock rules', () => {
  it('stock take sheet keeps every product holding stock, by category then name', () => {
    const p = (name: string, category: string | null, bv: number | null, is = 0, sw = 0) => ({ name, category, qty_bv: bv, qty_is: is, qty_sw: sw });
    const rows = stockSheetRows([p('Zed', 'Valves', 1), p('Empty', 'Valves', 0), p('Nulls', null, null), p('Owed', null, 0, -2), p('Abe', 'Valves', 0, 0, 3), p('Bolt', 'Bolts', 5)]);
    expect(rows.map((r) => r.name)).toEqual(['Bolt', 'Abe', 'Zed', 'Owed']);
  });

  it('low only when all three companies are under threshold', () => {
    expect(isLowStock(P({ qty_bv: 2, qty_is: 3, qty_sw: 9 }), 10)).toBe(true);
    expect(isLowStock(P({ qty_bv: 2, qty_is: 3, qty_sw: 10 }), 10)).toBe(false);
  });
  it('critical when any company under 5', () => {
    expect(isCritical(P({ qty_bv: 100, qty_is: 4, qty_sw: 100 }))).toBe(true);
    expect(isCritical(P({ qty_bv: 5, qty_is: 5, qty_sw: 5 }))).toBe(false);
  });
  it('reads qty or qty_change', () => {
    expect(movementQty({ qty: 7, qty_change: null })).toBe(7);
    expect(movementQty({ qty: null, qty_change: -4 })).toBe(4);
    expect(movementDelta({ type: 'out', qty: 3, qty_change: null })).toBe(-3);
    expect(movementDelta({ type: 'adjustment', qty: 3, qty_change: -3 })).toBe(-3);
    expect(movementDelta({ type: 'adjustment', qty: 3, qty_change: null })).toBe(0);
    expect(movementDelta({ type: 'transfer', qty: 3, qty_change: 3 })).toBe(3);
    expect(movementDelta({ type: 'transfer', qty: 3, qty_change: -3 })).toBe(-3);
    expect(movementColumns(-6)).toEqual({ qty: 6, qty_change: -6 });
  });
  it('counts each transfer once in analysis', () => {
    const now = Date.parse('2026-12-01T00:00:00Z');
    const prods = [P({ id: 'a', qty_bv: 30 }), P({ id: 'b' }), P({ id: 'c' })];
    const iso = '2026-11-25T00:00:00Z';
    const mv = (o: Partial<StockMovement>): StockMovement => ({ id: Math.random() + '', product_id: 'a', type: 'out', qty: null, qty_change: null, company: 'bv', reference: null, notes: null, created_by: null, created_at: iso, ...o });
    const { fast, slow, periodCount } = analyseMovements(prods, [
      mv({ type: 'out', qty: 30 }),
      mv({ type: 'transfer', qty: 10, qty_change: -10 }),
      mv({ type: 'transfer', qty: 10, qty_change: 10, company: 'is' }),
      mv({ product_id: 'b', type: 'in', qty: 5 }),
    ], 30, now);
    expect(periodCount).toBe(4);
    expect(fast[0].product.id).toBe('a');
    expect(fast[0].unitsOut).toBe(40);
    expect(fast[0].suggestedReorder).toBe(10); // 40/30*30 = 40 − 30 stock
    expect(slow.map((s) => s.product.id).sort()).toEqual(['b', 'c']);
  });
});

describe('money', () => {
  it('computes VAT totals', () => {
    expect(totals([{ qty: 2, unit_price: 10.5 }, { qty: '3', unit_price: '1.1' }], 15)).toEqual({ subtotal: 24.3, vat: 3.65, total: 27.95 });
    expect(lineTotal({ qty: null, unit_price: 5 })).toBe(0);
  });
});

describe('catalogue', () => {
  it('normalises legacy category names', () => {
    expect(normalizeCat('Pipe')).toBe('Pipes & Tubes');
    expect(normalizeCat(null)).toBe('Other');
    expect(normalizeCat('Valves')).toBe('Valves');
  });
  it('matrix defaults to enabled', () => {
    const m = parseCatMatrix('{"CS":{"Electrical":false}}');
    expect(isCatEnabled(m, 'CS', 'Electrical')).toBe(false);
    expect(isCatEnabled(m, 'CS', 'Valves')).toBe(true);
    expect(isCatEnabled(m, 'SS', 'Electrical')).toBe(true);
    expect(parseCatMatrix('not json')).toEqual({});
  });
  it('category pages filter on category', () => {
    const ps = [P({ id: '1', material: 'CS', category: 'Valves' }), P({ id: '2', material: 'CS', category: 'Clamps' })];
    expect(productsForCatalogue(ps, 'Clamps').map((p) => p.id)).toEqual(['2']);
    expect(productsForCatalogue(ps, 'CS').map((p) => p.id)).toEqual(['1', '2']);
  });
});

describe('status + companies', () => {
  it('maps approved to accepted', () => {
    expect(normalizeQuotStatus('approved')).toBe('accepted');
    expect(normalizeQuotStatus('weird')).toBe('draft');
  });
  it('settings override letterhead', () => {
    expect(companyInfo('bv', { name: 'Barakah Valves Co', cr: '111' }).nameEn).toBe('BARAKAH VALVES CO');
    expect(companyInfo('is').cr).toBe('2051162001');
    expect(companyInfo('bv').cr).toBe('2051234523');
    expect(companyInfo('bv').license).toBe('124074310150644');
  });
});

import { detectColumns, guessCategory, guessMaterial, guessSubtype, parseQty, splitThree, productIssues } from './importGuess';
describe('excel import heuristics', () => {
  it('finds header row below a title', () => {
    const rows = [['STOCK REPORT 2026'], [], ['S.No', 'Item Code', 'Description', 'Size', 'Qty', 'UOM']];
    expect(detectColumns(rows)).toEqual({ headerRow: 2, cols: { code: 1, name: 2, size: 3, qty: 4, unit: 5 } });
    expect(detectColumns([['a', 'b']])).toBeNull();
  });
  it('guesses material, category and sub-type', () => {
    expect(guessMaterial('SS316 Ball Valve 2"')).toBe('SS');
    expect(guessMaterial('anything', 'carbon steel')).toBe('CS');
    expect(guessCategory('GI Elbow 90 deg 1"')).toBe('Fittings');
    expect(guessCategory('Gate Valve 150#')).toBe('Valves');
    expect(guessSubtype('CS Gate Valve 150#', 'Valves')).toBe('Gate Valve');
    expect(guessSubtype('Seamless pipe sch40', 'Pipes & Tubes')).toBe('Seamless Pipe (SMLS)');
  });
  it('matches sub-types as whole words only', () => {
    expect(guessSubtype('CS Pipe Steel Sch40', 'Fittings')).toBe(null); // "steel" is not a Tee
    expect(guessSubtype('CS Equal Tees 2"', 'Fittings')).toBe('Tee');
  });
  it('finds products filed under the wrong material, category or sub-type', () => {
    const p = (name: string, sub_type: string | null, category = 'Fittings', material: string | null = 'CS') => ({ name, sub_type, category, material });
    const r = productIssues([
      p('CS CON RED S/80 BW ASTM A234 WPB 1 1/2"X1 1/4"', 'Elbow'),
      p('CS ELBOW 90° LR S/40 BW A234 WPB 3"', 'Elbow'),
      p('CS ELBOW 90° LR S/40 BW A234 WPB 4"', 'elbow '),
      p('Mystery part', 'Elbow'),
      p('CS Tee 2"', null),
      p('SS316 BALL VALVE 2"', 'Ball Valve', 'Fittings', 'CS'),
      p('CS SOCKET WELD ELBOW 3000#', 'Elbow', 'Forged Steel Fittings'), // overlapping category: fine
      p('CS ELBOW 90° LR 2"', 'Long Radius Elbow'), // more specific sub-type: fine
      p('CS SCREWED ELBOW 1"', 'Elbow'), // "screwed" is not a screw
      p('PRESSURE GAUGE 0-10 BAR', 'Pressure Gauge', 'Instruments', null),
    ]);
    expect(r.map((x) => [x.p.name.slice(0, 10), x.fix])).toEqual([
      ['CS CON RED', { sub_type: 'Con Red' }],
      ['CS Tee 2"', { sub_type: 'Tee' }],
      ['SS316 BALL', { material: 'SS', category: 'Valves' }],
    ]);
  });
  it('tidies sub-types from the real product list', () => {
    const p = (name: string, sub_type: string | null, category = 'Forged Steel Fittings', material = 'CS') => ({ name, sub_type, category, material });
    const r = productIssues([
      p('CS ELBOW 90° 3000 SW 1"', 'ELBOW 3000'),
      p('CS RED BUSHING 3000 NPT 1"X1/2"', 'RED BUSHING 3000'),
      p('CS RED TEE 3000 SW 1"X1/2"', 'RED TEE 3000'),
      p('BMI CAP 150 NPT 1/4"', 'CAP', 'Fittings', 'BMI'),
      p('SS FLANGE WNRF 150 S/40 316 ANSI 2', 'WELL NECK', 'Flanges', 'SS'),
      p('CS FLANGE THRD 150 ANSI 2"', 'Blind', 'Flanges'),
      p('CS FLANGE BLDRTJ 300 ANSI 4"', null, 'Flanges'),
      p('CS HALF COUPLING 3000 1"', 'HALF COUPLING 3000'), // a different item: kept
      p('GI UNION NPT 1"', 'UNION', 'Fittings', 'GI'), // standard, different case: fine
      p('BMI HEX NIPPLE 150 NPT 1/2"', null, 'Fittings', 'BMI'),
      p('PIPE CLEANER A65 1/2 KG', null, 'Other', 'CS'),
      p('CS PIPE SLEEVE S/80 3"X4"', 'PIPE SLEEVE', 'Fittings'),
      p('FSS ROUND PLUG 3000 316 1"', null, 'Valves', 'SS'),
      p('FSS WELDING BOSS 3000 NPT 316 1"', 'Swage Nipple', 'Valves', 'SS'),
      p('FCS WELDING BOSS 3000 NPT A105 1/2"', 'WELDING BOSS 3000'),
    ]);
    expect(r.map((x) => [x.p.name.slice(0, 14), x.fix])).toEqual([
      ['CS ELBOW 90° 3', { sub_type: 'Elbow' }],
      ['CS RED BUSHING', { sub_type: 'Bush' }],
      ['CS RED TEE 300', { sub_type: 'Reducer Tee' }],
      ['BMI CAP 150 NP', { sub_type: 'End Cap' }],
      ['SS FLANGE WNRF', { sub_type: 'Weld Neck' }],
      ['CS FLANGE THRD', { sub_type: 'Threaded' }],
      ['CS FLANGE BLDR', { sub_type: 'Blind' }],
      ['BMI HEX NIPPLE', { sub_type: 'Hex Nipple' }],
      ['FSS ROUND PLUG', { category: 'Forged Steel Fittings', sub_type: 'Plug' }],
      ['FSS WELDING BO', { category: 'Forged Steel Fittings', sub_type: 'Welding Boss' }],
      ['FCS WELDING BO', { sub_type: 'Welding Boss' }],
    ]);
  });
  it('knows reducer tees', () => {
    expect(guessSubtype('CS RED TEE S/40 BW ASTM A234 WPB 5"X 2 1/2"', 'Fittings')).toBe('Reducer Tee');
    expect(guessSubtype('CS Reducing Tee 4"x2"', 'Fittings')).toBe('Reducer Tee');
    expect(guessSubtype('CS EQUAL TEE 2"', 'Fittings')).toBe('Tee');
    expect(productIssues([{ name: 'CS RED TEE 5"X2 1/2"', sub_type: 'Reducer Tee', category: 'Fittings', material: 'CS' }])).toEqual([]);
  });
  it('treats CONC RED / CONCENTRIC REDUCER as Con Red and suggests the standard name', () => {
    const p = (name: string, sub_type: string | null) => ({ name, sub_type, category: 'Fittings', material: 'CS' });
    const r = productIssues([
      p('CS CONCENTRIC REDUCER S/40 BW 2"X1"', 'Con Red'),
      p('CS CONC RED S/40 BW 3"X2"', 'Elbow'),
      p('CS Eccentric Reducer 4"x3"', null),
      p('CS CON RED S/40 BW 2"X1"', 'Con Red'),
    ]);
    expect(r.map((x) => x.fix)).toEqual([
      { name: 'CS CON RED S/40 BW 2"X1"' },
      { sub_type: 'Con Red', name: 'CS CON RED S/40 BW 3"X2"' },
      { sub_type: 'Ecc Red', name: 'CS Ecc Red 4"x3"' },
    ]);
  });
  it('parses quantities and splits evenly', () => {
    expect(parseQty('1,250')).toBe(1250);
    expect(parseQty('abc')).toBe(0);
    expect(splitThree(10)).toEqual([4, 3, 3]);
    expect(splitThree(2)).toEqual([1, 1, 0]);
  });
});

import { zatcaTLV } from './zatca';
describe('ZATCA QR', () => {
  it('matches the reference TLV encoding', () => {
    expect(zatcaTLV({ seller: 'Bobs Records', vatNumber: '310122393500003', timestamp: '2022-04-25T15:30:00Z', total: 1000, vat: 150 }))
      .toBe('AQxCb2JzIFJlY29yZHMCDzMxMDEyMjM5MzUwMDAwMwMUMjAyMi0wNC0yNVQxNTozMDowMFoEBzEwMDAuMDAFBjE1MC4wMA==');
  });
  it('counts UTF-8 bytes for Arabic names', () => {
    const b = atob(zatcaTLV({ seller: 'شركة', vatNumber: '3', timestamp: 't', total: 1, vat: 0 }));
    expect(b.charCodeAt(0)).toBe(1); expect(b.charCodeAt(1)).toBe(8); // 4 Arabic letters × 2 bytes
  });
});

describe('reserved stock', () => {
  const q = (id: string, status: string, lines: [string | null, number][], company = 'bv') =>
    ({ id, status, company, quotation_lines: lines.map(([product_id, qty]) => ({ product_id, qty })) }) as unknown as Quotation;
  const quotes = [
    q('a', 'accepted', [['p1', 5], ['p2', 1], [null, 9]]),
    q('b', 'approved', [['p1', 3]], 'is'),          // old mobile spelling counts as accepted
    q('c', 'sent', [['p1', 100]]),                   // not accepted yet: holds nothing
    q('d', 'accepted', [['p1', 7]]),                 // invoiced with stock deducted: released
    q('e', 'accepted', [['p1', 2]]),                 // its invoice was voided: still held
  ];
  const r = reservedStock(quotes, [
    { quotation_id: 'd', status: 'issued', stock_deducted: true },
    { quotation_id: 'e', status: 'void', stock_deducted: true },
  ]);
  it('sums accepted, un-invoiced lines per company', () => {
    expect(reservedOf(r, 'p1', 'bv')).toBe(7);
    expect(reservedOf(r, 'p1', 'is')).toBe(3);
    expect(reservedOf(r, 'p1')).toBe(10);
    expect(reservedOf(r, 'p2')).toBe(1);
    expect(reservedOf(r, 'nope')).toBe(0);
  });
  it('flags a new quotation that needs more than is free', () => {
    const products = [{ id: 'p1', name: 'Valve', qty_bv: 10, qty_is: 0, qty_sw: 0 }, { id: 'p2', name: 'Pipe', qty_bv: 50, qty_is: 0, qty_sw: 0 }] as Product[];
    const out = shortages(q('new', 'sent', [['p1', 2], ['p1', 2], ['p2', 5]]), products, r);
    expect(out.map((x) => [x.p.id, x.need, x.free])).toEqual([['p1', 4, 3]]); // 10 on hand − 7 reserved = 3
  });
});

describe('store stock', () => {
  it('sums each store, counts stores with stock and points to another store when one has none', () => {
    const s = storeStock([{ qty_bv: 100, qty_is: 0, qty_sw: 50 }, { qty_bv: 20, qty_is: 0, qty_sw: 30 }]);
    expect(s.per).toEqual([{ co: 'bv', qty: 120 }, { co: 'is', qty: 0 }, { co: 'sw', qty: 80 }]);
    expect(s.total).toBe(200); expect(s.stores).toBe(2);
    expect(stockElsewhere(s.per, 'is')).toEqual({ co: 'bv', qty: 120 });
    expect(stockElsewhere(s.per, 'bv')).toBeNull();
    expect(stockElsewhere(storeStock([]).per, 'bv')).toBeNull();
  });
});

describe('materials list', () => {
  it('adds the saved ones after the built-in, without repeats or junk', () => {
    const m = parseMaterials('["Duplex 2205", " cs ", "", 5, "Inconel", "duplex 2205"]');
    expect(m.slice(-2)).toEqual(['Duplex 2205', 'Inconel']);
    expect(m.filter((x) => x.toLowerCase() === 'cs')).toEqual(['CS']);
    expect(parseMaterials('not json')).toEqual(parseMaterials(undefined));
  });

  it('the catalogue lists added materials after the built-in ones, before the product groups', () => {
    const keys = catalogueMaterials(parseMaterials('["Duplex 2205"]')).map(([k]) => k);
    expect(keys.indexOf('Duplex 2205')).toBe(keys.indexOf('HDPE') + 1);
    expect(keys.at(-1)).toBe('Gaskets');
    expect(keys.filter((k) => k === 'CS')).toHaveLength(1);
  });
});

describe('isOpeningMove', () => {
  it('keeps stock corrections as history even under an import label', () => {
    expect(isOpeningMove({ reference: 'Opening stock', notes: null })).toBe(true);
    expect(isOpeningMove({ reference: 'Excel import', notes: 'stock.xlsx' })).toBe(true);
    expect(isOpeningMove({ reference: 'Excel import', notes: 'stock.xlsx · Set to 4 (was 10)' })).toBe(false);
    expect(isOpeningMove({ reference: 'Excel update', notes: 'stock.xlsx · Set to 4 (was 10)' })).toBe(false);
    expect(isOpeningMove({ reference: 'Sale', notes: null })).toBe(false);
  });
});
