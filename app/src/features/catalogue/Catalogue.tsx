import { useMemo, useState } from 'react';
import { sizeBuckets } from '@/domain/shop';
import { FindBar } from '@/components/FindBar';
import { EMPTY_FIND, findToParams } from '@/domain/find';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ChevronRight, Layers, PackageSearch } from 'lucide-react';
import { Badge, Card, EmptyState, PageHeader, SearchInput, Skeleton } from '@/components/ui';
import { ProductThumb, StockBadge } from '@/components/shared';
import { useProducts, useSettings } from '@/data/queries';
import { CATALOGUE_MATERIALS, CATEGORIES, MATERIALS, catalogueMaterials, CATALOGUE_SUBTYPES, isCatEnabled, normalizeCat, productsForCatalogue } from '@/domain/catalogue';
import { isLowStock, totalQty } from '@/domain/stock';
import { useUI } from '@/lib/ui-store';
import { cn } from '@/lib/utils';

export default function Catalogue() {
  const { mat, cat } = useParams();
  if (mat && cat) return <CategoryView mat={decodeURIComponent(mat)} cat={decodeURIComponent(cat)} />;
  if (mat) return <MaterialView mat={decodeURIComponent(mat)} />;
  return <Home />;
}

function Crumbs({ mat, cat }: { mat?: string; cat?: string }) {
  return (
    <nav className="mb-2 flex items-center gap-1 text-[13px] text-muted">
      <Link to="/catalogue" className="hover:text-ink">Catalogue</Link>
      {mat && <><ChevronRight className="size-3.5 rtl:rotate-180" /><Link to={`/catalogue/${encodeURIComponent(mat)}`} className="hover:text-ink">{CATALOGUE_MATERIALS[mat]?.label || mat}</Link></>}
      {cat && <><ChevronRight className="size-3.5 rtl:rotate-180" /><span className="text-ink-2">{cat}</span></>}
    </nav>
  );
}

function Home() {
  const { data: products = [], isLoading } = useProducts();
  const nav = useNavigate();
  const { data: settings } = useSettings();
  const threshold = settings?.lowStockThreshold ?? 10;
  const tiles = useMemo(() => catalogueMaterials(settings?.materials ?? MATERIALS).map(([key, m]) => {
    const ps = productsForCatalogue(products, key);
    return { key, ...m, count: ps.length, low: ps.filter((p) => isLowStock(p, threshold)).length };
  }), [products, threshold, settings?.materials]);
  const materials = tiles.filter((t) => !t.categoryPage);
  const pages = tiles.filter((t) => t.categoryPage);
  const Tile = ({ t }: { t: (typeof tiles)[number] }) => (
    <Link to={`/catalogue/${encodeURIComponent(t.key)}`}>
      <Card className="group relative h-full overflow-hidden p-4 transition hover:-translate-y-0.5 hover:border-line-strong">
        <span className="absolute inset-x-0 top-0 h-1" style={{ background: t.color }} />
        <div className="flex items-start justify-between">
          <span className="grid size-11 place-items-center rounded-xl text-[13px] font-semibold text-white" style={{ background: t.color }}>{t.key.length <= 4 ? t.key : t.key.slice(0, 2).toUpperCase()}</span>
          <ChevronRight className="size-4 text-muted transition group-hover:translate-x-0.5 rtl:rotate-180" />
        </div>
        <p className="mt-3 truncate text-[14.5px] font-semibold text-ink">{t.label}</p>
        <div className="mt-1 flex items-center gap-2 text-xs text-muted">
          {isLoading ? <Skeleton className="h-3 w-16" /> : <><span>{t.count.toLocaleString()} products</span>{t.low > 0 && <Badge tone="bad">{t.low} low</Badge>}</>}
        </div>
      </Card>
    </Link>
  );
  return (
    <div>
      <PageHeader title="Catalogue" subtitle="Browse by material, then category and sub-type" />
      <FindBar products={products} value={EMPTY_FIND} live={false} onSearch={(q) => nav(`/products?${new URLSearchParams(findToParams(q))}`)} />
      <h2 className="mb-3 text-xs font-medium text-muted">Materials</h2>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6">{materials.map((t) => <Tile key={t.key} t={t} />)}</div>
      <h2 className="mt-7 mb-3 text-xs font-medium text-muted">Product groups</h2>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6">{pages.map((t) => <Tile key={t.key} t={t} />)}</div>
    </div>
  );
}

