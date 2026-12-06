import { describe, expect, it } from 'vitest';
import { matchProduct, parseLine, parseRows, parseText, sizes } from './enquiryParse';

describe('enquiry parsing', () => {
  it('parses lines with qty and unit', () => {
    expect(parseLine('1. 2" Ball Valve SS 316 - 10 pcs')).toEqual({ desc: '2" Ball Valve SS 316', qty: 10, unit: 'PCS' });
    expect(parseLine('Elbow 90 deg CS 4 inch qty 25')).toMatchObject({ qty: 25 });
    expect(parseLine('Gate valve 3" 5 nos')).toMatchObject({ desc: 'Gate valve 3"', qty: 5 });
    expect(parseLine('Seamless pipe 6 inch 12 mtr')).toMatchObject({ qty: 12, unit: 'MTR' });
    expect(parseLine('Flange 150# 2"')).toMatchObject({ qty: 1 });
  });
  it('parses sheets with and without header', () => {
    const withHdr = [['Sr', 'Description', 'Qty', 'Unit'], [1, 'Ball valve 2" SS', 4, 'Nos'], ['', 'Total', 4, '']];
    expect(parseRows(withHdr)).toEqual([{ desc: 'Ball valve 2" SS', qty: 4, unit: 'PCS' }]);
    expect(parseRows([['Elbow 90 CS 4"', 10]])).toEqual([{ desc: 'Elbow 90 CS 4"', qty: 10, unit: 'PCS' }]);
  });
  it('parses ocr text and skips headings', () => { expect(parseText('Item Description Qty\n1 Tee CS 2" 6 pcs\nTotal')).toHaveLength(1); });
  it('normalises sizes', () => { expect([...sizes('2" and DN50 and 1/2 inch')]).toEqual(expect.arrayContaining(['2in', 'dn50', '1/2in'])); });
  it('matches the right product only', () => {
    const ps = [
      { id: 'a', name: 'Elbow 90 SS 2"', sub_type: 'Elbow', material: 'SS', size: '2"' },
      { id: 'b', name: 'Elbow 90 SS 4"', sub_type: 'Elbow', material: 'SS', size: '4"' },
      { id: 'c', name: 'Tee SS 2"', sub_type: 'Tee', material: 'SS', size: '2"' },
    ];
    expect(matchProduct('Elbow 90 deg stainless steel 2 inch', ps)?.product.id).toBe('a');
    expect(matchProduct('Gate valve 2"', ps)).toBeNull();
  });
});
