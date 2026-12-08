import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { toast } from 'sonner';
import { ArrowLeft, Mail, MapPin, Pencil, Phone, Plus, Trash2, Package } from 'lucide-react';
import { Badge, Button, Card, CardHeader, ConfirmDialog, Dialog, EmptyState, Field, Input, PageHeader, SearchInput, Table, Td, Textarea } from '@/components/ui';
import { PoStatusBadge, SetupNotice } from '@/components/shared';
import { ProductPicker } from '@/features/products/StockDialogs';
import { useInvalidate, useProducts, usePurchaseOrders, useSupplierProducts, useSuppliers, qk } from '@/data/queries';
import { must, sb } from '@/lib/supabase';
import type { SupplierProduct } from '@/domain/types';
import { formatSAR } from '@/domain/money';
import { errMsg, fmtDate } from '@/lib/utils';
import { useUI } from '@/lib/ui-store';
import { SupplierForm } from './SupplierForm';
import { poTotal } from './PurchaseOrders';

export default function SupplierDetail() {
  const { id } = useParams();
  const nav = useNavigate();
  const { open: openDialog } = useUI();
  const suppliers = useSuppliers();
  const { data: sp = [] } = useSupplierProducts();
  const { data: products = [] } = useProducts({ withArchived: true });
  const { data: pos = [] } = usePurchaseOrders();
  const invalidate = useInvalidate();
  const [edit, setEdit] = useState(false);
  const [item, setItem] = useState<Partial<SupplierProduct> | null>(null);
  const [delItem, setDelItem] = useState<SupplierProduct | null>(null);
  const [delSup, setDelSup] = useState(false);
  const [q, setQ] = useState('');
  const s = suppliers.data?.find((x) => x.id === id);
  const pmap = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const items = useMemo(() => sp.filter((x) => x.supplier_id === id).map((x) => ({ ...x, product: pmap.get(x.product_id) }))
    .filter((x) => !q || `${x.product?.name || ''} ${x.product?.code || ''} ${x.supplier_code || ''}`.toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => (a.product?.name || '').localeCompare(b.product?.name || '')), [sp, id, pmap, q]);
  const history = useMemo(() => (s ? pos.filter((p) => p.supplier_id === s.id || (!p.supplier_id && (p.supplier || '').trim().toLowerCase() === s.name.trim().toLowerCase())) : []), [pos, s]);
  // Cheapest supplier per product, to flag when this one is the best price
  const best = useMemo(() => { const m = new Map<string, number>(); sp.forEach((x) => { if (x.last_price != null) m.set(x.product_id, Math.min(m.get(x.product_id) ?? Infinity, x.last_price)); }); return m; }, [sp]);

  if (suppliers.error) return <Card><SetupNotice error={suppliers.error} feature="Suppliers" /></Card>;
  if (suppliers.isLoading) return <div className="skeleton h-64 rounded-2xl" />;
  if (!s) return <EmptyState title="Supplier not found" action={<Button onClick={() => nav('/suppliers')}>Back to suppliers</Button>} />;

  const saveItem = async () => {
    if (!item?.product_id) { toast.error('Choose a product'); return; }
    const row = { supplier_id: s.id, product_id: item.product_id, supplier_code: item.supplier_code || null, last_price: item.last_price === undefined || (item.last_price as unknown) === '' ? null : Number(item.last_price), lead_time_days: item.lead_time_days ? Number(item.lead_time_days) : null, notes: item.notes || null, updated_at: new Date().toISOString() };
    try {
      must(await sb.from('supplier_products').upsert(row, { onConflict: 'supplier_id,product_id' }));
      await invalidate(qk.supplierProducts); toast.success('Saved'); setItem(null);
    } catch (e) { toast.error('Could not save', { description: errMsg(e) }); }
  };
  const removeItem = async () => {
    if (!delItem) return;
    try { must(await sb.from('supplier_products').delete().eq('id', delItem.id)); await invalidate(qk.supplierProducts); setDelItem(null); toast.success('Removed'); }
    catch (e) { toast.error('Failed', { description: errMsg(e) }); }
  };
  const removeSupplier = async () => {
    try {
      must(await sb.from('supplier_products').delete().eq('supplier_id', s.id));
      must(await sb.from('purchase_orders').update({ supplier_id: null }).eq('supplier_id', s.id));
      must(await sb.from('suppliers').delete().eq('id', s.id));
      await invalidate(qk.suppliers, qk.supplierProducts, qk.pos); toast.success('Supplier deleted'); nav('/suppliers');
    } catch (e) { toast.error('Delete failed', { description: errMsg(e) }); }
  };

  return (
    <div>
      <Link to="/suppliers" className="mb-2 inline-flex items-center gap-1 text-[13px] text-muted hover:text-ink"><ArrowLeft className="size-4 rtl:rotate-180" />Suppliers</Link>
      <PageHeader title={s.name} subtitle={[s.contact_person, s.payment_terms && `Terms: ${s.payment_terms}`].filter(Boolean).join(' · ') || undefined}
        actions={<>
          <Button variant="ghost" className="text-bad" onClick={() => setDelSup(true)}><Trash2 /><span className="hidden sm:inline">Delete</span></Button>
          <Button onClick={() => setEdit(true)}><Pencil />Edit</Button>
          <Button variant="primary" onClick={() => nav('/purchase-orders?new=1')}><Plus />New PO</Button>
        </>} />
      <div className="grid gap-4 lg:grid-cols-[320px_1fr]">
        <div className="grid content-start gap-4">
          <Card className="grid gap-2.5 p-5 text-sm">
            {s.phone && <a href={`tel:${s.phone}`} className="flex items-center gap-2.5 text-ink-2 hover:text-gold"><Phone className="size-4 text-muted" />{s.phone}</a>}
            {s.email && <a href={`mailto:${s.email}`} className="flex items-center gap-2.5 text-ink-2 hover:text-gold"><Mail className="size-4 text-muted" />{s.email}</a>}
            {s.address && <p className="flex items-start gap-2.5 text-ink-2"><MapPin className="mt-0.5 size-4 shrink-0 text-muted" />{s.address}</p>}
            {(s.vat_number || s.cr_number) && <p className="font-mono text-xs text-muted">{s.vat_number && `VAT ${s.vat_number}`} {s.cr_number && `· CR ${s.cr_number}`}</p>}
            {s.notes && <p className="rounded-xl bg-surface-2 p-3 text-[13px] whitespace-pre-line text-ink-2">{s.notes}</p>}
            {!s.phone && !s.email && !s.address && !s.notes && <p className="text-muted">No contact details yet.</p>}
          </Card>
          <Card>
            <CardHeader title="Purchase history" subtitle={`${history.length} orders · ${formatSAR(history.filter((p) => p.status !== 'cancelled').reduce((a, p) => a + poTotal(p), 0), { compact: true })}`} />
            <div className="divide-y divide-line">
              {history.slice(0, 10).map((p) => (
                <Link key={p.id} to={`/purchase-orders/${p.id}/print`} className="flex items-center gap-3 px-5 py-2.5 text-sm hover:bg-surface-2/60">
                  <span className="min-w-0 flex-1"><span className="block font-mono text-[12.5px] font-semibold text-gold-ink">{p.po_no}</span><span className="text-xs text-muted">{fmtDate(p.created_at)}</span></span>
                  <span className="font-semibold tabular">{formatSAR(poTotal(p), { compact: true })}</span><PoStatusBadge status={p.status} />
                </Link>
              ))}
              {!history.length && <p className="px-5 py-6 text-center text-sm text-muted">No purchase orders yet</p>}
            </div>
          </Card>
        </div>
        <Card className="overflow-hidden">
          <CardHeader icon={Package} title="Products they sell" subtitle={`${items.length} product${items.length === 1 ? '' : 's'} · prices update automatically when a PO is received`}
            action={<Button size="sm" variant="primary" onClick={() => setItem({})}><Plus />Add product</Button>} />
          <div className="border-b border-line p-3"><SearchInput value={q} onChange={setQ} placeholder="Filter products…" /></div>
          {items.length === 0 ? <EmptyState icon={Package} title="No products linked yet" description="Add what this supplier sells, or receive a PO from them." /> : (
            <Table head={['Product', 'Their code', 'Last price', 'Lead time', 'Updated', '']}>
              {items.map((x) => (
                <tr key={x.id} className="hover:bg-surface-2/60">
                  <Td><button className="text-start" onClick={() => x.product && openDialog({ kind: 'product-detail', id: x.product.id })}><p className="max-w-[300px] truncate font-semibold text-ink">{x.product?.name || 'Deleted product'}</p><p className="font-mono text-xs text-muted">{x.product?.code || ''}</p></button></Td>
                  <Td className="font-mono text-xs">{x.supplier_code || '—'}</Td>
                  <Td className="tabular"><span className="font-semibold">{x.last_price != null ? formatSAR(x.last_price) : '—'}</span>{x.last_price != null && best.get(x.product_id) === x.last_price && sp.filter((y) => y.product_id === x.product_id).length > 1 && <Badge tone="ok" className="ms-2">Best</Badge>}</Td>
                  <Td className="text-[13px]">{x.lead_time_days ? `${x.lead_time_days} days` : '—'}</Td>
                  <Td className="text-xs text-muted">{fmtDate(x.updated_at)}</Td>
                  <Td className="text-end whitespace-nowrap"><Button size="icon-sm" variant="ghost" onClick={() => setItem(x)} aria-label="Edit"><Pencil /></Button><Button size="icon-sm" variant="ghost" className="text-bad" onClick={() => setDelItem(x)} aria-label="Remove"><Trash2 /></Button></Td>
                </tr>
              ))}
            </Table>
          )}
        </Card>
      </div>

      <SupplierForm open={edit} onClose={() => setEdit(false)} supplier={s} />
      <Dialog open={!!item} onOpenChange={(v) => !v && setItem(null)} title={item?.id ? 'Edit supplied product' : 'Add a product this supplier sells'}
        footer={<><Button onClick={() => setItem(null)}>Cancel</Button><Button variant="primary" onClick={saveItem}>Save</Button></>}>
        {item && (
          <div className="grid gap-3">
            <Field label="Product" required><ProductPicker value={item.product_id || ''} onChange={(pid) => setItem({ ...item, product_id: pid })} products={products} /></Field>
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="Their item code"><Input value={item.supplier_code || ''} onChange={(e) => setItem({ ...item, supplier_code: e.target.value })} /></Field>
              <Field label="Price (SAR)"><Input type="number" step="0.01" min="0" value={item.last_price ?? ''} onChange={(e) => setItem({ ...item, last_price: e.target.value as unknown as number })} /></Field>
              <Field label="Lead time (days)"><Input type="number" min="0" value={item.lead_time_days ?? ''} onChange={(e) => setItem({ ...item, lead_time_days: e.target.value as unknown as number })} /></Field>
            </div>
            <Field label="Notes"><Textarea rows={2} value={item.notes || ''} onChange={(e) => setItem({ ...item, notes: e.target.value })} /></Field>
          </div>
        )}
      </Dialog>
      <ConfirmDialog open={!!delItem} onOpenChange={(v) => !v && setDelItem(null)} onConfirm={removeItem} confirmLabel="Remove" title="Remove this product from the supplier?" message="Only the link is removed; the product stays in inventory." />
      <ConfirmDialog open={delSup} onOpenChange={setDelSup} onConfirm={removeSupplier} title={`Delete ${s.name}?`} message="Their product links are removed. Past purchase orders are kept with the supplier name." />
    </div>
  );
}
