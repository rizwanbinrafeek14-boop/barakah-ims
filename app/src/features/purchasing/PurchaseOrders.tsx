import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import * as DM from '@radix-ui/react-dropdown-menu';
import { Ban, MoreHorizontal, PackageCheck, Pencil, Plus, Printer, ShoppingCart, Trash2 } from 'lucide-react';
import { Button, Card, ConfirmDialog, EmptyState, FilterPanel, PageHeader, SearchInput, Select, Skeleton, Table, Td } from '@/components/ui';
import { CompanyTag, PoStatusBadge, SetupNotice } from '@/components/shared';
import { useInvalidate, usePurchaseOrders, qk } from '@/data/queries';
import { must, sb } from '@/lib/supabase';
import { usePerms, logActivity } from '@/lib/auth';
import { COMPANIES, type CompanyCode, type PurchaseOrder } from '@/domain/types';
import { COMPANY_NAMES } from '@/domain/companies';
import { formatSAR } from '@/domain/money';
import { errMsg, fmtDate } from '@/lib/utils';
import { PoEditor } from './PoEditor';
import { ReceivePoDialog } from './ReceivePoDialog';

export function poTotal(po: PurchaseOrder) {
  return (po.purchase_order_lines || []).reduce((a, l) => a + (l.qty_ordered || 0) * (Number(l.unit_price) || 0), 0);
}

