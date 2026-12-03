export const DEFAULT_VAT_RATE = 15;

export interface LineLike { qty: number | string | null; unit_price: number | string | null }

export function round2(n: number): number { return Math.round((n + Number.EPSILON) * 100) / 100; }
export function lineTotal(l: LineLike): number { return round2((Number(l.qty) || 0) * (Number(l.unit_price) || 0)); }

export function totals(lines: LineLike[], vatRatePct: number = DEFAULT_VAT_RATE) {
  const subtotal = round2(lines.reduce((a, l) => a + lineTotal(l), 0));
  const vat = round2(subtotal * (vatRatePct / 100));
  return { subtotal, vat, total: round2(subtotal + vat) };
}

export function formatSAR(n: number | null | undefined, opts: { compact?: boolean } = {}): string {
  const v = Number(n) || 0;
  if (opts.compact && Math.abs(v) >= 1000) {
    return 'SAR ' + new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(v);
  }
  return 'SAR ' + v.toLocaleString('en', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
export function formatNum(n: number | null | undefined): string {
  return (Number(n) || 0).toLocaleString('en');
}
