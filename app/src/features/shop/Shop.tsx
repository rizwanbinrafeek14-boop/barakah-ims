import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { Check, CheckSquare, ClipboardPlus, ImagePlus, LayoutGrid, MoveRight, Upload, Package, Pencil, Plus, ShoppingCart, SlidersHorizontal, X } from 'lucide-react';
import { Button, Card, Checkbox, Dialog, EmptyState, Input, PageHeader, Segmented, Skeleton } from '@/components/ui';
import { CompanyTag, ProductThumb } from '@/components/shared';
import { qk, useGalleryImages, useInvalidate, usePhotoLibrary, useProducts } from '@/data/queries';
import { assignPhoto, makeCard, moveToCard, setCardMembers } from '@/data/mutations';
import { ProductSearchList } from '@/features/products/SimilarProducts';
import { MakeCardDialog } from './MakeCardDialog';
import type { EditorState } from '@/features/products/ProductEditorPage';
import { CATALOGUE_MATERIALS, normalizeCat } from '@/domain/catalogue';
import { cardSlides, facetCounts, galleryByProduct, groupKey, groupProducts, sizeBuckets, variantMatches, type ShopFilter, type ShopGroup, type Slide } from '@/domain/shop';
import { CardSlides, StockSummary } from '@/components/ProductCardParts';
import { FindBar } from '@/components/FindBar';
import { EMPTY_FIND, matchesFind } from '@/domain/find';
import { qtyOf, totalQty } from '@/domain/stock';
import { useUI } from '@/lib/ui-store';
import { useAuth, usePerms } from '@/lib/auth';
import { MATERIALS } from '@/domain/catalogue';
import { formatNum, formatSAR } from '@/domain/money';
import { COMPANIES, type CompanyCode, type Product } from '@/domain/types';
import { COMPANY_NAMES } from '@/domain/companies';
import { cart, useCart } from '@/lib/cart';
import { cn, errMsg } from '@/lib/utils';

type Sort = 'newest' | 'name' | 'price';
type Facet = 'materials' | 'brands' | 'sizes';
const PAGE = 48;

export default function Shop() {
  const { data: products = [], isLoading } = useProducts();
  const lines = useCart();
  const [find, setFind] = useState(EMPTY_FIND);
  const [category, setCategory] = useState('');
  // the Find bar's category is the shop's category buttons, so it is left to ShopBrowser
  const found = useMemo(() => products.filter((p) => matchesFind(p, { ...find, category: '' })), [products, find]);
  const categories = useMemo(() => [...new Set(products.map((p) => normalizeCat(p.category)))].sort(), [products]);
  const cartCount = lines.length;

  return (
    <div>
      <PageHeader title="Shop" subtitle="Pick products for a customer, then turn the cart into a quotation"
        actions={<Link to="/cart"><Button variant={cartCount ? 'primary' : 'secondary'}><ShoppingCart />Quote cart{cartCount > 0 && <span className="tabular">· {cartCount}</span>}</Button></Link>} />
      <FindBar products={products} value={{ ...find, category }} onSearch={(q) => { setFind(q); setCategory(q.category); }} />
      <ShopBrowser items={found} categories={categories} category={category} onCategory={setCategory} isLoading={isLoading} />
    </div>
  );
}

/**
 * Category chips, Material / Brand / Size filters and one card per item (brands and sizes grouped inside).
 * manage: the Products page; cards open the product instead of adding it to a quote.
 */
