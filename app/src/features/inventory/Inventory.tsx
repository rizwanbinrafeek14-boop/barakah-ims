import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useWindowVirtualizer } from '@tanstack/react-virtual';
import { toast } from 'sonner';
import { QrCode, BookOpen, CheckSquare, Copy, Download, LayoutGrid, List, Pencil, Plus, Trash2, Upload, X, PackageSearch, Boxes } from 'lucide-react';
import { Badge, Button, Card, Checkbox, ConfirmDialog, EmptyState, FilterPanel, HeaderActions, PageHeader, SearchInput, Segmented, Select, Skeleton } from '@/components/ui';
import { ProductThumb, QtyCell, StockBadge } from '@/components/shared';
import { useInvalidate, useProducts, useSettings, qk } from '@/data/queries';
import { deleteProduct } from '@/data/mutations';
import { CATEGORIES, MATERIALS, normalizeCat } from '@/domain/catalogue';
import { COMPANIES, type CompanyCode, type Product } from '@/domain/types';
import { COMPANY_NAMES } from '@/domain/companies';
import { isCritical, isLowStock, qtyOf, totalQty } from '@/domain/stock';
import { formatSAR, formatNum } from '@/domain/money';
import { usePerms } from '@/lib/auth';
import { useUI } from '@/lib/ui-store';
import { cn, errMsg, safeLocal } from '@/lib/utils';
import { BulkEditDialog } from './BulkEditDialog';
import { DuplicatesDialog } from './DuplicatesDialog';
import { ImportDialog } from './ImportDialog';
import { exportProductsExcel } from './exportExcel';

type Level = '' | 'low' | 'critical' | 'out' | 'ok';

