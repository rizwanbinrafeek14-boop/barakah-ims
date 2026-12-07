import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Button, Dialog, Input } from '@/components/ui';
import { useInvalidate, useProducts, qk } from '@/data/queries';
import { must, sb } from '@/lib/supabase';
import { useAuth, logActivity } from '@/lib/auth';
import type { PurchaseOrder } from '@/domain/types';
import { COMPANY_NAMES } from '@/domain/companies';
import { movementColumns, qtyOf } from '@/domain/stock';
import { errMsg } from '@/lib/utils';

export function ReceivePoDialog({ open, onClose, po }: { open: boolean; onClose(): void; po: PurchaseOrder }) {
  const { data: products = [] } = useProducts();
  const { profile } = useAuth();
  const invalidate = useInvalidate();
  const lines = po.purchase_order_lines || [];
  const [qty, setQty] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  useEffect(() => { if (open) setQty(Object.fromEntries(lines.map((l) => [l.id!, String(Math.max(0, (l.qty_ordered || 0) - (l.qty_received || 0)))]))); }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = async () => {
    const todo = lines.map((l) => ({ l, n: parseInt(qty[l.id!] || '0') || 0 })).filter((x) => x.n > 0);
    if (!todo.length) { toast.error('Enter at least one received quantity'); return; }
    setSaving(true);
    let done = 0;
    try {
      for (const { l, n } of todo) {
        // Read the product fresh so concurrent edits aren't overwritten
        const fresh = must(await sb.from('products').select('qty_bv,qty_is,qty_sw').eq('id', l.product_id!).single()) as { qty_bv: number; qty_is: number; qty_sw: number };
        const cur = qtyOf(fresh, po.company);
        must(await sb.from('products').update({ [`qty_${po.company}`]: cur + n, updated_at: new Date().toISOString() }).eq('id', l.product_id!));
        must(await sb.from('purchase_order_lines').update({ qty_received: (l.qty_received || 0) + n }).eq('id', l.id!));
        must(await sb.from('stock_movements').insert({ product_id: l.product_id, type: 'in', company: po.company, ...movementColumns(n), reference: po.po_no, notes: `PO receipt · ${po.supplier || ''}`.trim(), created_by: profile?.id ?? null }));
        l.qty_received = (l.qty_received || 0) + n; done++;
      }
      const all = lines.every((l) => (l.qty_received || 0) >= (l.qty_ordered || 0));
      must(await sb.from('purchase_orders').update({ status: all ? 'received' : 'partial', updated_at: new Date().toISOString() }).eq('id', po.id));
      logActivity('po_receive', `Received ${done} line(s) for PO ${po.po_no}`, { company: po.company, ref_id: po.po_no });
      toast.success(all ? `${po.po_no} fully received` : `${po.po_no} partly received`, { description: `Stock added to ${COMPANY_NAMES[po.company]}` });
      onClose();
    } catch (e) {
      toast.error(done ? `Stopped after ${done} line(s)` : 'Receipt failed', { description: errMsg(e) });
    } finally {
      await invalidate(qk.pos, qk.products, qk.movements, qk.supplierProducts);
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()} title={`Receive ${po.po_no}`} description={`Stock goes into ${COMPANY_NAMES[po.company]}`}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="success" loading={saving} onClick={save}>Confirm receipt</Button></>}>
      <div className="divide-y divide-line rounded-xl border border-line">
        {lines.map((l) => {
          const remaining = Math.max(0, (l.qty_ordered || 0) - (l.qty_received || 0));
          const p = products.find((x) => x.id === l.product_id);
          return (
            <div key={l.id} className="flex items-center gap-3 p-3">
              <div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold text-ink">{l.product_name || p?.name || 'Product'}</p><p className="text-xs text-muted">Ordered {l.qty_ordered} · received {l.qty_received || 0} · <b>{remaining} remaining</b></p></div>
              <Input type="number" min="0" max={remaining} disabled={!remaining || !l.product_id} value={qty[l.id!] ?? ''} onChange={(e) => setQty({ ...qty, [l.id!]: e.target.value })} className="w-24 text-center font-semibold tabular" aria-label="Received qty" />
            </div>
          );
        })}
      </div>
    </Dialog>
  );
}