export function ShopBrowser({ items, categories, category, onCategory, isLoading, manage }: { items: Product[]; categories: string[]; category: string; onCategory(c: string): void; isLoading: boolean; manage?: boolean }) {
  const lines = useCart();
  const nav = useNavigate();
  const { open: openPanel } = useUI();
  const { isAdmin } = usePerms();
  const [facets, setFacets] = useState<Pick<ShopFilter, Facet>>({ materials: [], brands: [], sizes: [] });
  const [sort, setSort] = useState<Sort>(manage ? 'name' : 'newest');
  const filtersRef = useRef<HTMLDetailsElement>(null);
  // Close the Filters pop-over on a press outside it, or on Escape.
  useEffect(() => {
    const close = (e: Event) => { const d = filtersRef.current; if (d?.open && (e instanceof KeyboardEvent ? e.key === 'Escape' : !d.contains(e.target as Node))) d.open = false; };
    document.addEventListener('pointerdown', close); document.addEventListener('keydown', close);
    return () => { document.removeEventListener('pointerdown', close); document.removeEventListener('keydown', close); };
  }, []);
  const [shown, setShown] = useState(PAGE);
  // the open card; managing, it is looked up again by key so added or removed products show at once
  const [open, setOpen] = useState<{ key: string; g: ShopGroup } | null>(null);
  const { data: all = [] } = useProducts();
  const invalidate = useInvalidate();
  const openG = useMemo(() => (open && manage ? groupProducts(all).find((g) => g.key === open.key) ?? open.g : open?.g), [open, manage, all]);
  const [making, setMaking] = useState(false);
  const cardsReady = all.length === 0 || all.some((p) => 'card_id' in p);
  const editCard = async (g: ShopGroup, add: string[], remove: string[]) => {
    const members = [...g.variants.map((v) => v.id).filter((id) => !remove.includes(id)), ...add];
    const cur = g.key.startsWith('card:') ? g.key.slice(5) : '';
    const lead = members.includes(cur) ? cur : members[0];
    try {
      await setCardMembers(lead, members, remove);
      await invalidate(qk.products);
      setOpen(members.length ? { key: `card:${lead}`, g } : null);
      return true;
    } catch (e) { toast.error('Could not change this card', { description: errMsg(e) }); return false; }
  };
  /** Selected products go to another existing card; this window stays open unless nothing is left on it. */
  const moveCards = async (from: ShopGroup, to: ShopGroup, ids: string[]) => {
    const cur = to.key.startsWith('card:') ? to.key.slice(5) : '';
    const lead = cardsReady ? cur || to.variants[0].id : null;
    const toKey = lead ? `card:${lead}` : groupKey({ ...to.variants[0], card_id: null }).key;
    try {
      await moveToCard(to.title, ids, lead, lead && !cur ? to.variants.map((v) => v.id) : []);
      await invalidate(qk.products);
      toast.success(`Moved ${ids.length} to “${to.title}”`, { action: { label: 'Open', onClick: () => setOpen({ key: toKey, g: to }) } });
      if (ids.length >= from.variants.length) setOpen({ key: toKey, g: to });
      return true;
    } catch (e) { toast.error('Could not move the products', { description: errMsg(e) }); return false; }
  };
  const { profile } = useAuth();
  const assignPhotos = async (ids: string[], photo: File | { file_url: string; photo_id: string | null }) => {
    try {
      await assignPhoto(ids, photo, profile?.id);
      await invalidate(qk.products, qk.productImages, qk.photos);
      toast.success(`Photo assigned to ${ids.length} ${ids.length === 1 ? 'product' : 'products'}`);
      return true;
    } catch (e) { toast.error('Could not assign the photo', { description: errMsg(e) }); return false; }
  };
  /** New sub-category name for every product on the card; a linked card keeps its key. */
  const renameCard = async (g: ShopGroup, name: string) => {
    try {
      await makeCard(name, g.variants.map((v) => v.id), false);
      await invalidate(qk.products);
      setOpen({ key: g.key.startsWith('card:') ? g.key : groupKey({ ...g.variants[0], sub_type: name, card_id: null }).key, g });
      toast.success(`Renamed to “${name}”`);
      return true;
    } catch (e) { toast.error('Could not rename this card', { description: errMsg(e) }); return false; }
  };
  const galleryQ = useGalleryImages();
  const gallery = useMemo(() => galleryByProduct(galleryQ.data), [galleryQ.data]);
  const f: ShopFilter = { q: '', category, ...facets };

  const added = (p: Product, qty: number) => {
    cart.add(p.id, qty);
    toast.success(`${p.name} added to quote`, { action: { label: 'View cart', onClick: () => nav('/cart') } });
  };
  const showProduct = (p: Product) => openPanel({ kind: 'product-detail', id: p.id });

  const groups = useMemo(() => {
    const gs = groupProducts(items.filter((p) => variantMatches(p, f)));
    const by: Record<Sort, (a: ShopGroup, b: ShopGroup) => number> = {
      newest: (a, b) => b.newest.localeCompare(a.newest) || a.title.localeCompare(b.title),
      name: (a, b) => a.title.localeCompare(b.title),
      price: (a, b) => (a.minPrice ?? Infinity) - (b.minPrice ?? Infinity) || a.title.localeCompare(b.title),
    };
    return gs.sort(by[sort]);
  }, [items, category, facets, sort]); // eslint-disable-line react-hooks/exhaustive-deps

  const set = (patch: Partial<typeof facets>) => { setFacets((x) => ({ ...x, ...patch })); setShown(PAGE); };
  const toggle = (facet: Facet, v: string) => set({ [facet]: f[facet].includes(v) ? f[facet].filter((x) => x !== v) : [...f[facet], v] });
  const active = f.materials.length + f.brands.length + f.sizes.length;

  const filters = (
    <div className="grid gap-5">
      <FacetList title="Material" rows={facetCounts(items, f, 'materials')} selected={f.materials} onToggle={(v) => toggle('materials', v)} label={(v) => <><span className="font-mono text-xs text-muted">{v}</span> {CATALOGUE_MATERIALS[v]?.label && CATALOGUE_MATERIALS[v].label !== v ? CATALOGUE_MATERIALS[v].label : ''}</>} />
      <FacetList title="Brand" rows={facetCounts(items, f, 'brands')} selected={f.brands} onToggle={(v) => toggle('brands', v)} />
      <FacetList title="Size" rows={facetCounts(items, f, 'sizes')} selected={f.sizes} onToggle={(v) => toggle('sizes', v)} />
      {active > 0 && <button onClick={() => set({ materials: [], brands: [], sizes: [] })} className="col-span-full justify-self-start text-sm text-muted underline-offset-4 hover:text-ink hover:underline">Clear filters</button>}
    </div>
  );

  return (
    <>
      <div className="-mx-1 mb-5 flex gap-2 overflow-x-auto px-1 pb-1">
        {['', ...categories].map((c) => (
          <button key={c || 'all'} onClick={() => { onCategory(c); setShown(PAGE); }}
            className={cn('h-9 shrink-0 rounded-full border px-4 text-sm transition-colors', category === c ? 'border-ink bg-ink text-surface' : 'border-line bg-surface text-ink-2 hover:border-line-strong')}>
            {c || 'All products'}
          </button>
        ))}
      </div>

      <div>
        <div>
          <div className="mb-4 flex flex-wrap items-center gap-3">
            <p className="me-auto text-sm text-muted tabular">{isLoading ? 'Loading…' : `${formatNum(groups.length)} items`}</p>
            <details ref={filtersRef} className="relative">
              <summary className={cn('flex h-9 cursor-pointer list-none items-center gap-2 rounded-full border px-4 text-sm [&::-webkit-details-marker]:hidden', active ? 'border-ink bg-ink text-surface' : 'border-line bg-surface text-ink-2 hover:border-line-strong')}><SlidersHorizontal className="size-4" />Filters{active > 0 && <span className="tabular">· {active}</span>}</summary>
              <div className="absolute end-0 z-30 mt-2 w-[min(92vw,640px)] rounded-2xl border border-line bg-surface p-4 shadow-xl [&>div]:sm:grid-cols-3">{filters}</div>
            </details>
            <Segmented value={sort} onChange={setSort} options={[{ value: 'newest', label: 'Newest' }, { value: 'name', label: 'Name A–Z' }, { value: 'price', label: 'Price: low to high' }]} />
          </div>

          {isLoading ? (
            <div className="grid grid-cols-[repeat(auto-fill,minmax(140px,1fr))] gap-3">{Array.from({ length: 12 }).map((_, i) => <Skeleton key={i} className="h-56 rounded-2xl" />)}</div>
          ) : !groups.length ? (
            <Card><EmptyState icon={Package} title="No products match" description="Try another category or clear the filters." /></Card>
          ) : (
            <>
              <div className="grid grid-cols-[repeat(auto-fill,minmax(140px,1fr))] gap-3">
                {manage && isAdmin && (
                  <div className="grid min-h-40 grid-rows-2 overflow-hidden rounded-2xl border-2 border-dashed border-line text-sm font-medium text-ink-2">
                    <button onClick={() => nav('/products/new', { state: { family: category ? { category } : undefined } satisfies EditorState })}
                      className="flex items-center justify-center gap-1.5 transition-colors hover:bg-surface-2 hover:text-ink"><Plus className="size-5" />Add product</button>
                    <button onClick={() => setMaking(true)}
                      className="flex items-center justify-center gap-1.5 border-t-2 border-dashed border-line transition-colors hover:bg-surface-2 hover:text-ink"><LayoutGrid className="size-5" />Make product card</button>
                  </div>
                )}
                {groups.slice(0, shown).map((g) => <GroupCard key={g.key} g={g} manage={manage} slides={cardSlides(g.variants, gallery)} inCart={g.variants.some((v) => lines.some((l) => l.product_id === v.id))}
                  onOpen={() => (manage && g.variants.length === 1 ? showProduct(g.variants[0]) : setOpen({ key: g.key, g }))} onAdd={() => added(g.variants[0], 1)} />)}
              </div>
              {shown < groups.length && <div className="mt-6 flex justify-center"><Button onClick={() => setShown((n) => n + PAGE)}>Show more · {formatNum(groups.length - shown)} left</Button></div>}
            </>
          )}
        </div>
      </div>

      {making && <MakeCardDialog onClose={() => setMaking(false)} onMade={(key) => { setMaking(false); setOpen({ key, g: { key, title: '', category: '', variants: [], brands: [], materials: [], photo: null, minPrice: null, newest: '' } }); }} />}
      {openG && <VariantsDialog g={openG} onClose={() => setOpen(null)} onAdd={added} onShow={manage ? (p) => { setOpen(null); showProduct(p); } : undefined}
        onAddVariant={manage && isAdmin ? (p) => nav('/products/new', { state: { family: { category: p.category || undefined, family: p.sub_type || '', unit: p.unit || 'PCS', ...(p.material && { material: p.material }) } } satisfies EditorState }) : undefined} admin={manage && isAdmin}
        onEditCard={manage && isAdmin ? (add, remove) => editCard(openG, add, remove) : undefined}
        onRename={manage && isAdmin ? (name) => renameCard(openG, name) : undefined}
        onMove={manage && isAdmin ? (to, ids) => moveCards(openG, to, ids) : undefined}
        onPhoto={manage && isAdmin ? assignPhotos : undefined} cardsReady={cardsReady} />}
    </>
  );
}

