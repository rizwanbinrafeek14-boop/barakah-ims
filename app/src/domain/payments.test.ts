import { describe, expect, it } from 'vitest';
import { termsDays, agingBucket, balanceOf, daysOverdue, dueDateOf, invoicesOf, paidOn, statementRows } from './payments';
import type { Invoice, InvoicePayment } from './types';

const inv = (id: string, x: Partial<Invoice>) => ({ id, inv_no: `INV-${id}`, status: 'issued', total: 1000, issued_at: '2026-10-01T09:00:00Z', customer_id: null, client: 'ACME', ...x }) as Invoice;
const pay = (invoice_id: string, amount: number, paid_on: string) => ({ id: invoice_id + paid_on, invoice_id, amount, paid_on, method: 'Bank transfer', reference: null }) as InvoicePayment;

describe('payments', () => {
  it('due 30 days after issue unless set', () => {
    expect(dueDateOf(inv('a', {}))).toBe('2026-10-31');
    expect(dueDateOf(inv('a', { due_date: '2026-10-15' }))).toBe('2026-10-15');
  });
  it('reads days from payment terms', () => {
    expect([termsDays('45 days'), termsDays('Net 60'), termsDays('100% advance'), termsDays('As agreed'), termsDays(null)]).toEqual([45, 60, 0, 30, 30]);
    expect([termsDays('50% advance, balance 45 days'), termsDays('30% after 60 days'), termsDays('Cash on delivery'), termsDays('100%')]).toEqual([45, 60, 0, 30]);
  });
  it('balance and overdue days', () => {
    const p = [pay('a', 400, '2026-10-10'), pay('b', 50, '2026-10-10')];
    expect(paidOn(p, 'a')).toBe(400);
    expect(balanceOf(inv('a', {}), 400)).toBe(600);
    expect(balanceOf(inv('a', { status: 'paid' }), 0)).toBe(0);
    expect(balanceOf(inv('a', { status: 'void' }), 0)).toBe(0);
    expect(daysOverdue(inv('a', {}), '2026-10-31')).toBe(0);
    expect(daysOverdue(inv('a', {}), '2026-12-15')).toBe(45);
    expect([0, 1, 30, 31, 61, 91].map(agingBucket)).toEqual([0, 1, 1, 2, 3, 4]);
  });
  it('finds a customer\'s invoices by link or by name', () => {
    const list = [inv('a', { customer_id: 'c1', client: 'Other' }), inv('b', { client: ' acme ' }), inv('c', { customer_id: 'c2', client: 'ACME' })];
    expect(invoicesOf({ id: 'c1', name: 'Ali', company: 'ACME' }, list).map((i) => i.id)).toEqual(['a', 'b']);
  });
  it('statement runs the balance in date order and skips void', () => {
    const rows = statementRows(
      [inv('a', {}), inv('b', { issued_at: '2026-11-01T00:00:00Z', total: 500 }), inv('v', { status: 'void' }), inv('old', { status: 'paid', issued_at: '2026-09-01T00:00:00Z', total: 200 })],
      [pay('a', 1000, '2026-10-20'), pay('v', 5, '2026-10-02')],
    );
    expect(rows.map((r) => [r.ref, r.debit, r.credit, r.balance])).toEqual([
      ['INV-old', 200, 0, 200], ['INV-old', 0, 200, 0], ['INV-a', 1000, 0, 1000], ['INV-a', 0, 1000, 0], ['INV-b', 500, 0, 500],
    ]);
  });
});
