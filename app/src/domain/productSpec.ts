import type { Product, ProductImage } from './types';
import { SIZE_CODES } from './codes';

/** Suggestions for Standard / Specification; any text is allowed. */
export const STANDARDS = [
  'ASTM A105', 'ASTM A106 Gr. B', 'ASTM A216 WCB', 'ASTM A234 WPB', 'ASTM A312 TP316L', 'ASTM A182 F316', 'ASTM A351 CF8M', 'ASTM A193 B7', 'ASTM D1785 (PVC)',
  'ASME B16.5', 'ASME B16.9', 'ASME B16.11', 'ASME B16.34', 'ASME B16.47', 'ASME B36.10M', 'ASME B31.3',
  'API 5L', 'API 6D', 'API 600', 'API 602', 'API 594', 'API 598', 'API 609', 'ANSI B16.10',
  'AWWA C500', 'AWWA C504', 'AWWA C509', 'AWWA C900',
  'DIN 2501', 'DIN EN 1092-1', 'ISO 5211', 'ISO 15761', 'ISO 9001',
  'Saudi Aramco 01-SAMSS-035', 'Saudi Aramco 04-SAMSS-048', 'Saudi Aramco SAES-L-108', 'Saudi Aramco SAES-L-132',
];
export const PRESSURE_RATINGS = ['Class 150', 'Class 300', 'Class 600', 'Class 900', 'Class 1500', 'Class 2500', 'Class 3000', 'Class 6000', 'PN10', 'PN16', 'PN25', 'PN40', 'SCH 40', 'SCH 80', '200 WOG', '600 WOG'];
export const CONNECTION_TYPES = ['Flanged', 'Threaded', 'Socket weld', 'Butt weld', 'Wafer', 'Lug', 'Grooved', 'Compression', 'Solvent weld'];
export const END_CONNECTIONS = ['RF (raised face)', 'FF (flat face)', 'RTJ (ring joint)', 'NPT', 'BSP', 'BSPT', 'SW', 'BW', 'Plain end', 'Bevelled end'];
export const COATINGS = ['Black', 'Galvanized (HDG)', 'Epoxy coated', 'Painted', 'Zinc plated', 'PTFE coated', 'Polished', 'Bare / uncoated'];
export const ORIGINS = ['Saudi Arabia', 'China', 'India', 'Italy', 'Germany', 'USA', 'Japan', 'Korea', 'Spain', 'UAE', 'Turkey', 'UK'];

/** Custom specification fields offered per category; the admin can add any other name. */
export const SPEC_KEYS: Record<string, string[]> = {
  Valves: ['Body material', 'Trim', 'Seat', 'Stem', 'Operation', 'Bore', 'Face-to-face', 'Temperature range'],
  'Pipes & Tubes': ['Schedule / wall thickness', 'Length', 'Manufacturing (seamless / ERW)', 'Outside diameter'],
  Fittings: ['Schedule / wall thickness', 'Radius', 'Angle'],
  'Forged Steel Fittings': ['Class', 'Angle'],
  Flanges: ['Face', 'Class', 'Bore / schedule', 'Bolt holes'],
  Electrical: ['Voltage', 'Current', 'IP rating', 'Phase'],
  Instruments: ['Range', 'Accuracy', 'Dial size', 'Process connection'],
  'Safety Equipment': ['Certification', 'Size range'],
};
export const specKeysFor = (category?: string | null) => SPEC_KEYS[category || ''] || ['Temperature range', 'Weight', 'Certification'];

/** Spec rows from the editor → the stored map: trimmed, empty names dropped, a repeated name keeps its last value. */
export function cleanSpecs(rows: { key: string; value: string }[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const r of rows) { const k = r.key.trim(); if (k && r.value.trim()) out[k] = r.value.trim(); }
  return out;
}

/** Columns added by database update 012; left out of a save until that update is run. */
export const FIELDS_012 = ['model_number', 'short_description', 'pressure_rating', 'connection_type', 'end_connection', 'standard', 'coating', 'origin', 'specs', 'show_price', 'archived_at'] as const;
export function withoutFields012<T extends object>(row: T): T {
  const out = { ...row } as Record<string, unknown>;
  for (const k of FIELDS_012) delete out[k];
  return out as T;
}

/** Image drafts in the editor, in order. The first gallery image is the product's main image (products.photo_url). */
export type ImageDraft = Pick<ProductImage, 'photo_id' | 'file_url' | 'kind'> & { file?: File };
export const mainImage = (imgs: ImageDraft[]) => imgs.find((i) => i.kind === 'gallery')?.file_url ?? null;

/** Moves item `from` to position `to` (both indexes in the same list). */
export function moveItem<T>(list: T[], from: number, to: number): T[] {
  if (from === to || from < 0 || to < 0 || from >= list.length || to >= list.length) return list;
  const next = list.slice();
  const [it] = next.splice(from, 1);
  next.splice(to, 0, it);
  return next;
}

/** Starting values for "Duplicate": same specification and images, new identity, no stock. */
export function duplicateOf(p: Product): Partial<Product> {
  const { id: _i, created_at: _c, updated_at: _u, created_by: _b, archived_at: _a, ...rest } = p; void _i; void _c; void _u; void _b; void _a;
  return { ...rest, name: `${p.name} (copy)`, code: null, qty_bv: 0, qty_is: 0, qty_sw: 0 };
}

// 1½" / 1 1/2" / 1-1/2" all read as 1-1/2; quotes, inch marks and spaces dropped
const normSize = (s: string) => s.toLowerCase().replace(/[”“″"']/g, '').replace(/inch|in\b/g, '')
  .replace(/(\d)\s*([½¼¾])/g, '$1-$2').replace(/½/g, '1/2').replace(/¼/g, '1/4').replace(/¾/g, '3/4')
  .replace(/(\d)\s+(\d+\/\d+)/g, '$1-$2').replace(/\s+/g, '');
/** 3-digit size code of a size's first part, e.g. 1" x 1/2" → "006" (1"). */
export function sizeCodeOf(size: string): string | null {
  const first = normSize(size).split(/[x×*]/)[0];
  return SIZE_CODES.find((c) => normSize(c.label) === first)?.code ?? null;
}
const escRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * The same product in another size: name and size swapped, item code continues the
 * product's own sequence with the new size code, e.g. CPVCRB006-005 → CPVCRB009-006 for 2".
 */
export function sizeVariantOf(p: Product, size: string, codes: Iterable<string | null | undefined>): Partial<Product> {
  const d = duplicateOf(p);
  const old = p.size?.trim() || '';
  const quotes = (s: string) => s.replace(/[”“″]/g, '"');
  let name = p.name;
  if (old) {
    const at = quotes(name).toLowerCase().lastIndexOf(quotes(old).toLowerCase());
    if (at >= 0) name = name.slice(0, at) + size + name.slice(at + old.length);
  }
  let code: string | null = null;
  const m = p.code?.trim().match(/^(.*?)-(\d+)$/);
  if (m) {
    let head = m[1], stem = head;
    const oc = old && sizeCodeOf(old), nc = sizeCodeOf(size);
    if (oc && head.endsWith(oc)) { stem = head.slice(0, -3); if (nc) head = stem + nc; }
    const re = new RegExp(`^${escRe(stem)}[A-Z0-9]*-(\\d+)$`, 'i');
    let max = 0;
    for (const c of codes) { const x = c?.trim().match(re); if (x) max = Math.max(max, parseInt(x[1], 10)); }
    code = `${head}-${String(max + 1).padStart(m[2].length, '0')}`;
  }
  return { ...d, name, size, code };
}
