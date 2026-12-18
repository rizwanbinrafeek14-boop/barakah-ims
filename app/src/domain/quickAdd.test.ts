import { describe, expect, it } from 'vitest';
import { familyLink, familyStart, lineProblems, newLine, nextFamilyCode, pastedLines, resolveLines, type QuickShared } from './quickAdd';

const s: QuickShared = { category: 'Valves', family: 'Gate Valve', material: 'CS', unit: 'PCS' };
const line = (k: number, o: Partial<ReturnType<typeof newLine>>) => ({ ...newLine(k), ...o });

describe('add products line by line', () => {
  it('names each line from the shared details and continues the code sequence', () => {
    const lines = [line(1, { size: '2"' }), line(2, { size: '3"' }), line(3, {}), line(4, { size: '4"', name: 'Custom', code: 'MY-1' })];
    const r = resolveLines(s, lines, ['CSGV2-004']);
    expect(r.map((x) => x.name)).toEqual(['CS Gate Valve 2"', 'CS Gate Valve 3"', '', 'Custom']);
    expect(r.map((x) => x.code)).toEqual(['CSGV2-005', 'CSGV3-006', '', 'MY-1']);
  });

  it('stops duplicates and bad numbers, skips blank lines', () => {
    const lines = [line(1, { size: '2"' }), line(2, { size: '2"' }), line(3, {}), line(4, { size: '6"', qty: '-1' }), line(5, { size: '8"', code: 'OLD-1' }), line(6, { name: 'Existing one' })];
    const r = resolveLines(s, lines, []);
    expect(lineProblems(lines, r, [{ name: 'existing ONE', code: 'old-1' }])).toEqual([
      '', 'Same name as a line above', '', 'Price and stock must be 0 or more', 'Another product already uses this code', 'A product with this name already exists',
    ]);
  });

  it('writes class, schedule and brand into the name and numbers codes from the typed start', () => {
    const f = { ...s, material: 'CS', family: 'FLANGE WNRF', rating: '600', schedule: 'S/80', brand: 'BIS', codeStem: 'CSFLWN60080' };
    const r = resolveLines(f, [line(1, { size: '1/2"' }), line(2, { size: '1-1/2' }), line(3, { size: '30"' }), line(4, { size: '7"' })], ['CSFLWN60080-027']);
    expect(r).toEqual([
      { name: 'CS FLANGE WNRF 600 S/80 BIS 1/2"', code: 'CSFLWN60080-004' }, { name: 'CS FLANGE WNRF 600 S/80 BIS 1-1/2', code: 'CSFLWN60080-008' },
      { name: 'CS FLANGE WNRF 600 S/80 BIS 30"', code: 'CSFLWN60080-027' }, { name: 'CS FLANGE WNRF 600 S/80 BIS 7"', code: 'CSFLWN60080-028' }, // 7" is not on the chart: next free number
    ]);
  });

  it('does not repeat the material when the family starts with it', () => {
    expect(resolveLines({ ...s, material: 'BMI', family: 'BMI CAP', rating: '150', brand: 'HITACHI' }, [line(1, { size: '1/2"' })], [])[0].name).toBe('BMI CAP 150 HITACHI 1/2"');
  });

  it('gives each brand its own card under the same sub-category', () => {
    const ps = [
      { id: 'a', category: 'Fittings', sub_type: 'BMI CAP', brand: 'BIS', card_id: 'm' }, { id: 'b', category: 'Fittings', sub_type: 'BMI CAP', brand: 'CH', card_id: 'm' },
      { id: 'c', category: 'Fittings', sub_type: 'BMI CAP', brand: 'CHINA', card_id: 'k' }, { id: 'd', category: 'Fittings', sub_type: 'BMI CAP', brand: 'BIS', card_id: null },
    ];
    const f = (brand: string) => familyLink(ps, { category: 'Fittings', family: 'bmi cap', brand });
    expect(f('china')).toMatchObject({ cardId: 'k', newCard: false, subType: 'BMI CAP' });
    expect(f('BIS')).toMatchObject({ cardId: null, newCard: true, loose: ['d'] }); // card m mixes BIS and CH
    expect(f('')).toMatchObject({ cardId: 'm', newCard: false, count: 4 });
  });

  it('reads rows pasted from Excel', () => {
    const got = pastedLines('1/2"\t1,250.50\t10\n\n3/4"\n', 7);
    expect(got.map(({ key, size, price, qty }) => ({ key, size, price, qty }))).toEqual([
      { key: 7, size: '1/2"', price: '1250.50', qty: '10' },
      { key: 8, size: '3/4"', price: '', qty: '' },
    ]);
  });

  it('codes continue the sequence the family already uses', () => {
    const fam = ['BICT150-004', 'bict150-002', 'OLD1', null];
    expect(nextFamilyCode(fam, [...fam, 'BICT150-009', 'BICT1500-050'])).toBe('BICT150-010');
    expect(nextFamilyCode(['CSCRXXS-014-013'], ['CSCRXXS-014-013'])).toBe('CSCRXXS-014-014');
    expect(nextFamilyCode(['', 'ABC'], [])).toBeNull();
    const lines = [line(1, { size: '1"' }), line(2, {}), line(3, { size: '2"' })];
    expect(resolveLines(s, lines, fam, fam).map((x) => x.code)).toEqual(['BICT150-005', '', 'BICT150-006']);
  });

  it('joins the existing family: its spelling and its card', () => {
    const p = (sub_type: string, card_id: string | null, category = 'Fittings', archived_at: string | null = null) => ({ category, sub_type, card_id, archived_at });
    const all = [p('BMI Coupling 150', 'c1'), p('bmi coupling 150 ', 'c1'), p('BMI Coupling 150', null), p('BMI Coupling 150', 'c9', 'Fittings', 'x'), p('BMI Coupling 150', 'c2', 'Valves')];
    expect(familyLink(all, { category: 'Fittings', family: 'BMI COUPLING 150' })).toMatchObject({ count: 3, subType: 'BMI Coupling 150', cardId: 'c1' });
    expect(familyLink(all, { category: 'Fittings', family: 'New one' })).toMatchObject({ count: 0, subType: 'New one', cardId: null });
  });

  it('starts from a family of the products list', () => {
    const p = (sub_type: string | null, material = 'CPVC') => ({ category: 'Fittings', sub_type, material, unit: 'PCS' });
    const st = familyStart([p('Bush'), p('Bush'), p(null)], 'CPVC REDUCER BUSH');
    expect(st).toEqual({ category: 'Fittings', family: 'Bush', material: 'CPVC', unit: 'PCS', prefix: 'CPVC REDUCER BUSH' });
    expect(familyStart([p(null), p(null)], 'CPVC REDUCER BUSH').family).toBe('REDUCER BUSH');
    // names follow the list family, so new sizes land in it
    const s2 = { category: 'Fittings', family: 'Bush', material: 'CPVC', unit: 'PCS', prefix: 'CPVC REDUCER BUSH' };
    expect(resolveLines(s2, [line(1, { size: '2"' })], [])[0].name).toBe('CPVC REDUCER BUSH 2"');
  });
});