function FacetList({ title, rows, selected, onToggle, label }: { title: string; rows: [string, number][]; selected: string[]; onToggle(v: string): void; label?(v: string): ReactNode }) {
  if (!rows.length) return null;
  return (
    <section>
      <h2 className="mb-2 text-sm font-medium text-ink">{title}</h2>
      <div className="grid max-h-60 gap-1 overflow-y-auto pe-1">
        {rows.map(([v, n]) => (
          <div key={v} className="flex h-8 items-center justify-between gap-2">
            <Checkbox checked={selected.includes(v)} onChange={() => onToggle(v)} label={<span className="truncate text-ink-2">{label ? label(v) : v}</span>} className="min-w-0" />
            <span className="text-xs text-muted tabular">{n}</span>
          </div>
        ))}
      </div>
    </section>
  );
}

/** Units on hand at each company's store, summed over the given products. Red when a store has none. */
function StoreStock({ items, className }: { items: Product[]; className?: string }) {
  return (
    <div className={cn('grid grid-cols-3 gap-1.5', className)}>
      {COMPANIES.map((co) => {
        const n = items.reduce((a, p) => a + qtyOf(p, co), 0);
        return (
          <div key={co} title={`${COMPANY_NAMES[co]}: ${formatNum(n)} in stock`} className="flex items-center justify-between gap-1 rounded-md bg-surface-2 px-2 py-1">
            <CompanyTag co={co} short />
            <span className={cn('font-mono text-xs tabular', n ? 'text-ink' : 'text-bad')}>{formatNum(n)}</span>
          </div>
        );
      })}
    </div>
  );
}

