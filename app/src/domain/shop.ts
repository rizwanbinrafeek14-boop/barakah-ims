import type { Product, ProductImage } from './types';
import { MATERIALS, normalizeCat } from './catalogue';
import { sizeOf } from './find';
import { totalQty } from './stock';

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
  if (p.card_id) return { key: `card:${p.card_id}`, title: '' }; // titled after its lead in groupProducts
  return autoKey(p);
}

function autoKey(p: Product): { key: string; title: string } {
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
    if (!g.title) g.title = withBrand(autoKey(g.variants.find((v) => v.id === v.card_id) ?? g.variants[0]).title, g.variants);
    g.brands = uniq(g.variants.map((v) => v.brand));
    g.materials = uniq(g.variants.map((v) => v.material));
    g.photo = g.variants.find((v) => v.photo_url)?.photo_url ?? null;
    const prices = g.variants.map((v) => Number(v.price)).filter((x) => x > 0);
    g.minPrice = prices.length ? Math.min(...prices) : null;
    g.newest = g.variants.reduce((a, v) => ((v.created_at || '') > a ? v.created_at || '' : a), '');
    g.variants.sort((a, b) => (a.material || '').localeCompare(b.material || '') || (a.brand || '').localeCompare(b.brand || '') || sizeRankOf(a) - sizeRankOf(b) || a.name.localeCompare(b.name));
  }
  return [...map.values()];
}

/** A card of one brand is named after it, so two brands of one sub-category tell apart: "BMI CAP · BIS". */
function withBrand(title: string, items: Pick<Product, 'brand'>[]): string {
  const b = uniq(items.map((p) => p.brand));
  return b.length === 1 && !title.toLowerCase().includes(b[0].toLowerCase()) ? `${title} · ${b[0]}` : title;
}

/** Inch sizes like 1/2", 1-1/2", 3/8x1/4" sort by their first number; anything else after them. */
export function sizeRank(s: string | null | undefined): number {
  const m = (s || '').match(/^(\d+)(?:[-\s](\d+)\/(\d+)|\/(\d+))?/);
  if (!m) return Number.MAX_SAFE_INTEGER;
  const whole = Number(m[1]);
  if (m[4]) return whole / Number(m[4]);
  return whole + (m[2] ? Number(m[2]) / Number(m[3]) : 0);
}

/** A product's size rank, read from its name when the Size field is empty or written oddly ("11/2"" is 1 1/2"). */
export const sizeRankOf = (p: Pick<Product, 'name' | 'size'>) => sizeRank(sizeOf(p) ?? p.size);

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

/** The saved material; with none, a name starting with one ("CPVC TEE 1\"") still counts as that material. */
export function materialOf(p: Pick<Product, 'name' | 'material'>): string {
  const first = p.name.trim().split(/\s+/)[0]?.toLowerCase();
  return p.material?.trim() || MATERIALS.find((m) => m.toLowerCase() === first) || '';
}

