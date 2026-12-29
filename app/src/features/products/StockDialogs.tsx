import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { ArrowRight } from 'lucide-react';
import { Button, Dialog, Field, Input, Select, Textarea, Segmented } from '@/components/ui';
import { useInvalidate, useProducts, qk } from '@/data/queries';
import { receiveStock, recordMovement, setStock, transferStock } from '@/data/mutations';
import { COMPANIES, type CompanyCode, type Product } from '@/domain/types';
import { COMPANY_NAMES } from '@/domain/companies';
import { qtyOf } from '@/domain/stock';
import { useAuth, usePerms } from '@/lib/auth';
import { errMsg } from '@/lib/utils';

export function ProductPicker({ value, onChange, products }: { value: string; onChange(id: string): void; products: Product[] }) {
  const [q, setQ] = useState('');
  const selected = products.find((p) => p.id === value);
  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    return products.filter((p) => !p.archived_at && (!s || p.name.toLowerCase().includes(s) || (p.code || '').toLowerCase().includes(s))).slice(0, 60);
  }, [q, products]);
  if (selected) {
    return (
      <div className="flex items-center gap-2 rounded-xl border border-line bg-surface-2 px-3 py-2">
        <div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold text-ink">{selected.name}</p><p className="font-mono text-xs text-muted">{selected.code || '—'}</p></div>
        <Button size="sm" variant="ghost" onClick={() => onChange('')}>Change</Button>
      </div>
    );
  }
  return (
    <div className="rounded-xl border border-line">
      <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name or code…" className="rounded-b-none border-0 border-b shadow-none" autoFocus />
      <div className="max-h-56 overflow-y-auto p-1">
        {list.map((p) => (
          <button key={p.id} onClick={() => onChange(p.id)} className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-start hover:bg-surface-2">
            <span className="min-w-0 flex-1 truncate text-sm text-ink">{p.name}</span><span className="font-mono text-xs text-muted">{p.code}</span>
          </button>
        ))}
        {list.length === 0 && <p className="p-3 text-center text-sm text-muted">No products found</p>}
      </div>
    </div>
  );
}

function StockStrip({ p, highlight }: { p: Product; highlight?: CompanyCode[] }) {
  return (
    <div className="grid grid-cols-3 gap-2">
      {COMPANIES.map((co) => (
        <div key={co} className={`rounded-xl border px-3 py-2 ${highlight?.includes(co) ? 'border-gold bg-gold-soft' : 'border-line bg-surface-2'}`}>
          <p className="text-[11px] font-semibold text-muted">{COMPANY_NAMES[co]}</p>
          <p className="text-lg font-semibold text-ink tabular">{qtyOf(p, co)}</p>
        </div>
      ))}
    </div>
  );
}

