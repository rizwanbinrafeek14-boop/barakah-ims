/**
 * Page-range parsing for the PDF tools. Pages are 1-based in the text the user types
 * ("1-3, 5, 8-") and 0-based in what these functions return.
 */

/** Parse "1-3, 5, 8-" into groups of 0-based page indexes. "8-" runs to the last page; "-3" starts at page 1. */
export function parseRangeGroups(text: string, pageCount: number): number[][] {
  const groups: number[][] = [];
  for (const raw of text.split(/[,;]+/)) {
    const part = raw.trim();
    if (!part) continue;
    const m = /^(\d*)\s*(?:[-–]\s*(\d*))?$/.exec(part);
    if (!m || (m[1] === '' && (m[2] === undefined || m[2] === ''))) throw new Error(`"${part}" is not a page or range`);
    const isRange = part.includes('-') || part.includes('–');
    const from = m[1] === '' ? 1 : parseInt(m[1], 10);
    const to = !isRange ? from : m[2] === '' || m[2] === undefined ? pageCount : parseInt(m[2], 10);
    if (from < 1 || to < 1) throw new Error('Page numbers start at 1');
    if (from > pageCount || to > pageCount) throw new Error(`This PDF has only ${pageCount} page${pageCount === 1 ? '' : 's'}`);
    const group: number[] = [];
    if (from <= to) for (let p = from; p <= to; p++) group.push(p - 1);
    else for (let p = from; p >= to; p--) group.push(p - 1);
    groups.push(group);
  }
  if (!groups.length) throw new Error('Enter at least one page');
  return groups;
}

/** Every page in the ranges, in the order typed, each once. Empty text means all pages. */
export function parsePageList(text: string, pageCount: number): number[] {
  if (!text.trim()) return Array.from({ length: pageCount }, (_, i) => i);
  const seen = new Set<number>();
  const out: number[] = [];
  for (const g of parseRangeGroups(text, pageCount)) for (const p of g) if (!seen.has(p)) { seen.add(p); out.push(p); }
  return out;
}

/** "Report.pdf" -> "Report". */
export function baseName(name: string): string {
  const b = name.replace(/\.[^.]+$/, '').trim();
  return b || 'document';
}
