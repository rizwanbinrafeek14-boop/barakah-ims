import { useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { ArchiveRestore, Boxes, Hash, ListPlus, PackageX } from 'lucide-react';
import { Button, Card, CardHeader, EmptyState, Field, Input, PageHeader, Select, Skeleton, Textarea } from '@/components/ui';
import { NotSetUpError, qk, useDocuments, useInvalidate, useProductImages, useProducts, useReserved, useSettings } from '@/data/queries';
import { saveProduct, setArchived, type DocDraft, type ProductInput } from '@/data/mutations';
import { CATEGORIES, MATERIALS, UNITS, isCatEnabled, subtypesFor } from '@/domain/catalogue';
import { nextSequenceCode } from '@/domain/codes';
import { COMPANY_NAMES } from '@/domain/companies';
import { mainImage, withoutFields012, type ImageDraft } from '@/domain/productSpec';
import { qtyOf, reservedOf, stockElsewhere, storeStock } from '@/domain/stock';
import { COMPANIES, type Product } from '@/domain/types';
import { useAuth } from '@/lib/auth';
import { useUI } from '@/lib/ui-store';
import { errMsg } from '@/lib/utils';
import { ImageManager } from './ImageManager';
import { QuickAdd } from './QuickAdd';
import { BrandPicker } from './BrandPicker';
import type { QuickShared } from '@/domain/quickAdd';

const empty: ProductInput = {
  name: '', code: '', material: 'CS', category: 'Valves', sub_type: '', unit: 'PCS', size: '', brand: '', description: '',
  price: null, qty_bv: 0, qty_is: 0, qty_sw: 0, min_qty: 10, photo_url: null,
  model_number: '', short_description: '', pressure_rating: '', connection_type: '', end_connection: '', standard: '', coating: '', origin: '',
  specs: {}, show_price: true,
};
/** What other pages hand to /products/new: `preset` opens the full form (e.g. from an enquiry line), `family` the line page filled in. */
export type EditorState = { preset?: Partial<Product>; family?: Partial<QuickShared> };

const text = (v: string | null | undefined) => v?.trim() || null;
const num = (v: unknown) => (v == null || v === '' ? null : Number(v));

export default function ProductEditorPage() {
  const { id } = useParams();
  const nav = useNavigate();
  const state = (useLocation().state || {}) as EditorState;
  const [params] = useSearchParams();
  const { data: products = [], isLoading } = useProducts({ withArchived: true });
  const product = id ? products.find((p) => p.id === id) : undefined;
  if (id && isLoading) return <div className="grid gap-4"><Skeleton className="h-40" /><Skeleton className="h-96" /></div>;
  if (!id && !state.preset && !params.has('full')) return <QuickAdd start={state.family} />; // a new product starts line by line; ?full=1 is the full form
  if (id && !product) return <EmptyState icon={PackageX} title="Product not found" description="It may have been deleted." action={<Button onClick={() => nav('/products')}>Back to products</Button>} />;
  return <Editor key={id || `new-${state.preset?.name || ''}`} product={product} state={state} />;
}

function Editor({ product, state }: { product?: Product; state: EditorState }) {
  const nav = useNavigate();
  const { profile } = useAuth();
  const { open } = useUI();
  const invalidate = useInvalidate();
  const { data: products = [] } = useProducts({ withArchived: true });
  const { data: settings } = useSettings();
  const imagesQ = useProductImages(product?.id);
  const ready = !(imagesQ.error instanceof NotSetUpError); // database update 012 has been run
  const { data: allDocs = [] } = useDocuments();
  const reserved = useReserved();

  // fields no longer on this form (specs, model number, supplier…) keep their saved values
  const [f, setF] = useState<ProductInput>(() => {
    const base = product ? (({ id: _i, created_at: _c, updated_at: _u, created_by: _b, ...rest }) => (void _i, void _c, void _u, void _b, rest))(product) : state.preset;
    return { ...empty, ...base, card_id: undefined } as ProductInput; // the card is changed from the card's own window
  });
  const knownMat = !f.material || (settings?.materials ?? MATERIALS).includes(f.material);
  const [otherMat, setOtherMat] = useState(knownMat ? '' : f.material || '');
  const [matChoice, setMatChoice] = useState(knownMat ? f.material || 'CS' : 'Other');
  const [images, setImages] = useState<ImageDraft[]>(f.photo_url ? [{ kind: 'gallery', file_url: f.photo_url, photo_id: null }] : []);
  const [docs, setDocs] = useState<DocDraft[]>([]);
  const [saving, setSaving] = useState(false);

  // The saved image list replaces the photo_url stand-in once it loads.
  useEffect(() => {
    if (imagesQ.data?.length) setImages(imagesQ.data.map(({ kind, file_url, photo_id }) => ({ kind, file_url, photo_id })));
  }, [imagesQ.data]);

  const set = <K extends keyof ProductInput>(k: K, v: ProductInput[K]) => setF((s) => ({ ...s, [k]: v }));
  const material = matChoice === 'Other' ? otherMat.trim() : matChoice;
  const families = useMemo(() => [...new Set([...subtypesFor(f.category), ...products.filter((p) => p.category === f.category && p.sub_type).map((p) => p.sub_type!.trim())])].sort(), [products, f.category]);
  const categories = useMemo(() => {
    const m = settings?.catMatrix || {};
    const list = CATEGORIES.filter((c) => !material || isCatEnabled(m, material, c));
    if (f.category && !list.includes(f.category)) list.push(f.category);
    return list;
  }, [settings?.catMatrix, material, f.category]);
  const others = products.filter((p) => p.id !== product?.id);
  const duplicateCode = !!f.code && others.some((p) => (p.code || '').trim().toLowerCase() === f.code!.trim().toLowerCase());
  const genSequence = () => {
    const r = nextSequenceCode({ material, category: f.category || '', subtype: f.sub_type || '', size: f.size || '' }, others.map((p) => p.code));
    if (!r) { toast.error('Pick a material, category and sub-category first'); return; }
    set('code', r.code);
  };
  const savedDocs = product ? allDocs.filter((d) => d.product_id === product.id) : [];
  const leave = () => (window.history.state?.idx > 0 ? nav(-1) : nav('/products'));

  const submit = async () => {
    if (!f.name.trim()) { toast.error('Product name is required'); return; }
    if (matChoice === 'Other' && !otherMat.trim()) { toast.error('Type the material name'); return; }
    if (duplicateCode) { toast.error('Another product already uses this SKU'); return; }
    setSaving(true);
    try {
      let input: ProductInput = {
        ...f, name: f.name.trim(), code: text(f.code), material: material || null, sub_type: text(f.sub_type), size: text(f.size), brand: text(f.brand),
        description: text(f.description), price: num(f.price), min_qty: Number(f.min_qty) || 0,
        qty_bv: Number(f.qty_bv) || 0, qty_is: Number(f.qty_is) || 0, qty_sw: Number(f.qty_sw) || 0,
      };
      if (!ready) input = withoutFields012(input);
      const firstNew = images.find((i) => i.kind === 'gallery')?.file;
      const saved = await saveProduct(ready ? input : { ...input, photo_url: firstNew ? null : mainImage(images) }, {
        id: product?.id, userId: profile?.id, docFiles: docs, ...(ready ? { images } : { photoFile: firstNew }),
      });
      await invalidate(qk.products, qk.movements, qk.documents, qk.productImages, qk.photos);
      toast.success(product ? 'Product saved' : 'Product added', { description: saved.name });
      if (saved.warning) toast.warning('Opening stock not recorded, so it was left at 0', { description: saved.warning, duration: 15000 });
      leave();
    } catch (e) {
      toast.error('Could not save product', { description: errMsg(e) });
    } finally { setSaving(false); }
  };

  const restore = async () => {
    if (!product) return;
    try { await setArchived(product, false); await invalidate(qk.products); toast.success('Restored', { description: product.name }); }
    catch (e) { toast.error('Could not restore', { description: errMsg(e) }); }
  };

  return (
    <div className="grid gap-5">
      <PageHeader title={product ? 'Edit product' : 'New product'}
        subtitle={product ? <>{product.name}{product.code && <span className="ms-2 font-mono">{product.code}</span>}</> : 'One product with photos and documents.'}
        actions={<>
          {!product && !state.preset && <Button variant="ghost" onClick={() => nav('/products/new')} title="Several sizes of one sub-category at once"><ListPlus />Line by line</Button>}
          <Button onClick={leave}>Cancel</Button>
          <Button variant="primary" loading={saving} onClick={() => void submit()}>{product ? 'Save changes' : 'Add product'}</Button>
        </>} />

      {!ready && <p role="status" className="rounded-2xl border border-warn/30 bg-warn-soft px-4 py-3 text-sm text-ink-2">Extra images need <b>database update 012</b> (Settings → Database setup). Until then only the main image is saved.</p>}
      {product?.archived_at && (
        <div role="status" className="flex flex-wrap items-center gap-3 rounded-2xl border border-line bg-surface-2 px-4 py-3 text-sm text-ink-2">
          <span className="flex-1">This product is archived: it is hidden from lists, the shop and pickers.</span>
          <Button size="sm" onClick={() => void restore()}><ArchiveRestore />Restore</Button>
        </div>
      )}

      <div className="mx-auto grid w-full max-w-4xl gap-5">
        <Card>
          <CardHeader title="Product information" />
          <div className="grid gap-4 p-5 sm:grid-cols-2">
            <Field label="Product name" required className="sm:col-span-2"><Input value={f.name} onChange={(e) => set('name', e.target.value)} placeholder='e.g. CS Gate Valve 150# 2"' autoFocus={!product} /></Field>
            <Field label="Category">
              <Select value={f.category || ''} onChange={(e) => { set('category', e.target.value); set('sub_type', ''); }}>{categories.map((c) => <option key={c}>{c}</option>)}</Select>
            </Field>
            <Field label="Sub-category (family)" hint="Pick or type, e.g. Gate Valve">
              <Input value={f.sub_type || ''} onChange={(e) => set('sub_type', e.target.value)} list="pe-families" placeholder="e.g. Gate Valve" />
              <datalist id="pe-families">{families.map((x) => <option key={x} value={x} />)}</datalist>
            </Field>
            <Field label="Material">
              <Select value={matChoice} onChange={(e) => setMatChoice(e.target.value)}>{(settings?.materials ?? MATERIALS).map((m) => <option key={m}>{m}</option>)}<option value="Other">Other…</option></Select>
            </Field>
            {matChoice === 'Other' && <Field label="Material name" required><Input value={otherMat} onChange={(e) => setOtherMat(e.target.value)} placeholder="e.g. Duplex 2205" /></Field>}
            <Field label="Size"><Input value={f.size || ''} onChange={(e) => set('size', e.target.value)} placeholder='e.g. 2" or DN50' /></Field>
            <Field label="Brand"><BrandPicker value={f.brand || ''} onChange={(v) => set('brand', v)} material={material || ''} used={products.filter((p) => !material || p.material === material).map((p) => p.brand)} placeholder="Optional" /></Field>
            <Field label="SKU / item code" error={duplicateCode ? 'Another product already uses this SKU' : undefined}>
              <div className="flex gap-1.5">
                <Input value={f.code || ''} onChange={(e) => set('code', e.target.value.toUpperCase())} placeholder="e.g. CSGV40-009" className="font-mono" />
                <Button variant="outline" onClick={genSequence} title="Next code in your existing sequence"><Hash />Next</Button>
              </div>
            </Field>
            <Field label="Description" className="sm:col-span-2"><Textarea value={f.description || ''} onChange={(e) => set('description', e.target.value)} rows={3} /></Field>
          </div>
        </Card>

        <Card>
          <CardHeader title="Price & stock" />
          <div className="grid gap-4 p-5 sm:grid-cols-2">
            <Field label="Selling price (SAR)"><Input type="number" step="0.01" min="0" value={f.price ?? ''} onChange={(e) => set('price', e.target.value === '' ? null : (e.target.value as unknown as number))} /></Field>
            <Field label="Unit"><Select value={f.unit || 'PCS'} onChange={(e) => set('unit', e.target.value)}>{[...new Set([...UNITS, f.unit || 'PCS'])].map((u) => <option key={u}>{u}</option>)}</Select></Field>
          </div>
          <div className="border-t border-line p-5">
            {product ? (
              <div className="flex flex-wrap items-center gap-3">
                {COMPANIES.map((c) => {
                  const n = qtyOf(product, c), r = reservedOf(reserved, product.id, c), other = stockElsewhere(storeStock([product]).per, c);
                  return (
                    <div key={c} className="min-w-32 rounded-xl border border-line px-3 py-2">
                      <span className="block truncate text-[11px] font-semibold text-muted">{COMPANY_NAMES[c]}</span>
                      <span className={`block text-lg font-semibold tabular ${n ? 'text-ink' : 'text-bad'}`}>{n}</span>
                      <span className="block text-[11px] text-muted tabular">{r > 0 ? <><span className="font-semibold text-warn">{r} reserved</span> · {Math.max(0, n - r)} available</> : other ? `None · ${other.qty} at ${COMPANY_NAMES[other.co]}` : `${n} available`}</span>
                    </div>
                  );
                })}
                <div className="min-w-24 rounded-xl bg-surface-2 px-3 py-2"><p className="text-[11px] font-semibold text-muted">Total</p><p className="text-lg font-semibold text-ink tabular">{storeStock([product]).total}</p><p className="text-[11px] text-muted tabular">{Math.max(0, storeStock([product]).total - reservedOf(reserved, product.id))} available</p></div>
                <Button className="ms-auto" onClick={() => open({ kind: 'stock-update', id: product.id })}><Boxes />Update stock</Button>
                <p className="basis-full text-xs text-muted">Stock changes go through Update stock, so each one is recorded as a stock movement.</p>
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
          <CardHeader title="Photos & documents" subtitle={ready ? 'Library photos are linked, not uploaded again' : 'Only the main image is saved until database update 012'} />
          <div className="p-5"><ImageManager images={images} onChange={setImages} docs={docs} onDocs={setDocs} savedDocs={savedDocs} /></div>
        </Card>
        <div className="flex justify-end gap-2">
          <Button onClick={leave}>Cancel</Button>
          <Button variant="primary" loading={saving} onClick={() => void submit()}>{product ? 'Save changes' : 'Add product'}</Button>
        </div>
      </div>
    </div>
  );
}
