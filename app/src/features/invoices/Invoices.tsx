import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { AlarmClock, Ban, Banknote, CheckCircle2, Printer, ReceiptText } from 'lucide-react';
import { Badge, Button, Card, ConfirmDialog, EmptyState, FilterPanel, PageHeader, SearchInput, Select, Skeleton, StatCard, Table, Td } from '@/components/ui';
import { CompanyTag, SetupNotice } from '@/components/shared';
import { useInvalidate, useInvoicePayments, useInvoices, qk } from '@/data/queries';
import { must, sb } from '@/lib/supabase';
import { usePerms, logActivity } from '@/lib/auth';
import { COMPANIES, type CompanyCode, type Invoice } from '@/domain/types';
import { COMPANY_NAMES } from '@/domain/companies';
import { formatSAR } from '@/domain/money';
import { errMsg, fmtDate, todayISO } from '@/lib/utils';
import { balanceOf, daysOverdue, paidOn } from '@/domain/payments';
import { PaymentDialog } from './PaymentDialog';

const TONE = { issued: 'info', paid: 'ok', void: 'bad' } as const;

export default function Invoices() {
  const { data: invoices = [], isLoading, error } = useInvoices();
  const perms = usePerms();
  const invalidate = useInvalidate();
  const nav = useNavigate();
  const [q, setQ] = useState('');
  const [st, setSt] = useState('');
  const [co, setCo] = useState<'' | CompanyCode>('');
  const [voiding, setVoiding] = useState<Invoice | null>(null);
  const [paying, setPaying] = useState<Invoice | null>(null);
  const pay = useInvoicePayments();
  const tracked = !pay.error; // database update 014 run: payments are recorded, not just a "paid" flag
  const payments = useMemo(() => pay.data || [], [pay.data]);
  const today = todayISO();
  const owed = (i: Invoice) => balanceOf(i, paidOn(payments, i.id));
  const late = (i: Invoice) => (owed(i) > 0 ? daysOverdue(i, today) : 0);
  const list = useMemo(() => invoices.filter((i) => (!q || `${i.inv_no} ${i.client}`.toLowerCase().includes(q.toLowerCase())) && (st === 'overdue' ? late(i) > 0 : !st || i.status === st) && (!co || i.company === co)), [invoices, q, st, co, payments]); // eslint-disable-line react-hooks/exhaustive-deps
  const live = invoices.filter((i) => i.status !== 'void');
  const unpaid = live.filter((i) => owed(i) > 0);
  const overdue = unpaid.filter((i) => late(i) > 0);
  const month = new Date().toISOString().slice(0, 7);
  const thisMonth = live.filter((i) => i.issued_at.slice(0, 7) === month);

  const setStatus = async (i: Invoice, status: Invoice['status']) => {
    try { must(await sb.from('invoices').update({ status }).eq('id', i.id)); logActivity('invoice_' + status, `Invoice ${i.inv_no} marked ${status}`, { company: i.company, ref_id: i.inv_no }); await invalidate(qk.invoices); toast.success(`${i.inv_no} marked ${status}`); }
    catch (e) { toast.error('Failed', { description: errMsg(e) }); }
  };
  // Voids and puts back the stock the invoice took (database update 022); before 022, only marks it void.
  const voidInvoice = async (i: Invoice) => {
    const res = await sb.rpc('void_invoice', { p_id: i.id });
    if (res.error?.code === 'PGRST202') return setStatus(i, 'void');
    try {
      const back = must(res) as number;
      logActivity('invoice_void', `Invoice ${i.inv_no} voided${back ? `, ${back} pcs back in stock` : ''}`, { company: i.company, ref_id: i.inv_no });
      await invalidate(qk.invoices, qk.products, qk.movements);
      toast.success(`${i.inv_no} voided`, back ? { description: `${back} pcs returned to stock` } : undefined);
    } catch (e) { toast.error('Could not void', { description: errMsg(e) }); }
  };

  return (
    <div>
      <PageHeader title="Tax invoices" subtitle="Issued from quotations · ZATCA QR code on every print" />
      {error ? <Card><SetupNotice error={error} feature="Tax invoices" /></Card> : (
        <>
          <div className="mb-4 grid grid-cols-2 gap-3 xl:grid-cols-4">
            <StatCard label="This month" value={formatSAR(thisMonth.reduce((a, i) => a + Number(i.total), 0), { compact: true })} sub={`${thisMonth.length} invoices`} icon={ReceiptText} loading={isLoading} />
            <StatCard label="VAT this month" value={formatSAR(thisMonth.reduce((a, i) => a + Number(i.vat), 0), { compact: true })} icon={ReceiptText} tone="info" loading={isLoading} />
            <StatCard label="Owed to us" value={formatSAR(unpaid.reduce((a, i) => a + owed(i), 0), { compact: true })} sub={`${unpaid.length} invoice${unpaid.length === 1 ? '' : 's'}`} icon={Banknote} tone="gold" loading={isLoading} />
            <StatCard label="Overdue" value={formatSAR(overdue.reduce((a, i) => a + owed(i), 0), { compact: true })} sub={`${overdue.length} past due`} icon={AlarmClock} tone="bad" loading={isLoading} />
          </div>
          <FilterPanel active={[st, co].filter(Boolean).length} search={<SearchInput value={q} onChange={setQ} placeholder="Search invoice number or client…" />}>
            <Select value={st} onChange={(e) => setSt(e.target.value)} className="lg:w-36"><option value="">All statuses</option><option value="issued">Unpaid</option><option value="overdue">Overdue</option><option value="paid">Paid</option><option value="void">Void</option></Select>
            <Select value={co} onChange={(e) => setCo(e.target.value as CompanyCode | '')} className="lg:w-40"><option value="">All companies</option>{COMPANIES.map((c) => <option key={c} value={c}>{COMPANY_NAMES[c]}</option>)}</Select>
          </FilterPanel>
          <Card className="overflow-hidden">
            {isLoading ? <div className="grid gap-3 p-4">{Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-12" />)}</div>
              : list.length === 0 ? <EmptyState icon={ReceiptText} title="No invoices yet" description="Open a quotation and choose “Issue tax invoice”." action={<Button onClick={() => nav('/quotations')}>Go to quotations</Button>} />
              : (
                <Table head={['Invoice', 'Date', 'Client', 'Company', 'VAT', 'Total', 'Owed', 'Status', '']}>
                  {list.map((i) => (
                    <tr key={i.id} className="hover:bg-surface-2/60">
                      <Td className="font-mono text-[12.5px] font-semibold text-gold-ink">{i.inv_no}{i.stock_deducted && <p className="font-sans text-[10.5px] font-normal text-muted">stock deducted</p>}</Td>
                      <Td className="text-[13px] text-muted">{fmtDate(i.issued_at)}</Td>
                      <Td><p className="max-w-[240px] truncate font-semibold text-ink">{i.client}</p>{i.client_vat && <p className="font-mono text-[11px] text-muted">VAT {i.client_vat}</p>}</Td>
                      <Td><CompanyTag co={i.company} /></Td>
                      <Td className="tabular text-muted">{formatSAR(i.vat)}</Td>
                      <Td className="font-semibold tabular">{formatSAR(i.total)}</Td>
                      <Td className="tabular text-ink-2">{owed(i) > 0 ? formatSAR(owed(i)) : '—'}</Td>
                      <Td>{late(i) > 0 ? <Badge tone="bad">Overdue · {late(i)}d</Badge>
                        : <Badge tone={TONE[i.status]}>{i.status === 'issued' ? (owed(i) < Number(i.total) ? 'Part paid' : 'Unpaid') : i.status[0].toUpperCase() + i.status.slice(1)}</Badge>}</Td>
                      <Td className="text-end whitespace-nowrap">
                        {tracked ? i.status !== 'void' && <Button size="sm" variant="ghost" className={owed(i) > 0 ? 'text-ok' : ''} onClick={() => setPaying(i)}><Banknote />{owed(i) > 0 && perms.canEdit ? 'Payment' : 'Payments'}</Button>
                          : perms.canEdit && i.status === 'issued' && <Button size="sm" variant="ghost" className="text-ok" onClick={() => setStatus(i, 'paid')}><CheckCircle2 />Paid</Button>}
                        <Button size="icon-sm" variant="ghost" aria-label="Print" onClick={() => nav(`/invoices/${i.id}/print`)}><Printer /></Button>
                        {perms.isAdmin && i.status !== 'void' && <Button size="icon-sm" variant="ghost" className="text-bad" aria-label="Void" onClick={() => setVoiding(i)}><Ban /></Button>}
                      </Td>
                    </tr>
                  ))}
                </Table>
              )}
          </Card>
        </>
      )}
      <PaymentDialog inv={paying} onClose={() => setPaying(null)} />
      <ConfirmDialog open={!!voiding} onOpenChange={(v) => !v && setVoiding(null)} onConfirm={() => { if (voiding) void voidInvoice(voiding); setVoiding(null); }} confirmLabel="Void invoice" title={`Void ${voiding?.inv_no}?`}
        message={<>The invoice stays on record marked VOID (invoices are never deleted).{voiding?.stock_deducted && ' The stock it took out goes back to the company it came from.'}</>} />
    </div>
  );
}