export function StockUpdateDialog({ open, onClose, product }: { open: boolean; onClose(): void; product?: Product }) {
  const { profile } = useAuth();
  const invalidate = useInvalidate();
  const [q, setQ] = useState<Record<CompanyCode, string>>({ bv: '0', is: '0', sw: '0' });
  const [notes, setNotes] = useState('');
  const [ref, setRef] = useState('');
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (open && product) { setQ({ bv: String(qtyOf(product, 'bv')), is: String(qtyOf(product, 'is')), sw: String(qtyOf(product, 'sw')) }); setNotes(''); setRef(''); }
  }, [open, product]);
  if (!product) return null;
  const submit = async () => {
    const next = { bv: Number(q.bv.trim() || NaN), is: Number(q.is.trim() || NaN), sw: Number(q.sw.trim() || NaN) };
    if (Object.values(next).some((n) => !Number.isInteger(n) || n < 0)) { toast.error('Enter a whole number, 0 or more, for every company'); return; }
    setSaving(true);
    try {
      const n = await setStock(product, next, { notes, reference: ref, userId: profile?.id });
      await invalidate(qk.products, qk.movements);
      toast.success(n ? `Stock updated (${n} change${n > 1 ? 's' : ''} recorded)` : 'No changes');
      onClose();
    } catch (e) { toast.error('Update failed', { description: errMsg(e) }); } finally { setSaving(false); }
  };
  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()} title="Update stock" description={`${product.name}${product.code ? ' · ' + product.code : ''}`} size="sm"
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={saving} onClick={submit}>Save</Button></>}>
      <p className="mb-3 text-sm text-muted">Enter the actual count for each company. Differences are logged as stock in / out.</p>
      <div className="grid grid-cols-3 gap-3">
        {COMPANIES.map((co) => {
          const diff = (parseInt(q[co]) || 0) - qtyOf(product, co);
          return (
            <Field key={co} label={COMPANY_NAMES[co]} hint={diff ? <span className={diff > 0 ? 'text-ok' : 'text-bad'}>{diff > 0 ? '+' : ''}{diff}</span> : `now ${qtyOf(product, co)}`}>
              <Input type="number" min="0" inputMode="numeric" value={q[co]} onChange={(e) => setQ({ ...q, [co]: e.target.value })} className="text-center text-lg font-semibold tabular" />
            </Field>
          );
        })}
      </div>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <Field label="Reference"><Input value={ref} onChange={(e) => setRef(e.target.value)} placeholder="e.g. Physical count" /></Field>
        <Field label="Notes"><Input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Reason" /></Field>
      </div>
    </Dialog>
  );
}

export function TransferDialog({ open, onClose, productId }: { open: boolean; onClose(): void; productId?: string }) {
  const { data: products = [] } = useProducts();
  const { profile } = useAuth();
  const perms = usePerms();
  const invalidate = useInvalidate();
  const [pid, setPid] = useState('');
  const [from, setFrom] = useState<CompanyCode>('bv');
  const [to, setTo] = useState<CompanyCode>('is');
  const [qty, setQty] = useState('');
  const [ref, setRef] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  useEffect(() => { if (open) { setPid(productId || ''); setQty(''); setRef(''); setNotes(''); setFrom(perms.companies[0] || 'bv'); setTo(COMPANIES.find((c) => c !== (perms.companies[0] || 'bv'))!); } }, [open, productId]); // eslint-disable-line react-hooks/exhaustive-deps
  const p = products.find((x) => x.id === pid);
  const submit = async () => {
    if (!p) { toast.error('Choose a product'); return; }
    const n = parseInt(qty);
    if (!n || n < 1) { toast.error('Enter a quantity'); return; }
    setSaving(true);
    try {
      await transferStock(p, from, to, n, { reference: ref, notes, userId: profile?.id });
      await invalidate(qk.products, qk.movements);
      toast.success(`${n} × ${p.name}`, { description: `${COMPANY_NAMES[from]} → ${COMPANY_NAMES[to]}` });
      onClose();
    } catch (e) { toast.error('Transfer failed', { description: errMsg(e) }); } finally { setSaving(false); }
  };
  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()} title="Stock transfer" description="Move stock between companies" size="md"
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={saving} onClick={submit}>Transfer</Button></>}>
      <div className="grid gap-4">
        <Field label="Product" required><ProductPicker value={pid} onChange={setPid} products={products} /></Field>
        {p && <StockStrip p={p} highlight={[from, to]} />}
        <div className="grid grid-cols-[1fr_auto_1fr] items-end gap-2">
          <Field label="From"><Select value={from} onChange={(e) => setFrom(e.target.value as CompanyCode)}>{COMPANIES.filter((c) => perms.canCompany(c)).map((c) => <option key={c} value={c}>{COMPANY_NAMES[c]}</option>)}</Select></Field>
          <ArrowRight className="mb-3 size-5 text-muted rtl:rotate-180" />
          <Field label="To"><Select value={to} onChange={(e) => setTo(e.target.value as CompanyCode)}>{COMPANIES.map((c) => <option key={c} value={c} disabled={c === from}>{COMPANY_NAMES[c]}</option>)}</Select></Field>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Quantity" required hint={p ? `${qtyOf(p, from)} available` : undefined}><Input type="number" min="1" inputMode="numeric" value={qty} onChange={(e) => setQty(e.target.value)} /></Field>
          <Field label="Reference"><Input value={ref} onChange={(e) => setRef(e.target.value)} placeholder="TRF-001" /></Field>
        </div>
        <Field label="Notes"><Textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} /></Field>
      </div>
    </Dialog>
  );
}

