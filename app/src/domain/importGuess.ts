import { CATALOGUE_SUBTYPES, MATERIALS, normalizeCat } from './catalogue';
import { COMPANIES, type CompanyCode, type Product } from './types';
import { qtyOf } from './stock';

export type ColKey = 'name' | 'code' | 'qty' | 'size' | 'material' | 'unit' | 'brand' | 'price' | 'category' | 'sub_type' | 'grade' | 'bv' | 'is' | 'sw';
const HEADER_WORDS: Record<ColKey, RegExp> = {
  name: /^(item\s*)?(name|description|desc|product|item|particulars?|material description)$/i,
  code: /^(item\s*)?(code|sku|part\s*(no|number)?|ref(erence)?|item\s*no)$/i,
  qty: /^(total\s*)?(qty|quantity|stock|balance|on\s*hand|available|closing)(\s*qty)?$/i,
  size: /^(size|dimension|dia(meter)?|nps|nb)$/i,
  material: /^(material|moc|matl)$/i,
  unit: /^(unit|uom|u\/m)$/i,
  brand: /^(brand|make|manufacturer|mfr)$/i,
  price: /^(price|rate|unit\s*price|cost)$/i,
  category: /^(category|type|group)$/i,
  sub_type: /^sub[\s-]*(type|category|group)$/i,
  grade: /^(grade|class|rating|schedule|sch)$/i,
  // one stock column per company, as this app's own export writes them
  bv: /^(bv|barakah\s*valves?)$/i,
  is: /^(is|iron\s*spring)$/i,
  sw: /^(sw|stable\s*way)$/i,
};

