import type { Product } from './types';

/** Fields the admin Product editor can change. */
export type EditField = 'photo_url' | 'category' | 'sub_type' | 'material' | 'brand' | 'price';
export type EditValues = Partial<Pick<Product, EditField>>;

/** What to change. A field left undefined is kept as is; null clears it (photo, brand). */
export interface EditSpec {
  photo_url?: string | null;
  category?: string;
  sub_type?: string;
  material?: string;
  brand?: string | null;
  price?: { mode: 'set' | 'pct'; value: number };
}

export interface Change { id: string; name: string; before: EditValues; after: EditValues }

const round2 = (n: number) => Math.round(n * 100) / 100;

/** One Change per product that actually differs; untouched products are left out. */
export function planEdit(products: Product[], spec: EditSpec): Change[] {
  const out: Change[] = [];
  for (const p of products) {
    const next: EditValues = {};
    if (spec.photo_url !== undefined) next.photo_url = spec.photo_url;
    if (spec.category !== undefined) next.category = spec.category;
    if (spec.sub_type !== undefined) next.sub_type = spec.sub_type;
    if (spec.material !== undefined) next.material = spec.material;
    if (spec.brand !== undefined) next.brand = spec.brand;
    if (spec.price) {
      // A % change has nothing to work on when the product has no price yet.
      if (spec.price.mode === 'set') next.price = round2(spec.price.value);
      else if (p.price != null) next.price = Math.max(0, round2(Number(p.price) * (1 + spec.price.value / 100)));
    }
    const c = diff(p, next);
    if (c) out.push(c);
  }
  return out;
}

/** Rename one value of a field on every product that has it (case-insensitive match, trimmed). */
export function planRename(products: Product[], field: 'category' | 'sub_type' | 'material' | 'brand', from: string, to: string): Change[] {
  const key = from.trim().toLowerCase();
  const out: Change[] = [];
  for (const p of products) {
    if ((p[field] ?? '').trim().toLowerCase() !== key) continue;
    const c = diff(p, { [field]: to.trim() });
    if (c) out.push(c);
  }
  return out;
}

function diff(p: Product, next: EditValues): Change | null {
  const before: EditValues = {}; const after: EditValues = {};
  for (const k of Object.keys(next) as EditField[]) {
    if ((p[k] ?? null) === (next[k] ?? null)) continue;
    (before as Record<string, unknown>)[k] = p[k] ?? null;
    (after as Record<string, unknown>)[k] = next[k] ?? null;
  }
  return Object.keys(after).length ? { id: p.id, name: p.name, before, after } : null;
}

/** Groups products that get the identical patch, so each group is one database update. Use side 'before' to undo. */
export function batches(changes: Change[], side: 'before' | 'after'): { ids: string[]; patch: EditValues }[] {
  const m = new Map<string, { ids: string[]; patch: EditValues }>();
  for (const c of changes) {
    const patch = c[side];
    const k = JSON.stringify(Object.entries(patch).sort());
    const b = m.get(k);
    if (b) b.ids.push(c.id); else m.set(k, { ids: [c.id], patch });
  }
  return [...m.values()];
}

/** Ids from a to b in list order (both ends included), for Shift-click range select. */
export function rangeIds(list: { id: string }[], a: string, b: string): string[] {
  const i = list.findIndex((x) => x.id === a); const j = list.findIndex((x) => x.id === b);
  if (i < 0 || j < 0) return [b];
  return list.slice(Math.min(i, j), Math.max(i, j) + 1).map((x) => x.id);
}