export function GroupCard({ g, inCart, onOpen, onAdd, manage, slides }: { g: ShopGroup; inCart: boolean; onOpen(): void; onAdd(): void; manage?: boolean; slides?: Slide[] }) {
  const single = g.variants.length === 1;
  const v = g.variants[0];
  // One fixed-height line, so every card in a row lines up.
  const meta = single
    ? [v.material, v.size, v.brand].filter(Boolean).join(' · ')
    : [`${g.variants.length} variants`, g.materials.join(' ')].filter(Boolean).join(' · ');
  return (
    <Card className={cn('flex flex-col overflow-hidden', manage && 'cursor-pointer transition-shadow hover:shadow-md')} onClick={manage ? (e) => { if (!(e.target as HTMLElement).closest('button')) onOpen(); } : undefined}>
      <div className="relative shrink-0">
        <CardSlides slides={slides ?? cardSlides(g.variants)} p={g.variants[0]} onOpen={onOpen} className="h-24 sm:h-32" />
        {g.brands.length > 1 && <span className="pointer-events-none absolute end-1.5 top-1.5 rounded bg-ink px-1.5 py-0.5 text-[10px] font-medium text-surface">{g.brands.length} brands</span>}
      </div>
      <div className="flex flex-1 flex-col gap-1 p-2.5">
        <div className="min-h-[2lh] text-[13px] leading-snug"><button onClick={onOpen} className="line-clamp-2 text-start font-medium text-ink">{single ? v.name : g.title}</button></div>
        <p className="h-4 truncate text-[11px] leading-4 text-muted">{meta}</p>
        <div className="mt-auto flex items-baseline justify-between gap-2 pt-1 text-xs tabular">
          <span className={cn('shrink-0', g.minPrice == null ? 'text-muted' : 'font-medium text-ink')}>{g.minPrice == null ? 'On request' : formatSAR(g.minPrice)}</span>
          <StockSummary items={g.variants} title={single ? v.name : g.title} />
        </div>
        {!manage && (single
          ? <Button size="sm" onClick={onAdd} className="mt-1 h-8 w-full text-xs">{inCart ? <Check /> : <ClipboardPlus />}{inCart ? 'Add more' : 'Add'}</Button>
          : <Button size="sm" onClick={onOpen} className="mt-1 h-8 w-full text-xs">{inCart && <Check />}Choose</Button>)}
      </div>
    </Card>
  );
}

