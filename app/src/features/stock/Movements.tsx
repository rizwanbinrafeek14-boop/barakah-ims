import { useMemo, useState } from 'react';
import { ArrowDownLeft, ArrowUpRight, Download, Plus, Repeat, ArrowLeftRight, SlidersHorizontal } from 'lucide-react';
import { Button, Card, EmptyState, FilterPanel, PageHeader, SearchInput, Select, Skeleton, Table, Td } from '@/components/ui';
import { CompanyTag } from '@/components/shared';
import { useMovements, useProducts } from '@/data/queries';
import { COMPANIES, type CompanyCode } from '@/domain/types';
import { COMPANY_NAMES } from '@/domain/companies';
import { movementDelta, movementQty } from '@/domain/stock';
import { usePerms } from '@/lib/auth';
import { useUI } from '@/lib/ui-store';
import { downloadBlob, fmtDateTime, toCSV } from '@/lib/utils';

const TYPE_ICON = { in: ArrowDownLeft, out: ArrowUpRight, transfer: Repeat, adjustment: SlidersHorizontal } as const;

export default function Movements() {
  const { data: movements = [], isLoading } = useMovements();
  const { data: products = [] } = useProducts({ withArchived: true });
  const perms = usePerms();
  const { open } = useUI();
  const [q, setQ] = useState('');
  const [type, setType] = useState('');
  const [co, setCo] = useState<'' | CompanyCode>('');
  const [days, setDays] = useState('30');
  const [limit, setLimit] = useState(200);
  const pmap = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);

  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    const since = days ? Date.now() - parseInt(days) * 864e5 : 0;
    return movements.filter((m) => {
      if (type && m.type !== type) return false;
      if (co && m.company !== co) return false;
      if (since && new Date(m.created_at).getTime() < since) return false;
      if (s) {
        const p = pmap.get(m.product_id);
        if (!`${p?.name || ''} ${p?.code || ''} ${m.reference || ''} ${m.notes || ''}`.toLowerCase().includes(s)) return false;
      }
      return true;
    });
  }, [movements, q, type, co, days, pmap]);

  const exportCsv = () => {
    downloadBlob(toCSV([['Date', 'Product', 'Code', 'Type', 'Company', 'Qty change', 'Reference', 'Notes', 'User'],
      ...list.map((m) => { const p = pmap.get(m.product_id); return [m.created_at, p?.name, p?.code, m.type, COMPANY_NAMES[m.company] || m.company, movementDelta(m) || movementQty(m), m.reference, m.notes, m.profiles?.full_name]; })]),
      `movements_${new Date().toISOString().slice(0, 10)}.csv`, 'text/csv');
  };

  return (
    <div>
      <PageHeader title="Stock movements" subtitle={`${list.length.toLocaleString()} movements`}
        actions={<>
          <Button variant="ghost" onClick={exportCsv} className="hidden sm:inline-flex"><Download />CSV</Button>
          {perms.canEdit && <Button onClick={() => open({ kind: 'transfer' })}><Repeat /><span className="hidden sm:inline">Transfer</span></Button>}
          {perms.canEdit && <Button variant="primary" onClick={() => open({ kind: 'movement' })}><Plus />Record</Button>}
        </>} />
      <FilterPanel active={[type, co, days !== '30' ? days : ''].filter(Boolean).length} search={<SearchInput value={q} onChange={setQ} placeholder="Search product, code, reference…" />}>
        <Select value={type} onChange={(e) => setType(e.target.value)} className="lg:w-36"><option value="">All types</option><option value="in">Stock in</option><option value="out">Stock out</option><option value="transfer">Transfer</option><option value="adjustment">Adjustment</option></Select>
        <Select value={co} onChange={(e) => setCo(e.target.value as CompanyCode | '')} className="lg:w-40"><option value="">All companies</option>{COMPANIES.map((c) => <option key={c} value={c}>{COMPANY_NAMES[c]}</option>)}</Select>
        <Select value={days} onChange={(e) => setDays(e.target.value)} className="lg:w-36"><option value="7">Last 7 days</option><option value="30">Last 30 days</option><option value="90">Last 90 days</option><option value="">Last 12 months</option></Select>
      </FilterPanel>
      <Card className="overflow-hidden">
        {isLoading ? <div className="grid gap-3 p-4">{Array.from({ length: 8 }).map((_, i) => <Skeleton key={i} className="h-10" />)}</div>
          : list.length === 0 ? <EmptyState icon={ArrowLeftRight} title="No movements" description="Nothing matches these filters." />
          : (
            <>
              <div className="divide-y divide-line md:hidden">
                {list.slice(0, limit).map((m) => {
                  const d = movementDelta(m); const p = pmap.get(m.product_id); const I = TYPE_ICON[m.type] || ArrowLeftRight;
                  return (
                    <button key={m.id} onClick={() => p && open({ kind: 'product-detail', id: p.id })} className="flex w-full items-center gap-3 px-4 py-3 text-start">
                      <span className={`grid size-9 shrink-0 place-items-center rounded-xl ${d > 0 ? 'bg-ok-soft text-ok' : d < 0 ? 'bg-bad-soft text-bad' : 'bg-surface-2 text-muted'}`}><I className="size-4" /></span>
                      <span className="min-w-0 flex-1"><span className="block truncate text-[13px] font-semibold text-ink">{p?.name || 'Deleted product'}</span><span className="block truncate text-xs text-muted">{COMPANY_NAMES[m.company]} · {m.reference || m.notes || m.type} · {fmtDateTime(m.created_at)}</span></span>
                      <span className={`text-sm font-semibold tabular ${d > 0 ? 'text-ok' : d < 0 ? 'text-bad' : 'text-ink'}`}>{d > 0 ? '+' : d < 0 ? '−' : ''}{movementQty(m)}</span>
                    </button>
                  );
                })}
              </div>
              <Table className="hidden md:block" head={['Date', 'Product', 'Type', 'Company', 'Qty', 'Reference', 'User']}>
                {list.slice(0, limit).map((m) => {
                  const d = movementDelta(m); const p = pmap.get(m.product_id); const I = TYPE_ICON[m.type] || ArrowLeftRight;
                  return (
                    <tr key={m.id} className="cursor-pointer hover:bg-surface-2/60" onClick={() => p && open({ kind: 'product-detail', id: p.id })}>
                      <Td className="text-xs whitespace-nowrap text-muted">{fmtDateTime(m.created_at)}</Td>
                      <Td><p className="max-w-[340px] truncate font-semibold text-ink">{p?.name || 'Deleted product'}</p><p className="font-mono text-xs text-muted">{p?.code || ''}</p></Td>
                      <Td><span className="inline-flex items-center gap-1.5 text-[13px] capitalize"><I className="size-4 text-muted" />{m.type}</span></Td>
                      <Td><CompanyTag co={m.company} /></Td>
                      <Td className={`font-semibold tabular ${d > 0 ? 'text-ok' : d < 0 ? 'text-bad' : ''}`}>{d > 0 ? '+' : d < 0 ? '−' : ''}{movementQty(m)}</Td>
                      <Td className="max-w-[220px]"><p className="truncate text-[13px]">{m.reference || '—'}</p>{m.notes && <p className="truncate text-xs text-muted">{m.notes}</p>}</Td>
                      <Td className="text-xs text-muted">{m.profiles?.full_name || '—'}</Td>
                    </tr>
                  );
                })}
              </Table>
              {list.length > limit && <div className="border-t border-line p-3 text-center"><Button size="sm" onClick={() => setLimit((l) => l + 200)}>Show more</Button></div>}
            </>
          )}
      </Card>
    </div>
  );
}
