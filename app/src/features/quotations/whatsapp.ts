import type { Product, Quotation } from '@/domain/types';
import { COMPANY_INFO } from '@/domain/companies';
import { lineTotal, totals } from '@/domain/money';
import { fmtDate } from '@/lib/utils';

export function whatsappText(q: Quotation, products: Map<string, Product>, vatRate: number): string {
  const lines = q.quotation_lines || [];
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
  if (q.delivery) out.push('', `Delivery: ${q.delivery}`);
  if (q.notes) out.push(`Terms: ${q.notes}`);
  return out.join('\n');
}

export function openWhatsApp(text: string, phone?: string | null) {
  const digits = (phone || '').replace(/\D/g, '');
  window.open(`https://wa.me/${digits}?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
}
