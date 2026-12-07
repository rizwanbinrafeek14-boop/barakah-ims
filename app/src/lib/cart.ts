import { useSyncExternalStore } from 'react';
import { safeLocal } from './utils';

/** Quote cart: product ids and quantities, kept on this device until a quotation is created from it. */
export interface CartLine { product_id: string; qty: number }

const KEY = 'bims_quote_cart';
const listeners = new Set<() => void>();
let lines: CartLine[] = read();

function read(): CartLine[] {
  try {
    const v = JSON.parse(safeLocal(KEY) || '[]');
    return Array.isArray(v) ? v.filter((l) => typeof l?.product_id === 'string' && l.qty > 0) : [];
  } catch { return []; }
}
function write(next: CartLine[]) {
  lines = next;
  safeLocal(KEY, next.length ? JSON.stringify(next) : null);
  listeners.forEach((f) => f());
}
// Keep several open tabs in step.
if (typeof window !== 'undefined') window.addEventListener('storage', (e) => { if (e.key === KEY) { lines = read(); listeners.forEach((f) => f()); } });

export const cart = {
  add(product_id: string, qty = 1) {
    const hit = lines.find((l) => l.product_id === product_id);
    write(hit ? lines.map((l) => (l === hit ? { ...l, qty: l.qty + qty } : l)) : [...lines, { product_id, qty }]);
  },
  setQty(product_id: string, qty: number) { write(qty > 0 ? lines.map((l) => (l.product_id === product_id ? { ...l, qty } : l)) : lines.filter((l) => l.product_id !== product_id)); },
  remove(product_id: string) { write(lines.filter((l) => l.product_id !== product_id)); },
  clear() { write([]); },
};

export function useCart(): CartLine[] {
  return useSyncExternalStore((f) => { listeners.add(f); return () => listeners.delete(f); }, () => lines);
}