/** A family in the products list: material plus the item words before the first number, e.g. "BMI CAP". */
export function familyOf(p: Pick<Product, 'name' | 'material' | 'brand' | 'size'>): { key: string; title: string } {
  // the brand is not part of the item: "KITZ BRASS BALL VALVE" and "Crane BRASS BALL VALVE" are one family
  const name = p.brand?.trim() ? p.name.replace(new RegExp(`(^|\\s)${esc(p.brand.trim())}(?=\\s|$)`, 'gi'), ' ') : p.name;
  const words = name.trim().split(/\s+/);
  const mat = materialOf(p);
  let i = 0;
  while (i < words.length && mat && words[i].toLowerCase() === mat.toLowerCase()) i++;
  const item: string[] = [];
  // a schedule (S/40, SCH80, S/XXS) is a sub-family, not part of the item: "CS CON RED S/40" sits under "CS CON RED"
  for (; i < words.length && !/[\d"'″]/.test(words[i]) && !/^(s|sch)(\/|\.)?(std|xs|xxs)?$/i.test(words[i]); i++) item.push(words[i]);
  const body = item.join(' ') || baseName(p);
  const title = [body === body.toUpperCase() ? mat.toUpperCase() : mat, body].filter(Boolean).join(' ');
  // the same item spelt two ways is one family
  return { key: `${mat}|${body}`.toLowerCase().replace(/\badapter(s?)\b/g, 'adaptor$1'), title };
}

// a size at the end of a name: 1/2", 2", 1 1/4"X1/2", 50 MM
const SIZE_PART = String.raw`(?:\d+\s+)?\d+\/\d+\s*["”″]?|\d+(?:\.\d+)?\s*["”″]|\d+\s*mm`;
const TRAILING_SIZE = new RegExp(String.raw`\s(?:${SIZE_PART})(?:\s*[x×]\s*(?:${SIZE_PART}|\d+))*\s*$`, 'i');

/**
 * The product line: the name without its size or brand, e.g. "CS CON RED S/80 BW A234 WPB" for every size of it.
 * The key ignores the often-dropped words ASTM and ANSI.
 */
export function lineOf(p: Pick<Product, 'name' | 'brand' | 'size'>): { key: string; title: string } {
  let n = ` ${p.name} `;
  for (const t of [p.size, p.brand]) if (t?.trim()) n = n.replace(new RegExp(`(^|\\s)${esc(t.trim())}(?=\\s)`, 'gi'), ' ');
  const title = n.replace(/\s+/g, ' ').trim().replace(TRAILING_SIZE, '').trim() || p.name.trim();
  return { title, key: title.toLowerCase().replace(/\b(astm|ansi)\b/g, ' ').replace(/\s+/g, ' ').trim() };
}
const MAT_ALIAS: Record<string, string> = { FCS: 'CS', FSS: 'SS', GMI: 'GI' }; // forged CS / SS, malleable GI
const SHORT: Record<string, string> = { eql: 'equal', red: 'reducer', bush: 'bushing' }; // short spellings of product words in names

/** The brand heading; blank and "NO BRAND" are none. */
export const brandOf = (p: Pick<Product, 'brand'>) => { const b = p.brand?.trim().toUpperCase() || ''; return b === 'NO BRAND' ? '' : b; };

/** The product (sub-category) without its material: "CAP", "BALL VALVE"; with no sub-category, the family name. */
export function productOf(p: Pick<Product, 'name' | 'material' | 'brand' | 'size' | 'sub_type'>): string {
  const mat = materialOf(p).toLowerCase();
  const words = (p.sub_type?.trim() || familyOf(p).title).split(/\s+/);
  return (words.filter((w) => w.toLowerCase() !== mat).join(' ') || words.join(' ')).toUpperCase();
}

/** The size with its reducing end, so 2"X1" and 2"X1/2" tell apart; null when no size is known. */
function fullSizeOf(p: Pick<Product, 'name' | 'size'>): string | null {
  const main = sizeOf(p);
  const end = `${p.size || ''} | ${p.name}`.match(/\d\s*["”″]?\s*[x×]\s*(\d+(?:[\s-]+\d+\/\d+|\/\d+)?)/i)?.[1];
  return main && `${main}${end ? `x${end.replace(/[\s-]+/g, ' ')}` : ''}`;
}

/**
 * What to offer besides `p`: the same product in the same size (any brand, schedule or material; its own material
 * first), and the same product and material in other sizes. In stock comes first in both.
 */
export function similarProducts(p: Product, products: Product[]): { sameSize: Product[]; otherSizes: Product[] } {
  const cat = normalizeCat(p.category), item = productOf(p), mat = materialOf(p).toLowerCase(), size = fullSizeOf(p);
  const sameMat = (x: Product) => materialOf(x).toLowerCase() === mat;
  const inStock = (x: Product) => totalQty(x) > 0;
  const sameSize: Product[] = [], otherSizes: Product[] = [];
  for (const x of products) {
    if (x.id === p.id || normalizeCat(x.category) !== cat || productOf(x) !== item) continue;
    if (size && fullSizeOf(x) === size) sameSize.push(x);
    else if (sameMat(x)) otherSizes.push(x);
  }
  sameSize.sort((a, b) => +sameMat(b) - +sameMat(a) || +inStock(b) - +inStock(a) || a.name.localeCompare(b.name));
  otherSizes.sort((a, b) => +inStock(b) - +inStock(a) || sizeRankOf(a) - sizeRankOf(b) || a.name.localeCompare(b.name));
  return { sameSize, otherSizes };
}

/** Schedule / type: the name without material, product, brand or size, e.g. "150 NPT", "S/40 BW A234 WPB". */
export function typeOf(p: Pick<Product, 'name' | 'material' | 'brand' | 'size' | 'sub_type'>): string {
  const drop = new Set([materialOf(p), ...productOf(p).split(/\s+/)].map((w) => w.toLowerCase()));
  return lineOf(p).title.split(/\s+/).filter((w, i) => !drop.has(w.toLowerCase()) && !drop.has(SHORT[w.toLowerCase()]) && !(i === 0 && MAT_ALIAS[w.toUpperCase()])).join(' ');
}

/** A heading in the products list and what sits under it: brands under a product, types under a brand. */
export interface Family { key: string; title: string; items: Product[]; subs?: Family[] }

function groupBy(items: Product[], keyOf: (p: Product) => string, prefix: string): Family[] {
  const map = new Map<string, Family>();
  for (const p of items) {
    const title = keyOf(p), key = `${prefix}|${title.toLowerCase()}`;
    (map.get(key) ?? map.set(key, { key, title, items: [] }).get(key)!).items.push(p);
  }
  // blank (no brand, no type) last; the rest A–Z with numbers in order (150 before 3000)
  return [...map.values()].sort((a, b) => +!a.title - +!b.title || a.title.localeCompare(b.title, undefined, { numeric: true }));
}

/**
 * Products list tree for one material: product (sub-category) → brand → schedule / type → sizes smallest first.
 * Products A–Z.
 */
export function groupProductTree(products: Product[], material = ''): Family[] {
  const bySize = (a: Product, b: Product) => sizeRankOf(a) - sizeRankOf(b) || a.name.localeCompare(b.name);
  return groupBy(products, productOf, material).map((f) => ({
    ...f,
    items: [...f.items].sort(bySize),
    subs: groupBy(f.items, brandOf, f.key).map((b) => ({ ...b, subs: groupBy(b.items, typeOf, b.key).map((t) => ({ ...t, items: t.items.sort(bySize) })) })),
  }));
}

/** The same item, specs and size across brands, e.g. "BRASS BALL VALVE 1\"" holding the KITZ and Crane ones. */
export interface SizeBucket { key: string; title: string; items: Product[] }

/** Buckets sorted by size, then title; items inside sorted by brand. */
export function sizeBuckets<T extends Pick<Product, 'name' | 'brand' | 'material' | 'size'>>(items: T[]): { key: string; title: string; items: T[] }[] {
  const map = new Map<string, { key: string; title: string; items: T[] }>();
  for (const p of items) {
    const base = baseName(p), mat = p.material?.trim() || '', size = p.size?.trim() || '';
    const key = `${mat}|${base}|${size.replace(/\s+/g, '')}`.toLowerCase();
    let b = map.get(key);
    if (!b) map.set(key, (b = { key, title: [base === base.toUpperCase() ? mat.toUpperCase() : mat, base, size].filter(Boolean).join(' '), items: [] }));
    b.items.push(p);
  }
  for (const b of map.values()) b.items.sort((a, c) => (a.brand || '').localeCompare(c.brand || '') || a.name.localeCompare(c.name));
  return [...map.values()].sort((a, b) => sizeRankOf(a.items[0]) - sizeRankOf(b.items[0]) || a.title.localeCompare(b.title));
}

export interface Slide { url: string; label?: string }

/** Gallery image urls per product, in the order given (build once per list, not per card). */
export function galleryByProduct(images: Pick<ProductImage, 'product_id' | 'file_url' | 'kind'>[] = []): Map<string, string[]> {
  const by = new Map<string, string[]>();
  for (const i of images) if (i.kind === 'gallery') { const l = by.get(i.product_id); if (l) l.push(i.file_url); else by.set(i.product_id, [i.file_url]); }
  return by;
}

/** Pictures for a card's slider: each variant's gallery images (else its main photo), once each, labelled by variant. */
export function cardSlides(variants: Product[], by: Map<string, string[]> = new Map(), max = 8): Slide[] {
  const out: Slide[] = [], seen = new Set<string>();
  for (const v of variants) {
    const label = variants.length > 1 ? [v.brand, v.size].filter(Boolean).join(' · ') || v.name : undefined;
    for (const url of by.get(v.id) || (v.photo_url ? [v.photo_url] : [])) {
      if (out.length >= max) return out;
      if (!seen.has(url)) { seen.add(url); out.push({ url, label }); }
    }
  }
  return out;
}