export default function PurchaseOrders() {
  const { data: pos = [], isLoading, error } = usePurchaseOrders();
  const perms = usePerms();
  const invalidate = useInvalidate();
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState('');
  const [st, setSt] = useState('');
  const [co, setCo] = useState<'' | CompanyCode>('');
  const [editing, setEditing] = useState<PurchaseOrder | 'new' | null>(null);
  const [receiving, setReceiving] = useState<PurchaseOrder | null>(null);
  const [del, setDel] = useState<PurchaseOrder | null>(null);

  useEffect(() => { if (params.get('new')) { setEditing('new'); params.delete('new'); setParams(params, { replace: true }); } }, [params, setParams]);

  const list = useMemo(() => pos.filter((p) => (!q || `${p.po_no} ${p.supplier || ''} ${p.reference || ''}`.toLowerCase().includes(q.toLowerCase())) && (!st || p.status === st) && (!co || p.company === co)), [pos, q, st, co]);
  const open = pos.filter((p) => p.status === 'pending' || p.status === 'partial');

  const setStatus = async (po: PurchaseOrder, status: 'cancelled') => {
    try { must(await sb.from('purchase_orders').update({ status, updated_at: new Date().toISOString() }).eq('id', po.id)); await invalidate(qk.pos); toast.success(`${po.po_no} cancelled`); }
    catch (e) { toast.error('Failed', { description: errMsg(e) }); }
  };
  const remove = async () => {
    if (!del) return;
    try {
      must(await sb.from('purchase_order_lines').delete().eq('po_id', del.id));
      must(await sb.from('purchase_orders').delete().eq('id', del.id));
      logActivity('po_delete', `Deleted PO ${del.po_no}`, { company: del.company, ref_id: del.po_no });
      await invalidate(qk.pos); toast.success('PO deleted'); setDel(null);
    } catch (e) { toast.error('Delete failed', { description: errMsg(e) }); }
  };

  const Actions = ({ po }: { po: PurchaseOrder }) => {
    const openPo = po.status === 'pending' || po.status === 'partial';
    const items = [
      { label: 'Receive stock', icon: PackageCheck, on: () => setReceiving(po), show: openPo },
      { label: 'Print PO', icon: Printer, on: () => nav(`/purchase-orders/${po.id}/print`), show: true },
      { label: 'Edit', icon: Pencil, on: () => setEditing(po), show: po.status === 'pending' },
      { label: 'Cancel PO', icon: Ban, on: () => setStatus(po, 'cancelled'), show: openPo },
      { label: 'Delete', icon: Trash2, on: () => setDel(po), show: perms.isAdmin, danger: true },
    ];
    return (
      <DM.Root>
        <DM.Trigger asChild><Button size="icon-sm" variant="ghost" aria-label="Actions"><MoreHorizontal /></Button></DM.Trigger>
        <DM.Portal><DM.Content align="end" sideOffset={4} className="z-50 min-w-[190px] rounded-xl border border-line bg-surface p-1.5 shadow-pop animate-fade-up">
          {items.filter((i) => i.show).map((i) => <DM.Item key={i.label} onSelect={i.on} className={`flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm outline-none data-[highlighted]:bg-surface-2 ${i.danger ? 'text-bad' : 'text-ink-2'}`}><i.icon className="size-4" />{i.label}</DM.Item>)}
        </DM.Content></DM.Portal>
      </DM.Root>
    );
  };

  return (
    <div>
      <PageHeader title="Purchase orders" subtitle={error ? undefined : `${open.length} open · ${formatSAR(open.reduce((a, p) => a + poTotal(p), 0), { compact: true })} on order`}
        actions={!error && <Button variant="primary" onClick={() => setEditing('new')}><Plus />New PO</Button>} />
      {error ? <Card><SetupNotice error={error} feature="Purchase orders" /></Card> : (
        <>
          <FilterPanel active={[st, co].filter(Boolean).length} search={<SearchInput value={q} onChange={setQ} placeholder="Search PO number, supplier, reference…" />}>
            <Select value={st} onChange={(e) => setSt(e.target.value)} className="lg:w-36"><option value="">All statuses</option><option value="pending">Pending</option><option value="partial">Partial</option><option value="received">Received</option><option value="cancelled">Cancelled</option></Select>
            <Select value={co} onChange={(e) => setCo(e.target.value as CompanyCode | '')} className="lg:w-40"><option value="">All companies</option>{COMPANIES.map((c) => <option key={c} value={c}>{COMPANY_NAMES[c]}</option>)}</Select>
          </FilterPanel>
          <Card className="overflow-hidden">
            {isLoading ? <div className="grid gap-3 p-4">{Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-12" />)}</div>
              : list.length === 0 ? <EmptyState icon={ShoppingCart} title={pos.length ? 'No matches' : 'No purchase orders yet'} description="Create a PO, then receive it to add stock automatically." action={!pos.length ? <Button variant="primary" onClick={() => setEditing('new')}><Plus />New PO</Button> : undefined} />
              : (
                <Table head={['PO number', 'Date', 'Supplier', 'Company', 'Received', 'Total', 'Status', '']}>
                  {list.map((po) => {
                    const lines = po.purchase_order_lines || [];
                    const ord = lines.reduce((a, l) => a + (l.qty_ordered || 0), 0); const rec = lines.reduce((a, l) => a + (l.qty_received || 0), 0);
                    return (
                      <tr key={po.id} className="hover:bg-surface-2/60">
                        <Td className="font-mono text-[12.5px] font-semibold text-gold-ink">{po.po_no}</Td>
                        <Td className="text-[13px] text-muted">{fmtDate(po.created_at)}{po.expected_date && <p className="text-[11px]">Due {fmtDate(po.expected_date)}</p>}</Td>
                        <Td><p className="max-w-[220px] truncate font-semibold text-ink">{po.supplier || '—'}</p>{po.reference && <p className="text-xs text-muted">{po.reference}</p>}</Td>
                        <Td><CompanyTag co={po.company} /></Td>
                        <Td>
                          <div className="flex items-center gap-2"><div className="h-1.5 w-16 overflow-hidden rounded-full bg-surface-2"><div className="h-full rounded-full bg-ok" style={{ width: `${ord ? Math.min(100, (rec / ord) * 100) : 0}%` }} /></div><span className="text-xs text-muted tabular">{rec}/{ord}</span></div>
                        </Td>
                        <Td className="font-bold tabular">{formatSAR(poTotal(po))}</Td>
                        <Td><PoStatusBadge status={po.status} /></Td>
                        <Td className="text-end whitespace-nowrap">
                          {(po.status === 'pending' || po.status === 'partial') && <Button size="sm" variant="success" className="me-1" onClick={() => setReceiving(po)}><PackageCheck />Receive</Button>}
                          <Actions po={po} />
                        </Td>
                      </tr>
                    );
                  })}
                </Table>
              )}
          </Card>
        </>
      )}
      {editing && <PoEditor open onClose={() => setEditing(null)} po={editing === 'new' ? undefined : editing} />}
      {receiving && <ReceivePoDialog open onClose={() => setReceiving(null)} po={receiving} />}
      <ConfirmDialog open={!!del} onOpenChange={(v) => !v && setDel(null)} onConfirm={remove} title={`Delete ${del?.po_no}?`} message="Stock already received stays in inventory. Only the PO record is removed." />
    </div>
  );
}
