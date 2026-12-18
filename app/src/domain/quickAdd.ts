// Add products line by line: the shared details are typed once, each line is one size of the same family.
import { normalizeCat } from './catalogue';
import { nextSequenceCode } from './codes';
import { sizeOf } from './find';

/**
 * prefix: the name before the size, typed or from a family of the products list ("CPVC REDUCER BUSH"); dropped once a detail it is built from changes.
 * rating (class, e.g. 150 or 600), schedule (S/80), brand: optional, written into the name; a brand makes its own group (card) under the sub-category.
 * codeStem: "BICAP150-" gives each line its size's number from the size chart: 1/2" → BICAP150-004.
 */
export interface QuickShared { category: string; family: string; material: string; unit: string; prefix?: string; rating?: string; schedule?: string; brand?: string; codeStem?: string }

/** The company size chart, smallest first: a size's place is its code number (001 = 1/8", 004 = 1/2", 027 = 30"). */
export const STD_SIZES = ['1/8"', '1/4"', '3/8"', '1/2"', '3/4"', '1"', '1 1/4"', '1 1/2"', '2"', '2 1/2"', '3"', '3 1/2"', '4"', '5"', '6"', '8"', '10"', '12"',
  '14"', '16"', '18"', '20"', '22"', '24"', '26"', '28"', '30"'];
/** "BICAP150-" + 1/2" → "BICAP150-004"; null for a size not on the chart. */
export const chartCode = (stem: string, size: string) => { const i = STD_SIZES.indexOf(sizeOf({ name: '', size: size.replace(/(\d)-(\d)/, '$1 $2') }) ?? ''); return i < 0 ? null : stem + String(i + 1).padStart(3, '0'); };
/** name / code null = filled in automatically; qty = opening stock at the company picked above the column */
export interface QuickLine { key: number; size: string; name: string | null; code: string | null; price: string; qty: string }

export const newLine = (key: number): QuickLine => ({ key, size: '', name: null, code: null, price: '', qty: '' });
export const isBlank = (l: QuickLine) => !l.size.trim() && !l.name?.trim() && !l.code?.trim() && !l.price && !l.qty;

/** The name before the size: typed, or material, family, class, schedule and brand, e.g. "CS FLANGE WNRF 600 S/80 BIS". */
export const namePrefix = (s: QuickShared) => {
  // a family already starting with its material ("BMI CAP") doesn't repeat it
  const mat = s.material.trim() && !s.family.trim().toLowerCase().startsWith(`${s.material.trim().toLowerCase()} `) ? s.material : '';
  return s.prefix ?? [mat, s.family, s.rating, s.schedule, s.brand].map((x) => x?.trim()).filter(Boolean).join(' ');
};
export const autoName = (s: QuickShared, size: string) => [namePrefix(s), size.trim()].filter(Boolean).join(' ');

/** A typed code start, ready to number: "BICAP150" → "BICAP150-" (a stem ending in a digit needs the dash). */
const stemOf = (s: QuickShared) => { const t = s.codeStem?.trim().toUpperCase() || ''; return /\d$/.test(t) ? `${t}-` : t; };

/**
 * The next code in the sequence a family already uses: "BICT150-004" → "BICT150-005", "CSCRXXS-014-013" → "CSCRXXS-014-014".
 * The family's most common stem (the code less its last number), numbered after the highest code with that stem
 * anywhere, so it never takes a used code. null when the family has no numbered codes yet.
 */
export function nextFamilyCode(familyCodes: (string | null | undefined)[], used: (string | null | undefined)[]): string | null {
  const split = (c: string | null | undefined) => c?.trim().toUpperCase().match(/^(.*\D)(\d+)$/);
  const stems = new Map<string, number>();
  for (const c of familyCodes) { const m = split(c); if (m) stems.set(m[1], (stems.get(m[1]) || 0) + 1); }
  const stem = [...stems].sort((a, b) => b[1] - a[1])[0]?.[0];
  if (!stem) return null;
  let max = 0, width = 3;
  for (const c of used) { const m = split(c); if (m?.[1] === stem) { max = Math.max(max, Number(m[2])); width = Math.max(width, m[2].length); } }
  return stem + String(max + 1).padStart(width, '0');
}

/** Each line's name and code: typed ones kept, the rest filled in, codes continuing the family's sequence line after line. */
export function resolveLines(s: QuickShared, lines: QuickLine[], existingCodes: (string | null | undefined)[], familyCodes: (string | null | undefined)[] = []) {
  const used = [...existingCodes];
  return lines.map((l) => {
    const name = l.name ?? (isBlank(l) ? '' : autoName(s, l.size));
    const stem = stemOf(s);
    const code = l.code ?? (isBlank(l) ? '' : (stem ? chartCode(stem, l.size) : null) ?? nextFamilyCode(stem ? [`${stem}0`] : familyCodes, used) ?? nextSequenceCode({ material: s.material, category: s.category, subtype: s.family, size: l.size }, used)?.code ?? '');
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
    if ([l.price, l.qty].some((v) => v !== '' && !(Number(v) >= 0))) return 'Price and stock must be 0 or more';
    return '';
  });
}

/** Rows pasted from Excel: size, price, stock (tab separated). */
export function pastedLines(text: string, firstKey: number): QuickLine[] {
  return text.split(/\r?\n/).filter((r) => r.trim()).map((r, i) => {
    const [size = '', price = '', qty = ''] = r.split('\t').map((c) => c.trim().replace(/,/g, ''));
    return { ...newLine(firstKey + i), size, price, qty };
  });
}

/**
 * The existing family new lines join: its exact sub-category spelling and, when its products are linked on one card
 * (Make product card, update 017), that card, so the new products show on the same card.
 */
export function familyLink<P extends { id?: string; category: string | null; sub_type: string | null; brand?: string | null; card_id?: string | null; archived_at?: string | null; code?: string | null }>(products: P[], s: Pick<QuickShared, 'category' | 'family' | 'brand'>) {
  const fam = s.family.trim().toLowerCase(), brand = s.brand?.trim().toLowerCase() || '';
  const low = (x: string | null | undefined) => (x || '').trim().toLowerCase();
  const all = fam ? products.filter((p) => !p.archived_at && normalizeCat(p.category) === normalizeCat(s.category) && low(p.sub_type) === fam) : [];
  // with a brand, only that brand's products count, and only a card holding nothing but that brand
  const same = brand ? all.filter((p) => low(p.brand) === brand) : all;
  const votes = new Map<string, number>();
  for (const p of same) if (p.card_id && (!brand || all.every((q) => q.card_id !== p.card_id || low(q.brand) === brand))) votes.set(p.card_id, (votes.get(p.card_id) || 0) + 1);
  const cardId = [...votes].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  // a brand with no card yet starts one; its products on no card join it
  const loose = brand && !cardId ? same.filter((p) => !p.card_id && p.id).map((p) => p.id!) : [];
  return { count: same.length, subType: all[0]?.sub_type?.trim() || s.family.trim(), cardId, newCard: !!brand && !cardId, loose, codes: same.map((p) => p.code) };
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