function VariantsDialog({ g, onClose, onAdd, onShow, onAddVariant, admin, onEditCard, cardsReady, onRename, onMove, onPhoto }: {
  g: ShopGroup; onClose(): void; onAdd(p: Product, qty: number): void; onShow?(p: Product): void; onAddVariant?(preset: Partial<Product>): void; admin?: boolean;
  onEditCard?(add: string[], remove: string[]): Promise<boolean>; cardsReady?: boolean; onRename?(name: string): Promise<boolean>;
  onMove?(to: ShopGroup, ids: string[]): Promise<boolean>;
  onPhoto?(ids: string[], photo: File | { file_url: string; photo_id: string | null }): Promise<boolean>;
}) {
  const [photoing, setPhotoing] = useState(false);
  const [sel, setSel] = useState<Set<string> | null>(null); // ticked products while selecting
  const [moving, setMoving] = useState(false);
  const flip = (id: string) => setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const done = () => { setSel(null); setMoving(false); setPhotoing(false); };
  const givePhoto = async (photo: File | { file_url: string; photo_id: string | null }) => { if (await onPhoto!([...sel!], photo)) done(); };
  const takeOff = async () => { const ids = [...sel!]; if (await onEditCard!([], ids)) { toast.success(`Took ${ids.length} off this card`); done(); } };
  const moveTo = async (to: ShopGroup) => { if (await onMove!(to, [...sel!])) done(); };
  const [name, setName] = useState<string | null>(null); // the new sub-category name while renaming
  const rename = async () => { const n = name?.trim(); if (n && n !== g.title && !(await onRename!(n))) return; setName(null); };
  const { data: products = [] } = useProducts();
  const [adding, setAdding] = useState(false);
  const [co, setCo] = useState<'' | CompanyCode>('');
  const edit = async (p: Product, add: boolean) => {
    if (await onEditCard!(add ? [p.id] : [], add ? [] : [p.id])) toast.success(add ? `${p.name} added to this card` : `${p.name} taken off this card`);
  };
  const lines = useCart();
  const [brand, setBrand] = useState('');
  const [material, setMaterial] = useState('');
  const [qty, setQty] = useState<Record<string, string>>({});
  const nav = useNavigate();
  const rows = g.variants.filter((v) => (!brand || v.brand === brand) && (!material || v.material === material));
  const Chips = ({ values, value, onChange, mono }: { values: string[]; value: string; onChange(v: string): void; mono?: boolean }) => values.length > 1 ? (
    <div className="flex flex-wrap gap-1.5">
      {['', ...values].map((x) => (
        <button key={x || 'all'} onClick={() => onChange(x)} className={cn('h-8 rounded-lg border px-3 text-sm transition-colors', mono && x && 'font-mono text-xs', value === x ? 'border-ink bg-ink text-surface' : 'border-line text-ink-2 hover:border-line-strong')}>{x || 'All'}</button>
      ))}
    </div>
  ) : null;

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} size="xl" description={`${g.category} · ${g.variants.length} variants`}
      title={name != null ? (
        <form className="flex items-center gap-2" onSubmit={(e) => { e.preventDefault(); void rename(); }}>
          <Input aria-label="Sub-category name" value={name} onChange={(e) => setName(e.target.value)} autoFocus className="h-9 max-w-md" />
          <Button size="sm" type="submit" variant="primary" disabled={!name.trim()}>Save</Button>
          <Button size="sm" type="button" variant="ghost" onClick={() => setName(null)}>Cancel</Button>
        </form>
      ) : <span className="inline-flex items-center gap-1.5">{g.title}{onRename && <Button size="icon-sm" variant="ghost" title="Rename sub-category" aria-label="Rename sub-category" onClick={() => setName(g.title)}><Pencil /></Button>}</span>}
      footer={<>
        {admin && <Button className="me-auto" onClick={() => nav('/product-editor', { state: { ids: rows.map((v) => v.id) } })} disabled={!rows.length}><Pencil />Edit {rows.length === g.variants.length ? `all ${rows.length}` : `these ${rows.length}`}</Button>}
        {onEditCard && cardsReady && <Button onClick={() => (sel ? done() : setSel(new Set()))} aria-pressed={!!sel}>{sel ? <X /> : <CheckSquare />}{sel ? 'Done selecting' : 'Select'}</Button>}
        {onEditCard && <Button onClick={() => setAdding((x) => !x)} aria-expanded={adding}>{adding ? <X /> : <Plus />}{adding ? 'Done adding' : 'Add products'}</Button>}
        {onAddVariant && <Button onClick={() => { const v = g.variants[0]; onAddVariant({ category: v.category, sub_type: v.sub_type, unit: v.unit, ...(g.materials.length === 1 && MATERIALS.includes(g.materials[0]) && { material: g.materials[0] }) }); }}><Plus />Add sizes</Button>}
        <Button onClick={onClose}>Close</Button>
        {!onShow && <Link to="/cart"><Button variant="primary"><ShoppingCart />Go to quote cart</Button></Link>}
      </>}>
      <div className="grid gap-3">
        {adding && onEditCard && (cardsReady
          ? <div className="rounded-xl border border-gold/40 bg-gold-soft/30 p-3"><p className="mb-2 text-sm font-semibold text-ink">Add products to this card</p>
              <ProductSearchList products={products} exclude={g.variants.map((v) => v.id)} onPick={(p) => void edit(p, true)} family={g.variants[0]} cardOf={g.key.startsWith('card:') ? g.key.slice(5) : null} co={co} onCo={setCo} /></div>
          : <p role="status" className="rounded-xl border border-warn/30 bg-warn-soft px-3 py-2 text-sm text-ink-2">Adding or removing products on a card needs <b>database update 017</b> (Settings → Database setup).</p>)}
        {sel && (
          <div className="sticky top-0 z-10 grid gap-2 rounded-xl border border-gold/40 bg-gold-soft px-3 py-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-semibold text-gold-ink">{sel.size} selected</span>
              <Button size="sm" variant="ghost" onClick={() => setSel(sel.size === rows.length ? new Set() : new Set(rows.map((v) => v.id)))}>{sel.size === rows.length ? 'Clear' : `Select all ${rows.length}`}</Button>
              <div className="ms-auto flex gap-2">
                <Button size="sm" disabled={!sel.size} onClick={() => void takeOff()}><X />Take off card</Button>
                {onPhoto && <Button size="sm" disabled={!sel.size} onClick={() => { setPhotoing((x) => !x); setMoving(false); }} aria-expanded={photoing}><ImagePlus />Assign photo</Button>}
                <Button size="sm" variant="primary" disabled={!sel.size} onClick={() => { setMoving((m) => !m); setPhotoing(false); }} aria-expanded={moving}><MoveRight />Move to card…</Button>
              </div>
            </div>
            {photoing && sel.size > 0 && <PhotoPicker onPick={(ph) => void givePhoto(ph)} />}
            {moving && sel.size > 0 && <CardPicker products={products} exclude={g.key} onPick={(to) => void moveTo(to)} />}
          </div>
        )}
        <Chips values={g.brands} value={brand} onChange={setBrand} />
        <Chips values={g.materials} value={material} onChange={setMaterial} mono />
        <div className="divide-y divide-line rounded-xl border border-line">
          {sizeBuckets(rows).map((bk) => [
            bk.items.length > 1 && <p key={bk.key} className="flex items-center gap-2 bg-surface-2/40 px-3 py-1.5 text-xs font-semibold text-ink-2"><span className="min-w-0 flex-1 truncate">{bk.title}</span><span className="font-normal text-muted">{bk.items.length} items</span></p>,
            ...bk.items.map((v) => {
            const n = lines.find((l) => l.product_id === v.id)?.qty;
            return (
              <div key={v.id} className={cn('flex flex-wrap items-center gap-3 p-3 sm:flex-nowrap', sel?.has(v.id) && 'bg-gold-soft/50')}>
                {sel && <input type="checkbox" checked={sel.has(v.id)} onChange={() => flip(v.id)} aria-label={`Select ${v.name}`} className="size-4 shrink-0 accent-[var(--gold)]" />}
                <ProductThumb url={v.photo_url} p={v} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm text-ink">{v.name}</p>
                  <p className="truncate text-xs text-muted"><span className="font-mono">{v.code || '—'}</span>{[v.brand, v.material, v.size].filter(Boolean).map((x) => ` · ${x}`).join('')}</p>
                </div>
                <StoreStock items={[v]} className="w-full sm:w-56" />
                <p className="w-24 text-end text-sm text-ink-2 tabular">{v.price ? formatSAR(Number(v.price)) : 'On request'}</p>
                {onShow ? <div className="ms-auto flex items-center gap-1"><Button size="sm" className="h-9" onClick={() => onShow(v)}>Open · {formatNum(totalQty(v))} {v.unit || 'PCS'}</Button>
                  {onEditCard && cardsReady && <Button size="icon-sm" variant="ghost" title="Take off this card" aria-label={`Remove ${v.name} from this card`} onClick={() => void edit(v, false)}><X /></Button>}</div> : <div className="ms-auto flex items-center gap-2">
                  <Input type="number" min={1} inputMode="numeric" aria-label="Quantity" value={qty[v.id] ?? '1'} onChange={(e) => setQty((q) => ({ ...q, [v.id]: e.target.value }))} className="h-9 w-20 text-end tabular" />
                  <Button size="sm" className="h-9 w-28" onClick={() => onAdd(v, Math.max(1, Math.floor(Number(qty[v.id] ?? 1)) || 1))}>
                    {n ? <Check /> : <ClipboardPlus />}{n ? `In cart · ${n}` : 'Add'}
                  </Button>
                </div>}
              </div>
            );
          })])}
          {!rows.length && <p className="p-6 text-center text-sm text-muted">No variant with this brand and material</p>}
        </div>
      </div>
    </Dialog>
  );
}

