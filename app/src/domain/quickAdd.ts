// Add products line by line: the shared details are typed once, each line is one size of the same family.
import { nextSequenceCode } from './codes';

export interface QuickShared { category: string; family: string; material: string; unit: string }
/** name / code null = filled in automatically; bv = opening stock at Barakah Valves */
export interface QuickLine { key: number; size: string; name: string | null; code: string | null; price: string; bv: string }

export const newLine = (key: number): QuickLine => ({ key, size: '', name: null, code: null, price: '', bv: '' });
export const isBlank = (l: QuickLine) => !l.size.trim() && !l.name?.trim() && !l.code?.trim() && !l.price && !l.bv;

export const autoName = (s: QuickShared, size: string) => [s.material, s.family, size].map((x) => x.trim()).filter(Boolean).join(' ');

/** Each line's name and code: typed ones kept, the rest filled in, codes continuing the sequence line after line. */
export function resolveLines(s: QuickShared, lines: QuickLine[], existingCodes: (string | null | undefined)[]) {
  const used = [...existingCodes];
  return lines.map((l) => {
    const name = l.name ?? (isBlank(l) ? '' : autoName(s, l.size));
    const code = l.code ?? (isBlank(l) ? '' : nextSequenceCode({ material: s.material, category: s.category, subtype: s.family, size: l.size }, used)?.code ?? '');
    if (code) used.push(code);
    return { name, code };
  });
}

/** What stops a line from being saved, or '' when it can be. Blank lines are skipped, not errors. */
export function lineProblems(lines: QuickLine[], resolved: { name: string; code: string }[], existing: { name: string; code: string | null }[]): string[] {
  const low = (x: string | null | undefined) => (x || '').trim().toLowerCase();
  const names = new Set(existing.map((p) => low(p.name)));
  const codes = new Set(existing.map((p) => low(p.code)).filter(Boolean));
  return lines.map((l, i) => {
    if (isBlank(l)) return '';
    const { name, code } = resolved[i];
    if (!name.trim()) return 'Type a size or a name';
    if (names.has(low(name))) return 'A product with this name already exists';
    if (resolved.some((r, j) => j < i && !isBlank(lines[j]) && low(r.name) === low(name))) return 'Same name as a line above';
    if (code && codes.has(low(code))) return 'Another product already uses this code';
    if (code && resolved.some((r, j) => j < i && !isBlank(lines[j]) && low(r.code) === low(code))) return 'Same code as a line above';
    if ([l.price, l.bv].some((v) => v !== '' && !(Number(v) >= 0))) return 'Price and stock must be 0 or more';
    return '';
  });
}

/** Rows pasted from Excel: size, price, stock (tab separated). */
export function pastedLines(text: string, firstKey: number): QuickLine[] {
  return text.split(/\r?\n/).filter((r) => r.trim()).map((r, i) => {
    const [size = '', price = '', bv = ''] = r.split('\t').map((c) => c.trim().replace(/,/g, ''));
    return { ...newLine(firstKey + i), size, price, bv };
  });
}
