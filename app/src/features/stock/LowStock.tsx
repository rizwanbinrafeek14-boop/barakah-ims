import { useMemo, useState } from 'react';
import { Boxes, CheckCircle2, ShoppingCart } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Badge, Button, Card, EmptyState, PageHeader, SearchInput, Skeleton, Table, Td } from '@/components/ui';
import { ProductThumb } from '@/components/shared';
import { useProducts, useSettings } from '@/data/queries';
import { COMPANIES } from '@/domain/types';
import { COMPANY_NAMES } from '@/domain/companies';
import { isLowStock, qtyOf, totalQty } from '@/domain/stock';
import { usePerms } from '@/lib/auth';
import { useUI } from '@/lib/ui-store';
import { cn } from '@/lib/utils';

export default function LowStock() {
  const { data: products = [], isLoading } = useProducts();
  const { data: settings } = useSettings();
  const perms = usePerms();
  const { open } = useUI();
  const nav = useNavigate();
  const threshold = settings?.lowStockThreshold ?? 10;
  const [q, setQ] = useState('');
  const list = useMemo(() => products.filter((p) => isLowStock(p, threshold))
    .filter((p) => !q || `${p.name} ${p.code}`.toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => totalQty(a) - totalQty(b)), [products, threshold, q]);

  return (
    <div>
      <PageHeader title="Low stock" subtitle={`${list.length} products are below ${threshold} units in every company`}
        actions={perms.canEdit && <Button onClick={() => nav('/purchase-orders?new=1')}><ShoppingCart />New purchase order</Button>} />
      <div className="mb-4"><SearchInput value={q} onChange={setQ} placeholder="Filter low-stock products…" className="max-w-md" /></div>
      <Card className="overflow-hidden">
        {isLoading ? <div className="grid gap-3 p-4">{Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-12" />)}</div>
          : list.length === 0 ? <EmptyState icon={CheckCircle2} title="Nothing is running low" description="Every product has enough stock in at least one company." />
          : (
            <Table head={['Product', ...COMPANIES.map((c) => COMPANY_NAMES[c]), 'Total', 'Min.', '']}>
              {list.map((p) => (
                <tr key={p.id} className="hover:bg-surface-2/60">
                  <Td><button className="flex items-center gap-3 text-start" onClick={() => open({ kind: 'product-detail', id: p.id })}><ProductThumb url={p.photo_url} p={p} className="size-9" /><span className="min-w-0"><span className="block max-w-[320px] truncate font-semibold text-ink">{p.name}</span><span className="font-mono text-xs text-muted">{p.code || '—'}</span></span></button></Td>
                  {COMPANIES.map((c) => { const n = qtyOf(p, c); return <Td key={c}><Badge tone={n === 0 ? 'bad' : n < 5 ? 'warn' : 'neutral'} className="tabular">{n}</Badge></Td>; })}
                  <Td className="font-semibold tabular">{totalQty(p)}</Td>
                  <Td className={cn('tabular', p.min_qty && totalQty(p) < p.min_qty ? 'font-semibold text-bad' : 'text-muted')}>{p.min_qty ?? '—'}</Td>
                  <Td className="text-end">{perms.canEdit && <Button size="sm" onClick={() => open({ kind: 'stock-update', id: p.id })}><Boxes />Restock</Button>}</Td>
                </tr>
              ))}
            </Table>
          )}
      </Card>
    </div>
  );
}
