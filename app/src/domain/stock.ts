import type { CompanyCode, Invoice, Product, Quotation, StockMovement } from './types';
import { COMPANIES } from './types';
import { normalizeQuotStatus } from './status';

export const DEFAULT_LOW_THRESHOLD = 10;
export const CRITICAL_QTY = 5;

export function qtyOf(p: Pick<Product, 'qty_bv' | 'qty_is' | 'qty_sw'>, co: CompanyCode): number {
  return Number(p[`qty_${co}`] ?? 0) || 0;
}
/** Units at each company's store summed over the products, the total, and how many stores hold any. */
export function storeStock(items: Pick<Product, 'qty_bv' | 'qty_is' | 'qty_sw'>[]) {
  const per = COMPANIES.map((co) => ({ co, qty: items.reduce((a, p) => a + qtyOf(p, co), 0) }));
  return { per, total: per.reduce((a, x) => a + x.qty, 0), stores: per.filter((x) => x.qty > 0).length };
}

/** For a store with none: the other store holding the most, so staff know where to get it. */
export function stockElsewhere(per: { co: CompanyCode; qty: number }[], co: CompanyCode): { co: CompanyCode; qty: number } | null {
  if ((per.find((x) => x.co === co)?.qty || 0) > 0) return null;
  const best = per.filter((x) => x.co !== co && x.qty > 0).sort((a, b) => b.qty - a.qty)[0];
  return best || null;
}

export function totalQty(p: Pick<Product, 'qty_bv' | 'qty_is' | 'qty_sw'>): number {
  return COMPANIES.reduce((a, co) => a + qtyOf(p, co), 0);
}

/**
 * A movement that only records where a product's stock started, so deleting a product added by mistake may drop it.
 * A stock correction is history even under an opening label: re-imports before 'Excel update' were saved as
 * 'Excel import' with the "Set to N (was M)" note that every correction gets.
 */
export const OPENING_REFS = ['Opening stock', 'Excel import'];
export function isOpeningMove(m: { reference: string | null; notes?: string | null }): boolean {
  return OPENING_REFS.includes(m.reference ?? '') && !/\bSet to \d/.test(m.notes ?? '');
}

/** Reserved stock: product id → company → quantity held for customers. */
export type Reserved = Map<string, Partial<Record<CompanyCode, number>>>;

/**
 * Accepted quotations hold their items until a tax invoice deducts the stock (or the quotation is cancelled), so
 * the same stock isn't promised twice. Lines typed as text (no product) hold nothing.
 */
export function reservedStock(quotations: Quotation[], invoices: Pick<Invoice, 'quotation_id' | 'status' | 'stock_deducted'>[]): Reserved {
  const done = new Set(invoices.filter((i) => i.status !== 'void' && i.stock_deducted && i.quotation_id).map((i) => i.quotation_id));
  const out: Reserved = new Map();
  for (const q of quotations) {
    if (normalizeQuotStatus(q.status) !== 'accepted' || done.has(q.id)) continue;
    for (const l of q.quotation_lines || []) {
      const n = Number(l.qty) || 0;
      if (!l.product_id || n <= 0) continue;
      const r = out.get(l.product_id) || {};
      r[q.company] = (r[q.company] || 0) + n;
      out.set(l.product_id, r);
    }
  }
  return out;
}
export function reservedOf(r: Reserved, productId: string, co?: CompanyCode): number {
  const x = r.get(productId);
  if (!x) return 0;
  return co ? x[co] || 0 : COMPANIES.reduce((a, c) => a + (x[c] || 0), 0);
}

/** Products a quotation (not yet accepted) asks for beyond what is free at its company: on hand − reserved. */
export function shortages(q: Pick<Quotation, 'company' | 'quotation_lines'>, products: Product[], r: Reserved) {
  const need = new Map<string, number>();
  for (const l of q.quotation_lines || []) if (l.product_id && Number(l.qty) > 0) need.set(l.product_id, (need.get(l.product_id) || 0) + Number(l.qty));
  return [...need].flatMap(([id, n]) => {
    const p = products.find((x) => x.id === id);
    const free = p ? qtyOf(p, q.company) - reservedOf(r, id, q.company) : 0;
    return p && n > free ? [{ p, need: n, free: Math.max(0, free) }] : [];
  });
}

