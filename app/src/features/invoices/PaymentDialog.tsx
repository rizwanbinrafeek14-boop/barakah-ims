import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Trash2 } from 'lucide-react';
import { Button, ConfirmDialog, Dialog, Field, Input, Select } from '@/components/ui';
import { useInvalidate, useInvoicePayments, qk } from '@/data/queries';
import { must, sb } from '@/lib/supabase';
import { usePerms, logActivity } from '@/lib/auth';
import type { Invoice, InvoicePayment } from '@/domain/types';
import { balanceOf, dueDateOf, paidOn } from '@/domain/payments';
import { formatSAR } from '@/domain/money';
import { errMsg, fmtDate, todayISO } from '@/lib/utils';

const METHODS = ['Bank transfer', 'Cash', 'Cheque', 'Card', 'Other'];

/** Record a payment against a tax invoice; the database marks it paid once payments reach the total. */
export function PaymentDialog({ inv, onClose }: { inv: Invoice | null; onClose(): void }) {
  const { data: payments = [] } = useInvoicePayments();
  const perms = usePerms();
  const invalidate = useInvalidate();
  const paid = inv ? paidOn(payments, inv.id) : 0;
  const owed = inv ? balanceOf(inv, paid) : 0;
  const mine = inv ? payments.filter((p) => p.invoice_id === inv.id) : [];
  const [f, setF] = useState({ amount: '', paid_on: todayISO(), method: METHODS[0], reference: '' });
  const [saving, setSaving] = useState(false);
  const [removing, setRemoving] = useState<InvoicePayment | null>(null);
  useEffect(() => { if (inv) setF({ amount: owed ? String(owed) : '', paid_on: todayISO(), method: METHODS[0], reference: '' }); }, [inv?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = async () => {
    if (!inv) return;
    const amount = Math.round(Number(f.amount) * 100) / 100;
    if (!(amount > 0)) { toast.error('Enter the amount received'); return; }
    if (amount > owed + 0.005) { toast.error(`Only ${formatSAR(owed)} is still owed`); return; }
    setSaving(true);
    try {
      must(await sb.from('invoice_payments').insert({ invoice_id: inv.id, amount, paid_on: f.paid_on, method: f.method, reference: f.reference.trim() || null }));
      logActivity('invoice_payment', `${formatSAR(amount)} received on ${inv.inv_no}`, { company: inv.company, ref_id: inv.inv_no });
      await invalidate(qk.payments, qk.invoices);
      toast.success(amount >= owed - 0.005 ? `${inv.inv_no} paid in full` : `${formatSAR(amount)} recorded`, { description: amount >= owed - 0.005 ? undefined : `${formatSAR(owed - amount)} still owed` });
      onClose();
    } catch (e) { toast.error('Could not record the payment', { description: errMsg(e) }); } finally { setSaving(false); }
  };
  const remove = async () => {
    if (!inv || !removing) return;
    try { must(await sb.from('invoice_payments').delete().eq('id', removing.id)); logActivity('invoice_payment', `Removed a payment of ${formatSAR(removing.amount)} from ${inv.inv_no}`, { company: inv.company, ref_id: inv.inv_no }); setRemoving(null); await invalidate(qk.payments, qk.invoices); toast.success('Payment removed'); }
    catch (e) { toast.error('Could not remove it', { description: errMsg(e) }); }
  };

  return (
    <Dialog open={!!inv} onOpenChange={(v) => !v && onClose()} title={`Payment · ${inv?.inv_no ?? ''}`}
      description={inv && <>{inv.client} · total {formatSAR(inv.total)} · due {fmtDate(dueDateOf(inv))} · <b>{formatSAR(owed)} owed</b></>}
      footer={<><Button onClick={onClose}>Close</Button>{owed > 0 && perms.canEdit && <Button variant="success" loading={saving} onClick={save}>Record payment</Button>}</>}>
      {owed > 0 && perms.canEdit && (
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Amount received (SAR)"><Input type="number" min="0" step="0.01" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} className="tabular" /></Field>
          <Field label="Date received"><Input type="date" value={f.paid_on} onChange={(e) => setF({ ...f, paid_on: e.target.value })} /></Field>
          <Field label="Method"><Select value={f.method} onChange={(e) => setF({ ...f, method: e.target.value })}>{METHODS.map((m) => <option key={m}>{m}</option>)}</Select></Field>
          <Field label="Reference"><Input value={f.reference} onChange={(e) => setF({ ...f, reference: e.target.value })} placeholder="Transfer no., cheque no." /></Field>
        </div>
      )}
      {mine.length > 0 && (
        <div className="mt-4 divide-y divide-line rounded-xl border border-line text-sm">
          {mine.map((p) => (
            <div key={p.id} className="flex items-center gap-3 px-3 py-2">
              <span className="text-muted tabular">{fmtDate(p.paid_on)}</span>
              <span className="min-w-0 flex-1 truncate">{[p.method, p.reference].filter(Boolean).join(' · ')}</span>
              <span className="font-semibold tabular">{formatSAR(p.amount)}</span>
              {perms.isAdmin && <Button size="icon-sm" variant="ghost" className="text-bad" aria-label="Remove payment" onClick={() => setRemoving(p)}><Trash2 /></Button>}
            </div>
          ))}
        </div>
      )}
      <ConfirmDialog open={!!removing} onOpenChange={(v) => !v && setRemoving(null)} onConfirm={() => void remove()} title="Remove this payment?" confirmLabel="Remove" message={<>{formatSAR(removing?.amount ?? 0)} received {removing && fmtDate(removing.paid_on)} on {inv?.inv_no}. The invoice shows it as owed again.</>} />
    </Dialog>
  );
}
