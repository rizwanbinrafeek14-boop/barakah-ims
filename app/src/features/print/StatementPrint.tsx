import { useParams } from 'react-router-dom';
import { useCustomers, useInvoicePayments, useInvoices } from '@/data/queries';
import type { CompanyCode } from '@/domain/types';
import { AGING, agingBucket, balanceOf, daysOverdue, invoicesOf, paidOn, statementRows } from '@/domain/payments';
import { formatSAR } from '@/domain/money';
import { fmtDate, todayISO } from '@/lib/utils';
import { DocTitle, InfoGrid, NotFound, PrintFooter, PrintLayout } from './PrintLayout';

/** Statement of account for one customer, per company (each company invoices separately). */
export default function StatementPrint() {
  const { id } = useParams();
  const customers = useCustomers();
  const invoices = useInvoices();
  const { data: payments = [] } = useInvoicePayments();
  const c = customers.data?.find((x) => x.id === id);
  if (customers.isLoading || invoices.isLoading) return null;
  if (!c) return <NotFound what="Customer" />;
  const all = invoicesOf(c, invoices.data || []);
  const counts = all.reduce((m, i) => m.set(i.company, (m.get(i.company) || 0) + 1), new Map<CompanyCode, number>());
  const main = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] || 'bv';
  const today = todayISO();
  return (
    <PrintLayout defaultCompany={main} title={`Statement ${c.company || c.name}`}>
      {(info, co) => {
        const mine = all.filter((i) => i.company === co);
        const rows = statementRows(mine, payments);
        const aging = [0, 0, 0, 0, 0];
        for (const i of mine) { const b = balanceOf(i, paidOn(payments, i.id)); if (b > 0) aging[agingBucket(daysOverdue(i, today))] += b; }
        const total = aging.reduce((a, b) => a + b, 0);
        return (
          <>
            <DocTitle en="STATEMENT OF ACCOUNT" ar="كشف حساب" accent={info.accentColor} />
            <InfoGrid rows={[['Customer', c.company || c.name], ['Date', fmtDate(today)], ['Attention', c.company ? c.name : null], ['VAT no.', c.vat_number], ['Address', c.address], ['Balance due', formatSAR(total)]]} />
            <table className="mt-4 w-full border-collapse text-[11px]">
              <thead><tr style={{ background: info.accentColor }} className="text-white">{['Date', 'Reference', 'Details', 'Debit', 'Credit', 'Balance'].map((h, i) => <th key={h} className={`px-2 py-1.5 font-semibold ${i >= 3 ? 'text-end' : 'text-start'}`}>{h}</th>)}</tr></thead>
              <tbody>
                {rows.length === 0 && <tr><td colSpan={6} className="px-2 py-6 text-center text-[#777]">No invoices from {info.nameEn} for this customer.</td></tr>}
                {rows.map((r, i) => (
                  <tr key={i} className="border-b border-[#e5e5e5]">
                    <td className="px-2 py-1.5 whitespace-nowrap">{fmtDate(r.date)}</td><td className="px-2 py-1.5 font-mono text-[10px]">{r.ref}</td><td className="px-2 py-1.5">{r.text}</td>
                    <td className="px-2 py-1.5 text-end tabular">{r.debit ? formatSAR(r.debit) : ''}</td><td className="px-2 py-1.5 text-end tabular">{r.credit ? formatSAR(r.credit) : ''}</td>
                    <td className="px-2 py-1.5 text-end font-semibold tabular">{formatSAR(r.balance)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <table className="mt-5 w-full border-collapse break-inside-avoid text-[11px]">
              <thead><tr className="bg-[#f3f3f3]">{[...AGING, 'Total due'].map((h) => <th key={h} className="border border-[#ddd] px-2 py-1.5 text-center font-semibold">{h}</th>)}</tr></thead>
              <tbody><tr>{[...aging, total].map((v, i) => <td key={i} className={`border border-[#ddd] px-2 py-2 text-center tabular ${i === 5 ? 'font-bold' : ''}`}>{formatSAR(v)}</td>)}</tr></tbody>
            </table>
            <PrintFooter info={info}>
              <p className="text-[10.5px] text-[#555]">Please let us know within 14 days if anything on this statement doesn’t match your records.</p>
            </PrintFooter>
          </>
        );
      }}
    </PrintLayout>
  );
}
