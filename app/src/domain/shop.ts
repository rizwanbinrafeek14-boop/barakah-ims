import type { Product, ProductImage } from './types';
import { MATERIALS, normalizeCat } from './catalogue';
import { sizeOf } from './find';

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

export interface Family { key: string; title: string; items: Product[]; subs?: Family[] }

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
/** The bend angle in a name: 45 for "ELBOW 45° S/80", "ELBOW 45 DEG" or "45 DEGREE ELBOW"; null when it has none. */
export function angleOf(name: string): number | null {
  const m = /(?:^|\s)(\d{2,3}(?:\.\d+)?)\s*(?:°|º|deg(?:ree)?s?\b)/i.exec(name);
  return m ? Number(m[1]) : null;
}
/** Is one line the other plus more words ("CS CON RED S/80 BW" and "CS CON RED S/80 BW A234 WPB")? */
const sameLine = (a: string, b: string) => a === b || a.startsWith(b + ' ') || b.startsWith(a + ' ');

/**
 * Families in the order they first appear; variants inside sorted by size, then name.
 * Product cards (Make product card / Move to card) are sub-families: "CS CON RED S/40 BW" and "… S/80 BW"
 * sit under "CS CON RED". A family holding one card only is that card, under its own name.
 */
export function groupFamilies(products: Product[]): Family[] {
  const map = new Map<string, Family & { by: Map<string, Family> }>();
  const cardTop = new Map<string, { key: string; title: string }>(); // a card stays whole, under its first product's family
  for (const p of products) {
    let top = familyOf(p);
    if (p.card_id) { const t = cardTop.get(p.card_id); if (t) top = t; else cardTop.set(p.card_id, top); }
    let f = map.get(top.key);
    if (!f) map.set(top.key, (f = { ...top, items: [], by: new Map() }));
    f.items.push(p);
    const subKey = p.card_id ? `card:${p.card_id}` : top.key;
    let sub = f.by.get(subKey);
    if (!sub) f.by.set(subKey, (sub = { key: subKey, title: p.card_id ? p.sub_type?.trim() || top.title : top.title, items: [] }));
    sub.items.push(p);
  }
  const bySize = (a: Product, b: Product) => sizeRankOf(a) - sizeRankOf(b) || a.name.localeCompare(b.name);
  return [...map.values()].map(({ by, ...f }) => {
    f.items.sort(bySize);
    // In a family with cards, a product on no card joins the card of its line, so the same item never sits both
    // inside and outside a group; the rest of one line (two sizes or more) get a group of their own.
    const loose = by.get(f.key), cards = [...by.values()].filter((x) => x !== loose);
    if (loose && cards.length) {
      const cardLines = cards.flatMap((c) => c.items.map((p) => ({ c, line: lineOf(p).key })));
      const lines = new Map<string, Family>();
      for (const p of loose.items) {
        const l = lineOf(p);
        const hit = cardLines.filter((x) => sameLine(x.line, l.key)).sort((a, b) => b.line.length - a.line.length)[0];
        if (hit) { hit.c.items.push(p); continue; }
        const g = lines.get(l.key) ?? lines.set(l.key, { key: `line:${f.key}|${l.key}`, title: l.title, items: [] }).get(l.key)!;
        g.items.push(p);
      }
      by.delete(f.key);
      const rest: Product[] = [];
      for (const g of lines.values()) if (g.items.length > 1) by.set(g.key, g); else rest.push(...g.items);
      if (rest.length) by.set(f.key, { key: f.key, title: f.title, items: rest });
    }
    // Elbows and bends: one heading per angle (45° before 90°) when the plain products span two angles or more
    const plain = by.get(f.key), angles = new Map<number, Product[]>();
    for (const p of plain?.items ?? []) { const a = angleOf(p.name); if (a != null) (angles.get(a) ?? angles.set(a, []).get(a)!).push(p); }
    if (plain && angles.size > 1) {
      by.delete(f.key);
      for (const [a, items] of [...angles].sort((x, y) => x[0] - y[0])) by.set(`angle:${f.key}|${a}`, { key: `angle:${f.key}|${a}`, title: `${f.title} ${a}°`, items });
      const rest = plain.items.filter((p) => angleOf(p.name) == null);
      if (rest.length) by.set(f.key, { key: f.key, title: f.title, items: rest });
    }
    const subs = [...by.values()];
    if (subs.length === 1) return { ...f, key: subs[0].key, title: subs[0].title };
    subs.forEach((x) => { x.items.sort(bySize); if (x.key.startsWith('card:')) x.title = withBrand(x.title, x.items); });
    // cards first, by name, then the angles smallest first; the products on no card last
    const order = (x: Family) => (x.key === f.key ? 2 : x.key.startsWith('angle:') ? 1 : 0);
    return { ...f, subs: subs.sort((a, b) => order(a) - order(b) || a.title.localeCompare(b.title, undefined, { numeric: true })) };
  });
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
