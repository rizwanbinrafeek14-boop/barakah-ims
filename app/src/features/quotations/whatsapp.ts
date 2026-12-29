import type { Product, Quotation } from '@/domain/types';
import { COMPANY_INFO } from '@/domain/companies';
import { lineTotal, totals } from '@/domain/money';
import { fmtDate } from '@/lib/utils';

export function whatsappText(q: Quotation, products: Map<string, Product>, vatRate: number): string {
  const lines = [...(q.quotation_lines || [])].sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));
  const t = totals(lines, vatRate);
  const name = COMPANY_INFO[q.company]?.nameEn || 'Barakah Group';
  const out = [`*${name}*`, `*Quotation ${q.quot_no}*`, `Date: ${fmtDate(q.quot_date || q.created_at)}`, `Client: ${q.client}`];
  if (q.client_ref) out.push(`Ref: ${q.client_ref}`);
  out.push('', '*Items:*');
  lines.forEach((l, i) => {
    const desc = l.custom_desc || (l.product_id && products.get(l.product_id)?.name) || 'Item';
    out.push(`${i + 1}. ${desc} — ${l.qty} ${l.unit || 'PCS'} × SAR ${Number(l.unit_price || 0).toFixed(2)} = SAR ${lineTotal(l).toFixed(2)}`);
  });
  out.push('', `Subtotal: SAR ${t.subtotal.toFixed(2)}`, `VAT (${vatRate}%): SAR ${t.vat.toFixed(2)}`, `*Total: SAR ${t.total.toFixed(2)}*`);
  out.push('');
  if (q.validity) out.push(`Validity: ${q.validity}`);
  if (q.delivery_time) out.push(`Delivery time: ${q.delivery_time}`);
  if (q.payment_terms) out.push(`Payment terms: ${q.payment_terms}`);
  if (q.delivery) out.push(`Delivery: ${q.delivery}`);
  if (q.notes) out.push(`Terms: ${q.notes}`);
  return out.join('\n');
}

/** wa.me needs the full international number: 050 123 4567 → 966501234567. With two numbers saved, the first is used. */
export function waNumber(phone?: string | null): string {
  const d = (phone || '').split(/[/,;]/)[0].replace(/\D/g, '').replace(/^00/, '');
  return /^0[1-9]\d{8}$/.test(d) ? `966${d.slice(1)}` : /^5\d{8}$/.test(d) ? `966${d}` : d;
}

export function openWhatsApp(text: string, phone?: string | null) {
  window.open(`https://wa.me/${waNumber(phone)}?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
}