/** Pick an existing card (sub-category) by searching its name or category. */
function CardPicker({ products, exclude, onPick }: { products: Product[]; exclude: string; onPick(g: ShopGroup): void }) {
  const [q, setQ] = useState('');
  const [limit, setLimit] = useState(30);
  const cards = useMemo(() => groupProducts(products).filter((g) => g.key !== exclude).sort((a, b) => a.title.localeCompare(b.title)), [products, exclude]);
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const hits = cards.filter((g) => words.every((w) => `${g.title} ${g.category}`.toLowerCase().includes(w)));
  return (
    <div className="grid gap-2">
      <Input type="search" aria-label="Search cards" value={q} onChange={(e) => { setQ(e.target.value); setLimit(30); }} placeholder="Search card name or category" autoFocus />
      <ul className="max-h-72 divide-y divide-line overflow-y-auto rounded-xl border border-line bg-surface">
        {hits.slice(0, limit).map((g) => (
          <li key={g.key}>
            <button type="button" onClick={() => onPick(g)} className="flex w-full items-center gap-3 px-3 py-2 text-start hover:bg-surface-2">
              <ProductThumb url={g.photo} p={g.variants[0]} />
              <span className="min-w-0 flex-1"><span className="block truncate text-sm text-ink">{g.title}</span><span className="block truncate text-xs text-muted">{g.category} · {g.variants.length} {g.variants.length === 1 ? 'product' : 'products'}</span></span>
              <MoveRight className="size-4 shrink-0 text-muted" />
            </button>
          </li>
        ))}
        {!hits.length && <li className="p-4 text-center text-xs text-muted">No card matches</li>}
      </ul>
      {hits.length > limit && <Button size="sm" onClick={() => setLimit((n) => n + 30)}>Show more · {hits.length - limit} left</Button>}
    </div>
  );
}

