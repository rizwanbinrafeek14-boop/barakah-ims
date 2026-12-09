import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { TriangleAlert } from 'lucide-react';
import { Button, Checkbox, Dialog, Field, Input, Select, Textarea } from '@/components/ui';
import { useCustomers, useInvalidate, useInvoicePayments, useProducts, useSettings, qk } from '@/data/queries';
import { must, sb, isSchemaError } from '@/lib/supabase';
import { nextDocNo } from '@/data/docNumbers';
import { recordMovement } from '@/data/mutations';
import { useAuth, usePerms, logActivity } from '@/lib/auth';
import { COMPANIES, type CompanyCode, type Invoice, type InvoiceLine, type Quotation } from '@/domain/types';
import { COMPANY_NAMES } from '@/domain/companies';
import { formatSAR, lineTotal, totals } from '@/domain/money';
import { qtyOf } from '@/domain/stock';
import { errMsg, todayISO } from '@/lib/utils';
import { addDays, termsDays } from '@/domain/payments';

/** Issue a tax invoice from a quotation. Lines are snapshotted; stock can optionally be deducted. */
export function CreateInvoiceDialog({ quotation, onClose }: { quotation: Quotation; onClose(): void }) {
  const { data: products = [] } = useProducts();
  const { data: settings } = useSettings();
  const customers = useCustomers();
  const { profile } = useAuth();
  const perms = usePerms();
  const invalidate = useInvalidate();
  const nav = useNavigate();
  const cust = (customers.data || []).find((c) => c.id === quotation.customer_id);
  const [clientVat, setClientVat] = useState('');
  const [addr, setAddr] = useState('');
  const [deduct, setDeduct] = useState(true);
  const [co, setCo] = useState<CompanyCode>(quotation.company);
  const [notes, setNotes] = useState('');
  const tracked = !useInvoicePayments().error; // due dates come with database update 014
  const [due, setDue] = useState(() => addDays(todayISO(), termsDays(quotation.payment_terms)));
  const [busy, setBusy] = useState(false);
  useEffect(() => { setClientVat(cust?.vat_number || ''); setAddr(cust?.address || ''); }, [cust]);
  const vatRate = settings?.vatRate ?? 15;

  const lines: InvoiceLine[] = useMemo(() => [...(quotation.quotation_lines || [])].sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0)).map((l) => {
    const p = l.product_id ? products.find((x) => x.id === l.product_id) : undefined;
    return { product_id: l.product_id, desc: l.custom_desc || p?.name || 'Item', code: p?.code || null, qty: Number(l.qty) || 0, unit: l.unit || 'PCS', unit_price: Number(l.unit_price) || 0, total: lineTotal(l) };
  }), [quotation, products]);
  const t = totals(lines, vatRate);
  const shortages = deduct ? lines.filter((l) => l.product_id).map((l) => { const p = products.find((x) => x.id === l.product_id); return { l, have: p ? qtyOf(p, co) : 0 }; }).filter((x) => x.have < x.l.qty) : [];

  const issue = async () => {
    if (shortages.length) { toast.error('Not enough stock for some lines — untick “deduct stock” or pick another company'); return; }
    setBusy(true);
    try {
      const inv_no = await nextDocNo('INV', quotation.company);
      const row = must(await sb.from('invoices').insert({
        inv_no, quotation_id: quotation.id, company: quotation.company, client: quotation.client, client_vat: clientVat.trim() || null,
        client_address: addr.trim() || null, customer_id: quotation.customer_id, issued_at: new Date().toISOString(), lines,
        subtotal: t.subtotal, vat: t.vat, total: t.total, vat_rate: vatRate, status: 'issued', stock_deducted: false, notes: notes.trim() || null, created_by: profile?.id ?? null,
        ...(tracked && due ? { due_date: due } : {}),
      }).select().single()) as Invoice;
      if (deduct) {
        for (const l of lines) {
          const p = products.find((x) => x.id === l.product_id);
          if (p && l.qty > 0) await recordMovement(p, 'out', co, Math.round(l.qty), { reference: inv_no, notes: `Invoice to ${quotation.client}`, userId: profile?.id });
        }
        must(await sb.from('invoices').update({ stock_deducted: true }).eq('id', row.id));
      }
      if (quotation.status !== 'accepted') await sb.from('quotations').update({ status: 'accepted' }).eq('id', quotation.id);
      logActivity('invoice_issue', `Invoice ${inv_no} for ${quotation.client} — ${formatSAR(t.total)}${deduct ? ' (stock deducted)' : ''}`, { company: quotation.company, ref_id: inv_no });
      await invalidate(qk.invoices, qk.quotations, qk.products, qk.movements);
      toast.success(`Invoice ${inv_no} issued`);
      onClose(); nav(`/invoices/${row.id}/print`);
    } catch (e) {
      toast.error('Could not issue invoice', { description: isSchemaError(e) ? 'Run database update 006 (Settings → Database setup) first.' : errMsg(e) });
    } finally { setBusy(false); }
  };

  return (
    <Dialog open onOpenChange={(v) => !v && onClose()} title="Issue tax invoice" description={`From ${quotation.quot_no} · ${quotation.client}`}
      footer={<><span className="me-auto text-sm text-muted">Total <b className="text-base text-ink tabular">{formatSAR(t.total)}</b></span><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={busy} onClick={issue}>Issue invoice</Button></>}>
      <div className="grid gap-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Customer VAT number" hint={clientVat ? 'Standard tax invoice' : 'Leave empty for a simplified tax invoice'}><Input value={clientVat} onChange={(e) => setClientVat(e.target.value)} placeholder="3XXXXXXXXXXXXX3" className="font-mono" /></Field>
          <Field label="Customer address"><Input value={addr} onChange={(e) => setAddr(e.target.value)} /></Field>
          {tracked && <Field label="Payment due" hint={quotation.payment_terms ? `Terms: ${quotation.payment_terms}` : undefined}><Input type="date" value={due} onChange={(e) => setDue(e.target.value)} /></Field>}
        </div>
        <div className="rounded-xl border border-line p-3">
          <Checkbox checked={deduct} onChange={setDeduct} label={<span className="font-semibold">Deduct these items from stock</span>} />
          {deduct && (
            <div className="mt-2 flex items-center gap-2 text-sm"><span className="text-muted">From</span>
              <Select value={co} onChange={(e) => setCo(e.target.value as CompanyCode)} className="w-48">{COMPANIES.filter((c) => perms.canCompany(c)).map((c) => <option key={c} value={c}>{COMPANY_NAMES[c]}</option>)}</Select>
            </div>
          )}
          {shortages.length > 0 && (
            <div className="mt-2 rounded-lg bg-bad-soft p-2 text-xs text-bad">
              <p className="flex items-center gap-1 font-semibold"><TriangleAlert className="size-3.5" />Not enough stock at {COMPANY_NAMES[co]}</p>
              {shortages.map((x) => <p key={x.l.desc}>{x.l.desc}: need {x.l.qty}, have {x.have}</p>)}
            </div>
          )}
        </div>
        <div className="divide-y divide-line rounded-xl border border-line text-sm">
          {lines.map((l, i) => <div key={i} className="flex gap-3 px-3 py-2"><span className="min-w-0 flex-1 truncate">{l.desc}</span><span className="text-muted tabular">{l.qty} × {l.unit_price.toFixed(2)}</span><b className="w-24 text-end tabular">{l.total.toFixed(2)}</b></div>)}
          <div className="flex justify-between px-3 py-2 text-muted"><span>VAT {vatRate}%</span><span className="tabular">{formatSAR(t.vat)}</span></div>
        </div>
        <Field label="Notes (bank details, payment terms…)"><Textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
      </div>
    </Dialog>
  );
}
