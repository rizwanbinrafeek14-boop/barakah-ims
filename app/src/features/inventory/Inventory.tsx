import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useWindowVirtualizer } from '@tanstack/react-virtual';
import { toast } from 'sonner';
import { QrCode, BookOpen, Tags, CheckSquare, ChevronRight, Copy, Download, ImagePlus, LayoutGrid, List, Pencil, Plus, Trash2, Upload, X, PackageSearch, Boxes } from 'lucide-react';
import { Button, Card, Checkbox, ConfirmDialog, Dialog, EmptyState, FilterPanel, HeaderActions, PageHeader, Segmented, Select, Skeleton } from '@/components/ui';
import { useTranslation } from 'react-i18next';
import { ProductThumb, QtyCell, StockBadge } from '@/components/shared';
import { FindBar } from '@/components/FindBar';
import { EMPTY_FIND, findFromParams, findToParams, isFinding, matchesFind } from '@/domain/find';
import { useInvalidate, useProducts, useReserved, useSettings, qk } from '@/data/queries';
import { assignPhoto, deleteBlocker, deleteProduct, setArchived } from '@/data/mutations';
import { COMPANIES, type CompanyCode, type Product } from '@/domain/types';
import { COMPANY_COLORS, COMPANY_NAMES } from '@/domain/companies';
import { isCritical, isLowStock, qtyOf, reservedOf, totalQty } from '@/domain/stock';
import { formatSAR, formatNum } from '@/domain/money';
import { groupFamilies, materialOf, sizeBuckets, type Family } from '@/domain/shop';
import { useAuth, usePerms } from '@/lib/auth';
import { useUI } from '@/lib/ui-store';
import { cn, errMsg, safeLocal } from '@/lib/utils';
import { DuplicatesDialog } from './DuplicatesDialog';
import { SubtypeCheckDialog } from './SubtypeCheckDialog';
import { ImportDialog } from './ImportDialog';
import { exportProductsExcel } from './exportExcel';
import { PhotoPicker, ShopBrowser } from '@/features/shop/Shop';
import { normalizeCat } from '@/domain/catalogue';
import { familyStart } from '@/domain/quickAdd';
import type { EditorState } from '@/features/products/ProductEditorPage';

type Level = '' | 'low' | 'critical' | 'out' | 'ok' | 'archived';