/** Find the header row (first 30 rows) and map columns. Returns null if no name column is found. */
export function detectColumns(rows: unknown[][]): { headerRow: number; cols: Partial<Record<ColKey, number>> } | null {
  let best: { headerRow: number; cols: Partial<Record<ColKey, number>>; score: number } | null = null;
  for (let r = 0; r < Math.min(rows.length, 30); r++) {
    const cols: Partial<Record<ColKey, number>> = {};
    (rows[r] || []).forEach((cell, c) => {
      const s = String(cell ?? '').replace(/\(.*?\)/g, '').replace(/[.:#]/g, '').replace(/\s+/g, ' ').trim(); // "Unit Price (SAR)" → "Unit Price"
      if (!s) return;
      for (const k of Object.keys(HEADER_WORDS) as ColKey[]) {
        if (cols[k] === undefined && HEADER_WORDS[k].test(s)) { cols[k] = c; break; }
      }
    });
    const score = Object.keys(cols).length;
    if (cols.name !== undefined && (!best || score > best.score)) best = { headerRow: r, cols, score };
  }
  return best ? { headerRow: best.headerRow, cols: best.cols } : null;
}

const MAT_PATTERNS: [RegExp, string][] = [
  [/\b(ss|fss|stainless|s\.s\.?|ss304|ss316|304l?|316l?)\b/i, 'SS'], // FSS / FCS = forged
  [/\b(cs|fcs|carbon steel|c\.s\.?|a105|a106|a234)\b/i, 'CS'],
  [/\b(gi|galvan[iz]sed|galvanized|g\.i\.?)\b/i, 'GI'],
  [/\b(bmi|black malleable|malleable)\b/i, 'BMI'],
  [/\bcpvc\b/i, 'CPVC'],
  [/\bupvc|\bpvc\b/i, 'PVC'],
  [/\bppr\b/i, 'PPR'],
  [/\bhdpe\b/i, 'HDPE'],
  [/\bbrass\b/i, 'Brass'],
  [/\bbronze\b/i, 'Bronze'],
  [/\bcopper\b/i, 'Copper'],
];
export function guessMaterial(text: string, explicit?: string): string | null {
  const e = (explicit || '').trim().replace(/^not stated$/i, '');
  if (e) {
    const hit = MATERIALS.find((m) => m.toLowerCase() === e.toLowerCase());
    if (hit) return hit;
    for (const [re, m] of MAT_PATTERNS) if (re.test(e)) return m;
    return e;
  }
  for (const [re, m] of MAT_PATTERNS) if (re.test(text)) return m;
  return null;
}

const CAT_PATTERNS: [RegExp, string][] = [
  [/cleaner|cement|solvent|glue|thread seal|teflon tape/i, 'Other'], // consumables, not pipes or fittings
  [/valve|strainer|stainer/i, 'Valves'],
  [/gasket|o-?ring/i, 'Gaskets'], // before flanges: "FLANGE GASKET" is a gasket
  [/flange/i, 'Flanges'],
  [/clamp|u-?bolt/i, 'Clamps'],
  [/\bbolt|\bnut\b|washer|threaded rod|stud|anchor|\bscrews?\b/i, 'Fasteners'], // "SCREWED ELBOW" is a fitting
  [/cable|conduit|mcb|switch|breaker|junction box|gland|socket outlet/i, 'Electrical'],
  [/gauge|\bmeters?\b|flowmeter|transmitter|sensor|actuator/i, 'Instruments'], // before bars: "0-10 BAR" is a gauge range
  [/elbow|tee\b|coupling|sleeve|\bboss\b|reducer|\bred\b|nipple|bush|cap\b|union|socket|olet|adapter|plug/i, 'Fittings'],
  [/pipe|tube|hollow section/i, 'Pipes & Tubes'],
  [/\bbar\b|beam|angle|channel/i, 'Rods / Bars / Beams'],
  [/helmet|glove|boot|harness|goggle|vest|mask/i, 'Safety Equipment'],
];
export function guessCategory(text: string): string {
  for (const [re, c] of CAT_PATTERNS) if (re.test(text)) return c;
  return 'Other';
}
/** Other ways people write a sub-type; each also matches the standard words. */
const SUBTYPE_ALIASES: Record<string, RegExp> = {
  'Con Red': /\bcon(?:c|centric)?\.?\s*red(?:ucer)?s?\b/i, // CON RED, CONC RED, CONCENTRIC REDUCER
  'Ecc Red': /\becc(?:entric)?\.?\s*red(?:ucer)?s?\b/i, // ECC RED, ECCENTRIC REDUCER
  'Reducer Tee': /\bred(?:ucer|ucing)?\.?\s*tees?\b/i, // RED TEE, REDUCER TEE, REDUCING TEE
  'End Cap': /\b(?:end\s*)?caps?\b/i, // CAP
  Bush: /\bbush(?:ing)?s?\b/i, // BUSHING
  // flanges are named by their face: WNRF, SORF, BLDRF, THRD, SWRF (RF / FF / RTJ)
  'Weld Neck': /\b(?:wel[ld]\s*neck|wn(?:rf|ff|rtj))\b/i, // also the WELL NECK typo
  'Slip-On': /\b(?:slip[\s-]*on|so(?:rf|ff|rtj))\b/i,
  Blind: /\b(?:blind|bld?(?:rf|ff|rtj))\b/i,
  'Socket Weld': /\b(?:socket\s*weld|sw(?:rf|ff|rtj))\b/i,
  Threaded: /\b(?:threaded|thr?d|thrf)\b/i,
  'Female Adapter': /\bfemale\s*adapt(?:er|or)s?\b/i,
  'Male Adapter': /\bmale\s*adapt(?:er|or)s?\b/i,
  'Welding Boss': /\bweld(?:ing)?\s*boss(?:es)?\b/i,
};
/** Sub-types whose other spellings Check sub-types offers to rename to the standard words. */
const RENAME_TO_STANDARD = new Set(['Con Red', 'Ecc Red']);
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// whole words only, so "steel" is not a "Tee"; a trailing s allows plurals
const subtypeRe = (s: string) => SUBTYPE_ALIASES[s] ?? new RegExp(`\\b${esc(s.toLowerCase().replace(/\s*\(.*\)/, ''))}s?\\b`, 'i');

export function guessSubtype(text: string, category: string): string | null {
  const list = CATALOGUE_SUBTYPES[category] || [];
  // longest match wins ("Swage Nipple" over "Pipe Nipple" etc.)
  const hits = list.filter((s) => subtypeRe(s).test(text)).sort((a, b) => b.length - a.length);
  return hits[0] || null;
}

/** Categories that overlap, so a guess inside the same set is not a mistake. */
const SAME_FAMILY = [['Fittings', 'Forged Steel Fittings'], ['Hardware & Tools', 'Fasteners', 'Clamps', 'Gaskets'], ['Valves', 'Instruments']];
const sameCat = (a: string, b: string) => a === b || SAME_FAMILY.some((f) => f.includes(a) && f.includes(b));

/** Is a saved sub-type just the standard one plus a pressure class or reducing word ("elbow 3000", "red bushing")? */
function plainForm(saved: string, g: string) {
  const noClass = saved.replace(/\b\d{3,4}#?\b/g, ' ');
  return [noClass, noClass.replace(/\b(red|reducing|reducer|eql|equal)\b/g, ' ')].some((c) => {
    const core = c.replace(/\s+/g, ' ').trim();
    return core.match(subtypeRe(g))?.[0] === core;
  });
}

export interface ProductFix { material?: string; category?: string; sub_type?: string; name?: string }

/**
 * Products whose name says a different material, category or sub-type than the one saved
 * (e.g. "CS CON RED …" saved as Elbow), and names that spell CON RED / ECC RED another way.
 * `fix` holds only the fields to change.
 */
export function productIssues<T extends { name: string; material: string | null; category: string | null; sub_type: string | null }>(products: T[]) {
  const out: { p: T; fix: ProductFix }[] = [];
  for (const p of products) {
    const fix: ProductFix = {};
    const mat = guessMaterial(p.name);
    if (mat && mat !== p.material) fix.material = mat;
    const savedCat = normalizeCat(p.category), cat = guessCategory(p.name);
    if (cat !== 'Other' && !sameCat(cat, savedCat)) fix.category = cat === 'Fittings' && /^f(cs|ss)\b/i.test(p.name.trim()) ? 'Forged Steel Fittings' : cat;
    const useCat = fix.category ?? savedCat;
    const g = guessSubtype(p.name, useCat);
    if (g) {
      const saved = (p.sub_type || '').trim().toLowerCase();
      // a saved sub-type that is a more specific kind of the guess ("Long Radius Elbow" for Elbow) is fine
      // …but "ELBOW 3000" or "RED BUSHING" is just the standard sub-type with a class or size word added
      const specific = saved && subtypeRe(g).test(saved) && !CATALOGUE_SUBTYPES[useCat]?.some((s) => s.toLowerCase() === saved) && !plainForm(saved, g);
      if (saved !== g.toLowerCase() && !specific) fix.sub_type = g;
      const m = RENAME_TO_STANDARD.has(g) && p.name.match(SUBTYPE_ALIASES[g]);
      if (m && m[0].replace(/\s+/g, ' ').toLowerCase() !== g.toLowerCase()) fix.name = p.name.replace(m[0], m[0] === m[0].toUpperCase() ? g.toUpperCase() : g);
    }
    if (Object.keys(fix).length) out.push({ p, fix });
  }
  return out;
}

export function parseQty(v: unknown): number {
  if (typeof v === 'number') return Math.max(0, Math.round(v));
  const n = parseFloat(String(v ?? '').replace(/,/g, ''));
  return Number.isFinite(n) ? Math.max(0, Math.round(n)) : 0;
}

/** Split a quantity across 3 companies as evenly as possible (remainder to the first ones). */
export function splitThree(n: number): [number, number, number] {
  const b = Math.floor(n / 3); const r = n - b * 3;
  return [b + (r > 0 ? 1 : 0), b + (r > 1 ? 1 : 0), b];
}

/** What an import row changes on the product it matches by code. Empty cells change nothing; stock is set only when the file has quantities. */
export function importChanges(
  p: Product,
  r: { name: string; size: string; material: string; category: string; sub_type?: string; unit: string; brand: string; price: number | null },
  stock: Record<CompanyCode, number> | null,
): { patch: Partial<Product>; stock: Record<CompanyCode, number> | null; changed: string[] } {
  const patch: Partial<Product> = {};
  const cur = { name: p.name, size: p.size, material: p.material, category: p.category, sub_type: p.sub_type, unit: p.unit, brand: p.brand } as Record<string, string | null | undefined>;
  for (const k of ['name', 'size', 'material', 'category', 'sub_type', 'unit', 'brand'] as const) {
    if (r[k] && r[k] !== (cur[k] ?? '').trim()) (patch as Record<string, string>)[k] = r[k];
  }
  if (r.price != null && r.price !== (p.price == null ? null : Number(p.price))) patch.price = r.price;
  const stockChanged = !!stock && COMPANIES.some((co) => stock[co] !== qtyOf(p, co));
  return { patch, stock: stockChanged ? stock : null, changed: [...Object.keys(patch), ...(stockChanged ? ['stock'] : [])] };
}
