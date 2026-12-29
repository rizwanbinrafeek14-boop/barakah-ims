import type { Customer, Invoice, InvoicePayment } from './types';
import { dayISO } from '@/lib/utils';

/** Invoices without their own due date are due this many days after issue. */
export const DEFAULT_DUE_DAYS = 30;
const DAY = 86_400_000;

export function addDays(isoDate: string, days: number): string {
  return new Date(Date.parse(isoDate.slice(0, 10) + 'T00:00:00Z') + days * DAY).toISOString().slice(0, 10);
}
/** Days to pay from the quotation's payment terms ("45 days", "Net 60", "advance" → 0); otherwise the default. */
export function termsDays(terms: string | null | undefined): number {
  const t = (terms || '').toLowerCase();
  // "50% advance, balance 45 days": the days decide, never the percentage
  const m = t.match(/(\d{1,3})\s*-?\s*days?/) || (/advance|cash|immediate|on order/.test(t) ? null : t.match(/(?:^|\D)(\d{1,3})(?![\d.]*\s*%)(?!\d)/));
  return m ? Number(m[1]) : /advance|cash|immediate|on order/.test(t) ? 0 : DEFAULT_DUE_DAYS;
}
export function dueDateOf(inv: Pick<Invoice, 'due_date' | 'issued_at'>): string {
  return inv.due_date || addDays(dayISO(inv.issued_at), DEFAULT_DUE_DAYS);
}
export function paidOn(payments: InvoicePayment[], invoiceId: string): number {
  return payments.reduce((a, p) => a + (p.invoice_id === invoiceId ? Number(p.amount) || 0 : 0), 0);
}
/** What the customer still owes. Void owes nothing; "paid" from before payments were recorded owes nothing. */
export function balanceOf(inv: Pick<Invoice, 'status' | 'total'>, paid: number): number {
  if (inv.status !== 'issued') return 0;
  return Math.max(0, Math.round(((Number(inv.total) || 0) - paid) * 100) / 100);
}
/** Days past the due date, 0 when not yet due. `today` is YYYY-MM-DD. */
export function daysOverdue(inv: Pick<Invoice, 'due_date' | 'issued_at'>, today: string): number {
  return Math.max(0, Math.round((Date.parse(today) - Date.parse(dueDateOf(inv))) / DAY));
}
export const AGING = ['Current', '1–30 days', '31–60 days', '61–90 days', 'Over 90 days'] as const;
export function agingBucket(days: number): number {
  return days <= 0 ? 0 : days <= 30 ? 1 : days <= 60 ? 2 : days <= 90 ? 3 : 4;
}

const norm = (s: string | null | undefined) => (s || '').trim().toLowerCase();
/** A customer's invoices: linked by id, or (older invoices) by the client name matching the company or contact name. */
export function invoicesOf(c: Pick<Customer, 'id' | 'name' | 'company'>, invoices: Invoice[]): Invoice[] {
  const names = new Set([norm(c.company), norm(c.name)].filter(Boolean));
  return invoices.filter((i) => i.customer_id ? i.customer_id === c.id : names.has(norm(i.client)));
}

export interface StatementRow { date: string; ref: string; text: string; debit: number; credit: number; balance: number }
/** Invoices (debit) and payments (credit) in date order with a running balance. Void invoices are left out. */
export function statementRows(invoices: Invoice[], payments: InvoicePayment[]): StatementRow[] {
  const live = invoices.filter((i) => i.status !== 'void');
  const ids = new Set(live.map((i) => i.id));
  const no = new Map(live.map((i) => [i.id, i.inv_no]));
  const items = [
    ...live.map((i) => ({ date: dayISO(i.issued_at), order: 0, ref: i.inv_no, text: `Tax invoice · due ${dueDateOf(i)}`, debit: Number(i.total) || 0, credit: 0 })),
    // "paid" from before payments were recorded: show it as settled so the balance matches
    ...live.filter((i) => i.status === 'paid' && !payments.some((p) => p.invoice_id === i.id))
      .map((i) => ({ date: dayISO(i.issued_at), order: 1, ref: i.inv_no, text: 'Marked paid', debit: 0, credit: Number(i.total) || 0 })),
    ...payments.filter((p) => ids.has(p.invoice_id)).map((p) => ({ date: p.paid_on, order: 1, ref: no.get(p.invoice_id) || '', text: ['Payment', p.method, p.reference].filter(Boolean).join(' · '), debit: 0, credit: Number(p.amount) || 0 })),
  ].sort((a, b) => a.date.localeCompare(b.date) || a.order - b.order);
  let bal = 0;
  return items.map((x) => { bal = Math.round((bal + x.debit - x.credit) * 100) / 100; return { date: x.date, ref: x.ref, text: x.text, debit: x.debit, credit: x.credit, balance: bal }; });
}
