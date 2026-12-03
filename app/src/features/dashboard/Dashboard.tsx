import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ArrowDownLeft, ArrowUpRight, Boxes, ChevronRight, CircleDollarSign, FileText, Package, Plus, TriangleAlert } from 'lucide-react';
import { Badge, Button, Card, CardHeader, EmptyState, PageHeader, Skeleton, StatCard } from '@/components/ui';
import { CompanyTag, ProductThumb, QuotStatusBadge } from '@/components/shared';
import { useMovements, useProducts, useQuotations, useSettings } from '@/data/queries';
import { COMPANIES } from '@/domain/types';
import { COMPANY_COLORS, COMPANY_NAMES, companyInfo } from '@/domain/companies';
import { isLowStock, movementDelta, movementQty, qtyOf, stockValue, totalQty } from '@/domain/stock';
import { formatNum, formatSAR } from '@/domain/money';
import { useAuth, usePerms } from '@/lib/auth';
import { useUI } from '@/lib/ui-store';
import { relTime } from '@/lib/utils';
import { InstallBanner } from '@/lib/install';
import { useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';

function greeting() { const h = new Date().getHours(); return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'; }

export function Dashboard() {
  const { profile } = useAuth();
  const perms = usePerms();
  const { open } = useUI();
  const products = useProducts();
  const movements = useMovements();
  const quotations = useQuotations();
  const { data: settings } = useSettings();
  const [params, setParams] = useSearchParams();
  useEffect(() => { if (params.get('scan')) { open({ kind: 'scan' }); setParams({}, { replace: true }); } }, [params, open, setParams]);
  const threshold = settings?.lowStockThreshold ?? 10;
  const ps = useMemo(() => products.data || [], [products.data]);
  const loading = products.isLoading;

  const stats = useMemo(() => {
    const units = ps.reduce((a, p) => a + totalQty(p), 0);
    const value = ps.reduce((a, p) => a + stockValue(p), 0);
    const low = ps.filter((p) => isLowStock(p, threshold));
    const byCo = COMPANIES.map((co) => ({ co, units: ps.reduce((a, p) => a + qtyOf(p, co), 0), value: ps.reduce((a, p) => a + qtyOf(p, co) * (Number(p.price) || 0), 0), skus: ps.filter((p) => qtyOf(p, co) > 0).length }));
    return { units, value, low, byCo };
  }, [ps, threshold]);

  const chart = useMemo(() => {
    const days: { day: string; in: number; out: number }[] = [];
    const idx = new Map<string, number>();
    for (let i = 13; i >= 0; i--) {
      const d = new Date(Date.now() - i * 864e5); const k = d.toISOString().slice(0, 10);
      idx.set(k, days.length); days.push({ day: d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' }), in: 0, out: 0 });
    }
    for (const m of movements.data || []) {
      const i = idx.get(m.created_at.slice(0, 10)); if (i === undefined) continue;
      const d = movementDelta(m);
      if (m.type === 'transfer') continue; // internal moves don't change group stock
      if (d > 0) days[i].in += movementQty(m); else if (d < 0) days[i].out += movementQty(m);
    }
    return days;
  }, [movements.data]);

  const pmap = useMemo(() => new Map(ps.map((p) => [p.id, p])), [ps]);

  return (
    <div className="grid gap-5">
      <InstallBanner />
      <PageHeader title={`${greeting()}, ${(profile?.full_name || profile?.username || '').split(' ')[0]}`} subtitle="Here’s what’s happening across your companies today."
        actions={perms.canEdit && <div className="hidden gap-2 sm:flex">
          <Button onClick={() => open({ kind: 'movement' })}><ArrowDownLeft />Record movement</Button>
          <Button variant="primary" onClick={() => open({ kind: 'product-form' })}><Plus />Add product</Button>
        </div>} />

      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <StatCard label="Products" value={formatNum(ps.length)} sub="Across all categories" icon={Package} loading={loading} />
        <StatCard label="Units in stock" value={formatNum(stats.units)} sub="All three companies" icon={Boxes} tone="info" loading={loading} />
        <StatCard label="Stock value" value={formatSAR(stats.value, { compact: true })} sub="At unit price" icon={CircleDollarSign} tone="ok" loading={loading} />
        <Link to="/low-stock" className="contents"><StatCard label="Low stock" value={formatNum(stats.low.length)} sub={`Below ${threshold} in every company`} icon={TriangleAlert} tone="bad" loading={loading} onClick={() => {}} /></Link>
      </div>

      <div className="grid gap-4 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader title="Stock flow" subtitle="Units in vs out · last 14 days" action={<div className="flex gap-3 text-xs font-semibold"><span className="flex items-center gap-1.5 text-ok"><span className="size-2 rounded-full bg-ok" />In</span><span className="flex items-center gap-1.5 text-gold"><span className="size-2 rounded-full bg-gold" />Out</span></div>} />
          <div className="h-[260px] px-2 pt-4 pb-2">
            {movements.isLoading ? <Skeleton className="mx-4 h-[220px]" /> : (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={chart} margin={{ top: 4, right: 16, left: -12, bottom: 0 }}>
                  <defs>
                    <linearGradient id="gIn" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="var(--green)" stopOpacity={0.25} /><stop offset="100%" stopColor="var(--green)" stopOpacity={0} /></linearGradient>
                    <linearGradient id="gOut" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="var(--gold)" stopOpacity={0.25} /><stop offset="100%" stopColor="var(--gold)" stopOpacity={0} /></linearGradient>
                  </defs>
                  <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="day" tick={{ fontSize: 11, fill: 'var(--muted)' }} axisLine={false} tickLine={false} interval="preserveStartEnd" />
                  <YAxis tick={{ fontSize: 11, fill: 'var(--muted)' }} axisLine={false} tickLine={false} allowDecimals={false} />
                  <Tooltip contentStyle={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 12, fontSize: 12 }} />
                  <Area type="monotone" dataKey="in" name="In" stroke="var(--green)" strokeWidth={2} fill="url(#gIn)" />
                  <Area type="monotone" dataKey="out" name="Out" stroke="var(--gold)" strokeWidth={2} fill="url(#gOut)" />
                </AreaChart>
              </ResponsiveContainer>
            )}
          </div>
        </Card>

        <Card>
          <CardHeader title="By company" subtitle="Units and value on hand" />
          <div className="grid gap-3 p-4">
            {stats.byCo.map(({ co, units, value, skus }) => {
              const info = companyInfo(co, settings?.company[co]);
              const share = stats.units ? (units / stats.units) * 100 : 0;
              return (
                <div key={co} className="rounded-xl border border-line p-3">
                  <div className="flex items-center gap-3">
                    <span className="grid size-10 shrink-0 place-items-center overflow-hidden rounded-lg bg-surface-2">
                      {info.logoUrl ? <img src={info.logoUrl} alt="" className="size-full object-contain p-1" /> : <span className="text-xs font-extrabold" style={{ color: COMPANY_COLORS[co] }}>{co.toUpperCase()}</span>}
                    </span>
                    <div className="min-w-0 flex-1"><p className="truncate text-sm font-bold text-ink">{COMPANY_NAMES[co]}</p><p className="text-xs text-muted">{formatNum(skus)} products in stock</p></div>
                    <div className="text-end">{loading ? <Skeleton className="h-5 w-16" /> : <><p className="text-sm font-extrabold text-ink tabular">{formatNum(units)}</p><p className="text-[11px] text-muted">{formatSAR(value, { compact: true })}</p></>}</div>
                  </div>
                  <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-surface-2"><div className="h-full rounded-full transition-all" style={{ width: `${share}%`, background: COMPANY_COLORS[co] }} /></div>
                </div>
              );
            })}
          </div>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card>
          <CardHeader title="Recent movements" action={<Link to="/movements" className="text-xs font-semibold text-gold hover:underline">View all</Link>} />
          <div className="divide-y divide-line">
            {movements.isLoading ? Array.from({ length: 5 }).map((_, i) => <div key={i} className="p-4"><Skeleton /></div>) :
              (movements.data || []).slice(0, 6).map((m) => {
                const d = movementDelta(m); const p = pmap.get(m.product_id);
                return (
                  <button key={m.id} onClick={() => p && open({ kind: 'product-detail', id: p.id })} className="flex w-full items-center gap-3 px-4 py-3 text-start hover:bg-surface-2/60">
                    <span className={`grid size-8 shrink-0 place-items-center rounded-lg ${d >= 0 ? 'bg-ok-soft text-ok' : 'bg-bad-soft text-bad'}`}>{d >= 0 ? <ArrowDownLeft className="size-4" /> : <ArrowUpRight className="size-4" />}</span>
                    <span className="min-w-0 flex-1"><span className="block truncate text-[13px] font-semibold text-ink">{p?.name || 'Deleted product'}</span><span className="block truncate text-xs text-muted"><span className="capitalize">{m.type}</span> · {COMPANY_NAMES[m.company] || m.company} · {relTime(m.created_at)}</span></span>
                    <span className={`text-sm font-bold tabular ${d >= 0 ? 'text-ok' : 'text-bad'}`}>{d >= 0 ? '+' : '−'}{movementQty(m)}</span>
                  </button>
                );
              })}
            {!movements.isLoading && !(movements.data || []).length && <EmptyState title="No movements yet" description="Stock in, out and transfers will appear here." />}
          </div>
        </Card>

        <Card>
          <CardHeader title="Needs restocking" action={<Link to="/low-stock" className="text-xs font-semibold text-gold hover:underline">View all</Link>} />
          <div className="divide-y divide-line">
            {loading ? Array.from({ length: 5 }).map((_, i) => <div key={i} className="p-4"><Skeleton /></div>) :
              stats.low.slice(0, 6).map((p) => (
                <button key={p.id} onClick={() => open({ kind: 'product-detail', id: p.id })} className="flex w-full items-center gap-3 px-4 py-3 text-start hover:bg-surface-2/60">
                  <ProductThumb url={p.photo_url} className="size-8" />
                  <span className="min-w-0 flex-1"><span className="block truncate text-[13px] font-semibold text-ink">{p.name}</span><span className="block font-mono text-[11px] text-muted">{p.code || '—'}</span></span>
                  <div className="flex gap-1">{COMPANIES.map((co) => <Badge key={co} tone={qtyOf(p, co) === 0 ? 'bad' : 'warn'} className="px-1.5 tabular">{qtyOf(p, co)}</Badge>)}</div>
                </button>
              ))}
            {!loading && !stats.low.length && <EmptyState title="All stocked up" description="No product is below the threshold." />}
          </div>
        </Card>

        <Card>
          <CardHeader title="Latest quotations" action={<Link to="/quotations" className="text-xs font-semibold text-gold hover:underline">View all</Link>} />
          <div className="divide-y divide-line">
            {quotations.isLoading ? Array.from({ length: 5 }).map((_, i) => <div key={i} className="p-4"><Skeleton /></div>) :
              (quotations.data || []).slice(0, 6).map((q) => (
                <Link key={q.id} to={`/quotations?open=${q.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-surface-2/60">
                  <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-info-soft text-info"><FileText className="size-4" /></span>
                  <span className="min-w-0 flex-1"><span className="block truncate text-[13px] font-semibold text-ink">{q.client}</span><span className="flex items-center gap-2 text-xs text-muted"><span className="font-mono">{q.quot_no}</span><CompanyTag co={q.company} short /></span></span>
                  <span className="text-end"><span className="block text-[13px] font-bold text-ink tabular">{formatSAR(q.total, { compact: true })}</span><QuotStatusBadge status={q.status} /></span>
                  <ChevronRight className="size-4 text-muted rtl:rotate-180" />
                </Link>
              ))}
            {!quotations.isLoading && !(quotations.data || []).length && <EmptyState title="No quotations yet" />}
          </div>
        </Card>
      </div>
    </div>
  );
}