export function Inventory() {
  const { data: products = [], isLoading } = useProducts();
  const { data: settings } = useSettings();
  const perms = usePerms();
  const { open } = useUI();
  const invalidate = useInvalidate();
  const [params, setParams] = useSearchParams();
  const nav = useNavigate();
  const threshold = settings?.lowStockThreshold ?? 10;

  const [q, setQ] = useState(params.get('q') || '');
  const [co, setCo] = useState<'' | CompanyCode>('');
  const [mat, setMat] = useState(params.get('material') || '');
  const [cat, setCat] = useState(params.get('category') || '');
  const [level, setLevel] = useState<Level>((params.get('level') as Level) || '');
  const [view, setView] = useState<'list' | 'grid'>(() => (safeLocal('bims_inv_view') as 'list' | 'grid') || 'list');
  const [selecting, setSelecting] = useState(false);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [bulkEdit, setBulkEdit] = useState(false);
  const [bulkDel, setBulkDel] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [dups, setDups] = useState(false);
  const [imp, setImp] = useState(false);

  useEffect(() => { safeLocal('bims_inv_view', view); }, [view]);
  useEffect(() => {
    const next = new URLSearchParams();
    if (q) next.set('q', q); if (mat) next.set('material', mat); if (cat) next.set('category', cat); if (level) next.set('level', level);
    setParams(next, { replace: true });
  }, [q, mat, cat, level, setParams]);

  const materials = useMemo(() => [...new Set([...MATERIALS, ...products.map((p) => p.material).filter(Boolean) as string[]])].sort(), [products]);
  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    const words = s.split(/\s+/).filter(Boolean);
    return products.filter((p) => {
      if (words.length) {
        const hay = `${p.name} ${p.code || ''} ${p.material || ''} ${p.size || ''} ${p.brand || ''} ${p.sub_type || ''}`.toLowerCase();
        if (!words.every((w) => hay.includes(w))) return false;
      }
      if (co && qtyOf(p, co) <= 0) return false;
      if (mat && p.material !== mat) return false;
      if (cat && normalizeCat(p.category) !== cat) return false;
      if (level === 'low' && !isLowStock(p, threshold)) return false;
      if (level === 'critical' && !isCritical(p)) return false;
      if (level === 'out' && totalQty(p) !== 0) return false;
      if (level === 'ok' && isLowStock(p, threshold)) return false;
      return true;
    });
  }, [products, q, co, mat, cat, level, threshold]);

  const activeFilters = [q, co, mat, cat, level].filter(Boolean).length;
  const toggle = (id: string) => setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const selectedProducts = products.filter((p) => sel.has(p.id));

  const runBulkDelete = async () => {
    setDeleting(true);
    let ok = 0;
    try {
      for (const p of selectedProducts) { await deleteProduct(p); ok++; }
      toast.success(`Deleted ${ok} product${ok === 1 ? '' : 's'}`);
    } catch (e) { toast.error(`Stopped after ${ok} deletions`, { description: errMsg(e) }); }
    await invalidate(qk.products, qk.movements, qk.documents, qk.quotations);
    setDeleting(false); setBulkDel(false); setSel(new Set()); setSelecting(false);
  };

  return (
    <div>
      <PageHeader title="Products" subtitle={isLoading ? 'Loading products…' : `${formatNum(filtered.length)} of ${formatNum(products.length)} products`}
        actions={<HeaderActions
          items={[
            { label: 'Duplicates', icon: Copy, onClick: () => setDups(true), show: perms.isAdmin },
            { label: 'Export', icon: Download, onClick: () => void exportProductsExcel(filtered, threshold), show: perms.isAdmin },
            { label: 'Import', icon: Upload, onClick: () => setImp(true), show: perms.canEdit },
            { label: 'Catalogue PDF', icon: BookOpen, onClick: () => nav(`/catalogue-print?${new URLSearchParams({ ...(mat && { material: mat }), ...(cat && { category: cat }), ...(q && { q }) })}`) },
            { label: selecting ? 'Done selecting' : 'Select', icon: CheckSquare, onClick: () => { setSelecting((x) => !x); setSel(new Set()); }, show: perms.canEdit },
          ]}
          primary={perms.canEdit && <Button variant="primary" className="hidden sm:inline-flex" onClick={() => open({ kind: 'product-form' })}><Plus />Add product</Button>} />} />

      <FilterPanel active={[co, mat, cat, level].filter(Boolean).length}
        search={<SearchInput value={q} onChange={setQ} placeholder="Search name, code, size, brand…" />}
        trailing={<>
          {activeFilters > 0 && <Button size="sm" variant="ghost" onClick={() => { setQ(''); setCo(''); setMat(''); setCat(''); setLevel(''); }}><X />Clear</Button>}
          <Segmented value={view} onChange={setView} options={[{ value: 'list', label: <List className="size-4" /> }, { value: 'grid', label: <LayoutGrid className="size-4" /> }]} />
        </>}>
        <Select value={co} onChange={(e) => setCo(e.target.value as CompanyCode | '')} className="lg:w-44"><option value="">All companies</option>{COMPANIES.map((c) => <option key={c} value={c}>In stock · {COMPANY_NAMES[c]}</option>)}</Select>
        <Select value={mat} onChange={(e) => setMat(e.target.value)} className="lg:w-36"><option value="">All materials</option>{materials.map((m) => <option key={m}>{m}</option>)}</Select>
        <Select value={cat} onChange={(e) => setCat(e.target.value)} className="lg:w-44"><option value="">All categories</option>{CATEGORIES.map((c) => <option key={c}>{c}</option>)}</Select>
        <Select value={level} onChange={(e) => setLevel(e.target.value as Level)} className="lg:w-40"><option value="">Any stock level</option><option value="low">Low stock</option><option value="critical">Critical (&lt;5)</option><option value="out">Out of stock</option><option value="ok">Healthy</option></Select>
      </FilterPanel>

      {selecting && (
        <div className="sticky top-[72px] z-10 mb-3 flex flex-wrap items-center gap-2 rounded-2xl border border-gold/30 bg-gold-soft px-4 py-2.5 shadow-card">
          <span className="text-sm font-bold text-gold-ink">{sel.size} selected</span>
          <Button size="sm" variant="ghost" onClick={() => setSel(new Set(filtered.map((p) => p.id)))}>Select all {formatNum(filtered.length)}</Button>
          {sel.size > 0 && <Button size="sm" variant="ghost" onClick={() => setSel(new Set())}>Clear</Button>}
          <div className="ms-auto flex gap-2">
            <Button size="sm" disabled={!sel.size} onClick={() => nav(`/labels?ids=${[...sel].join(',')}`)}><QrCode />Labels</Button>
            {perms.isAdmin && <Button size="sm" disabled={!sel.size} onClick={() => setBulkEdit(true)}><Pencil />Edit category</Button>}
            {perms.isAdmin && <Button size="sm" variant="danger" disabled={!sel.size} onClick={() => setBulkDel(true)}><Trash2 />Delete</Button>}
          </div>
        </div>
      )}

      {isLoading ? (
        <Card className="divide-y divide-line">{Array.from({ length: 8 }).map((_, i) => <div key={i} className="flex items-center gap-3 p-4"><Skeleton className="size-10" /><Skeleton className="h-4 flex-1" /><Skeleton className="h-4 w-24" /></div>)}</Card>
      ) : filtered.length === 0 ? (
        <Card><EmptyState icon={PackageSearch} title={products.length ? 'No products match' : 'No products yet'} description={products.length ? 'Try a different search or clear the filters.' : 'Add your first product or import an Excel sheet.'}
          action={perms.canEdit && !products.length ? <Button variant="primary" onClick={() => open({ kind: 'product-form' })}><Plus />Add product</Button> : undefined} /></Card>
      ) : view === 'list' ? (
        <ProductList items={filtered} threshold={threshold} selecting={selecting} sel={sel} toggle={toggle} />
      ) : (
        <ProductGrid items={filtered} threshold={threshold} selecting={selecting} sel={sel} toggle={toggle} />
      )}

      <BulkEditDialog open={bulkEdit} onClose={() => setBulkEdit(false)} ids={[...sel]} onDone={() => { setSel(new Set()); setSelecting(false); }} />
      <ConfirmDialog open={bulkDel} onOpenChange={setBulkDel} loading={deleting} onConfirm={runBulkDelete} title={`Delete ${sel.size} products?`}
        message="Their stock history and documents are removed. Quotation lines keep the product name as text. This can't be undone." confirmLabel={`Delete ${sel.size}`} />
      <DuplicatesDialog open={dups} onClose={() => setDups(false)} />
      <ImportDialog open={imp} onClose={() => setImp(false)} />
    </div>
  );
}

