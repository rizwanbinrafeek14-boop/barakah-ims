// Add products line by line: the shared details are typed once, each line is one size/variant of the same family.
import { nextSequenceCode } from './codes';

export interface QuickShared { category: string; family: string; material: string; brand: string; unit: string }
/** name / code null = filled in automatically */
export interface QuickLine { key: number; size: string; details: string; name: string | null; code: string | null; price: string; bv: string; is: string; sw: string }

export const newLine = (key: number): QuickLine => ({ key, size: '', details: '', name: null, code: null, price: '', bv: '', is: '', sw: '' });
export const isBlank = (l: QuickLine) => !l.size.trim() && !l.details.trim() && !l.name?.trim() && !l.code?.trim() && !l.price && !l.bv && !l.is && !l.sw;

export function autoName(s: QuickShared, l: Pick<QuickLine, 'size' | 'details'>): string {
  return [s.brand, s.material, s.family, l.size, l.details].map((x) => x.trim()).filter(Boolean).join(' ');
}

/** Each line's name and code: typed ones kept, the rest filled in, codes continuing the sequence line after line. */
export function resolveLines(s: QuickShared, lines: QuickLine[], existingCodes: (string | null | undefined)[]) {
  const used = [...existingCodes];
  return lines.map((l) => {
    const name = l.name ?? autoName(s, l);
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
    if ([l.price, l.bv, l.is, l.sw].some((v) => v !== '' && !(Number(v) >= 0))) return 'Price and stock must be 0 or more';
    return '';
  });
}

/** Rows pasted from Excel: size, details, price, then stock at BV, IS, SW, in that order (tab separated). */
export function pastedLines(text: string, firstKey: number): QuickLine[] {
  return text.split(/\r?\n/).filter((r) => r.trim()).map((r, i) => {
    const [size = '', details = '', price = '', bv = '', is = '', sw = ''] = r.split('\t').map((c) => c.trim());
    const n = (v: string) => v.replace(/,/g, '');
    return { ...newLine(firstKey + i), size, details, price: n(price), bv: n(bv), is: n(is), sw: n(sw) };
  });
}
