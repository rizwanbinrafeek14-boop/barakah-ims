import { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Plus, Trash2 } from 'lucide-react';
import { Button, Dialog, Field, Input, Select, Textarea } from '@/components/ui';
import { ProductPicker } from '@/features/products/StockDialogs';
import { useInvalidate, useProducts, usePurchaseOrders, useSettings, useSupplierProducts, useSuppliers, qk } from '@/data/queries';
import { must, sb } from '@/lib/supabase';
import { nextDocNo } from '@/data/docNumbers';
import { useAuth, usePerms, logActivity } from '@/lib/auth';
import { COMPANIES, type CompanyCode, type PurchaseOrder } from '@/domain/types';
import { COMPANY_NAMES } from '@/domain/companies';
import { formatSAR, totals } from '@/domain/money';
import { errMsg } from '@/lib/utils';

interface Line { key: string; product_id: string; /** Kept when the product itself was deleted. */ name?: string; qty: string; price: string }
const nl = (): Line => ({ key: Math.random().toString(36).slice(2), product_id: '', qty: '1', price: '' });

export function PoEditor({ open, onClose, po }: { open: boolean; onClose(): void; po?: PurchaseOrder }) {
  const { data: products = [] } = useProducts({ withArchived: true });
  const { data: settings } = useSettings();
  const { data: pos = [] } = usePurchaseOrders();
  const perms = usePerms();
  const { profile } = useAuth();
  const suppliers = useSuppliers(perms.isAdmin);
  const sp = useSupplierProducts(perms.isAdmin);
  const invalidate = useInvalidate();
  const [h, setH] = useState({ supplier: '', supplier_id: '', company: 'bv' as CompanyCode, expected_date: '', reference: '', notes: '' });
  const [lines, setLines] = useState<Line[]>([nl()]);
  const [saving, setSaving] = useState(false);
  const supplierList = suppliers.data && !suppliers.isError ? suppliers.data : null;
  const pastNames = useMemo(() => [...new Set(pos.map((p) => p.supplier).filter(Boolean) as string[])].sort(), [pos]);

  // Set once the header is saved, so trying again after a dropped connection doesn't make a second order
  const created = useRef<{ id: string; po_no: string } | null>(null);
  useEffect(() => {
    if (!open) return;
    created.current = null;
    if (po) {
      setH({ supplier: po.supplier || '', supplier_id: po.supplier_id || '', company: po.company, expected_date: po.expected_date || '', reference: po.reference || '', notes: po.notes || '' });
      setLines((po.purchase_order_lines || []).map((l) => ({ key: l.id || Math.random().toString(36), product_id: l.product_id || '', name: l.product_name || undefined, qty: String(l.qty_ordered), price: String(l.unit_price ?? '') })));
    } else { setH({ supplier: '', supplier_id: '', company: perms.companies[0] || 'bv', expected_date: '', reference: '', notes: '' }); setLines([nl()]); }
  }, [open, po]); // eslint-disable-line react-hooks/exhaustive-deps

  const lastPrice = (pid: string) => (sp.data || []).find((x) => x.product_id === pid && x.supplier_id === h.supplier_id)?.last_price;
  const isItem = (l: Line) => !!l.product_id || !!l.name;
  const t = totals(lines.filter(isItem).map((l) => ({ qty: l.qty, unit_price: l.price })), settings?.vatRate ?? 15);
  const setLine = (i: number, p: Partial<Line>) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...p } : l)));

  const save = async () => {
    const supplierName = h.supplier_id ? supplierList?.find((s) => s.id === h.supplier_id)?.name || h.supplier : h.supplier.trim();
    if (!supplierName) { toast.error('Choose or type a supplier'); return; }
    const valid = lines.filter(isItem);
    if (!valid.length) { toast.error('Add at least one product'); return; }
    if (valid.some((l) => !Number.isInteger(Number(l.qty)) || Number(l.qty) <= 0 || Number(l.price) < 0)) { toast.error('Every item needs a whole quantity above 0 and a price that isn’t negative'); return; }
    setSaving(true);
    try {
      const header: Record<string, unknown> = { supplier: supplierName, company: h.company, expected_date: h.expected_date || null, reference: h.reference || null, notes: h.notes || null, updated_at: new Date().toISOString() };
      if (h.supplier_id) header.supplier_id = h.supplier_id;
      const saved = po ?? created.current;
      let id = saved?.id; let no = saved?.po_no;
      if (saved) {
        // Received by someone else while this was open: replacing its lines would lose what was received
        const ok = must(await sb.from('purchase_orders').update(header).eq('id', saved.id).eq('status', 'pending').select('id')) as { id: string }[];
        if (!ok.length) throw new Error(`${saved.po_no} is no longer pending, so it can't be edited. Reopen the list to see its current status.`);
      } else {
        no = await nextDocNo('PO', h.company);
        const row = must(await sb.from('purchase_orders').insert({ ...header, po_no: no, status: 'pending', created_by: profile?.id ?? null }).select().single()) as PurchaseOrder;
        id = row.id; created.current = { id: row.id, po_no: no };
      }
      // New lines first, then the old ones go: a dropped connection never leaves the order with no lines.
      const added = must(await sb.from('purchase_order_lines').insert(valid.map((l) => ({ po_id: id, product_id: l.product_id || null, product_name: products.find((p) => p.id === l.product_id)?.name || l.name || '', qty_ordered: Number(l.qty), qty_received: 0, unit_price: Number(l.price) || 0 }))).select('id')) as { id: string }[];
      if (saved) {
        let old = sb.from('purchase_order_lines').delete().eq('po_id', saved.id);
        if (added.length) old = old.not('id', 'in', `(${added.map((x) => x.id).join(',')})`);
        must(await old);
      }
      logActivity(po ? 'po_edit' : 'po_create', `PO ${no} — ${supplierName} (${valid.length} items)`, { company: h.company, ref_id: no });
      await invalidate(qk.pos);
      toast.success(po ? 'PO updated' : `PO ${no} created`); onClose();
    } catch (e) { toast.error('Could not save PO', { description: errMsg(e) }); } finally { setSaving(false); }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()} size="lg" title={po ? `Edit ${po.po_no}` : 'New purchase order'}
      footer={<><span className="me-auto text-sm text-muted">Total incl. VAT <b className="text-base text-ink tabular">{formatSAR(t.total)}</b></span><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={saving} onClick={save}>Save PO</Button></>}>
      <div className="grid gap-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Supplier" required>
            {supplierList ? (
              <Select value={h.supplier_id} onChange={(e) => setH({ ...h, supplier_id: e.target.value, supplier: supplierList.find((s) => s.id === e.target.value)?.name || '' })}>
                <option value="">— Choose supplier —</option>{supplierList.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </Select>
            ) : (
              <>
                <Input list="po-suppliers" value={h.supplier} onChange={(e) => setH({ ...h, supplier: e.target.value })} placeholder="Supplier name" />
                <datalist id="po-suppliers">{pastNames.map((n) => <option key={n} value={n} />)}</datalist>
              </>
            )}
          </Field>
          <Field label="Receive into"><Select value={h.company} onChange={(e) => setH({ ...h, company: e.target.value as CompanyCode })}>{COMPANIES.filter((c) => perms.canCompany(c)).map((c) => <option key={c} value={c}>{COMPANY_NAMES[c]}</option>)}</Select></Field>
          <Field label="Expected date"><Input type="date" value={h.expected_date} onChange={(e) => setH({ ...h, expected_date: e.target.value })} /></Field>
          <Field label="Supplier reference"><Input value={h.reference} onChange={(e) => setH({ ...h, reference: e.target.value })} placeholder="Quote / invoice no." /></Field>
        </div>
        <div className="rounded-2xl border border-line">
          <p className="border-b border-line bg-surface-2/60 px-3 py-2 text-xs font-medium text-muted">Items</p>
          <div className="divide-y divide-line">
            {lines.map((l, i) => {
              const lp = l.product_id ? lastPrice(l.product_id) : undefined;
              return (
                <div key={l.key} className="grid gap-2 p-3 sm:grid-cols-[minmax(0,1fr)_90px_120px_36px] sm:items-start">
                  <div>{!l.product_id && l.name && <p className="mb-1 text-xs text-muted">{l.name} (product deleted, pick one to receive it into stock)</p>}<ProductPicker value={l.product_id} products={products} onChange={(id) => { const lp2 = id ? lastPrice(id) : undefined; setLine(i, { product_id: id, name: undefined, price: lp2 != null ? String(lp2) : l.price }); }} /></div>
                  <Input type="number" min="1" step="1" aria-label="Qty" value={l.qty} onChange={(e) => setLine(i, { qty: e.target.value })} className="tabular" />
                  <div><Input type="number" min="0" step="0.01" aria-label="Unit price" placeholder="Unit price" value={l.price} onChange={(e) => setLine(i, { price: e.target.value })} className="tabular" />{lp != null && <p className="mt-1 text-[11px] text-muted">Last paid {formatSAR(lp)}</p>}</div>
                  <Button size="icon-sm" variant="ghost" className="mt-1" disabled={lines.length === 1} onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))} aria-label="Remove"><Trash2 /></Button>
                </div>
              );
            })}
          </div>
          <div className="border-t border-line p-3"><Button size="sm" variant="outline" onClick={() => setLines((ls) => [...ls, nl()])}><Plus />Add item</Button></div>
        </div>
        <Field label="Notes"><Textarea rows={2} value={h.notes} onChange={(e) => setH({ ...h, notes: e.target.value })} placeholder="Delivery instructions, payment terms…" /></Field>
      </div>
    </Dialog>
  );
}
