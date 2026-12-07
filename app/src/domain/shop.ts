import type { Product } from './types';
import { normalizeCat } from './catalogue';

/** One card in the shop: the same item across brands, materials and sizes. */
export interface ShopGroup {
  key: string;
  title: string;
  category: string;
  variants: Product[];
  brands: string[];
  materials: string[];
  photo: string | null;
  minPrice: number | null;
  newest: string;
}

const uniq = (xs: (string | null | undefined)[]) => [...new Set(xs.map((x) => x?.trim()).filter((x): x is string => !!x))].sort((a, b) => a.localeCompare(b));
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Name with brand, material and size taken out, e.g. "BMI Elbow 1\" NPT" → "Elbow NPT". */
export function baseName(p: Pick<Product, 'name' | 'brand' | 'material' | 'size'>): string {
  let n = ` ${p.name} `;
  for (const t of [p.size, p.brand, p.material]) if (t?.trim()) n = n.replace(new RegExp(`(^|\\s)${esc(t.trim())}(?=\\s)`, 'gi'), ' ');
  return n.replace(/\s+/g, ' ').trim() || p.name.trim();
}

/** Sub-type is the most reliable grouping; products without one fall back to their stripped name. */
export function groupKey(p: Product): { key: string; title: string } {
  const cat = normalizeCat(p.category);
  if (p.sub_type?.trim()) return { key: `${cat}|${p.sub_type.trim().toLowerCase()}`, title: p.sub_type.trim() };
  const t = baseName(p);
  return { key: `${cat}|n:${t.toLowerCase()}`, title: t };
}

export function groupProducts(products: Product[]): ShopGroup[] {
  const map = new Map<string, ShopGroup>();
  for (const p of products) {
    const { key, title } = groupKey(p);
    let g = map.get(key);
    if (!g) map.set(key, (g = { key, title, category: normalizeCat(p.category), variants: [], brands: [], materials: [], photo: null, minPrice: null, newest: '' }));
    g.variants.push(p);
  }
  for (const g of map.values()) {
    g.brands = uniq(g.variants.map((v) => v.brand));
    g.materials = uniq(g.variants.map((v) => v.material));
    g.photo = g.variants.find((v) => v.photo_url)?.photo_url ?? null;
    const prices = g.variants.map((v) => Number(v.price)).filter((x) => x > 0);
    g.minPrice = prices.length ? Math.min(...prices) : null;
    g.newest = g.variants.reduce((a, v) => ((v.created_at || '') > a ? v.created_at || '' : a), '');
    g.variants.sort((a, b) => (a.material || '').localeCompare(b.material || '') || (a.brand || '').localeCompare(b.brand || '') || sizeRank(a.size) - sizeRank(b.size) || a.name.localeCompare(b.name));
  }
  return [...map.values()];
}

/** Inch sizes like 1/2", 1-1/2", 3/8x1/4" sort by their first number; anything else after them. */
export function sizeRank(s: string | null | undefined): number {
  const m = (s || '').match(/^(\d+)(?:[-\s](\d+)\/(\d+)|\/(\d+))?/);
  if (!m) return Number.MAX_SAFE_INTEGER;
  const whole = Number(m[1]);
  if (m[4]) return whole / Number(m[4]);
  return whole + (m[2] ? Number(m[2]) / Number(m[3]) : 0);
}

export interface ShopFilter { q: string; category: string; materials: string[]; brands: string[]; sizes: string[] }

/** Does a variant pass every filter except the facet named in `skip` (so facet counts stay useful). */
export function variantMatches(p: Product, f: ShopFilter, skip?: 'materials' | 'brands' | 'sizes'): boolean {
  if (f.category && normalizeCat(p.category) !== f.category) return false;
  if (skip !== 'materials' && f.materials.length && !f.materials.includes(p.material || '')) return false;
  if (skip !== 'brands' && f.brands.length && !f.brands.includes(p.brand || '')) return false;
  if (skip !== 'sizes' && f.sizes.length && !f.sizes.includes(p.size || '')) return false;
  const q = f.q.trim().toLowerCase();
  if (q && !`${p.name} ${p.code || ''} ${p.brand || ''} ${p.size || ''}`.toLowerCase().includes(q)) return false;
  return true;
}

/** Count of matching variants per value of one facet. */
export function facetCounts(products: Product[], f: ShopFilter, facet: 'materials' | 'brands' | 'sizes'): [string, number][] {
  const field = facet === 'materials' ? 'material' : facet === 'brands' ? 'brand' : 'size';
  const c = new Map<string, number>();
  for (const p of products) {
    const v = p[field]?.trim(); if (!v || !variantMatches(p, f, facet)) continue;
    c.set(v, (c.get(v) || 0) + 1);
  }
  const rows = [...c.entries()];
  return facet === 'sizes' ? rows.sort((a, b) => sizeRank(a[0]) - sizeRank(b[0]) || a[0].localeCompare(b[0])) : rows.sort((a, b) => a[0].localeCompare(b[0]));
}

/** A family in the products list: material plus the item words before the first number, e.g. "BMI CAP". */
export function familyOf(p: Pick<Product, 'name' | 'material' | 'brand' | 'size'>): { key: string; title: string } {
  const mat = p.material?.trim() || '';
  const words = p.name.trim().split(/\s+/);
  let i = 0;
  while (i < words.length && mat && words[i].toLowerCase() === mat.toLowerCase()) i++;
  const item: string[] = [];
  for (; i < words.length && !/[\d"'″]/.test(words[i]); i++) item.push(words[i]);
  const body = item.join(' ') || baseName(p);
  const title = [mat, body].filter(Boolean).join(' ');
  return { key: `${mat}|${body}`.toLowerCase(), title };
}

export interface Family { key: string; title: string; items: Product[] }

/** Families in the order they first appear; variants inside sorted by size, then name. */
export function groupFamilies(products: Product[]): Family[] {
  const map = new Map<string, Family>();
  for (const p of products) {
    const { key, title } = familyOf(p);
    let f = map.get(key);
    if (!f) map.set(key, (f = { key, title, items: [] }));
    f.items.push(p);
  }
  for (const f of map.values()) f.items.sort((a, b) => sizeRank(a.size) - sizeRank(b.size) || a.name.localeCompare(b.name));
  return [...map.values()];
}
