import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Button, Dialog, Field, Input, Textarea } from '@/components/ui';
import { useInvalidate, qk } from '@/data/queries';
import { must, sb } from '@/lib/supabase';
import { logActivity } from '@/lib/auth';
import type { Supplier } from '@/domain/types';
import { errMsg } from '@/lib/utils';

const empty = { name: '', contact_person: '', phone: '', email: '', vat_number: '', cr_number: '', address: '', payment_terms: '', notes: '' };

export function SupplierForm({ open, onClose, supplier }: { open: boolean; onClose(): void; supplier?: Supplier }) {
  const invalidate = useInvalidate();
  const [f, setF] = useState(empty);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (open) setF(supplier ? Object.fromEntries(Object.keys(empty).map((k) => [k, (supplier as unknown as Record<string, string | null>)[k] || ''])) as typeof empty : empty);
  }, [open, supplier]);
  const save = async () => {
    if (!f.name.trim()) { toast.error('Supplier name is required'); return; }
    setSaving(true);
    const row = Object.fromEntries(Object.entries(f).map(([k, v]) => [k, v.trim() || null]));
    try {
      if (supplier) must(await sb.from('suppliers').update({ ...row, updated_at: new Date().toISOString() }).eq('id', supplier.id));
      else must(await sb.from('suppliers').insert(row));
      logActivity('supplier_save', `${supplier ? 'Edited' : 'Added'} supplier ${f.name}`);
      await invalidate(qk.suppliers);
      toast.success('Supplier saved'); onClose();
    } catch (e) {
      const m = errMsg(e);
      toast.error('Could not save supplier', { description: /duplicate|unique/i.test(m) ? 'A supplier with this name already exists.' : m });
    } finally { setSaving(false); }
  };
  const fld = (k: keyof typeof empty, label: string, extra: Record<string, unknown> = {}) => (
    <Field label={label} required={k === 'name'}><Input value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} {...extra} /></Field>
  );
  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()} title={supplier ? 'Edit supplier' : 'Add supplier'}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={saving} onClick={save}>Save</Button></>}>
      <div className="grid gap-3 sm:grid-cols-2">
        {fld('name', 'Supplier name', { autoFocus: true })}
        {fld('contact_person', 'Contact person')}
        {fld('phone', 'Phone', { type: 'tel' })}
        {fld('email', 'Email', { type: 'email' })}
        {fld('vat_number', 'VAT number')}
        {fld('cr_number', 'CR number')}
        {fld('payment_terms', 'Payment terms', { placeholder: 'e.g. 30 days' })}
        <Field label="Address"><Input value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} /></Field>
        <Field label="Notes" className="sm:col-span-2"><Textarea rows={2} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field>
      </div>
    </Dialog>
  );
}