function MaterialView({ mat }: { mat: string }) {
  const { data: products = [], isLoading } = useProducts();
  const { data: settings } = useSettings();
  const threshold = settings?.lowStockThreshold ?? 10;
  const m = CATALOGUE_MATERIALS[mat] || { label: mat, color: '#64748b' };
  const [q, setQ] = useState('');
  const matProducts = useMemo(() => productsForCatalogue(products, mat), [products, mat]);
  const rows = useMemo(() => CATEGORIES.filter((c) => isCatEnabled(settings?.catMatrix || {}, mat, c)).map((c) => {
    const ps = matProducts.filter((p) => normalizeCat(p.category) === c);
    return { cat: c, count: ps.length, low: ps.filter((p) => isLowStock(p, threshold)).length, units: ps.reduce((a, p) => a + totalQty(p), 0) };
  }).filter((r) => r.count > 0 || !m.categoryPage), [matProducts, settings?.catMatrix, mat, threshold, m.categoryPage]);
  const searchHits = q.trim() ? matProducts.filter((p) => `${p.name} ${p.code || ''} ${p.size || ''}`.toLowerCase().includes(q.toLowerCase())).slice(0, 100) : [];
  return (
    <div>
      <Crumbs mat={mat} />
      <PageHeader title={m.label} subtitle={`${matProducts.length.toLocaleString()} products`} />
      <SearchInput value={q} onChange={setQ} placeholder={`Search ${m.label}…`} className="mb-4 max-w-lg" />
      {q.trim() ? <ProductRows items={searchHits} threshold={threshold} /> : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {isLoading ? Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-20 rounded-2xl" />) : rows.map((r) => (
            <Link key={r.cat} to={`/catalogue/${encodeURIComponent(mat)}/${encodeURIComponent(r.cat)}`}>
              <Card className={cn('flex items-center gap-4 p-4 transition hover:-translate-y-0.5', r.count === 0 && 'opacity-60')}>
                <span className="grid size-11 place-items-center rounded-xl bg-surface-2" style={{ color: m.color }}><Layers className="size-5" /></span>
                <div className="min-w-0 flex-1"><p className="truncate font-semibold text-ink">{r.cat}</p><p className="text-xs text-muted">{r.count} products · {r.units.toLocaleString()} units</p></div>
                {r.low > 0 && <Badge tone="bad">{r.low} low</Badge>}
                <ChevronRight className="size-4 text-muted rtl:rotate-180" />
              </Card>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

function CategoryView({ mat, cat }: { mat: string; cat: string }) {
  const { data: products = [], isLoading } = useProducts();
  const { data: settings } = useSettings();
  const threshold = settings?.lowStockThreshold ?? 10;
  const [q, setQ] = useState('');
  const [active, setActive] = useState<Set<string>>(new Set());
  const catProducts = useMemo(() => productsForCatalogue(products, mat).filter((p) => normalizeCat(p.category) === cat), [products, mat, cat]);
  const subtypes = useMemo(() => {
    const known = CATALOGUE_SUBTYPES[cat] || [];
    const counts = new Map<string, number>();
    catProducts.forEach((p) => counts.set(p.sub_type || 'Unspecified', (counts.get(p.sub_type || 'Unspecified') || 0) + 1));
    return [...new Set([...known.filter((s) => counts.has(s)), ...counts.keys()])].map((s) => ({ s, n: counts.get(s) || 0 }));
  }, [catProducts, cat]);
  const filtered = catProducts.filter((p) => (!active.size || active.has(p.sub_type || 'Unspecified')) && (!q || `${p.name} ${p.code || ''} ${p.size || ''}`.toLowerCase().includes(q.toLowerCase())));
  const groups = subtypes.map(({ s }) => ({ s, items: filtered.filter((p) => (p.sub_type || 'Unspecified') === s) })).filter((g) => g.items.length);
  const toggle = (s: string) => setActive((a) => { const n = new Set(a); if (n.has(s)) n.delete(s); else n.add(s); return n; });
  return (
    <div>
      <Crumbs mat={mat} cat={cat} />
      <PageHeader title={cat} subtitle={`${CATALOGUE_MATERIALS[mat]?.label || mat} · ${catProducts.length} products`} />
      <div className="mb-4 flex flex-col gap-3">
        <SearchInput value={q} onChange={setQ} placeholder="Search in this category…" className="max-w-lg" />
        <div className="flex flex-wrap gap-1.5">
          {subtypes.map(({ s, n }) => (
            <button key={s} onClick={() => toggle(s)} className={cn('rounded-full border px-3 py-1.5 text-[12.5px] font-semibold transition', active.has(s) ? 'border-gold bg-gold text-white dark:text-navy' : 'border-line bg-surface text-ink-2 hover:border-line-strong')}>
              {s} <span className="opacity-70">{n}</span>
            </button>
          ))}
          {active.size > 0 && <button onClick={() => setActive(new Set())} className="px-2 text-[12.5px] font-semibold text-gold">Clear</button>}
        </div>
      </div>
      {isLoading ? <Skeleton className="h-64 rounded-2xl" /> : groups.length === 0 ? <Card><EmptyState icon={PackageSearch} title="No products here yet" /></Card> : (
        <div className="grid gap-4">
          {groups.map((g) => (
            <section key={g.s}>
              <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold text-ink">{g.s}<Badge>{g.items.length}</Badge></h3>
              <ProductRows items={g.items} threshold={threshold} />
            </section>
          ))}
        </div>
      )}
    </div>
  );
}

function ProductRows({ items, threshold }: { items: ReturnType<typeof useProducts>['data'] & object; threshold: number }) {
  const { open } = useUI();
  if (!items.length) return <Card><EmptyState title="No matches" /></Card>;
  return (
    <Card className="divide-y divide-line overflow-hidden">
      {sizeBuckets(items).map((b) => [
        b.items.length > 1 && <p key={b.key} className="flex items-center gap-2 bg-surface-2/40 px-4 py-1.5 text-xs font-semibold text-ink-2"><span className="min-w-0 flex-1 truncate">{b.title}</span><span className="font-normal text-muted">{b.items.length} items</span></p>,
        ...b.items.map((p) => (
        <button key={p.id} onClick={() => open({ kind: 'product-detail', id: p.id })} className={cn('flex w-full items-center gap-3 px-4 py-2.5 text-start hover:bg-surface-2/60', b.items.length > 1 && 'ps-8')}>
          <ProductThumb url={p.photo_url} p={p} className="size-9" />
          <span className="min-w-0 flex-1"><span className="block truncate text-[13.5px] font-semibold text-ink">{p.name}</span><span className="block truncate text-xs text-muted"><span className="font-mono">{p.code || '—'}</span>{p.size && ` · ${p.size}`}{p.brand && ` · ${p.brand}`}</span></span>
          <span className="hidden sm:block"><StockBadge p={p} threshold={threshold} /></span>
          <span className="w-14 text-end text-sm font-semibold text-ink tabular">{totalQty(p)}</span>
        </button>
      ))])}
    </Card>
  );
}