/** Upload a photo or pick one from the Photo Library. */
export function PhotoPicker({ onPick }: { onPick(photo: File | { file_url: string; photo_id: string | null }): void }) {
  const { data: photos = [], isError } = usePhotoLibrary();
  const [q, setQ] = useState('');
  const hits = photos.filter((ph) => !q.trim() || `${ph.name} ${ph.category ?? ''}`.toLowerCase().includes(q.trim().toLowerCase())).slice(0, 60);
  return (
    <div className="grid gap-2">
      <p className="text-xs text-ink-2">Becomes the main picture of the selected products; their other pictures stay in the slider behind it.</p>
      <div className="flex flex-col gap-2 sm:flex-row">
        <label className="inline-flex h-10 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-line-strong bg-surface px-3 text-sm font-semibold text-ink-2 hover:bg-surface-2">
          <Upload className="size-4" />Upload photo
          <input type="file" accept="image/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) onPick(f); }} />
        </label>
        {!isError && <Input type="search" aria-label="Search photo library" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Or search the Photo Library" />}
      </div>
      {!isError && (hits.length ? (
        <ul className="grid max-h-64 grid-cols-4 gap-2 overflow-y-auto sm:grid-cols-6">
          {hits.map((ph) => (
            <li key={ph.id}><button type="button" onClick={() => onPick({ file_url: ph.file_url, photo_id: ph.id })} aria-label={`Use ${ph.name}`} title={ph.name}
              className="block w-full overflow-hidden rounded-lg border border-line bg-white hover:ring-2 hover:ring-gold"><img src={ph.file_url} alt="" loading="lazy" className="aspect-square w-full object-contain p-1" /></button></li>
          ))}
        </ul>
      ) : <p className="rounded-xl border border-dashed border-line-strong px-3 py-3 text-center text-xs text-muted">{photos.length ? 'No photo matches' : 'The Photo Library is empty'}</p>)}
    </div>
  );
}