function ProductList({ items, threshold, selecting, sel, toggle }: { items: Product[]; threshold: number; selecting: boolean; sel: Set<string>; toggle(id: string): void }) {
  const { open } = useUI();
  const perms = usePerms();
  const listRef = useRef<HTMLDivElement>(null);
  const v = useWindowVirtualizer({ count: items.length, estimateSize: () => 64, overscan: 12, scrollMargin: listRef.current?.offsetTop ?? 0 });
  const cols = 'grid-cols-[auto_minmax(0,1fr)_auto] md:grid-cols-[auto_minmax(0,2.4fr)_110px_repeat(3,72px)_110px_84px_auto]';
  return (
    <Card className="overflow-hidden">
      <div className={cn('hidden items-center gap-3 border-b border-line bg-surface-2/60 px-4 py-2.5 text-[11px] font-bold tracking-wider text-muted uppercase md:grid', cols)}>
        <span className="w-10" /><span>Product</span><span>Material</span>{COMPANIES.map((c) => <span key={c} className="text-end">{c.toUpperCase()}</span>)}<span className="text-end">Price</span><span>Status</span><span className="w-8" />
      </div>
      <div ref={listRef} style={{ height: v.getTotalSize(), position: 'relative' }}>
        {v.getVirtualItems().map((row) => {
          const p = items[row.index];
          const low = isLowStock(p, threshold);
          const checked = sel.has(p.id);
          return (
            <div key={p.id} data-index={row.index} ref={v.measureElement}
              style={{ position: 'absolute', top: 0, left: 0, width: '100%', transform: `translateY(${row.start - v.options.scrollMargin}px)` }}
              onClick={() => (selecting ? toggle(p.id) : open({ kind: 'product-detail', id: p.id }))}
              className={cn('grid cursor-pointer items-center gap-3 border-b border-line px-4 py-2.5 transition hover:bg-surface-2/60', cols, checked && 'bg-gold-soft/60')}>
              <div className="flex items-center gap-3">
                {selecting && <input type="checkbox" checked={checked} readOnly className="size-4 accent-[var(--gold)]" />}
                <ProductThumb url={p.photo_url} />
              </div>
              <div className="min-w-0">
                <p className="truncate text-[13.5px] font-semibold text-ink">{p.name}</p>
                <p className="truncate text-xs text-muted"><span className="font-mono">{p.code || 'No code'}</span>{p.size && <> · {p.size}</>}<span className="md:hidden"> · {p.material}</span></p>
              </div>
              <span className="hidden truncate md:block"><Badge tone="gold">{p.material || '—'}</Badge></span>
              {COMPANIES.map((c) => <span key={c} className="hidden text-end md:block"><QtyCell n={qtyOf(p, c)} low={low} /></span>)}
              <span className="hidden text-end text-[13px] text-ink-2 tabular md:block">{p.price != null ? formatSAR(p.price) : '—'}</span>
              <span className="hidden md:block"><StockBadge p={p} threshold={threshold} /></span>
              <div className="flex items-center justify-end gap-1">
                <span className="text-end md:hidden"><span className="block text-sm font-bold text-ink tabular">{totalQty(p)}</span><span className="text-[10px] text-muted">{p.unit || 'PCS'}</span></span>
                {perms.canEdit && !selecting && (
                  <Button size="icon-sm" variant="ghost" title="Update stock" className="hidden md:inline-flex" onClick={(e) => { e.stopPropagation(); open({ kind: 'stock-update', id: p.id }); }}><Boxes /></Button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </Card>
  );
}

function ProductGrid({ items, threshold, selecting, sel, toggle }: { items: Product[]; threshold: number; selecting: boolean; sel: Set<string>; toggle(id: string): void }) {
  const { open } = useUI();
  const [limit, setLimit] = useState(120);
  return (
    <>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-6">
        {items.slice(0, limit).map((p) => (
          <Card key={p.id} onClick={() => (selecting ? toggle(p.id) : open({ kind: 'product-detail', id: p.id }))}
            className={cn('cursor-pointer overflow-hidden transition hover:-translate-y-0.5', sel.has(p.id) && 'ring-2 ring-gold')}>
            <div className="relative aspect-[4/3] bg-surface-2">
              {p.photo_url ? <img src={p.photo_url} alt="" loading="lazy" className="size-full object-cover" /> : <div className="grid size-full place-items-center text-muted"><PackageSearch className="size-8" /></div>}
              <div className="absolute start-2 top-2"><StockBadge p={p} threshold={threshold} /></div>
              {selecting && <div className="absolute end-2 top-2"><Checkbox checked={sel.has(p.id)} onChange={() => toggle(p.id)} /></div>}
            </div>
            <div className="p-3">
              <p className="line-clamp-2 min-h-[2.5em] text-[13px] leading-tight font-semibold text-ink">{p.name}</p>
              <p className="mt-1 truncate font-mono text-[11px] text-muted">{p.code || '—'}</p>
              <div className="mt-2 flex items-center justify-between text-xs"><span className="text-muted">{p.material}</span><span className="font-bold text-ink tabular">{totalQty(p)} {p.unit || 'PCS'}</span></div>
            </div>
          </Card>
        ))}
      </div>
      {items.length > limit && <div className="mt-4 text-center"><Button onClick={() => setLimit((l) => l + 120)}>Show more ({formatNum(items.length - limit)} left)</Button></div>}
    </>
  );
}