export function Inventory() {
  const { data: all = [], isLoading } = useProducts({ withArchived: true });
  const { data: settings } = useSettings();
  const perms = usePerms();
  const { open } = useUI();
  const invalidate = useInvalidate();
  const [params, setParams] = useSearchParams();
  const nav = useNavigate();
  const threshold = settings?.lowStockThreshold ?? 10;

  const [find, setFind] = useState(() => findFromParams(params));
  const [co, setCo] = useState<'' | CompanyCode>('');
  const [level, setLevel] = useState<Level>((params.get('level') as Level) || '');
  // archived products only show under the Archived filter, where they can be opened and restored
  const products = useMemo(() => all.filter((p) => !!p.archived_at === (level === 'archived')), [all, level]);
  // shop-style cards are the default; v2 key so everyone starts there once
  const [view, setView] = useState<'list' | 'grid'>(() => (safeLocal('bims_inv_view2') as 'list' | 'grid') || 'grid');
  const [grouped, setGrouped] = useState(() => safeLocal('bims_inv_grouped') !== '0');
  const [selecting, setSelecting] = useState(false);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [bulkDel, setBulkDel] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [dups, setDups] = useState(false);
  const [subCheck, setSubCheck] = useState(false);
  const [imp, setImp] = useState(false);
  const [noPhoto, setNoPhoto] = useState(params.get('photo') === 'none');
  const [photoFor, setPhotoFor] = useState<{ ids: string[]; title: string } | null>(null);

  useEffect(() => { safeLocal('bims_inv_view2', view); }, [view]);
  useEffect(() => { safeLocal('bims_inv_grouped', grouped ? null : '0'); }, [grouped]);
  useEffect(() => {
    setParams({ ...findToParams(find), ...(level && { level }), ...(noPhoto && { photo: 'none' }) }, { replace: true });
  }, [find, level, noPhoto, setParams]);

  const filtered = useMemo(() => {
    return products.filter((p) => {
      if (!matchesFind(p, find)) return false;
      if (co && qtyOf(p, co) <= 0) return false;
      if (level === 'low' && !isLowStock(p, threshold)) return false;
      if (level === 'critical' && !isCritical(p)) return false;
      if (level === 'out' && totalQty(p) !== 0) return false;
      if (level === 'ok' && isLowStock(p, threshold)) return false;
      if (noPhoto && p.photo_url) return false;
      return true;
    });
  }, [products, find, co, level, threshold, noPhoto]);

  const activeFilters = [isFinding(find), co, level, noPhoto].filter(Boolean).length;
  const categories = useMemo(() => [...new Set(products.map((p) => normalizeCat(p.category)))].sort(), [products]);
  const toggle = (id: string) => setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const selectedProducts = products.filter((p) => sel.has(p.id));

  const runBulkDelete = async () => {
    setDeleting(true);
    let del = 0, arch = 0;
    try {
      for (const p of selectedProducts) {
        if (await deleteBlocker(p)) { if (!p.archived_at) { await setArchived(p, true); arch++; } } else { await deleteProduct(p); del++; }
      }
      toast.success([del && `Deleted ${del}`, arch && `archived ${arch} with history`].filter(Boolean).join(', ').replace(/^./, (c) => c.toUpperCase()) || 'Nothing to change');
    } catch (e) { toast.error(`Stopped after ${del + arch} products`, { description: errMsg(e) }); }
    await invalidate(qk.products, qk.movements, qk.documents, qk.quotations);
    setDeleting(false); setBulkDel(false); setSel(new Set()); setSelecting(false);
  };

  return (
    <div>
      <PageHeader title="Products" subtitle={isLoading ? 'Loading products…' : `${formatNum(filtered.length)} of ${formatNum(products.length)} products`}
        actions={<HeaderActions
          items={[
            { label: 'Duplicates', icon: Copy, onClick: () => setDups(true), show: perms.isAdmin },
            { label: 'Check products', icon: Tags, onClick: () => setSubCheck(true), show: perms.canEdit },
            { label: 'Export', icon: Download, onClick: () => void exportProductsExcel(filtered, threshold), show: perms.isAdmin },
            { label: 'Import', icon: Upload, onClick: () => setImp(true), show: perms.canEdit },
            { label: 'Catalogue PDF', icon: BookOpen, onClick: () => nav(`/catalogue-print?${new URLSearchParams({ ...(find.material && { material: find.material }), ...(find.category && { category: find.category }), ...(find.text && { q: find.text }) })}`) },
            { label: selecting ? 'Done selecting' : 'Select', icon: CheckSquare, onClick: () => { setSelecting((x) => !x); setSel(new Set()); }, show: perms.canEdit },
          ]}
          primary={perms.canEdit && <Button variant="primary" className="hidden sm:inline-flex" onClick={() => open({ kind: 'product-form' })}><Plus />Add product</Button>} />} />

      <FindBar products={products} value={find} onSearch={setFind} />
      <FilterPanel active={[co, level, noPhoto].filter(Boolean).length} search={null}
        trailing={<>
          {activeFilters > 0 && <Button size="sm" variant="ghost" onClick={() => { setFind(EMPTY_FIND); setCo(''); setLevel(''); setNoPhoto(false); }}><X />Clear</Button>}
          {view === 'list' && <Checkbox checked={grouped} onChange={setGrouped} label="Group by item" className="px-1 whitespace-nowrap text-ink-2" />}
          <Segmented value={view} onChange={setView} options={[{ value: 'list', label: <List className="size-4" /> }, { value: 'grid', label: <LayoutGrid className="size-4" /> }]} />
        </>}>
        <Select value={co} onChange={(e) => setCo(e.target.value as CompanyCode | '')} className="lg:w-44"><option value="">All companies</option>{COMPANIES.map((c) => <option key={c} value={c}>In stock · {COMPANY_NAMES[c]}</option>)}</Select>
        <Select value={level} onChange={(e) => setLevel(e.target.value as Level)} className="lg:w-40"><option value="">Any stock level</option><option value="low">Low stock</option><option value="critical">Critical (&lt;5)</option><option value="out">Out of stock</option><option value="ok">Healthy</option><option value="archived">Archived</option></Select>
        <Checkbox checked={noPhoto} onChange={setNoPhoto} label="No photo" className="px-1 whitespace-nowrap text-ink-2" />
      </FilterPanel>

      {selecting && (
        <div className="sticky top-[72px] z-10 mb-3 flex flex-wrap items-center gap-2 rounded-2xl border border-gold/30 bg-gold-soft px-4 py-2.5 shadow-card">
          <span className="text-sm font-semibold text-gold-ink">{sel.size} selected</span>
          <Button size="sm" variant="ghost" onClick={() => setSel(new Set(filtered.map((p) => p.id)))}>Select all {formatNum(filtered.length)}</Button>
          {sel.size > 0 && <Button size="sm" variant="ghost" onClick={() => setSel(new Set())}>Clear</Button>}
          <div className="ms-auto flex gap-2">
            <Button size="sm" disabled={!sel.size} onClick={() => nav(`/labels?ids=${[...sel].join(',')}`)}><QrCode />Labels</Button>
            {perms.canEdit && <Button size="sm" disabled={!sel.size} onClick={() => setPhotoFor({ ids: [...sel], title: `${sel.size} selected` })}><ImagePlus />Assign photo</Button>}
            {perms.isAdmin && <Button size="sm" disabled={!sel.size} onClick={() => nav('/product-editor', { state: { ids: [...sel] } })}><Pencil />Bulk edit</Button>}
            {perms.isAdmin && <Button size="sm" variant="danger" disabled={!sel.size} onClick={() => setBulkDel(true)}><Trash2 />Delete</Button>}
          </div>
        </div>
      )}

      {isLoading ? (
        <Card className="divide-y divide-line">{Array.from({ length: 8 }).map((_, i) => <div key={i} className="flex items-center gap-3 p-4"><Skeleton className="size-10" /><Skeleton className="h-4 flex-1" /><Skeleton className="h-4 w-24" /></div>)}</Card>
      ) : view === 'grid' && !selecting ? (
        <ShopBrowser manage items={filtered} categories={categories} category={find.category} onCategory={(category) => setFind({ ...find, category })} isLoading={false} />
      ) : filtered.length === 0 ? (
        <Card><EmptyState icon={PackageSearch} title={products.length ? 'No products match' : 'No products yet'} description={products.length ? 'Try a different search or clear the filters.' : 'Add your first product or import an Excel sheet.'}
          action={perms.canEdit && !products.length ? <Button variant="primary" onClick={() => open({ kind: 'product-form' })}><Plus />Add product</Button> : undefined} /></Card>
      ) : view === 'list' ? (
        <ProductList items={filtered} threshold={threshold} selecting={selecting} sel={sel} toggle={toggle} setSel={setSel} grouped={grouped} openAll={isFinding(find)} onPhoto={perms.canEdit ? (ids, title) => setPhotoFor({ ids, title }) : undefined} />
      ) : (
        <ProductGrid items={filtered} threshold={threshold} selecting={selecting} sel={sel} toggle={toggle} />
      )}

      <ConfirmDialog open={bulkDel} onOpenChange={setBulkDel} loading={deleting} onConfirm={runBulkDelete} title={`Delete ${sel.size} products?`}
        message="Products with stock movements or quotations are archived instead, so past reports stay right. The others are removed completely; that can't be undone." confirmLabel={`Delete ${sel.size}`} />
      <DuplicatesDialog open={dups} onClose={() => setDups(false)} />
      <SubtypeCheckDialog open={subCheck} onClose={() => setSubCheck(false)} />
      <ImportDialog open={imp} onClose={() => setImp(false)} />
      {photoFor && <PhotoDialog {...photoFor} onClose={(done) => { setPhotoFor(null); if (done && selecting) { setSel(new Set()); setSelecting(false); } }} />}
    </div>
  );
}

