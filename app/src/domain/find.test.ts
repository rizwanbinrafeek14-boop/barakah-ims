import { describe, expect, it } from 'vitest';
import { EMPTY_FIND, findFromParams, findOptions, findToParams, matchesFind, sizeOf, standardsOf } from './find';

const p = (name: string, extra: Record<string, string | null> = {}) => ({ name, size: null, material: 'CS', category: 'Fittings', ...extra });

describe('find by', () => {
  it('reads the main size from the Size field or the name', () => {
    expect(sizeOf(p('CS CON RED S/80 BW ASTM A234 WPB 1 1/2"X1 1/4"'))).toBe('1 1/2"');
    expect(sizeOf(p('CS ELBOW 90° LR S/40 BW A234 WPB 3"'))).toBe('3"');
    expect(sizeOf(p('FCS HEX NIPPLE 3000 NPT A105 1/2"'))).toBe('1/2"'); // not "105 1/2"
    expect(sizeOf(p('BMI CAP 150 BIS NPT 11/2"'))).toBe('1 1/2"'); // typo for 1 1/2"
    expect(sizeOf(p('GI-UBOLT 10MM 2-1/2"'))).toBe('2 1/2"');
    expect(sizeOf(p('PVC BALL VALVE 3/4\''))).toBe('3/4"');
    expect(sizeOf(p('CS RED TEE S/40 BW ASTM A234 WPB 5"X 2 1/2"'))).toBe('5"');
    expect(sizeOf(p('PVC FLANGE 160 MM'))).toBe('160 MM');
    expect(sizeOf(p('Gate valve', { size: '1½"' }))).toBe('1 1/2"');
    expect(sizeOf(p('SS FLANGE WNRF 150 S/40 316 ANSI 2'))).toBe('2"');
    expect(sizeOf(p('BRASS BALL VALVE DONA- PN-25 BSPT 1 1/2'))).toBe('1 1/2"');
    expect(sizeOf(p('BRASS BALL VALVE BRUNO WOG 400 11/2'))).toBe('1 1/2"');
    expect(sizeOf(p('PVC PIPE SCH 40'))).toBe(null);
    expect(sizeOf(p('CS CON RED S/XXS BW A234 WPB3"X11/2"'))).toBe('3"');
    expect(sizeOf(p('BMI UNION 150 NPT3/8"'))).toBe('3/8"');
    expect(sizeOf(p('PVC ELBOW 90°SCH40  3/4"'))).toBe('3/4"');
    expect(sizeOf(p('CS ELBOW 45° LR S/40 BW ASTM A234 WPB 10"', { size: '10' }))).toBe('10"');
    expect(sizeOf(p('PVC COUPLING CL-5 160MM'))).toBe('160 MM');
    expect(sizeOf(p('PVC REDUCER 200 X 160 CL-5'))).toBe(null);
  });

  it('reads standards from the name', () => {
    expect(standardsOf('CS FLANGE SORF 150 ANSI A105 B16.5 2"')).toEqual(['ASTM A105', 'ASME B16.5', 'ANSI']);
    expect(standardsOf('CS ELBOW 90° LR S/40 BW ASTM A234 WPB 3"')).toEqual(['ASTM A234 WPB']);
    expect(standardsOf('GI KING NIPPLE BSPT 3"')).toEqual(['BSPT']);
    expect(standardsOf('BMI CAP 150 BIS NPT 1"')).toEqual(['NPT']);
  });

  it('matches by one way at a time, plus category', () => {
    const elbow = p('CS ELBOW 90° LR S/40 BW ASTM A234 WPB 3"');
    expect(matchesFind(elbow, { ...EMPTY_FIND, size: '3"' })).toBe(true);
    expect(matchesFind(elbow, { ...EMPTY_FIND, size: '2"' })).toBe(false);
    expect(matchesFind(elbow, { ...EMPTY_FIND, standard: 'ASTM A234 WPB' })).toBe(true);
    expect(matchesFind(elbow, { ...EMPTY_FIND, material: 'SS' })).toBe(false);
    expect(matchesFind(elbow, { ...EMPTY_FIND, text: 'elbow lr', size: '3"' })).toBe(true); // filters combine
    expect(matchesFind(elbow, { ...EMPTY_FIND, text: 'elbow lr', size: '2"' })).toBe(false);
    expect(matchesFind(elbow, { ...EMPTY_FIND, category: 'Valves' })).toBe(false);
  });

  it('offers only values products have, sizes in size order', () => {
    const o = findOptions([p('A 2"'), p('B 1/2" NPT'), p('C 1 1/2" NPT', { material: 'SS' })]);
    expect(o.sizes).toEqual(['1/2"', '1 1/2"', '2"']);
    expect(o.standards).toEqual(['NPT']);
    expect(o.materials).toEqual(['CS', 'SS']);
  });

  it('round-trips through the URL and reads old links', () => {
    const f = { ...EMPTY_FIND, size: '1 1/2"', category: 'Fittings' };
    expect(findFromParams(new URLSearchParams(findToParams(f)))).toEqual(f);
    expect(findFromParams(new URLSearchParams('q=elbow&category=Valves'))).toEqual({ ...EMPTY_FIND, text: 'elbow', category: 'Valves' });
    expect(findFromParams(new URLSearchParams('material=SS&q=valve')).material).toBe('SS');
  });
});
