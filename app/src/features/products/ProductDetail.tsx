import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { ArrowDownLeft, ArrowUpRight, FileText, Pencil, Repeat, Trash2, Boxes, Truck, QrCode, Share2 } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Badge, Button, ConfirmDialog, Dialog } from '@/components/ui';
import { ProductThumb, StockBadge } from '@/components/shared';
import { useDocuments, useHeatNumbers, useInvalidate, useMovements, useProducts, useReserved, useSettings, useSupplierProducts, useSuppliers, qk } from '@/data/queries';
import { deleteBlocker, deleteProduct, setArchived } from '@/data/mutations';
import { COMPANIES } from '@/domain/types';
import { COMPANY_NAMES } from '@/domain/companies';
import { movementDelta, movementQty, qtyOf, reservedOf, stockElsewhere, storeStock, totalQty } from '@/domain/stock';
import { formatSAR } from '@/domain/money';
import { usePerms } from '@/lib/auth';
import { useUI } from '@/lib/ui-store';
import { errMsg, fmtDate, relTime } from '@/lib/utils';

export function ProductDetail({ open, onClose, id }: { open: boolean; onClose(): void; id: string }) {
  const { data: products = [] } = useProducts({ withArchived: true });
  const { data: settings } = useSettings();
  const { data: movements = [] } = useMovements();
  const { data: docs = [] } = useDocuments();
  const reserved = useReserved();
  const perms = usePerms();
  const { open: openDialog } = useUI();
  const invalidate = useInvalidate();
  const nav = useNavigate();
  const [confirm, setConfirm] = useState(false);
  const [blocker, setBlocker] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const p = products.find((x) => x.id === id);
  const recent = useMemo(() => movements.filter((m) => m.product_id === id).slice(0, 8), [movements, id]);
  const pdocs = docs.filter((d) => d.product_id === id);
  const heats = useHeatNumbers([id]).data || [];
  const sup = useSuppliers(perms.isAdmin);
  const sp = useSupplierProducts(perms.isAdmin);
  const sources = useMemo(() => (sp.data || []).filter((x) => x.product_id === id)
    .map((x) => ({ ...x, supplier: (sup.data || []).find((s) => s.id === x.supplier_id) }))
    .sort((a, b) => (a.last_price ?? Infinity) - (b.last_price ?? Infinity)), [sp.data, sup.data, id]);

  if (!p) return null;
  /** Public product sheet for customers (database update 015); the link is copied and opened. */
  const share = async () => {
    const url = `${location.origin}/sheet/${p.id}?co=${perms.companies[0] || 'bv'}`;
    window.open(url, '_blank', 'noopener');
    try { await navigator.clipboard.writeText(url); toast.success('Product link copied', { description: 'Send it to the customer; they can open it without signing in.' }); } catch { /* the opened tab has the link */ }
  };
  const threshold = settings?.lowStockThreshold ?? 10;
  const elsewhere = (co: (typeof COMPANIES)[number]) => stockElsewhere(storeStock([p]).per, co);

  const askDelete = async () => {
    try { setBlocker(await deleteBlocker(p)); setConfirm(true); } catch (e) { toast.error('Could not check the product', { description: errMsg(e) }); }
  };
  const doDelete = async () => {
    setDeleting(true);
    try {
      if (blocker) await setArchived(p, true); else await deleteProduct(p);
      await invalidate(qk.products, qk.movements, qk.documents, qk.quotations);
      toast.success(blocker ? 'Product archived' : 'Product deleted', { description: p.name });
      setConfirm(false); onClose();
    } catch (e) { toast.error(blocker ? 'Archive failed' : 'Delete failed', { description: errMsg(e) }); } finally { setDeleting(false); }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()} size="lg" title={p.name}
      description={<span className="font-mono">{p.code || 'No code'}</span>}
      footer={perms.canEdit ? <>
        {perms.isAdmin && <Button variant="ghost" className="me-auto text-bad" onClick={() => void askDelete()}><Trash2 />Delete</Button>}
        <Button variant="ghost" onClick={() => { onClose(); nav(`/labels?ids=${p.id}`); }}><QrCode />Label</Button>
        {!p.archived_at && <Button variant="ghost" onClick={() => void share()}><Share2 />Share</Button>}
        <Button onClick={() => openDialog({ kind: 'transfer', productId: p.id })}><Repeat />Transfer</Button>
        <Button onClick={() => openDialog({ kind: 'stock-update', id: p.id })}><Boxes />Update stock</Button>
        <Button variant="primary" onClick={() => openDialog({ kind: 'product-form', id: p.id })}><Pencil />Edit</Button>
      </> : undefined}>
      <div className="grid gap-5 sm:grid-cols-[180px_1fr]">
        <ProductThumb url={p.photo_url} p={p} className="aspect-square size-auto w-full rounded-2xl sm:w-[180px]" />
        <div className="grid content-start gap-4">
          <div className="flex flex-wrap gap-1.5">
            <StockBadge p={p} threshold={threshold} />
            {p.archived_at && <Badge tone="bad">Archived</Badge>}
            {p.material && <Badge tone="gold">{p.material}</Badge>}
            {p.category && <Badge>{p.category}</Badge>}
            {p.sub_type && <Badge>{p.sub_type}</Badge>}
          </div>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm sm:grid-cols-3">
            {[['Size', p.size], ['Brand', p.brand], ['Unit', p.unit], ['Price', p.price != null ? formatSAR(p.price) : null], ['Min. qty', p.min_qty], ['Stock value', formatSAR(totalQty(p) * (p.price || 0))]].map(([k, v]) => (
              <div key={k as string}><dt className="text-xs text-muted">{k}</dt><dd className="font-semibold text-ink">{v ?? '—'}</dd></div>
            ))}
          </dl>
          <div className="grid grid-cols-3 gap-2">
            {COMPANIES.map((co) => (
              <div key={co} className="rounded-xl border border-line bg-surface-2 px-3 py-2">
                <p className="truncate text-[11px] font-semibold text-muted">{COMPANY_NAMES[co]}</p>
                <p className="text-xl font-semibold text-ink tabular">{qtyOf(p, co)}</p>
                {reservedOf(reserved, p.id, co) > 0 && <p className="text-[11px] text-muted tabular"><span className="font-semibold text-warn">{reservedOf(reserved, p.id, co)} reserved</span> · {qtyOf(p, co) - reservedOf(reserved, p.id, co)} available</p>}
                {elsewhere(co) && <p className="text-[11px] text-muted">None here · {elsewhere(co)!.qty} at {COMPANY_NAMES[elsewhere(co)!.co]}</p>}
              </div>
            ))}
          </div>
          {p.description && <p className="text-sm whitespace-pre-line text-ink-2">{p.description}</p>}
        </div>
      </div>

      {perms.isAdmin && (
        <section className="mt-6">
          <h4 className="mb-2 flex items-center gap-2 text-sm font-semibold text-ink"><Truck className="size-4 text-gold" />Suppliers for this product</h4>
          {sp.isError ? <p className="text-xs text-muted">Suppliers aren't set up yet (Settings → Database setup).</p>
            : sources.length === 0 ? <p className="text-xs text-muted">No supplier linked yet. Receiving a PO links its supplier automatically.</p> : (
              <div className="divide-y divide-line rounded-xl border border-line">
                {sources.map((s, i) => (
                  <div key={s.id} className="flex items-center gap-3 px-3 py-2 text-sm">
                    <span className="min-w-0 flex-1 truncate font-semibold text-ink">{s.supplier?.name || 'Unknown'}{i === 0 && s.last_price != null && <Badge tone="ok" className="ms-2">Best price</Badge>}</span>
                    {s.supplier_code && <span className="font-mono text-xs text-muted">{s.supplier_code}</span>}
                    <span className="font-semibold tabular">{s.last_price != null ? formatSAR(s.last_price) : '—'}</span>
                  </div>
                ))}
              </div>
            )}
        </section>
      )}

      {heats.length > 0 && (
        <section className="mt-6">
          <h4 className="mb-2 text-sm font-semibold text-ink">Heat numbers received</h4>
          <div className="divide-y divide-line rounded-xl border border-line text-sm">
            {heats.map((h) => {
              const doc = docs.find((d) => d.id === h.mtc_doc_id);
              return (
                <div key={h.id} className="flex items-center gap-3 px-3 py-2">
                  <span className="font-mono font-semibold text-ink">{h.heat_no}</span>
                  <span className="min-w-0 flex-1 truncate text-xs text-muted">{h.qty} in · {COMPANY_NAMES[h.company]} · {fmtDate(h.created_at)}</span>
                  {doc ? <a href={doc.file_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs font-semibold text-gold-ink hover:underline"><FileText className="size-3.5" />MTC</a> : <span className="text-xs text-muted">no MTC</span>}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {pdocs.length > 0 && (
        <section className="mt-6">
          <h4 className="mb-2 text-sm font-semibold text-ink">Documents</h4>
          <div className="grid gap-2 sm:grid-cols-2">
            {pdocs.map((d) => (
              <a key={d.id} href={d.file_url} target="_blank" rel="noreferrer" className="flex items-center gap-2.5 rounded-xl border border-line px-3 py-2 text-sm hover:bg-surface-2">
                <FileText className="size-4 text-gold" /><span className="min-w-0 flex-1 truncate">{d.name}</span><Badge>{d.type || 'file'}</Badge>
              </a>
            ))}
          </div>
        </section>
      )}

      <section className="mt-6">
        <h4 className="mb-2 text-sm font-semibold text-ink">Recent movements</h4>
        {recent.length === 0 ? <p className="text-xs text-muted">No movements in the last year.</p> : (
          <div className="divide-y divide-line rounded-xl border border-line">
            {recent.map((m) => {
              const d = movementDelta(m);
              return (
                <div key={m.id} className="flex items-center gap-3 px-3 py-2 text-sm">
                  <span className={`grid size-7 place-items-center rounded-lg ${d >= 0 ? 'bg-ok-soft text-ok' : 'bg-bad-soft text-bad'}`}>{d >= 0 ? <ArrowDownLeft className="size-4" /> : <ArrowUpRight className="size-4" />}</span>
                  <span className="min-w-0 flex-1"><span className="block truncate font-medium text-ink capitalize">{m.type} · {COMPANY_NAMES[m.company] || m.company}</span><span className="block truncate text-xs text-muted">{m.reference || m.notes || '—'}{m.heat_no && <> · heat <span className="font-mono">{m.heat_no}</span></>}</span></span>
                  <span className={`font-semibold tabular ${d > 0 ? 'text-ok' : d < 0 ? 'text-bad' : ''}`}>{d > 0 ? '+' : d < 0 ? '−' : ''}{movementQty(m)}</span>
                  <span className="hidden w-20 text-end text-xs text-muted sm:block" title={fmtDate(m.created_at)}>{relTime(m.created_at)}</span>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <ConfirmDialog open={confirm} onOpenChange={setConfirm} loading={deleting} onConfirm={doDelete}
        title={blocker ? 'Archive this product instead?' : 'Delete this product?'} confirmLabel={blocker ? 'Archive' : 'Delete'}
        message={blocker
          ? <>“{p.name}” can't be deleted because {blocker}: its history stays in the reports. Archiving hides it from lists and pickers; you can restore it from Products → Archived.</>
          : <>“{p.name}” has no stock movements or quotations, so it is removed completely. This can't be undone.</>} />
    </Dialog>
  );
}
