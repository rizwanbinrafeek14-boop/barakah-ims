// Add products line by line: the shared details are typed once, each line is one size of the same family.
import { normalizeCat } from './catalogue';
import { nextSequenceCode } from './codes';

/** prefix: the name start when opened from a family in the products list, e.g. "CPVC REDUCER BUSH"; dropped once family or material change */
export interface QuickShared { category: string; family: string; material: string; unit: string; prefix?: string }
/** name / code null = filled in automatically; bv = opening stock at Barakah Valves */
export interface QuickLine { key: number; size: string; name: string | null; code: string | null; price: string; bv: string }

export const newLine = (key: number): QuickLine => ({ key, size: '', name: null, code: null, price: '', bv: '' });
export const isBlank = (l: QuickLine) => !l.size.trim() && !l.name?.trim() && !l.code?.trim() && !l.price && !l.bv;

export const autoName = (s: QuickShared, size: string) => (s.prefix ? [s.prefix, size] : [s.material, s.family, size]).map((x) => x.trim()).filter(Boolean).join(' ');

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

/**
 * The existing family new lines join: its exact sub-category spelling and, when its products are linked on one card
 * (Make product card, update 017), that card, so the new products show on the same card.
 */
export function familyLink<P extends { category: string | null; sub_type: string | null; card_id?: string | null; archived_at?: string | null }>(products: P[], s: Pick<QuickShared, 'category' | 'family'>) {
  const fam = s.family.trim().toLowerCase();
  const same = fam ? products.filter((p) => !p.archived_at && normalizeCat(p.category) === normalizeCat(s.category) && (p.sub_type || '').trim().toLowerCase() === fam) : [];
  const votes = new Map<string, number>();
  for (const p of same) if (p.card_id) votes.set(p.card_id, (votes.get(p.card_id) || 0) + 1);
  const cardId = [...votes].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  return { count: same.length, subType: same[0]?.sub_type?.trim() || s.family.trim(), cardId };
}

/** The line page filled in from a family of the products list: its most common category, sub-category, material and unit. */
export function familyStart(items: { category: string | null; sub_type: string | null; material: string | null; unit: string | null }[], title: string): Partial<QuickShared> {
  const top = (vals: (string | null)[]) => {
    const c = new Map<string, number>();
    for (const v of vals) if (v?.trim()) c.set(v.trim(), (c.get(v.trim()) || 0) + 1);
    return [...c].sort((a, b) => b[1] - a[1])[0]?.[0] || '';
  };
  const material = top(items.map((p) => p.material));
  const body = material && title.toLowerCase().startsWith(material.toLowerCase() + ' ') ? title.slice(material.length + 1).trim() : title;
  return { category: top(items.map((p) => p.category)) || 'Other', family: top(items.map((p) => p.sub_type)) || body, material, unit: top(items.map((p) => p.unit)) || 'PCS', prefix: title };
}
