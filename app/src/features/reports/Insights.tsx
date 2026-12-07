import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { AlertOctagon, ArrowRight, Flame, HeartPulse, PiggyBank, Repeat, Snowflake, Target } from 'lucide-react';
import { Badge, Button, Card, CardHeader, PageHeader, Skeleton } from '@/components/ui';
import { useMovements, useProducts, useQuotations, useSettings } from '@/data/queries';
import { COMPANIES, type CompanyCode } from '@/domain/types';
import { COMPANY_NAMES } from '@/domain/companies';
import { analyseMovements, isLowStock, qtyOf, totalQty } from '@/domain/stock';
import { formatSAR } from '@/domain/money';
import { normalizeQuotStatus } from '@/domain/status';
import { usePerms } from '@/lib/auth';
import { useUI } from '@/lib/ui-store';

/** Rule-based insights — no external AI service, nothing to configure. */
export default function Insights() {
  const { data: products = [], isLoading } = useProducts();
  const { data: movements = [] } = useMovements();
  const { data: quotations = [] } = useQuotations();
  const { data: settings } = useSettings();
  const perms = usePerms();
  const { open } = useUI();
  const threshold = settings?.lowStockThreshold ?? 10;

  const r = useMemo(() => {
    const an = analyseMovements(products, movements, 30);
    const out = products.filter((p) => totalQty(p) === 0);
    const low = products.filter((p) => isLowStock(p, threshold));
    const fastAtRisk = an.fast.filter((s) => s.daysLeft != null && s.daysLeft < 14).slice(0, 6);
    const deadValue = an.slow.filter((s) => !s.lastDate || Date.now() - new Date(s.lastDate).getTime() > 90 * 864e5).sort((a, b) => b.value - a.value);
    // Imbalance: one company has none (or very little) while another holds plenty → suggest a transfer
    const transfers: { p: (typeof products)[number]; from: CompanyCode; to: CompanyCode; qty: number }[] = [];
    for (const p of products) {
      const qs = COMPANIES.map((c) => ({ c, q: qtyOf(p, c) })).sort((a, b) => b.q - a.q);
      const hi = qs[0]; const lo = qs[2];
      if (hi.q >= threshold * 2 && lo.q < 5 && hi.q > 3 * Math.max(1, lo.q)) transfers.push({ p, from: hi.c, to: lo.c, qty: Math.floor((hi.q - lo.q) / 2) });
    }
    transfers.sort((a, b) => b.qty - a.qty);
    const decided = quotations.filter((q) => ['accepted', 'rejected'].includes(normalizeQuotStatus(q.status)));
    const conv = decided.length ? Math.round((decided.filter((q) => normalizeQuotStatus(q.status) === 'accepted').length / decided.length) * 100) : null;
    const staleSent = quotations.filter((q) => normalizeQuotStatus(q.status) === 'sent' && Date.now() - new Date(q.quot_date || q.created_at).getTime() > 14 * 864e5);
    const health = products.length ? Math.max(0, Math.round(100 - (low.length / products.length) * 60 - (out.length / products.length) * 40)) : 100;
    return { an, out, low, fastAtRisk, deadValue, transfers, conv, staleSent, health };
  }, [products, movements, quotations, threshold]);

  if (isLoading) return <div className="grid gap-4"><Skeleton className="h-10 w-60" /><Skeleton className="h-40 rounded-2xl" /><Skeleton className="h-64 rounded-2xl" /></div>;
  const tone = r.health >= 80 ? 'text-ok' : r.health >= 60 ? 'text-warn' : 'text-bad';

  return (
    <div>
      <PageHeader title="Insights" subtitle="Recommendations worked out from your stock, movements and quotations" />
      <div className="mb-4 grid gap-4 lg:grid-cols-[300px_1fr]">
        <Card className="flex flex-col items-center justify-center p-6 text-center">
          <HeartPulse className={`mb-2 size-7 ${tone}`} />
          <p className={`text-5xl font-semibold tabular ${tone}`}>{r.health}</p>
          <p className="mt-1 text-sm font-semibold text-ink">Inventory health score</p>
          <p className="mt-1 text-xs text-muted">{r.low.length} low · {r.out.length} out of stock · {products.length} products</p>
        </Card>
        <div className="grid gap-3 sm:grid-cols-3">
          {[
            { icon: AlertOctagon, tone: 'bad', title: `${r.out.length} out of stock`, body: 'Zero units in every company.', to: '/products?level=out' },
            { icon: Target, tone: 'info', title: r.conv != null ? `${r.conv}% quotes won` : 'No decided quotes', body: r.staleSent.length ? `${r.staleSent.length} sent quotes have had no answer for 14+ days — follow up.` : 'No quotes waiting for an answer too long.', to: '/quotations' },
            { icon: PiggyBank, tone: 'warn', title: formatSAR(r.deadValue.reduce((a, s) => a + s.value, 0), { compact: true }), body: `tied up in ${r.deadValue.length} products with no movement for 90+ days.`, to: '/analysis' },
          ].map((c) => (
            <Link key={c.title} to={c.to}>
              <Card className="h-full p-4 transition hover:-translate-y-0.5">
                <c.icon className={`size-5 ${c.tone === 'bad' ? 'text-bad' : c.tone === 'info' ? 'text-info' : 'text-warn'}`} />
                <p className="mt-2 text-lg font-semibold text-ink">{c.title}</p>
                <p className="text-[13px] text-muted">{c.body}</p>
              </Card>
            </Link>
          ))}
        </div>
      </div>
      <div className="grid gap-4 xl:grid-cols-2">
        <Card>
          <CardHeader icon={Flame} title="Fast movers about to run out" subtitle="Less than 14 days of stock at the current rate" />
          <div className="divide-y divide-line">
            {r.fastAtRisk.map((s) => (
              <button key={s.product.id} onClick={() => open({ kind: 'product-detail', id: s.product.id })} className="flex w-full items-center gap-3 px-5 py-3 text-start hover:bg-surface-2/60">
                <span className="min-w-0 flex-1"><span className="block truncate text-[13.5px] font-semibold text-ink">{s.product.name}</span><span className="text-xs text-muted">{s.dailyAvg.toFixed(1)}/day · {totalQty(s.product)} left</span></span>
                <Badge tone="bad">{s.daysLeft} days</Badge><span className="w-20 text-end text-xs text-muted">order {s.suggestedReorder}</span>
              </button>
            ))}
            {!r.fastAtRisk.length && <p className="px-5 py-8 text-center text-sm text-muted">No fast mover is at risk. 👍</p>}
          </div>
        </Card>
        <Card>
          <CardHeader icon={Repeat} title="Rebalance between companies" subtitle="One company is out while another holds plenty" />
          <div className="divide-y divide-line">
            {r.transfers.slice(0, 8).map((t) => (
              <div key={t.p.id} className="flex items-center gap-3 px-5 py-3">
                <span className="min-w-0 flex-1"><span className="block truncate text-[13.5px] font-semibold text-ink">{t.p.name}</span><span className="flex items-center gap-1 text-xs text-muted">{COMPANY_NAMES[t.from]} {qtyOf(t.p, t.from)} <ArrowRight className="size-3 rtl:rotate-180" /> {COMPANY_NAMES[t.to]} {qtyOf(t.p, t.to)}</span></span>
                {perms.canEdit && <Button size="sm" onClick={() => open({ kind: 'transfer', productId: t.p.id })}>Move {t.qty}</Button>}
              </div>
            ))}
            {!r.transfers.length && <p className="px-5 py-8 text-center text-sm text-muted">Stock is evenly spread.</p>}
          </div>
        </Card>
        <Card className="xl:col-span-2">
          <CardHeader icon={Snowflake} title="Dead stock" subtitle="No movement for 90+ days, highest value first — consider a promotion or a transfer" />
          <div className="grid divide-y divide-line sm:grid-cols-2 sm:divide-y-0">
            {r.deadValue.slice(0, 10).map((s) => (
              <button key={s.product.id} onClick={() => open({ kind: 'product-detail', id: s.product.id })} className="flex items-center gap-3 border-line px-5 py-3 text-start hover:bg-surface-2/60 sm:border-b">
                <span className="min-w-0 flex-1 truncate text-[13.5px] font-medium text-ink">{s.product.name}</span><span className="text-sm font-semibold tabular">{formatSAR(s.value, { compact: true })}</span>
              </button>
            ))}
            {!r.deadValue.length && <p className="px-5 py-8 text-center text-sm text-muted">Everything has moved in the last 90 days.</p>}
          </div>
        </Card>
      </div>
    </div>
  );
}