function Status({ tone, children }: { tone?: 'bad' | 'warn'; children: React.ReactNode }) {
  return <span className={cn('inline-flex items-center gap-1.5 text-xs whitespace-nowrap', tone === 'bad' ? 'text-bad' : tone === 'warn' ? 'text-warn' : 'text-muted')}>{tone && <span className="size-1.5 rounded-full bg-current" />}{children}</span>;
}

type ListRow = { kind: 'material'; name: string; count: number } | { kind: 'family'; f: Family; open: boolean; sub?: boolean } | { kind: 'size'; key: string; title: string; items: Product[] } | { kind: 'product'; p: Product; nested: boolean; deep?: boolean };

function ProductList({ items, threshold, selecting, sel, toggle, setSel, grouped, openAll, onPhoto }: { items: Product[]; threshold: number; selecting: boolean; sel: Set<string>; toggle(id: string): void; setSel(s: Set<string>): void; grouped: boolean; openAll: boolean; onPhoto?(ids: string[], title: string): void }) {
  const { open } = useUI();
  const nav = useNavigate();
  const perms = usePerms();
  const { t } = useTranslation();
  const reserved = useReserved();
  const listRef = useRef<HTMLDivElement>(null);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const rows = useMemo<ListRow[]>(() => {
    if (!grouped) return items.map((p) => ({ kind: 'product', p, nested: false }));
    const out: ListRow[] = [];
    // families under a heading per material (BMI, CS, CPVC…), materials in the order they first appear
    const byMat = new Map<string, Family[]>();
    for (const f of groupFamilies(items)) { const m = materialOf(f.items[0]).toUpperCase(); byMat.set(m, [...(byMat.get(m) ?? []), f]); }
    for (const [name, fams] of byMat) {
      out.push({ kind: 'material', name: name || 'No material', count: fams.reduce((a, f) => a + f.items.length, 0) });
      for (const f of fams) {
        if (f.items.length === 1) { out.push({ kind: 'product', p: f.items[0], nested: false }); continue; }
        const isOpen = openAll || expanded.has(f.key);
        out.push({ kind: 'family', f, open: isOpen });
        if (!isOpen) continue;
        // cards inside a family ("CS CON RED S/40 BW" under "CS CON RED") open on their own; products on no card list directly
        if (f.subs) for (const s of f.subs) {
          if (s.key === f.key || s.items.length === 1) { for (const p of s.items) out.push({ kind: 'product', p, nested: true }); continue; }
          const subOpen = openAll || expanded.has(s.key);
          out.push({ kind: 'family', f: s, open: subOpen, sub: true });
          if (subOpen) for (const p of s.items) out.push({ kind: 'product', p, nested: true, deep: true });
        }
        // inside a family, the same size and specs from several brands sit under one heading, e.g. "BRASS BALL VALVE 1\""
        else for (const b of sizeBuckets(f.items)) {
          if (b.items.length > 1) out.push({ kind: 'size', key: `${f.key}|${b.key}`, title: b.title, items: b.items });
          for (const p of b.items) out.push({ kind: 'product', p, nested: true, deep: b.items.length > 1 });
        }
      }
    }
    return out;
  }, [items, grouped, expanded, openAll]);
  const v = useWindowVirtualizer({ count: rows.length, estimateSize: () => 64, overscan: 12, scrollMargin: listRef.current?.offsetTop ?? 0, getItemKey: (i) => { const r = rows[i]; return r.kind === 'material' ? `m:${r.name}` : r.kind === 'family' ? `f:${r.f.key}` : r.kind === 'size' ? `s:${r.key}` : r.p.id; } });
  const cols = 'grid-cols-[auto_minmax(0,1fr)_auto] md:grid-cols-[auto_minmax(0,2.4fr)_110px_repeat(3,72px)_110px_84px_auto]';
  const flip = (key: string) => setExpanded((s) => { const n = new Set(s); if (n.has(key)) n.delete(key); else n.add(key); return n; });
  const selectFamily = (f: Family) => {
    const all = f.items.every((p) => sel.has(p.id));
    const n = new Set(sel); f.items.forEach((p) => (all ? n.delete(p.id) : n.add(p.id))); setSel(n);
  };

  const familyRow = (f: Family, isOpen: boolean, sub = false) => {
    const low = f.items.filter((p) => isLowStock(p, threshold)).length;
    const crit = f.items.filter((p) => isCritical(p)).length;
    const prices = f.items.map((p) => Number(p.price)).filter((x) => x > 0);
    const lo = prices.length ? Math.min(...prices) : null, hi = prices.length ? Math.max(...prices) : null;
    const sizes = f.items.map((p) => p.size).filter(Boolean);
    const allSel = f.items.every((p) => sel.has(p.id)), someSel = f.items.some((p) => sel.has(p.id));
    return (
      <div onClick={() => (selecting ? selectFamily(f) : flip(f.key))} aria-expanded={isOpen}
        className={cn('grid cursor-pointer items-center gap-3 border-b border-line px-4 py-2.5 transition-colors hover:bg-surface-2', sub ? 'bg-surface-2/20 ps-8 md:ps-10' : 'bg-surface-2/40', cols, selecting && allSel && 'bg-gold-soft/60')}>
        <div className="flex items-center gap-2">
          {selecting && <input type="checkbox" checked={allSel} ref={(el) => { if (el) el.indeterminate = someSel && !allSel; }} readOnly className="me-1 size-4 accent-[var(--gold)]" />}
          <ChevronRight className={cn('size-4 shrink-0 text-muted transition-transform rtl:rotate-180', isOpen && 'rotate-90 rtl:rotate-90')} />
          <ProductThumb url={f.items.find((p) => p.photo_url)?.photo_url} />
        </div>
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-ink">{f.title}</p>
          <p className="truncate text-xs text-muted">{f.subs && <>{f.subs.filter((x) => x.key !== f.key).length} groups · </>}{f.items.length} variants{sizes.length > 0 && <> · {sizes[0]}{sizes.length > 1 && sizes.at(-1) !== sizes[0] && <>–{sizes.at(-1)}</>}</>}</p>
        </div>
        <span className="hidden truncate text-[13px] text-ink-2 md:block">{f.items[0].material || '—'}</span>
        {COMPANIES.map((c) => <span key={c} className="hidden text-end text-sm md:block"><QtyCell n={f.items.reduce((a, p) => a + qtyOf(p, c), 0)} /></span>)}
        <span className="hidden text-end text-[13px] text-ink-2 tabular md:block">{lo == null ? '—' : lo === hi ? formatSAR(lo) : `${formatSAR(lo)}+`}</span>
        <span className="hidden md:block">{low > 0 ? <Status tone="bad">{low} low</Status> : crit > 0 ? <Status tone="warn">{crit} critical</Status> : <Status>OK</Status>}</span>
        <div className="flex items-center justify-end">
          <span className="text-end md:hidden"><span className="block text-sm font-semibold text-ink tabular">{formatNum(f.items.reduce((a, p) => a + totalQty(p), 0))}</span><span className="text-[11px] text-muted">total</span></span>
          {onPhoto && <Button size="icon-sm" variant="ghost" className="ms-1" title="Photo for this family" aria-label={`Photo for ${f.title}`}
            onClick={(e) => { e.stopPropagation(); const missing = f.items.filter((p) => !p.photo_url); onPhoto((missing.length ? missing : f.items).map((p) => p.id), f.title); }}><ImagePlus /></Button>}
          {perms.canEdit ? <Button size="icon-sm" variant="ghost" className="ms-1" title="Add sizes to this family" aria-label={`Add sizes to ${f.title}`}
            onClick={(e) => { e.stopPropagation(); nav('/products/new', { state: { family: familyStart(f.items, f.title) } satisfies EditorState }); }}><Plus /></Button>
            : <span className="hidden w-8 md:block" />}
        </div>
      </div>
    );
  };

  const materialRow = (name: string, count: number, first: boolean) => (
    <div className={cn('flex items-baseline gap-2 border-b border-line bg-surface-2/70 px-4 pb-2', first ? 'pt-3' : 'border-t-4 border-t-line pt-5')}>
      <h3 className="text-base font-bold tracking-wide text-gold">{name}</h3>
      <span className="text-xs text-muted">{formatNum(count)} {count === 1 ? 'product' : 'products'}</span>
    </div>
  );

  const sizeRow = (title: string, items: Product[]) => (
    <div className="flex items-center gap-3 border-b border-line bg-surface-2/20 py-1.5 ps-14 pe-4 md:ps-16">
      <p className="min-w-0 flex-1 truncate text-xs font-medium text-ink-2">{title}</p>
      <span className="shrink-0 text-xs text-muted">{items.length} {new Set(items.map((p) => p.brand?.trim().toLowerCase()).filter(Boolean)).size === items.length ? 'brands' : 'items'} · <span className="font-semibold text-ink tabular">{formatNum(items.reduce((a, p) => a + totalQty(p), 0))}</span></span>
    </div>
  );

  const productRow = (p: Product, nested: boolean, deep = false) => {
    const low = isLowStock(p, threshold);
    const checked = sel.has(p.id);
    return (
      <div onClick={() => (selecting ? toggle(p.id) : open({ kind: 'product-detail', id: p.id }))}
        className={cn('group/row grid cursor-pointer items-center gap-3 border-b border-line px-4 py-2.5 transition-colors hover:bg-surface-2/60', cols, nested && (deep ? 'ps-12 md:ps-16' : 'ps-8 md:ps-10'), checked && 'bg-gold-soft/60')}>
        <div className="flex items-center gap-2">
          {selecting && <input type="checkbox" checked={checked} readOnly className="me-1 size-4 accent-[var(--gold)]" />}
          {grouped && <span className="size-4 shrink-0" />}
          <ProductThumb url={p.photo_url} />
        </div>
        <div className="min-w-0">
          <p className="truncate text-sm font-medium text-ink">{p.name}</p>
          <p className="truncate text-xs text-muted"><span className="font-mono">{p.code || 'No code'}</span>{p.size && <> · {p.size}</>}{p.brand && <> · {p.brand}</>}<span className="md:hidden"> · {p.material}</span>{reservedOf(reserved, p.id) > 0 && <span className="font-semibold text-warn"> · {reservedOf(reserved, p.id)} reserved</span>}</p>
        </div>
        <span className="hidden truncate text-[13px] text-ink-2 md:block">{p.material || '—'}</span>
        {COMPANIES.map((c) => <span key={c} className="hidden text-end text-sm md:block"><QtyCell n={qtyOf(p, c)} low={low} /></span>)}
        <span className="hidden text-end text-[13px] text-ink-2 tabular md:block">{Number(p.price) > 0 ? formatSAR(p.price!) : '—'}</span>
        <span className="hidden md:block">{low ? <Status tone="bad">{t('status.low')}</Status> : isCritical(p) ? <Status tone="warn">{t('status.critical')}</Status> : <Status>{t('status.ok')}</Status>}</span>
        <div className="flex items-center justify-end gap-1">
          <span className="text-end md:hidden"><span className="block text-sm font-semibold text-ink tabular">{totalQty(p)}</span><span className="text-[10px] text-muted">{p.unit || 'PCS'}</span></span>
          {perms.canEdit && !selecting && (
            <Button size="icon-sm" variant="ghost" title="Update stock" aria-label="Update stock" className="hidden transition-opacity md:inline-flex md:opacity-0 md:group-hover/row:opacity-100 md:focus-visible:opacity-100" onClick={(e) => { e.stopPropagation(); open({ kind: 'stock-update', id: p.id }); }}><Boxes /></Button>
          )}
        </div>
      </div>
    );
  };

  return (
    <Card className="overflow-hidden">
      <div className={cn('hidden items-center gap-3 border-b border-line bg-surface-2/60 px-4 py-2.5 text-xs font-medium text-muted md:grid', cols)}>
        <span className={grouped ? 'w-16' : 'w-10'} /><span>Product</span><span>Material</span>{COMPANIES.map((c) => <span key={c} title={COMPANY_NAMES[c]} className="inline-flex items-center justify-end gap-1.5"><span className="size-1.5 rounded-full" style={{ background: COMPANY_COLORS[c] }} />{c.toUpperCase()}</span>)}<span className="text-end">Price</span><span>Status</span><span className="w-8" />
      </div>
      <div ref={listRef} style={{ height: v.getTotalSize(), position: 'relative' }}>
        {v.getVirtualItems().map((vr) => {
          const r = rows[vr.index];
          return (
            <div key={vr.key} data-index={vr.index} ref={v.measureElement}
              style={{ position: 'absolute', top: 0, left: 0, width: '100%', transform: `translateY(${vr.start - v.options.scrollMargin}px)` }}>
              {r.kind === 'material' ? materialRow(r.name, r.count, vr.index === 0) : r.kind === 'family' ? familyRow(r.f, r.open, r.sub) : r.kind === 'size' ? sizeRow(r.title, r.items) : productRow(r.p, r.nested, r.deep)}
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
              <div className="mt-2 flex items-center justify-between text-xs"><span className="text-muted">{p.material}</span><span className="font-semibold text-ink tabular">{totalQty(p)} {p.unit || 'PCS'}</span></div>
            </div>
          </Card>
        ))}
      </div>
      {items.length > limit && <div className="mt-4 text-center"><Button onClick={() => setLimit((l) => l + 120)}>Show more ({formatNum(items.length - limit)} left)</Button></div>}
    </>
  );
}

/** One photo for several products at once: the main picture of each; their other pictures stay behind it. */
function PhotoDialog({ ids, title, onClose }: { ids: string[]; title: string; onClose(done: boolean): void }) {
  const { profile } = useAuth();
  const invalidate = useInvalidate();
  const [busy, setBusy] = useState(false);
  const give = async (photo: File | { file_url: string; photo_id: string | null }) => {
    setBusy(true);
    try {
      await assignPhoto(ids, photo, profile?.id);
      await invalidate(qk.products, qk.productImages, qk.photos);
      toast.success(`Photo assigned to ${ids.length} ${ids.length === 1 ? 'product' : 'products'}`);
      onClose(true);
    } catch (e) { toast.error('Could not assign the photo', { description: errMsg(e) }); setBusy(false); }
  };
  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose(false)} size="lg" title={`Photo · ${title}`} description={`For ${ids.length} ${ids.length === 1 ? 'product' : 'products'}`}>
      {busy ? <p className="py-6 text-center text-sm text-muted">Saving the photo…</p> : <PhotoPicker onPick={(ph) => void give(ph)} />}
    </Dialog>
  );
}
