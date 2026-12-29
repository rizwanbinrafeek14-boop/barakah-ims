import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { FileText, Mail, MessageCircle, Pencil, Phone, Plus, ScrollText, Trash2, Users } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Button, Card, ConfirmDialog, Dialog, EmptyState, Field, Input, PageHeader, SearchInput, Skeleton, Table, Td, Textarea } from '@/components/ui';
import { SetupNotice } from '@/components/shared';
import { useCustomers, useInvalidate, useInvoicePayments, useInvoices, useQuotations, qk } from '@/data/queries';
import { isSchemaError, must, sb } from '@/lib/supabase';
import { useAuth, usePerms, logActivity } from '@/lib/auth';
import type { Customer } from '@/domain/types';
import { formatSAR } from '@/domain/money';
import { normalizeQuotStatus } from '@/domain/status';
import { errMsg, todayISO } from '@/lib/utils';
import { waNumber } from '@/features/quotations/whatsapp';
import { balanceOf, daysOverdue, invoicesOf, paidOn } from '@/domain/payments';

const empty = { name: '', company: '', phone: '', email: '', vat_number: '', cr_number: '', address: '', notes: '' };

export default function Customers() {
  const { data: customers = [], isLoading, error } = useCustomers();
  const { data: quotations = [] } = useQuotations();
  const perms = usePerms();
  const { profile } = useAuth();
  const invalidate = useInvalidate();
  const nav = useNavigate();
  const [q, setQ] = useState('');
  const [editing, setEditing] = useState<Customer | 'new' | null>(null);
  const [f, setF] = useState(empty);
  const [saving, setSaving] = useState(false);
  const [del, setDel] = useState<Customer | null>(null);

  const stats = useMemo(() => {
    const m = new Map<string, { count: number; won: number }>();
    for (const x of quotations) {
      if (!x.customer_id) continue;
      const s = m.get(x.customer_id) || { count: 0, won: 0 };
      s.count++; if (normalizeQuotStatus(x.status) === 'accepted') s.won += Number(x.total) || 0;
      m.set(x.customer_id, s);
    }
    return m;
  }, [quotations]);
  const { data: invoices } = useInvoices();
  const { data: payments } = useInvoicePayments();
  const owed = useMemo(() => {
    const today = todayISO();
    return new Map(customers.map((c) => {
      let due = 0, late = 0;
      for (const i of invoicesOf(c, invoices || [])) {
        const b = balanceOf(i, paidOn(payments || [], i.id));
        due += b; if (b > 0 && daysOverdue(i, today) > 0) late += b;
      }
      return [c.id, { due, late }];
    }));
  }, [customers, invoices, payments]);
  const list = customers.filter((c) => !q || `${c.name} ${c.company || ''} ${c.phone || ''} ${c.email || ''}`.toLowerCase().includes(q.toLowerCase()));

  const openEdit = (c: Customer | 'new') => {
    setEditing(c);
    setF(c === 'new' ? empty : { name: c.name, company: c.company || '', phone: c.phone || '', email: c.email || '', vat_number: c.vat_number || '', cr_number: c.cr_number || '', address: c.address || '', notes: c.notes || '' });
  };
  const save = async () => {
    if (!f.name.trim()) { toast.error('Contact name is required'); return; }
    setSaving(true);
    const row = Object.fromEntries(Object.entries(f).map(([k, v]) => [k, v.trim() || null])) as Record<string, string | null>;
    try {
      if (editing && editing !== 'new') must(await sb.from('customers').update({ ...row, updated_at: new Date().toISOString() }).eq('id', editing.id));
      else must(await sb.from('customers').insert({ ...row, created_by: profile?.id ?? null }));
      logActivity('customer_save', `${editing === 'new' ? 'Added' : 'Edited'} customer ${f.name}`);
      await invalidate(qk.customers);
      toast.success('Customer saved'); setEditing(null);
    } catch (e) { toast.error('Could not save', { description: errMsg(e) }); } finally { setSaving(false); }
  };
  const remove = async () => {
    if (!del) return;
    try {
      must(await sb.from('quotations').update({ customer_id: null }).eq('customer_id', del.id));
      for (const t of ['invoices', 'enquiries']) {
        const { error: e } = await sb.from(t).update({ customer_id: null }).eq('customer_id', del.id);
        if (e && !isSchemaError(e)) throw e; // a table not set up yet has nothing to unlink
      }
      must(await sb.from('customers').delete().eq('id', del.id));
      await invalidate(qk.customers, qk.quotations, qk.invoices, qk.enquiries);
      toast.success('Customer deleted'); setDel(null);
    } catch (e) { toast.error('Delete failed', { description: errMsg(e) }); }
  };

  return (
    <div>
      <PageHeader title="Customers" subtitle={`${customers.length} saved customers`} actions={!error && <Button variant="primary" onClick={() => openEdit('new')}><Plus />Add customer</Button>} />
      {error ? <Card><SetupNotice error={error} feature="Customers" /></Card> : (
        <>
          <SearchInput value={q} onChange={setQ} placeholder="Search name, company, phone, email…" className="mb-4 max-w-lg" />
          <Card className="overflow-hidden">
            {isLoading ? <div className="grid gap-3 p-4">{Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-12" />)}</div>
              : list.length === 0 ? <EmptyState icon={Users} title={customers.length ? 'No matches' : 'No customers yet'} description="Saved customers can be picked when creating a quotation." />
              : (
                <Table head={['Customer', 'Contact', 'VAT / CR', 'Quotations', 'Won', 'Owed', '']}>
                  {list.map((c) => {
                    const s = stats.get(c.id);
                    return (
                      <tr key={c.id} className="hover:bg-surface-2/60">
                        <Td><p className="font-semibold text-ink">{c.company || c.name}</p>{c.company && <p className="text-xs text-muted">{c.name}</p>}</Td>
                        <Td className="text-[13px]">
                          {c.phone && <a href={`tel:${c.phone}`} className="flex items-center gap-1.5 text-ink-2 hover:text-gold"><Phone className="size-3.5" />{c.phone}</a>}
                          {c.email && <a href={`mailto:${c.email}`} className="flex items-center gap-1.5 text-muted hover:text-gold"><Mail className="size-3.5" />{c.email}</a>}
                        </Td>
                        <Td className="font-mono text-xs text-muted">{c.vat_number || '—'}{c.cr_number && <><br />CR {c.cr_number}</>}</Td>
                        <Td className="tabular">{s?.count || 0}</Td>
                        <Td className="font-semibold tabular">{s?.won ? formatSAR(s.won, { compact: true }) : '—'}</Td>
                        <Td className="tabular">{owed.get(c.id)?.due ? <><p className="font-semibold text-ink">{formatSAR(owed.get(c.id)!.due, { compact: true })}</p>{owed.get(c.id)!.late > 0 && <p className="text-xs font-semibold text-bad">{formatSAR(owed.get(c.id)!.late, { compact: true })} overdue</p>}</> : '—'}</Td>
                        <Td className="text-end whitespace-nowrap">
                          <Button size="icon-sm" variant="ghost" title="Statement" aria-label="Statement" onClick={() => nav(`/customers/${c.id}/statement`)}><ScrollText /></Button>
                          <Button size="icon-sm" variant="ghost" title="New quotation" onClick={() => nav(`/quotations?new=1&customer=${c.id}`)}><FileText /></Button>
                          {c.phone && <Button size="icon-sm" variant="ghost" title="WhatsApp" onClick={() => window.open(`https://wa.me/${waNumber(c.phone)}`, '_blank', 'noopener')}><MessageCircle /></Button>}
                          <Button size="icon-sm" variant="ghost" title="Edit" onClick={() => openEdit(c)}><Pencil /></Button>
                          {perms.isAdmin && <Button size="icon-sm" variant="ghost" title="Delete" className="text-bad" onClick={() => setDel(c)}><Trash2 /></Button>}
                        </Td>
                      </tr>
                    );
                  })}
                </Table>
              )}
          </Card>
        </>
      )}
      <Dialog open={!!editing} onOpenChange={(v) => !v && setEditing(null)} title={editing === 'new' ? 'Add customer' : 'Edit customer'}
        footer={<><Button onClick={() => setEditing(null)}>Cancel</Button><Button variant="primary" loading={saving} onClick={save}>Save</Button></>}>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Contact name" required><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} autoFocus /></Field>
          <Field label="Company"><Input value={f.company} onChange={(e) => setF({ ...f, company: e.target.value })} /></Field>
          <Field label="Phone"><Input type="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} placeholder="+966 5X XXX XXXX" /></Field>
          <Field label="Email"><Input type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
          <Field label="VAT number"><Input value={f.vat_number} onChange={(e) => setF({ ...f, vat_number: e.target.value })} /></Field>
          <Field label="CR number"><Input value={f.cr_number} onChange={(e) => setF({ ...f, cr_number: e.target.value })} /></Field>
          <Field label="Address" className="sm:col-span-2"><Textarea rows={2} value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} /></Field>
          <Field label="Notes" className="sm:col-span-2"><Textarea rows={2} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field>
        </div>
      </Dialog>
      <ConfirmDialog open={!!del} onOpenChange={(v) => !v && setDel(null)} onConfirm={remove} title={`Delete ${del?.name}?`} message="Quotations and invoices linked to this customer are kept; only the link is removed." />
    </div>
  );
}
