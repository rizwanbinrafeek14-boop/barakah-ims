import { useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { toast } from 'sonner';
import { Archive, ArchiveRestore, Boxes, ChevronDown, Copy, Ruler, Eye, Hash, PackageX, Plus, Rows3, Trash2, Wand2, X } from 'lucide-react';
import { Badge, Button, Card, CardHeader, Checkbox, Dialog, EmptyState, Field, Input, PageHeader, Select, Skeleton, Textarea } from '@/components/ui';
import { StockBadge } from '@/components/shared';
import { NotSetUpError, qk, useDocuments, useGalleryImages, useInvalidate, useProductImages, useProducts, useReserved, useSettings, useSupplierProducts, useSuppliers } from '@/data/queries';
import { saveProduct, setArchived, setCard, type DocDraft, type ProductInput } from '@/data/mutations';
import { CATEGORIES, MATERIALS, UNITS, isCatEnabled, subtypesFor } from '@/domain/catalogue';
import { assembleCode, nextSequenceCode, SCHEDULES, SIZE_CODES } from '@/domain/codes';
import { COMPANY_NAMES } from '@/domain/companies';
import { formatSAR } from '@/domain/money';
import {
  cleanSpecs, COATINGS, CONNECTION_TYPES, duplicateOf, sizeVariantOf, END_CONNECTIONS, mainImage, ORIGINS, PRESSURE_RATINGS, specKeysFor, STANDARDS,
  withoutFields012, type ImageDraft,
} from '@/domain/productSpec';
import { qtyOf, reservedOf, stockElsewhere, storeStock } from '@/domain/stock';
import { cardSlides, galleryByProduct, type Slide } from '@/domain/shop';
import { CardSlides, StockSummary } from '@/components/ProductCardParts';
import { COMPANIES, type CompanyCode, type Product } from '@/domain/types';
import { useAuth, usePerms } from '@/lib/auth';
import { useUI } from '@/lib/ui-store';
import { errMsg } from '@/lib/utils';
import { ImageManager } from './ImageManager';
import { SimilarProducts } from './SimilarProducts';

const empty: ProductInput = {
  name: '', code: '', material: 'CS', category: 'Valves', sub_type: '', unit: 'PCS', size: '', brand: '', description: '',
  price: null, qty_bv: 0, qty_is: 0, qty_sw: 0, min_qty: 10, photo_url: null,
  model_number: '', short_description: '', pressure_rating: '', connection_type: '', end_connection: '', standard: '', coating: '', origin: '',
  specs: {}, show_price: true,
};
type Spec = { key: string; value: string };
/** What "Duplicate" and "Add variant" hand to /products/new. */
export type EditorState = { preset?: Partial<Product>; images?: ImageDraft[]; newSize?: boolean };

const text = (v: string | null | undefined) => v?.trim() || null;
const num = (v: unknown) => (v == null || v === '' ? null : Number(v));

export default function ProductEditorPage() {
  const { id } = useParams();
  const nav = useNavigate();
  const state = (useLocation().state || {}) as EditorState;
  const { data: products = [], isLoading } = useProducts({ withArchived: true });
  const product = id ? products.find((p) => p.id === id) : undefined;
  if (id && isLoading) return <div className="grid gap-4"><Skeleton className="h-40" /><Skeleton className="h-96" /></div>;
  if (id && !product) return <EmptyState icon={PackageX} title="Product not found" description="It may have been deleted." action={<Button onClick={() => nav('/products')}>Back to products</Button>} />;
  return <Editor key={id || `new-${state.preset?.name || ''}`} product={product} state={state} />;
}

function Editor({ product, state }: { product?: Product; state: EditorState }) {
  const nav = useNavigate();
  const { profile } = useAuth();
  const perms = usePerms();
  const { open } = useUI();
  const invalidate = useInvalidate();
  const { data: products = [] } = useProducts({ withArchived: true });
  const { data: settings } = useSettings();
  const imagesQ = useProductImages(product?.id);
  const ready = !(imagesQ.error instanceof NotSetUpError); // database update 012 has been run
  const { data: allDocs = [] } = useDocuments();
  const suppliers = useSuppliers(perms.isAdmin);
  const links = useSupplierProducts(perms.isAdmin);

  const [f, setF] = useState<ProductInput>(() => {
    const base = product ? (({ id: _i, created_at: _c, updated_at: _u, created_by: _b, ...rest }) => (void _i, void _c, void _u, void _b, rest))(product) : state.preset;
    return { ...empty, ...base, card_id: undefined } as ProductInput; // the card is saved on its own, by setCard
  });
  const knownMat = !f.material || MATERIALS.includes(f.material);
  const [otherMat, setOtherMat] = useState(knownMat ? '' : f.material || '');
  const [matChoice, setMatChoice] = useState(knownMat ? f.material || 'CS' : 'Other');
  const [customSub, setCustomSub] = useState(!!f.sub_type && !subtypesFor(f.category).includes(f.sub_type));
  const [specs, setSpecs] = useState<Spec[]>(() => Object.entries(f.specs || {}).map(([key, value]) => ({ key, value })));
  const [images, setImages] = useState<ImageDraft[]>(state.images || (f.photo_url ? [{ kind: 'gallery', file_url: f.photo_url, photo_id: null }] : []));
  const [docs, setDocs] = useState<DocDraft[]>([]);
  const [builder, setBuilder] = useState(false);
  const [cb, setCb] = useState({ schedule: '', size: '', suffix: '' });
  const [saving, setSaving] = useState(false);
  // a new product starts with the everyday fields only; nothing is lost, the rest are one click away
  const [more, setMore] = useState(!!product || !!state.preset);
  // products on the same card (017): every product pointing at this one's lead, except itself
  const cardsReady = products.length === 0 || products.some((p) => 'card_id' in p);
  const [initialPicks] = useState(() => (product?.card_id ? products.filter((p) => p.card_id === product.card_id && p.id !== product.id).map((p) => p.id) : []));
  const [picks, setPicks] = useState(initialPicks);
  const [co, setCo] = useState<'' | CompanyCode>('');
  const reserved = useReserved();
  const galleryQ = useGalleryImages();

  // The saved image list replaces the photo_url stand-in once it loads.
  useEffect(() => {
    if (imagesQ.data?.length) setImages(imagesQ.data.map(({ kind, file_url, photo_id }) => ({ kind, file_url, photo_id })));
  }, [imagesQ.data]);

  const current = useMemo(() => {
    const own = (links.data || []).filter((l) => l.product_id === product?.id).sort((a, b) => (b.updated_at || '').localeCompare(a.updated_at || ''))[0];
    return own ? { supplierId: own.supplier_id, price: own.last_price, code: own.supplier_code } : { supplierId: '', price: null, code: null };
  }, [links.data, product?.id]);
  const [supplier, setSupplier] = useState<{ supplierId: string; price: number | null; code: string | null } | null>(null);
  const sup = supplier ?? current;

  const set = <K extends keyof ProductInput>(k: K, v: ProductInput[K]) => setF((s) => ({ ...s, [k]: v }));
  const material = matChoice === 'Other' ? otherMat.trim() : matChoice;
  const subtypes = subtypesFor(f.category);
  const categories = useMemo(() => {
    const m = settings?.catMatrix || {};
    const list = CATEGORIES.filter((c) => !material || isCatEnabled(m, material, c));
    if (f.category && !list.includes(f.category)) list.push(f.category);
    return list;
  }, [settings?.catMatrix, material, f.category]);
  const others = products.filter((p) => p.id !== product?.id);
  const duplicateCode = !!f.code && others.some((p) => (p.code || '').trim().toLowerCase() === f.code!.trim().toLowerCase());
  const builderCode = assembleCode({ material, category: f.category || '', subtype: f.sub_type || '', ...cb });
  const genSequence = () => {
    const r = nextSequenceCode({ material, category: f.category || '', subtype: f.sub_type || '', size: f.size || '' }, others.map((p) => p.code));
    if (!r) { toast.error('Pick a material, category and product family first'); return; }
    set('code', r.code);
  };

  const draft: Product = { ...(product || { id: '' }), ...f, material: material || null, specs: cleanSpecs(specs), photo_url: mainImage(images),
    qty_bv: Number(f.qty_bv) || 0, qty_is: Number(f.qty_is) || 0, qty_sw: Number(f.qty_sw) || 0 } as Product;
  const cardItems = [draft, ...picks.map((x) => products.find((p) => p.id === x)).filter((p): p is Product => !!p)];
  const slides = useMemo(() => {
    const by = galleryByProduct(galleryQ.data);
    by.set(draft.id, images.filter((i) => i.kind === 'gallery').map((i) => i.file_url));
    return cardSlides(cardItems, by);
  }, [galleryQ.data, images, cardItems.map((p) => p.id + p.photo_url).join()]); // eslint-disable-line react-hooks/exhaustive-deps
  const savedDocs = product ? allDocs.filter((d) => d.product_id === product.id) : [];
  const leave = () => (window.history.state?.idx > 0 ? nav(-1) : nav('/products'));

  const submit = async (nextSize?: string) => {
    if (!f.name.trim()) { toast.error('Product name is required'); return; }
    if (matChoice === 'Other' && !otherMat.trim()) { toast.error('Type the material name'); return; }
    if (duplicateCode) { toast.error('Another product already uses this SKU'); return; }
    setSaving(true);
    try {
      let input: ProductInput = {
        ...f, name: f.name.trim(), code: text(f.code), material: material || null, sub_type: text(f.sub_type), size: text(f.size), brand: text(f.brand),
        description: text(f.description), short_description: text(f.short_description), model_number: text(f.model_number), pressure_rating: text(f.pressure_rating),
        connection_type: text(f.connection_type), end_connection: text(f.end_connection), standard: text(f.standard), coating: text(f.coating), origin: text(f.origin),
        specs: cleanSpecs(specs), price: num(f.price), min_qty: Number(f.min_qty) || 0,
        qty_bv: Number(f.qty_bv) || 0, qty_is: Number(f.qty_is) || 0, qty_sw: Number(f.qty_sw) || 0,
      };
      if (product) { input.qty_bv = product.qty_bv; input.qty_is = product.qty_is; input.qty_sw = product.qty_sw; } // stock changes go through Update stock
      if (!ready) input = withoutFields012(input);
      const firstNew = images.find((i) => i.kind === 'gallery')?.file;
      const saved = await saveProduct(ready ? input : { ...input, photo_url: firstNew ? null : mainImage(images) }, {
        id: product?.id, userId: profile?.id, docFiles: docs,
        ...(ready ? { images } : { photoFile: firstNew }),
        supplier: perms.isAdmin && sup.supplierId && (sup.supplierId !== current.supplierId || sup.price !== current.price || sup.code !== current.code) ? sup : null,
      });
      if (picks.length !== initialPicks.length || picks.some((x) => !initialPicks.includes(x))) {
        // keep the card's lead unless it was taken off, then this product leads
        const lead = product?.card_id && (product.card_id === product.id || picks.includes(product.card_id)) ? product.card_id : saved.id;
        try { await setCard(saved.id, lead, picks, initialPicks.filter((x) => !picks.includes(x))); }
        catch (e) { toast.error('Product saved, but not the similar products', { description: errMsg(e) }); }
      }
      await invalidate(qk.products, qk.movements, qk.documents, qk.productImages, qk.photos, qk.supplierProducts);
      toast.success(product ? 'Product saved' : 'Product added', { description: saved.name });
      if (nextSize) addSize(nextSize, { ...draft, ...saved } as Product, saved.photo_url ? [{ kind: 'gallery', file_url: saved.photo_url, photo_id: null }] : []);
      else leave();
    } catch (e) {
      toast.error('Could not save product', { description: errMsg(e) });
    } finally { setSaving(false); }
  };

  const archive = async (on: boolean) => {
    if (!product) return;
    try { await setArchived(product, on); await invalidate(qk.products); toast.success(on ? 'Archived' : 'Restored', { description: product.name }); if (on) leave(); }
    catch (e) { toast.error('Could not change archive', { description: errMsg(e) }); }
  };
  const [sizeAsk, setSizeAsk] = useState<string | null>(null);
  // same product, another size: name, size and next item code filled in
  const addSize = (size: string, from: Product, imgs: ImageDraft[]) =>
    nav('/products/new', { state: { preset: sizeVariantOf(from, size, [...products.map((p) => p.code), from.code]), images: imgs, newSize: true } satisfies EditorState });
  const confirmSize = () => {
    const size = sizeAsk?.trim();
    if (!size) { toast.error('Type the new size'); return; }
    setSizeAsk(null);
    if (product) addSize(size, draft, images.filter((i) => !i.file)); else void submit(size);
  };
  const duplicate = () => nav('/products/new', { state: { preset: duplicateOf(draft), images: images.filter((i) => !i.file) } satisfies EditorState });

  return (
    <div className="grid gap-5">
      <PageHeader title={product ? 'Edit product' : state.newSize ? 'New size' : state.preset?.name ? 'Duplicate product' : 'New product'}
        subtitle={product ? <>{product.name}{product.code && <span className="ms-2 font-mono">{product.code}</span>}</> : 'Fill in the details; the preview card shows how it will look.'}
        actions={<>
          {!product && !state.preset && <Button variant="ghost" onClick={() => nav('/products/new/several', { replace: true })} title="Several products of one family, one line each"><Rows3 />Add several</Button>}
          {product && <Button variant="ghost" onClick={duplicate}><Copy />Duplicate</Button>}
          <Button variant="ghost" onClick={() => setSizeAsk('')} title="The same product in another size"><Ruler />{product ? 'Add size' : 'Save & add size'}</Button>
          {product && ready && (product.archived_at
            ? <Button variant="ghost" onClick={() => archive(false)}><ArchiveRestore />Restore</Button>
            : <Button variant="ghost" onClick={() => archive(true)}><Archive />Archive</Button>)}
          <Button onClick={leave}>Cancel</Button>
          <Button variant="primary" loading={saving} onClick={() => void submit()}>{product ? 'Save changes' : 'Add product'}</Button>
        </>} />

      {!ready && <p role="status" className="rounded-2xl border border-warn/30 bg-warn-soft px-4 py-3 text-sm text-ink-2">The new specification fields, extra images and archiving need <b>database update 012</b> (Settings → Database setup). Until then only the basic fields and the main image are saved.</p>}
      {product?.archived_at && <p role="status" className="rounded-2xl border border-line bg-surface-2 px-4 py-3 text-sm text-ink-2">This product is archived: it is hidden from lists, the shop and pickers. Restore it to use it again.</p>}

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="grid min-w-0 gap-5">
          <Card>
            <CardHeader title="Product information" />
            <div className="grid gap-4 p-5">
              <Field label="Product name" required><Input value={f.name} onChange={(e) => set('name', e.target.value)} placeholder='e.g. CS Gate Valve 150# 2"' autoFocus={!product} /></Field>
              <Field label="SKU / item code" error={duplicateCode ? 'Another product already uses this SKU' : undefined}>
                <div className="flex gap-1.5">
                  <Input value={f.code || ''} onChange={(e) => set('code', e.target.value.toUpperCase())} placeholder="e.g. CSGV40-009" className="font-mono" />
                  <Button variant="outline" onClick={genSequence} title="Next code in your existing sequence"><Hash />Next</Button>
                  <Button variant="ghost" size="icon" onClick={() => setBuilder((b) => !b)} title="Code builder" aria-label="Code builder"><Wand2 /></Button>
                </div>
              </Field>
              {builder && (
                <div className="grid gap-3 rounded-xl border border-dashed border-line-strong p-3 sm:grid-cols-4">
                  <Field label="Schedule / class"><Select value={cb.schedule} onChange={(e) => setCb({ ...cb, schedule: e.target.value })}><option value="">None</option>{SCHEDULES.map((s) => <option key={s}>{s}</option>)}</Select></Field>
                  <Field label="Size code"><Select value={cb.size} onChange={(e) => setCb({ ...cb, size: e.target.value })}><option value="">None</option>{SIZE_CODES.map((s) => <option key={s.code} value={s.code}>{s.label}</option>)}</Select></Field>
                  <Field label="Suffix"><Input value={cb.suffix} onChange={(e) => setCb({ ...cb, suffix: e.target.value })} placeholder="e.g. RF" /></Field>
                  <div className="flex flex-col justify-end gap-1.5">
                    <p className="truncate rounded-lg bg-surface px-3 py-2 font-mono text-sm font-semibold text-ink">{builderCode || <span className="text-xs font-normal text-muted">Pick a family</span>}</p>
                    <Button size="sm" variant="primary" disabled={!builderCode} onClick={() => { set('code', builderCode); setBuilder(false); }}>Use this code</Button>
                  </div>
                </div>
              )}
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Category">
                  <Select value={f.category || ''} onChange={(e) => { set('category', e.target.value); set('sub_type', ''); setCustomSub(false); }}>
                    {categories.map((c) => <option key={c}>{c}</option>)}
                  </Select>
                </Field>
                <Field label="Product family" hint="The sub-type, e.g. Gate Valve">
                  {customSub || subtypes.length === 0 ? (
                    <div className="flex gap-1.5">
                      <Input value={f.sub_type || ''} onChange={(e) => set('sub_type', e.target.value)} placeholder="Type a family" />
                      {subtypes.length > 0 && <Button size="icon" variant="ghost" aria-label="Pick from list" onClick={() => { setCustomSub(false); set('sub_type', ''); }}><X /></Button>}
                    </div>
                  ) : (
                    <Select value={f.sub_type || ''} onChange={(e) => (e.target.value === '__custom' ? (setCustomSub(true), set('sub_type', '')) : set('sub_type', e.target.value))}>
                      <option value="">— Select —</option>{subtypes.map((s) => <option key={s}>{s}</option>)}<option value="__custom">Other (type it)…</option>
                    </Select>
                  )}
                </Field>
                <Field label="Brand / manufacturer"><Input value={f.brand || ''} onChange={(e) => set('brand', e.target.value)} placeholder="e.g. Velan" /></Field>
                {more && <Field label="Model number"><Input value={f.model_number || ''} onChange={(e) => set('model_number', e.target.value)} disabled={!ready} /></Field>}
              </div>
              {more && <>
                <Field label="Short description" hint="One line, shown on the product card"><Input value={f.short_description || ''} onChange={(e) => set('short_description', e.target.value)} maxLength={160} disabled={!ready} /></Field>
                <Field label="Product description"><Textarea value={f.description || ''} onChange={(e) => set('description', e.target.value)} rows={4} /></Field>
              </>}
            </div>
          </Card>

          <Card>
            <CardHeader title="Specification" subtitle={more && "ASTM, ASME, API, ANSI, AWWA, DIN, ISO and Saudi Aramco standards are suggested as you type"} />
            <div className="grid gap-4 p-5 sm:grid-cols-2">
              <Field label="Material">
                <Select value={matChoice} onChange={(e) => setMatChoice(e.target.value)}>{MATERIALS.map((m) => <option key={m}>{m}</option>)}<option value="Other">Other…</option></Select>
              </Field>
              {matChoice === 'Other' && <Field label="Material name" required><Input value={otherMat} onChange={(e) => setOtherMat(e.target.value)} placeholder="e.g. Duplex 2205" /></Field>}
              <Field label="Size / diameter"><Input value={f.size || ''} onChange={(e) => set('size', e.target.value)} placeholder='e.g. 2" or DN50' /></Field>
              {more && <>
              <Suggest label="Pressure rating" value={f.pressure_rating} onChange={(v) => set('pressure_rating', v)} list={PRESSURE_RATINGS} disabled={!ready} />
              <Suggest label="Connection type" value={f.connection_type} onChange={(v) => set('connection_type', v)} list={CONNECTION_TYPES} disabled={!ready} />
              <Suggest label="End connection" value={f.end_connection} onChange={(v) => set('end_connection', v)} list={END_CONNECTIONS} disabled={!ready} />
              <Suggest label="Standard / specification" value={f.standard} onChange={(v) => set('standard', v)} list={STANDARDS} disabled={!ready} />
              <Suggest label="Coating / finish" value={f.coating} onChange={(v) => set('coating', v)} list={COATINGS} disabled={!ready} />
              <Suggest label="Country of origin" value={f.origin} onChange={(v) => set('origin', v)} list={ORIGINS} disabled={!ready} />
              </>}
            </div>
            {more && <div className="border-t border-line p-5">
              <div className="mb-2 flex items-center gap-2">
                <h4 className="text-sm font-semibold text-ink">More specifications</h4>
                <span className="text-xs text-muted">Any field this category needs</span>
                <Button size="sm" variant="outline" className="ms-auto" disabled={!ready} onClick={() => setSpecs([...specs, { key: '', value: '' }])}><Plus />Add field</Button>
              </div>
              <datalist id="spec-keys">{specKeysFor(f.category).map((k) => <option key={k} value={k} />)}</datalist>
              {specs.length === 0 ? <p className="text-xs text-muted">Suggested for {f.category || 'this category'}: {specKeysFor(f.category).join(', ')}.</p> : (
                <div className="grid gap-2">
                  {specs.map((s, i) => (
                    <div key={i} className="flex gap-2">
                      <Input aria-label="Field name" list="spec-keys" value={s.key} placeholder="Name, e.g. Seat" onChange={(e) => setSpecs(specs.map((x, j) => (j === i ? { ...x, key: e.target.value } : x)))} className="w-2/5" />
                      <Input aria-label="Value" value={s.value} placeholder="Value, e.g. PTFE" onChange={(e) => setSpecs(specs.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)))} />
                      <Button size="icon" variant="ghost" aria-label="Remove field" onClick={() => setSpecs(specs.filter((_, j) => j !== i))}><Trash2 /></Button>
                    </div>
                  ))}
                </div>
              )}
            </div>}
          </Card>

          <Card>
            <CardHeader title="Price & stock" />
            <div className="grid gap-4 p-5 sm:grid-cols-3">
              <Field label="Selling price (SAR)"><Input type="number" step="0.01" min="0" value={f.price ?? ''} onChange={(e) => set('price', e.target.value === '' ? null : (e.target.value as unknown as number))} /></Field>
              <Field label="Unit of measurement"><Select value={f.unit || 'PCS'} onChange={(e) => set('unit', e.target.value)}>{[...new Set([...UNITS, f.unit || 'PCS'])].map((u) => <option key={u}>{u}</option>)}</Select></Field>
              <Field label="Min. qty" hint="Shows it under Low stock"><Input type="number" min="0" value={f.min_qty ?? ''} onChange={(e) => set('min_qty', e.target.value as unknown as number)} /></Field>
              {ready && <Checkbox className="sm:col-span-3" checked={f.show_price !== false} onChange={(v) => set('show_price', v)} label="Show the price on the product card" />}
              {more && perms.isAdmin && (links.isError || suppliers.isError ? <p className="text-xs text-muted sm:col-span-3">Supplier and purchase price need the suppliers database update (Settings → Database setup).</p> : <>
                <Field label="Supplier" hint="Admins only">
                  <Select value={sup.supplierId} onChange={(e) => setSupplier({ ...sup, supplierId: e.target.value })}>
                    <option value="">— None —</option>{(suppliers.data || []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                  </Select>
                </Field>
                <Field label="Purchase price (SAR)" hint="Admins only"><Input type="number" step="0.01" min="0" disabled={!sup.supplierId} value={sup.price ?? ''} onChange={(e) => setSupplier({ ...sup, price: num(e.target.value) })} /></Field>
                <Field label="Supplier's item code"><Input disabled={!sup.supplierId} value={sup.code ?? ''} onChange={(e) => setSupplier({ ...sup, code: e.target.value || null })} /></Field>
              </>)}
            </div>
            <div className="border-t border-line p-5">
              {product ? (
                <div className="flex flex-wrap items-center gap-3">
                  {COMPANIES.map((c) => {
                    const n = qtyOf(product, c), r = reservedOf(reserved, product.id, c), other = stockElsewhere(storeStock([product]).per, c);
                    return (
                      <button key={c} type="button" aria-pressed={co === c} title={`Show products in stock at ${COMPANY_NAMES[c]}`}
                        onClick={() => { setCo(co === c ? '' : c); document.getElementById('similar-products')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }}
                        className={`min-w-32 rounded-xl border px-3 py-2 text-start hover:bg-surface-2 ${co === c ? 'border-gold ring-1 ring-gold' : 'border-line'}`}>
                        <span className="block truncate text-[11px] font-semibold text-muted">{COMPANY_NAMES[c]}</span>
                        <span className={`block text-lg font-semibold tabular ${n ? 'text-ink' : 'text-bad'}`}>{n}</span>
                        <span className="block text-[11px] text-muted tabular">{r > 0 ? <><span className="font-semibold text-warn">{r} reserved</span> · {Math.max(0, n - r)} available</> : other ? `None · ${other.qty} at ${COMPANY_NAMES[other.co]}` : `${n} available`}</span>
                      </button>
                    );
                  })}
                  <div className="min-w-24 rounded-xl bg-surface-2 px-3 py-2"><p className="text-[11px] font-semibold text-muted">Total</p><p className="text-lg font-semibold text-ink tabular">{storeStock([product]).total}</p><p className="text-[11px] text-muted tabular">{Math.max(0, storeStock([product]).total - reservedOf(reserved, product.id))} available</p></div>
                  <Button className="ms-auto" onClick={() => open({ kind: 'stock-update', id: product.id })}><Boxes />Update stock</Button>
                  <p className="basis-full text-xs text-muted">Stock changes go through Update stock, so each one is recorded as a stock movement. Pick a company to list what is in stock there.</p>
                </div>
              ) : (
                <div className="grid grid-cols-3 gap-3">
                  {COMPANIES.map((co) => (
                    <Field key={co} label={`Opening stock · ${COMPANY_NAMES[co]}`}>
                      <Input type="number" min="0" value={f[`qty_${co}`] ?? 0} onChange={(e) => set(`qty_${co}`, e.target.value as unknown as number)} />
                    </Field>
                  ))}
                </div>
              )}
            </div>
          </Card>

          <Card>
            <CardHeader title="Images & documents" subtitle={ready ? 'Library photos are linked, not uploaded again' : 'Only the main image is saved until database update 012'} />
            <div className="p-5"><ImageManager images={images} onChange={setImages} docs={docs} onDocs={setDocs} savedDocs={savedDocs} /></div>
          </Card>
          {!more && <Button variant="outline" className="justify-self-start" onClick={() => setMore(true)}><ChevronDown />More fields: specifications, descriptions, supplier, similar products</Button>}
          {more && <SimilarProducts self={product} draft={draft} products={products} picks={picks} onChange={setPicks} co={co} onCo={setCo} ready={cardsReady} />}
          <div className="flex justify-end gap-2">
            <Button onClick={leave}>Cancel</Button>
            <Button variant="primary" loading={saving} onClick={() => void submit()}>{product ? 'Save changes' : 'Add product'}</Button>
          </div>
        </div>

        <aside className="grid gap-2 lg:sticky lg:top-24">
          <p className="flex items-center gap-1.5 text-xs font-semibold text-muted"><Eye className="size-3.5" />Live preview</p>
          <PreviewCard p={draft} items={cardItems} slides={slides} threshold={settings?.lowStockThreshold ?? 10} onView={product && !product.archived_at ? () => window.open(`/sheet/${product.id}?co=${perms.companies[0] || 'bv'}`, '_blank', 'noopener') : undefined} />
        </aside>
      </div>
      <Dialog open={sizeAsk !== null} onOpenChange={(o) => !o && setSizeAsk(null)} size="sm" title="Add another size"
        description={product ? 'Opens a new product with these details, the new size in the name and the next item code.' : 'Saves this product, then opens a copy with the new size in the name and the next item code.'}
        footer={<><Button onClick={() => setSizeAsk(null)}>Cancel</Button><Button variant="primary" loading={saving} onClick={confirmSize}>Continue</Button></>}>
        <Field label="New size" hint={f.size ? `This one is ${f.size}` : 'This product has no size yet, so the name stays as it is'}>
          <Input value={sizeAsk || ''} onChange={(e) => setSizeAsk(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && confirmSize()} placeholder='e.g. 1" x 1/2"' list="size-labels" autoFocus />
          <datalist id="size-labels">{SIZE_CODES.map((c) => <option key={c.code} value={c.label} />)}</datalist>
        </Field>
      </Dialog>
    </div>
  );
}

function Suggest({ label, value, onChange, list, disabled }: { label: string; value?: string | null; onChange(v: string): void; list: string[]; disabled?: boolean }) {
  const id = `sg-${label.replace(/\W+/g, '-').toLowerCase()}`;
  return (
    <Field label={label}>
      <Input list={id} value={value || ''} onChange={(e) => onChange(e.target.value)} disabled={disabled} />
      <datalist id={id}>{list.map((v) => <option key={v} value={v} />)}</datalist>
    </Field>
  );
}

/** The product card as customers and staff will see it, from the unsaved values. */
export function PreviewCard({ p, items = [p], slides, threshold, onView }: { p: Product; items?: Product[]; slides?: Slide[]; threshold: number; onView?(): void }) {
  const facts = [['Brand', p.brand], ['Material', p.material], ['Size', p.size]].filter(([, v]) => v);
  return (
    <Card className="overflow-hidden">
      <CardSlides slides={slides ?? cardSlides([p])} className="aspect-[4/3]" />
      <div className="grid gap-2 p-4">
        <div>
          <p className="line-clamp-2 text-[15px] font-semibold text-ink">{p.name || 'Product name'}</p>
          <p className="font-mono text-xs text-muted">{p.code || 'SKU'}</p>
        </div>
        {facts.length > 0 && <dl className="flex flex-wrap gap-1.5">{facts.map(([k, v]) => <Badge key={k} tone={k === 'Material' ? 'gold' : 'neutral'}><span className="sr-only">{k}: </span>{v}</Badge>)}</dl>}
        {p.short_description && <p className="line-clamp-2 text-sm text-ink-2">{p.short_description}</p>}
        <div className="flex items-center justify-between gap-2">
          <StockBadge p={p} threshold={threshold} />
          <StockSummary items={items} title={items.length > 1 ? `${p.name || 'Product'} + ${items.length - 1} similar` : p.name || 'Product'} className="text-xs" />
        </div>
        {p.show_price !== false && <p className="text-lg font-semibold text-ink tabular">{p.price != null && String(p.price) !== '' ? formatSAR(Number(p.price)) : 'Price on request'}</p>}
        <Button variant="primary" className="w-full" disabled={!onView} onClick={onView}>View product</Button>
      </div>
    </Card>
  );
}
