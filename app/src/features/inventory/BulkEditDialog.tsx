import { useState } from 'react';
import { toast } from 'sonner';
import { Button, Dialog, Field, Input, Select } from '@/components/ui';
import { useInvalidate, qk } from '@/data/queries';
import { bulkUpdateProducts } from '@/data/mutations';
import { CATEGORIES, MATERIALS, subtypesFor } from '@/domain/catalogue';
import { logActivity } from '@/lib/auth';
import { errMsg } from '@/lib/utils';
import type { Product } from '@/domain/types';

export function BulkEditDialog({ open, onClose, ids, onDone }: { open: boolean; onClose(): void; ids: string[]; onDone(): void }) {
  const invalidate = useInvalidate();
  const [cat, setCat] = useState('');
  const [mat, setMat] = useState('');
  const [sub, setSub] = useState('');
  const [brand, setBrand] = useState('');
  const [unit, setUnit] = useState('');
  const [price, setPrice] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    const patch: Partial<Product> = {};
    if (cat) patch.category = cat;
    if (mat) patch.material = mat;
    if (sub.trim()) patch.sub_type = sub.trim();
    if (brand.trim()) patch.brand = brand.trim();
    if (unit.trim()) patch.unit = unit.trim().toUpperCase();
    if (price.trim()) {
      const n = Number(price);
      if (!Number.isFinite(n) || n < 0) { toast.error('Price must be a number, 0 or more'); return; }
      patch.price = n;
    }
    if (!Object.keys(patch).length) { toast.error('Choose at least one field to change'); return; }
    setBusy(true);
    try {
      await bulkUpdateProducts(ids, patch);
      logActivity('product_edit', `Bulk edited ${ids.length} products: ${Object.entries(patch).map(([k, v]) => `${k}=${v}`).join(', ')}`);
      await invalidate(qk.products);
      toast.success(`Updated ${ids.length} products`);
      setCat(''); setMat(''); setSub(''); setBrand(''); setUnit(''); setPrice(''); onDone(); onClose();
    } catch (e) { toast.error('Bulk edit failed', { description: errMsg(e) }); } finally { setBusy(false); }
  };
  const subs = subtypesFor(cat);
  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()} size="sm" title={`Edit ${ids.length} products`} description="Only the fields you set are changed."
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={busy} onClick={submit}>Apply</Button></>}>
      <div className="grid gap-3">
        <Field label="Category"><Select value={cat} onChange={(e) => { setCat(e.target.value); setSub(''); }}><option value="">Keep as is</option>{CATEGORIES.map((c) => <option key={c}>{c}</option>)}</Select></Field>
        <Field label="Material"><Select value={mat} onChange={(e) => setMat(e.target.value)}><option value="">Keep as is</option>{MATERIALS.map((m) => <option key={m}>{m}</option>)}</Select></Field>
        <Field label="Sub-type">
          {subs.length ? <Select value={sub} onChange={(e) => setSub(e.target.value)}><option value="">Keep as is</option>{subs.map((s) => <option key={s}>{s}</option>)}</Select>
            : <Input value={sub} onChange={(e) => setSub(e.target.value)} placeholder="Keep as is" />}
        </Field>
        <Field label="Brand"><Input value={brand} onChange={(e) => setBrand(e.target.value)} placeholder="Keep as is" /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Unit"><Input value={unit} onChange={(e) => setUnit(e.target.value)} placeholder="Keep as is" /></Field>
          <Field label="Price (SAR)"><Input type="number" min={0} step="0.01" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} placeholder="Keep as is" /></Field>
        </div>
      </div>
    </Dialog>
  );
}
