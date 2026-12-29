export const DEFAULT_VAT_RATE = 15;

export interface LineLike { qty: number | string | null; unit_price: number | string | null }

export function round2(n: number): number { return Math.round(Number((n * 100).toPrecision(14))) / 100; /* 10.075 × 100 is 1007.4999… in a computer */ }
export function lineTotal(l: LineLike): number { return round2((Number(l.qty) || 0) * (Number(l.unit_price) || 0)); }

/** The VAT rate a saved document was made with: a later change in Settings must not alter an old quotation. */
export function savedVatRate(doc: { subtotal: number | null; vat: number | null }, current: number): number {
  const sub = Number(doc.subtotal), vat = Number(doc.vat);
  if (doc.vat == null || !(sub > 0) || round2(sub * (current / 100)) === vat) return current;
  return Math.round((vat / sub) * 1000) / 10;
}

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
