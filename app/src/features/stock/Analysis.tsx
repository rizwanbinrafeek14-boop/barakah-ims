import { useMemo, useState } from 'react';
import { Activity, Flame, Snowflake, TrendingUp, CalendarDays, Boxes } from 'lucide-react';
import { Badge, Button, Card, CardHeader, EmptyState, PageHeader, Segmented, Skeleton, StatCard, Table, Td } from '@/components/ui';
import { useMovements, useProducts } from '@/data/queries';
import { analyseMovements, totalQty } from '@/domain/stock';
import { formatSAR } from '@/domain/money';
import { usePerms } from '@/lib/auth';
import { useUI } from '@/lib/ui-store';
import { fmtDate } from '@/lib/utils';

export default function Analysis() {
  const { data: products = [], isLoading: lp } = useProducts();
  const { data: movements = [], isLoading: lm } = useMovements();
  const perms = usePerms();
  const { open } = useUI();
  const [period, setPeriod] = useState<'30' | '60' | '90'>('30');
  const [slowLimit, setSlowLimit] = useState(50);
  const res = useMemo(() => analyseMovements(products, movements, parseInt(period)), [products, movements, period]);
  const loading = lp || lm;
  const slowValue = res.slow.reduce((a, s) => a + s.value, 0);

  return (
    <div>
      <PageHeader title="Movement analysis" subtitle="Which products sell fast, and which are tying up money"
        actions={<Segmented value={period} onChange={setPeriod} options={[{ value: '30', label: '30 days' }, { value: '60', label: '60 days' }, { value: '90', label: '90 days' }]} />} />
      <div className="mb-5 grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard label="Period" value={`${period} days`} icon={CalendarDays} tone="info" />
        <StatCard label="Movements" value={res.periodCount.toLocaleString()} icon={Activity} loading={loading} />
        <StatCard label="Fast movers" value={res.fast.length.toLocaleString()} icon={Flame} tone="ok" loading={loading} />
        <StatCard label="Slow-stock value" value={formatSAR(slowValue, { compact: true })} sub={`${res.slow.length} products`} icon={Snowflake} tone="bad" loading={loading} />
      </div>
      <div className="grid gap-4">
        <Card className="overflow-hidden">
          <CardHeader icon={TrendingUp} title="Fast movers" subtitle="Top half by units out — with suggested reorder for 30 days of cover" />
          {loading ? <div className="p-4"><Skeleton className="h-40" /></div> : res.fast.length === 0 || res.fast[0].unitsOut === 0 ? <EmptyState title="No outgoing stock in this period" /> : (
            <Table head={['Product', 'Units out', 'Daily avg', 'In stock', 'Days left', 'Reorder', '']}>
              {res.fast.map((s) => (
                <tr key={s.product.id} className="hover:bg-surface-2/60">
                  <Td><button className="text-start" onClick={() => open({ kind: 'product-detail', id: s.product.id })}><p className="max-w-[300px] truncate font-semibold text-ink">{s.product.name}</p><p className="font-mono text-xs text-muted">{s.product.code || '—'}</p></button></Td>
                  <Td className="font-semibold tabular">{s.unitsOut}</Td>
                  <Td className="tabular">{s.dailyAvg.toFixed(1)}</Td>
                  <Td className="tabular">{totalQty(s.product)}</Td>
                  <Td>{s.daysLeft == null ? '∞' : <Badge tone={s.daysLeft < 14 ? 'bad' : s.daysLeft < 30 ? 'warn' : 'ok'}>{s.daysLeft} days</Badge>}</Td>
                  <Td className="font-semibold tabular">{s.suggestedReorder || '—'}</Td>
                  <Td className="text-end">{perms.canEdit && s.suggestedReorder > 0 && <Button size="sm" onClick={() => open({ kind: 'stock-update', id: s.product.id })}><Boxes />Restock</Button>}</Td>
                </tr>
              ))}
            </Table>
          )}
        </Card>
        <Card className="overflow-hidden">
          <CardHeader icon={Snowflake} title="Slow & non-moving" subtitle="Highest stock value first — candidates for promotion or transfer" />
          {loading ? <div className="p-4"><Skeleton className="h-40" /></div> : (
            <>
              <Table head={['Product', 'Material', 'In stock', 'Value', 'Last movement']}>
                {[...res.slow].sort((a, b) => b.value - a.value).slice(0, slowLimit).map((s) => (
                  <tr key={s.product.id} className="cursor-pointer hover:bg-surface-2/60" onClick={() => open({ kind: 'product-detail', id: s.product.id })}>
                    <Td><p className="max-w-[300px] truncate font-semibold text-ink">{s.product.name}</p><p className="font-mono text-xs text-muted">{s.product.code || '—'}</p></Td>
                    <Td><Badge tone="gold">{s.product.material || '—'}</Badge></Td>
                    <Td className="tabular">{totalQty(s.product)}</Td>
                    <Td className="font-semibold tabular">{formatSAR(s.value)}</Td>
                    <Td className="text-xs text-muted">{s.lastDate ? `${fmtDate(s.lastDate)} · ${Math.floor((Date.now() - new Date(s.lastDate).getTime()) / 864e5)} days ago` : 'No movement this year'}</Td>
                  </tr>
                ))}
              </Table>
              {res.slow.length > slowLimit && <div className="border-t border-line p-3 text-center"><Button size="sm" onClick={() => setSlowLimit((l) => l + 100)}>Show more</Button></div>}
            </>
          )}
        </Card>
      </div>
    </div>
  );
}
