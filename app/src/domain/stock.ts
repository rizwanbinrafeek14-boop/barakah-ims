import type { CompanyCode, Product, StockMovement } from './types';
import { COMPANIES } from './types';

export const DEFAULT_LOW_THRESHOLD = 10;
export const CRITICAL_QTY = 5;

export function qtyOf(p: Pick<Product, 'qty_bv' | 'qty_is' | 'qty_sw'>, co: CompanyCode): number {
  return Number(p[`qty_${co}`] ?? 0) || 0;
}
export function totalQty(p: Pick<Product, 'qty_bv' | 'qty_is' | 'qty_sw'>): number {
  return COMPANIES.reduce((a, co) => a + qtyOf(p, co), 0);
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
/** Signed effect on stock: + in, − out. Adjustments have no reliable direction → 0. */
export function movementDelta(m: Pick<StockMovement, 'type' | 'qty' | 'qty_change'>): number {
  const q = movementQty(m);
  switch (m.type) {
    case 'in': return q;
    case 'out': return -q;
    case 'transfer': return m.qty_change != null ? Math.sign(Number(m.qty_change)) * q : -q;
    default: return m.qty_change != null && m.qty == null ? Number(m.qty_change) : 0;
  }
}
export function isOutflow(m: Pick<StockMovement, 'type' | 'qty' | 'qty_change'>): boolean {
  return movementDelta(m) < 0;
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