export function MovementDialog({ open, onClose, productId }: { open: boolean; onClose(): void; productId?: string }) {
  const { data: products = [] } = useProducts();
  const { profile } = useAuth();
  const perms = usePerms();
  const invalidate = useInvalidate();
  const [pid, setPid] = useState('');
  const [type, setType] = useState<'in' | 'out' | 'adjustment'>('in');
  const [co, setCo] = useState<CompanyCode>('bv');
  const [qty, setQty] = useState('');
  const [ref, setRef] = useState('');
  const [notes, setNotes] = useState('');
  const [heat, setHeat] = useState('');
  const [mtc, setMtc] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => { if (open) { setPid(productId || ''); setQty(''); setRef(''); setNotes(''); setHeat(''); setMtc(null); setType('in'); setCo(perms.companies[0] || 'bv'); } }, [open, productId]); // eslint-disable-line react-hooks/exhaustive-deps
  const p = products.find((x) => x.id === pid);
  const submit = async () => {
    if (!p) { toast.error('Choose a product'); return; }
    const n = parseInt(qty);
    if (Number.isNaN(n) || n < 0 || (type !== 'adjustment' && n === 0)) { toast.error('Enter a valid quantity'); return; }
    setSaving(true);
    try {
      if (type === 'in' && (heat.trim() || mtc)) await receiveStock(p.id, co, n, { reference: ref, notes, userId: profile?.id, heatNo: heat, mtcFile: mtc });
      else await recordMovement(p, type, co, n, { reference: ref, notes, userId: profile?.id });
      await invalidate(qk.products, qk.movements, qk.documents, ['heat_numbers']);
      toast.success('Movement recorded');
      onClose();
    } catch (e) { toast.error('Could not record movement', { description: errMsg(e) }); } finally { setSaving(false); }
  };
  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()} title="Record movement" size="md"
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={saving} onClick={submit}>Record</Button></>}>
      <div className="grid gap-4">
        <Field label="Product" required><ProductPicker value={pid} onChange={setPid} products={products} /></Field>
        {p && <StockStrip p={p} highlight={[co]} />}
        <Segmented value={type} onChange={setType} options={[{ value: 'in', label: 'Stock in' }, { value: 'out', label: 'Stock out' }, { value: 'adjustment', label: 'Set exact' }]} />
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Company"><Select value={co} onChange={(e) => setCo(e.target.value as CompanyCode)}>{COMPANIES.filter((c) => perms.canCompany(c)).map((c) => <option key={c} value={c}>{COMPANY_NAMES[c]}</option>)}</Select></Field>
          <Field label={type === 'adjustment' ? 'New quantity' : 'Quantity'} required><Input type="number" min="0" inputMode="numeric" value={qty} onChange={(e) => setQty(e.target.value)} /></Field>
          <Field label="Reference"><Input value={ref} onChange={(e) => setRef(e.target.value)} placeholder="DN / invoice no." /></Field>
          <Field label="Notes"><Input value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
          {type === 'in' && <>
            <Field label="Heat / batch no." hint="From the mill certificate"><Input value={heat} onChange={(e) => setHeat(e.target.value)} className="font-mono" /></Field>
            <Field label="Mill test certificate (MTC)"><Input type="file" accept="application/pdf,image/*" onChange={(e) => setMtc(e.target.files?.[0] || null)} /></Field>
          </>}
        </div>
      </div>
    </Dialog>
  );
}