/** Legacy rule: LOW only when ALL three companies are below the threshold. */
export function isLowStock(p: Pick<Product, 'qty_bv' | 'qty_is' | 'qty_sw'>, threshold = DEFAULT_LOW_THRESHOLD): boolean {
  return COMPANIES.every((co) => qtyOf(p, co) < threshold);
}
/** Critical: under 5 units in any one company. */
export function isCritical(p: Pick<Product, 'qty_bv' | 'qty_is' | 'qty_sw'>): boolean {
  return COMPANIES.some((co) => qtyOf(p, co) < CRITICAL_QTY);
}
export function stockValue(p: Pick<Product, 'qty_bv' | 'qty_is' | 'qty_sw' | 'price'>): number {
  return totalQty(p) * (Number(p.price) || 0);
}

/**
 * Desktop wrote `qty` (positive), mobile/transfers/PO receipts wrote `qty_change` (signed).
 * Always read through these helpers so both kinds of rows count.
 */
export function movementQty(m: Pick<StockMovement, 'qty' | 'qty_change'>): number {
  if (m.qty != null && !Number.isNaN(Number(m.qty))) return Math.abs(Number(m.qty));
  if (m.qty_change != null) return Math.abs(Number(m.qty_change));
  return 0;
}
/** Signed effect on stock: + in, − out. Old adjustments saved without a direction → 0. */
export function movementDelta(m: Pick<StockMovement, 'type' | 'qty' | 'qty_change'>): number {
  const q = movementQty(m);
  switch (m.type) {
    case 'in': return q;
    case 'out': return -q;
    case 'transfer': return m.qty_change != null ? Math.sign(Number(m.qty_change)) * q : -q;
    default: return Number(m.qty_change) || 0;
  }
}
/** Stock that left (sold, issued, moved): a counting correction isn't demand. */
export function isOutflow(m: Pick<StockMovement, 'type' | 'qty' | 'qty_change'>): boolean {
  return m.type !== 'adjustment' && movementDelta(m) < 0;
}

/** Values to write for a new movement — fills BOTH columns so old and new apps agree. */
export function movementColumns(delta: number) {
  return { qty: Math.abs(delta), qty_change: delta };
}

export interface MoverStat {
  product: Product;
  moveCount: number;
  unitsOut: number;
  lastDate: string | null;
  dailyAvg: number;
  daysLeft: number | null; // null = infinite
  suggestedReorder: number;
  value: number;
}

/** Movement analysis: fast = top half by units out (min 1); slow = rest + no movement. */
export function analyseMovements(products: Product[], movements: StockMovement[], periodDays: number, now = Date.now()) {
  const cutoff = now - periodDays * 864e5;
  const stats = new Map<string, MoverStat>();
  for (const p of products) {
    stats.set(p.id, { product: p, moveCount: 0, unitsOut: 0, lastDate: null, dailyAvg: 0, daysLeft: null, suggestedReorder: 0, value: stockValue(p) });
  }
  let periodCount = 0;
  for (const m of movements) {
    const s = stats.get(m.product_id);
    if (!s) continue;
    if (!s.lastDate || m.created_at > s.lastDate) s.lastDate = m.created_at;
    if (new Date(m.created_at).getTime() >= cutoff) {
      periodCount++;
      s.moveCount++;
      if (isOutflow(m)) s.unitsOut += movementQty(m);
    }
  }
  const all = [...stats.values()];
  for (const s of all) {
    s.dailyAvg = s.unitsOut / periodDays;
    const total = totalQty(s.product);
    s.daysLeft = s.dailyAvg > 0 ? Math.floor(total / s.dailyAvg) : null;
    s.suggestedReorder = Math.max(0, Math.round(s.dailyAvg * 30) - total);
  }
  all.sort((a, b) => b.unitsOut - a.unitsOut);
  const moving = all.filter((s) => s.unitsOut > 0);
  const idle = all.filter((s) => s.unitsOut === 0);
  const mid = Math.floor(moving.length / 2);
  const fast = moving.slice(0, Math.max(1, mid));
  const slow = [...moving.slice(Math.max(1, mid)), ...idle];
  return { fast, slow, periodCount };
}

/** Stock take sheet: every product holding any stock (archived ones too, negatives included), by category then name. */
export function stockSheetRows<P extends Pick<Product, 'name' | 'category' | 'qty_bv' | 'qty_is' | 'qty_sw'>>(products: P[]) {
  return products
    .filter((p) => COMPANIES.some((c) => qtyOf(p, c) !== 0))
    .sort((a, b) => Number(!a.category) - Number(!b.category) || (a.category || '').localeCompare(b.category || '') || a.name.localeCompare(b.name));
}
