import { describe, expect, it } from 'vitest';
import { baseName, parsePageList, parseRangeGroups } from './ranges';

describe('parseRangeGroups', () => {
  it('parses single pages and ranges', () => {
    expect(parseRangeGroups('1-3, 5', 10)).toEqual([[0, 1, 2], [4]]);
  });
  it('supports open ranges', () => {
    expect(parseRangeGroups('8-', 10)).toEqual([[7, 8, 9]]);
    expect(parseRangeGroups('-2', 10)).toEqual([[0, 1]]);
  });
  it('supports reversed ranges and semicolons', () => {
    expect(parseRangeGroups('3-1; 4', 5)).toEqual([[2, 1, 0], [3]]);
  });
  it('rejects pages past the end', () => {
    expect(() => parseRangeGroups('12', 10)).toThrow(/only 10 pages/);
  });
  it('rejects junk and empty input', () => {
    expect(() => parseRangeGroups('abc', 10)).toThrow();
    expect(() => parseRangeGroups('0', 10)).toThrow(/start at 1/);
    expect(() => parseRangeGroups(' , ', 10)).toThrow(/at least one/);
    expect(() => parseRangeGroups('-', 10)).toThrow();
  });
});

describe('parsePageList', () => {
  it('returns all pages for empty text', () => {
    expect(parsePageList('', 3)).toEqual([0, 1, 2]);
  });
  it('removes duplicates and keeps typed order', () => {
    expect(parsePageList('3, 1-3', 4)).toEqual([2, 0, 1]);
  });
});

describe('baseName', () => {
  it('strips the extension', () => {
    expect(baseName('Delivery note.pdf')).toBe('Delivery note');
    expect(baseName('.pdf')).toBe('document');
  });
});
