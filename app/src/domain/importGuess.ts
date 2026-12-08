import { CATALOGUE_SUBTYPES, MATERIALS, normalizeCat } from './catalogue';

export type ColKey = 'name' | 'code' | 'qty' | 'size' | 'material' | 'unit' | 'brand' | 'price' | 'category' | 'grade';
const HEADER_WORDS: Record<ColKey, RegExp> = {
  name: /^(item\s*)?(name|description|desc|product|item|particulars?|material description)$/i,
  code: /^(item\s*)?(code|sku|part\s*(no|number)?|ref(erence)?|item\s*no)$/i,
  qty: /^(qty|quantity|stock|balance|on\s*hand|available|closing)(\s*qty)?$/i,
  size: /^(size|dimension|dia(meter)?|nps|nb)$/i,
  material: /^(material|moc|matl)$/i,
  unit: /^(unit|uom|u\/m)$/i,
  brand: /^(brand|make|manufacturer|mfr)$/i,
  price: /^(price|rate|unit\s*price|cost)$/i,
  category: /^(category|type|group)$/i,
  grade: /^(grade|class|rating|schedule|sch)$/i,
};

/** Find the header row (first 30 rows) and map columns. Returns null if no name column is found. */
export function detectColumns(rows: unknown[][]): { headerRow: number; cols: Partial<Record<ColKey, number>> } | null {
  let best: { headerRow: number; cols: Partial<Record<ColKey, number>>; score: number } | null = null;
  for (let r = 0; r < Math.min(rows.length, 30); r++) {
    const cols: Partial<Record<ColKey, number>> = {};
    (rows[r] || []).forEach((cell, c) => {
      const s = String(cell ?? '').trim().replace(/[.:#]/g, '').replace(/\s+/g, ' ');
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
  [/\b(ss|stainless|s\.s\.?|ss304|ss316|304l?|316l?)\b/i, 'SS'],
  [/\b(cs|carbon steel|c\.s\.?|a105|a106|a234)\b/i, 'CS'],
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
  const e = (explicit || '').trim();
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
  [/valve|strainer|stainer/i, 'Valves'],
  [/flange/i, 'Flanges'],
  [/gasket|o-?ring/i, 'Gaskets'],
  [/clamp|u-?bolt/i, 'Clamps'],
  [/\bbolt|\bnut\b|washer|threaded rod|stud|anchor|screw/i, 'Fasteners'],
  [/elbow|tee\b|coupling|reducer|\bred\b|nipple|bush|cap\b|union|socket|olet|adapter|plug/i, 'Fittings'],
  [/pipe|tube|hollow section/i, 'Pipes & Tubes'],
  [/\bbar\b|beam|angle|channel/i, 'Rods / Bars / Beams'],
  [/cable|conduit|mcb|switch|breaker|junction box|gland/i, 'Electrical'],
  [/helmet|glove|boot|harness|goggle|vest|mask/i, 'Safety Equipment'],
  [/gauge|meter|transmitter|sensor|actuator/i, 'Instruments'],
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

/**
 * Products to tidy: the name names a different sub-type than the one saved (e.g. "CS CON RED …" saved as Elbow),
 * and/or the name spells the sub-type another way ("CONCENTRIC REDUCER") — then `rename` is the name with the standard words.
 */
export function subtypeMismatches<T extends { name: string; category: string | null; sub_type: string | null }>(products: T[]) {
  const out: { p: T; suggested: string; wrongSub: boolean; rename: string | null }[] = [];
  for (const p of products) {
    const g = guessSubtype(p.name, normalizeCat(p.category));
    if (!g) continue;
    const saved = (p.sub_type || '').trim().toLowerCase();
    // a saved sub-type that is a more specific kind of the guess ("Long Radius Elbow" for Elbow) is fine
    const wrongSub = saved !== g.toLowerCase() && !(saved && subtypeRe(g).test(saved) && !CATALOGUE_SUBTYPES[normalizeCat(p.category)]?.some((s) => s.toLowerCase() === saved));
    const m = RENAME_TO_STANDARD.has(g) && p.name.match(SUBTYPE_ALIASES[g]);
    const rename = m && m[0].replace(/\s+/g, ' ').toLowerCase() !== g.toLowerCase()
      ? p.name.replace(m[0], m[0] === m[0].toUpperCase() ? g.toUpperCase() : g) : null;
    if (wrongSub || rename) out.push({ p, suggested: g, wrongSub, rename });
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
