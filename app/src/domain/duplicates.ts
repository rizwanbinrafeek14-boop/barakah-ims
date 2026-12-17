import type { Product } from './types';

const norm = (s: string) => s.toLowerCase().replace(/["'`″]/g, '').replace(/\s+/g, ' ').trim();

/** One key per real item: the name, plus the size only when the name doesn't already say it ("COUPLING 1/2"" with or without size 1/2"). */
export function sameItemKey(p: { name: string; size?: string | null }): string {
  const n = norm(p.name), s = norm(p.size || '');
  return s && !` ${n} `.includes(` ${s} `) ? `${n}|${s}` : n;
}

/** Products sharing a code, or the same item under different codes; each set of products listed once. */
export function duplicateGroups(products: Product[]): { reason: string; items: Product[] }[] {
  const byKey = new Map<string, { reason: string; items: Product[] }>();
  for (const p of products) {
    const keys: [string, string][] = [['item:' + sameItemKey(p), 'Same name and size']];
    if (p.code?.trim()) keys.unshift(['code:' + norm(p.code), `Same code “${p.code.trim()}”`]);
    for (const [k, reason] of keys) {
      const g = byKey.get(k) ?? byKey.set(k, { reason, items: [] }).get(k)!;
      g.items.push(p);
    }
  }
  const seen = new Set<string>();
  return [...byKey.values()].filter((g) => {
    if (g.items.length < 2) return false;
    const sig = g.items.map((p) => p.id).sort().join(',');
    return !seen.has(sig) && !!seen.add(sig);
  });
}
