import { describe, expect, it } from 'vitest';
import { lineProblems, newLine, pastedLines, resolveLines, type QuickShared } from './quickAdd';

const s: QuickShared = { category: 'Valves', family: 'Gate Valve', material: 'CS', brand: 'Velan', unit: 'PCS' };
const line = (k: number, o: Partial<ReturnType<typeof newLine>>) => ({ ...newLine(k), ...o });

describe('add products line by line', () => {
  it('names each line from the shared details and continues the code sequence', () => {
    const lines = [line(1, { size: '2"', details: '150#' }), line(2, { size: '3"' }), line(3, {}), line(4, { size: '4"', name: 'Custom', code: 'MY-1' })];
    const r = resolveLines(s, lines, ['CSGV2-004']);
    expect(r.map((x) => x.name)).toEqual(['Velan CS Gate Valve 2" 150#', 'Velan CS Gate Valve 3"', 'Velan CS Gate Valve', 'Custom']);
    expect(r.map((x) => x.code)).toEqual(['CSGV2-005', 'CSGV3-006', '', 'MY-1']);
  });

  it('stops duplicates and bad numbers, skips blank lines', () => {
    const lines = [line(1, { size: '2"' }), line(2, { size: '2"' }), line(3, {}), line(4, { size: '6"', bv: '-1' }), line(5, { size: '8"', code: 'OLD-1' }), line(6, { name: 'Existing one' })];
    const r = resolveLines(s, lines, []);
    expect(lineProblems(lines, r, [{ name: 'existing ONE', code: 'old-1' }])).toEqual([
      '', 'Same name as a line above', '', 'Price and stock must be 0 or more', 'Another product already uses this code', 'A product with this name already exists',
    ]);
  });

  it('reads rows pasted from Excel', () => {
    const got = pastedLines('1/2"\tSCH40\t1,250.50\t10\t\t5\n\n3/4"\n', 7);
    expect(got.map(({ key, size, details, price, bv, is, sw }) => ({ key, size, details, price, bv, is, sw }))).toEqual([
      { key: 7, size: '1/2"', details: 'SCH40', price: '1250.50', bv: '10', is: '', sw: '5' },
      { key: 8, size: '3/4"', details: '', price: '', bv: '', is: '', sw: '' },
    ]);
  });
});
