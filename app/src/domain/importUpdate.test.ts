import { describe, expect, it } from 'vitest';
import type { Product } from './types';
import { detectColumns, importChanges } from './importGuess';

const p = { id: '1', name: 'CS FLANGE 2"', code: 'F-1', size: '2"', material: 'CS', category: 'Flanges', unit: 'PCS', brand: null, price: 50, qty_bv: 4, qty_is: 0, qty_sw: 1 } as unknown as Product;
const same = { name: 'CS FLANGE 2"', size: '2"', material: 'CS', category: 'Flanges', unit: 'PCS', brand: '', price: 50 };

describe('import updates', () => {
  it("reads this app's own export header, units in brackets and company stock columns included", () => {
    const head = ['Code', 'Name', 'Material', 'Category', 'Sub-type', 'Size', 'Brand', 'Unit', 'Barakah Valves', 'Iron Spring', 'Stable Way', 'Total Qty', 'Unit Price (SAR)', 'Stock Value (SAR)', 'Status'];
    expect(detectColumns([head])?.cols).toMatchObject({ code: 0, name: 1, material: 2, category: 3, size: 5, brand: 6, unit: 7, bv: 8, is: 9, sw: 10, qty: 11, price: 12 });
  });
  it('changes only what differs; empty cells and equal stock change nothing', () => {
    expect(importChanges(p, same, { bv: 4, is: 0, sw: 1 }).changed).toEqual([]);
    expect(importChanges(p, { ...same, unit: '', material: '', price: null }, null).changed).toEqual([]);
    const c = importChanges(p, { ...same, price: 55, brand: 'KSB' }, { bv: 10, is: 0, sw: 1 });
    expect(c.patch).toEqual({ brand: 'KSB', price: 55 });
    expect(c.stock).toEqual({ bv: 10, is: 0, sw: 1 });
    expect(c.changed).toEqual(['brand', 'price', 'stock']);
  });
});

describe('import sub-categories', () => {
  it('reads a Sub-type column and updates the sub-category of a saved product', () => {
    expect(detectColumns([['Code', 'Name', 'Category', 'Sub-type']])?.cols).toMatchObject({ category: 2, sub_type: 3 });
    expect(importChanges({ ...p, sub_type: 'Blind' } as Product, { ...same, sub_type: 'FLANGE - WELD NECK' }, null).patch).toEqual({ sub_type: 'FLANGE - WELD NECK' });
  });
});
