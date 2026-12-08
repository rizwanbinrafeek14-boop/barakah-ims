import type { Product } from './types';
import { normalizeCat } from './catalogue';
import { sizeRank } from './shop';

/** The "Find by" bar: one way of searching at a time, plus a category. */
export type FindBy = 'product' | 'size' | 'standard' | 'material';
export interface FindQuery { by: FindBy; text: string; size: string; standard: string; material: string; category: string }
export const EMPTY_FIND: FindQuery = { by: 'product', text: '', size: '', standard: '', material: '', category: '' };

type P = Pick<Product, 'name' | 'size'> & Partial<Pick<Product, 'code' | 'material' | 'brand' | 'sub_type' | 'category'>>;

// An inch size: 1/2", 1 1/2", 1-1/2", 11/2" (typo for 1 1/2"), WPB2"; never part of a longer number ("A105 1/2"" is 1/2", not 105 1/2").
const INCH = /(?<![\d./])(\d{1,2}(?:[\s-]+\d\/\d{1,2})?(?:\/\d{1,2})?)\s*(?:"|''|'|″)/;
const MM = /(?<![\w./])(\d{2,4})\s*mm\b/i;
// …or a size at the very end of the name with no inch mark: "BRASS BALL VALVE … BSPT 1 1/2"
const TRAILING = /(?<![\w./-])(\d{1,2}(?:\s+\d\/\d{1,2})?(?:\/\d{1,2})?)\s*$/;

/**
 * The main size of a product, from its Size field or else its name: "CS CON RED 2"X1"" → 2".
 * shortcut: a size with no inch mark is only read at the end of the name ("… NPT 3/4 BRUBO" is not); fill in the Size field for those.
 */
export function sizeOf(p: P): string | null {
  const field = (p.size || '').trim();
  if (/^\d{1,2}(\s+\d\/\d{1,2})?$|^\d\/\d{1,2}$/.test(field)) return `${field}"`; // a bare "10" in the Size field is inches
  for (const raw of [field, p.name]) {
    const s = raw
      .replace(/¼/g, ' 1/4').replace(/½/g, ' 1/2').replace(/¾/g, ' 3/4')
      .replace(/\b(?:sch(?:edule)?|s)\s*\/?\s*(?:\d+s?|xxs|xs|std)\b|\b(?:pn|cl)[\s-]?\d+\b/gi, ' '); // S/40, SCH80, PN-25, CL-5 are not sizes
    const t = raw === p.name ? s.match(TRAILING) : null;
    const m = s.match(INCH) || (t && (t[1].includes('/') || Number(t[1]) <= 24) ? t : null); // "… 40" at the end is not a size
    if (m) return m[1].replace(/[\s-]+/g, ' ').replace(/^(\d)(1\/[24]|3\/4)$/, '$1 $2') + '"';
    const mm = s.match(MM);
    if (mm) return `${mm[1]} MM`;
  }
  return null;
}

const STANDARDS: [RegExp, string][] = [
  [/\ba\s?105\b/i, 'ASTM A105'],
  [/\ba\s?106\b/i, 'ASTM A106'],
  [/\ba\s?182\b/i, 'ASTM A182'],
  [/\ba\s?234\b/i, 'ASTM A234 WPB'],
  [/\ba\s?403\b/i, 'ASTM A403'],
  [/\ba\s?53\b/i, 'ASTM A53'],
  [/\bb\s?16\.5\b/i, 'ASME B16.5'],
  [/\bb\s?16\.9\b/i, 'ASME B16.9'],
  [/\bb\s?16\.11\b/i, 'ASME B16.11'],
  [/\bansi\b/i, 'ANSI'],
  [/\bapi\b/i, 'API'],
  [/\bdin\b/i, 'DIN'],
  [/\bjis\b/i, 'JIS'],
  [/\bbs\s?\d{3,4}\b/i, 'BS'],
  [/\bnpt\b/i, 'NPT'],
  [/\bbspt?\b/i, 'BSPT'],
];
/** Standards written in a name, e.g. "… ASTM A234 WPB 2"" → ASTM A234 WPB. */
export const standardsOf = (name: string) => STANDARDS.filter(([re]) => re.test(name)).map(([, s]) => s);

export function matchesFind(p: P, f: FindQuery): boolean {
  if (f.category && normalizeCat(p.category) !== f.category) return false;
  if (f.by === 'size') return !f.size || sizeOf(p) === f.size;
  if (f.by === 'standard') return !f.standard || standardsOf(p.name).includes(f.standard);
  if (f.by === 'material') return !f.material || p.material === f.material;
  const words = f.text.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const hay = `${p.name} ${p.code || ''} ${p.material || ''} ${p.size || ''} ${p.brand || ''} ${p.sub_type || ''}`.toLowerCase();
  return words.every((w) => hay.includes(w));
}

/** What the Size, Standard, Material and Category lists offer: only values some product has. */
export function findOptions(products: P[]) {
  const count = (vals: (string | null | undefined)[]) => {
    const c = new Map<string, number>();
    for (const v of vals) if (v) c.set(v, (c.get(v) || 0) + 1);
    return c;
  };
  const sizes = [...count(products.map(sizeOf)).keys()].sort((a, b) => sizeRank(a) - sizeRank(b) || a.localeCompare(b));
  const standards = [...count(products.flatMap((p) => standardsOf(p.name))).entries()].sort((a, b) => b[1] - a[1]).map(([s]) => s);
  const materials = [...count(products.map((p) => p.material)).keys()].sort();
  const categories = [...count(products.map((p) => normalizeCat(p.category))).keys()].sort();
  return { sizes, standards, materials, categories };
}

/** Is anything being searched for? */
export const isFinding = (f: FindQuery) => !!(f.category || (f.by === 'product' ? f.text.trim() : f[f.by]));

/** URL form, so a search can be linked to and survives a reload. Old links (?q=, ?material=, ?category=) still work. */
export function findToParams(f: FindQuery): Record<string, string> {
  const v = f.by === 'product' ? f.text.trim() : f[f.by];
  return { ...(v && { by: f.by, [f.by === 'product' ? 'q' : f.by]: v }), ...(f.category && { category: f.category }) };
}
export function findFromParams(p: URLSearchParams): FindQuery {
  const get = (k: string) => p.get(k) || '';
  const by = (get('by') || (get('material') ? 'material' : get('size') ? 'size' : get('standard') ? 'standard' : 'product')) as FindBy;
  return { by, text: get('q'), size: get('size'), standard: get('standard'), material: get('material'), category: get('category') };
}
