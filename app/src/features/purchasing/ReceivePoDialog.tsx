import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { FileUp } from 'lucide-react';
import { Button, Dialog, Input } from '@/components/ui';
import { useInvalidate, useProducts, qk } from '@/data/queries';
import { must, sb } from '@/lib/supabase';
import { useAuth, logActivity } from '@/lib/auth';
import type { PurchaseOrder } from '@/domain/types';
import { COMPANY_NAMES } from '@/domain/companies';
import { receiveStock } from '@/data/mutations';
import { errMsg } from '@/lib/utils';

export function ReceivePoDialog({ open, onClose, po }: { open: boolean; onClose(): void; po: PurchaseOrder }) {
  const { data: products = [] } = useProducts();
  const { profile } = useAuth();
  const invalidate = useInvalidate();
  const lines = po.purchase_order_lines || [];
  const [qty, setQty] = useState<Record<string, string>>({});
  const [heat, setHeat] = useState<Record<string, string>>({});
  const [mtc, setMtc] = useState<Record<string, File | null>>({});
  const [saving, setSaving] = useState(false);
  useEffect(() => { if (open) { setQty(Object.fromEntries(lines.map((l) => [l.id!, String(Math.max(0, (l.qty_ordered || 0) - (l.qty_received || 0)))]))); setHeat({}); setMtc({}); } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const markReceived = async () => {
    const all = lines.every((l) => (l.qty_received || 0) >= (l.qty_ordered || 0));
    must(await sb.from('purchase_orders').update({ status: all ? 'received' : 'partial', updated_at: new Date().toISOString() }).eq('id', po.id));
    return all;
  };
  const save = async () => {
    const todo = lines.map((l) => ({ l, n: parseInt(qty[l.id!] || '0') || 0 })).filter((x) => x.n > 0);
    if (!todo.length) { toast.error('Enter at least one received quantity'); return; }
    setSaving(true);
    let done = 0;
    try {
      for (const { l, n } of todo) {
        await receiveStock(l.product_id!, po.company, n, { reference: po.po_no, notes: `PO receipt · ${po.supplier || ''}`.trim(), userId: profile?.id, heatNo: heat[l.id!], mtcFile: mtc[l.id!] });
        must(await sb.from('purchase_order_lines').update({ qty_received: (l.qty_received || 0) + n }).eq('id', l.id!));
        l.qty_received = (l.qty_received || 0) + n; done++;
      }
      const all = await markReceived();
      logActivity('po_receive', `Received ${done} line(s) for PO ${po.po_no}`, { company: po.company, ref_id: po.po_no });
      toast.success(all ? `${po.po_no} fully received` : `${po.po_no} partly received`, { description: `Stock added to ${COMPANY_NAMES[po.company]}` });
      onClose();
    } catch (e) {
      if (done) await markReceived().catch(() => undefined); // lines already received must not leave the PO "pending"
      toast.error(done ? `Stopped after ${done} line(s)` : 'Receipt failed', { description: errMsg(e) });
    } finally {
      await invalidate(qk.pos, qk.products, qk.movements, qk.supplierProducts, qk.documents, ['heat_numbers']);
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
            <div key={l.id} className="grid gap-2 p-3">
              <div className="flex items-center gap-3">
                <div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold text-ink">{l.product_name || p?.name || 'Product'}</p><p className="text-xs text-muted">Ordered {l.qty_ordered} · received {l.qty_received || 0} · <b>{remaining} remaining</b></p></div>
                <Input type="number" min="0" max={remaining} disabled={!remaining || !l.product_id} value={qty[l.id!] ?? ''} onChange={(e) => setQty({ ...qty, [l.id!]: e.target.value })} className="w-24 text-center font-semibold tabular" aria-label="Received qty" />
              </div>
              {!!remaining && l.product_id && (
                <div className="flex flex-wrap items-center gap-2">
                  <Input value={heat[l.id!] ?? ''} onChange={(e) => setHeat({ ...heat, [l.id!]: e.target.value })} placeholder="Heat / batch no." aria-label="Heat no." className="h-9 w-44 font-mono text-xs" />
                  <label className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-xl border border-dashed border-line px-3 text-xs font-semibold text-ink-2 hover:border-line-strong">
                    <FileUp className="size-3.5" /><span className="max-w-40 truncate">{mtc[l.id!]?.name || 'Attach MTC'}</span>
                    <input type="file" accept="application/pdf,image/*" className="sr-only" aria-label="MTC file" onChange={(e) => setMtc({ ...mtc, [l.id!]: e.target.files?.[0] || null })} />
                  </label>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </Dialog>
  );
}
