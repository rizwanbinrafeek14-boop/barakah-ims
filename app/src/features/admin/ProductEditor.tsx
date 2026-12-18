import { useMemo, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { toast } from 'sonner';
import { Check, ImageOff, ImageUp, Images, Pencil, Replace, Trash2, X } from 'lucide-react';
import { Button, Card, Dialog, EmptyState, Field, Input, PageHeader, SearchInput, Select, Skeleton } from '@/components/ui';
import { FindBar } from '@/components/FindBar';
import { GroupCard } from '@/features/shop/Shop';
import { EMPTY_FIND, matchesFind, type FindQuery } from '@/domain/find';
import { groupProducts, type ShopGroup } from '@/domain/shop';
import { CATEGORIES, MATERIALS, subtypesFor } from '@/domain/catalogue';
import { batches, planEdit, planRename, rangeIds, type Change, type EditField, type EditSpec } from '@/domain/productEdit';
import { formatNum, formatSAR } from '@/domain/money';
import { useInvalidate, usePhotoLibrary, useProducts, useSettings, qk } from '@/data/queries';
import { bulkUpdateProducts, uploadPublic } from '@/data/mutations';
import { logActivity } from '@/lib/auth';
import { cn, errMsg } from '@/lib/utils';
import { BulkDeleteDialog } from '@/features/inventory/BulkDeleteDialog';
import { BrandPicker } from '@/features/products/BrandPicker';
import type { Product } from '@/domain/types';

const PAGE = 60;
const LABEL: Record<EditField, string> = { photo_url: 'Cover image', category: 'Category', sub_type: 'Sub-category', material: 'Material', brand: 'Brand', price: 'Price' };
const uniq = (xs: (string | null)[]) => [...new Set(xs.map((x) => x?.trim()).filter(Boolean) as string[])].sort((a, b) => a.localeCompare(b));

export default function ProductEditor() {
  const { data: products = [], isLoading } = useProducts();
  const [find, setFind] = useState<FindQuery>(EMPTY_FIND);
  // Products → Select and Shop → Edit open this page with their products already picked
  const picked = (useLocation().state as { ids?: string[] } | null)?.ids;
  const [sel, setSel] = useState<Set<string>>(() => new Set(picked));
  const [shown, setShown] = useState(PAGE);
  const [edit, setEdit] = useState(false);
  const [rename, setRename] = useState(false);
  const [del, setDel] = useState(false);
  const last = useRef<string | null>(null);
  const shift = useRef(false);

  const list = useMemo(() => products.filter((p) => matchesFind(p, find)).sort((a, b) => a.name.localeCompare(b.name)), [products, find]);
  // Each product is its own card (flat, no grouping); the family key powers "Add same items".
  const cardOf = useMemo(() => new Map(products.map((p) => [p.id, groupProducts([p])[0]])), [products]);
  const familyOf = useMemo(() => { const m = new Map<string, string>(); groupProducts(products).forEach((g) => g.variants.forEach((v) => m.set(v.id, g.key))); return m; }, [products]);
  const selected = useMemo(() => products.filter((p) => sel.has(p.id)), [products, sel]);

  const toggle = (id: string) => setSel((s) => {
    const n = new Set(s);
    if (shift.current && last.current && last.current !== id) rangeIds(list, last.current, id).forEach((x) => n.add(x));
    else if (n.has(id)) n.delete(id); else n.add(id);
    last.current = id;
    return n;
  });
  const addSame = () => { const keys = new Set(selected.map((p) => familyOf.get(p.id))); setSel(new Set([...sel, ...products.filter((p) => keys.has(familyOf.get(p.id))).map((p) => p.id)])); };

  return (
    <>
      <PageHeader title="Bulk edit" subtitle="Tap products to select them, then change cover image, category and more in one go."
        actions={<Button onClick={() => setRename(true)}><Replace />Rename everywhere</Button>} />
      <FindBar products={products} value={find} onSearch={(q) => { setFind(q); setShown(PAGE); }} />

      <div className="sticky top-[72px] z-10 mb-4 flex flex-wrap items-center gap-2 rounded-2xl border border-line bg-surface/95 px-3 py-2 shadow-card backdrop-blur">
        <span className={cn('text-sm font-semibold tabular', sel.size ? 'text-gold-ink' : 'text-muted')}>{sel.size ? `${formatNum(sel.size)} selected` : `${formatNum(list.length)} products · tap to select`}</span>
        <Button size="sm" variant="ghost" onClick={() => setSel(new Set([...sel, ...list.map((p) => p.id)]))} disabled={!list.length}>Select all {formatNum(list.length)}</Button>
        {sel.size > 0 && <Button size="sm" variant="ghost" onClick={addSame} title="Also select every size and brand of the selected items">Add same items</Button>}
        {sel.size > 0 && <Button size="sm" variant="ghost" onClick={() => setSel(new Set())}><X />Clear</Button>}
        <Button size="sm" variant="danger" className="ms-auto" disabled={!sel.size} onClick={() => setDel(true)}><Trash2 />Delete {sel.size || ''}</Button>
        <Button size="sm" variant="primary" disabled={!sel.size} onClick={() => setEdit(true)}><Pencil />Edit {sel.size || ''}</Button>
      </div>
      <p className="mb-3 hidden text-xs text-muted lg:block">Tip: hold Shift and click to select everything between two products.</p>

      {isLoading ? (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(140px,1fr))] gap-3">{Array.from({ length: 12 }).map((_, i) => <Skeleton key={i} className="h-48 rounded-2xl" />)}</div>
      ) : !list.length ? (
        <Card><EmptyState icon={Pencil} title="No products match" description="Try another search or clear the filters." /></Card>
      ) : (
        <>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(140px,1fr))] gap-3">
            {list.slice(0, shown).map((p) => {
              const on = sel.has(p.id);
              return (
                <div key={p.id} className={cn('relative rounded-2xl transition-shadow', on && 'ring-2 ring-gold ring-offset-2 ring-offset-bg')}
                  onClickCapture={(e) => { shift.current = e.shiftKey; }}>
                  <GroupCard g={cardOf.get(p.id) as ShopGroup} manage inCart={false} onAdd={() => {}} onOpen={() => toggle(p.id)} />
                  <span aria-hidden className={cn('pointer-events-none absolute start-2 top-2 grid size-6 place-items-center rounded-full border-2 shadow-sm', on ? 'border-gold bg-gold text-white' : 'border-white bg-surface/80')}>
                    {on && <Check className="size-3.5" strokeWidth={3} />}
                  </span>
                </div>
              );
            })}
          </div>
          {shown < list.length && <div className="mt-6 flex justify-center"><Button onClick={() => setShown((n) => n + PAGE)}>Show more · {formatNum(list.length - shown)} left</Button></div>}
        </>
      )}

      {edit && <EditDialog items={selected} all={products} onClose={() => setEdit(false)} onDone={() => { setEdit(false); setSel(new Set()); }} />}
      {rename && <RenameDialog all={products} onClose={() => setRename(false)} />}
      <BulkDeleteDialog items={selected} open={del} onOpenChange={setDel} onDone={() => setSel(new Set())} />
    </>
  );
}

/** Saves the changes, logs them, and offers Undo for 10 seconds. */
function useApply() {
  const invalidate = useInvalidate();
  return async (changes: Change[], what: string) => {
    for (const b of batches(changes, 'after')) await bulkUpdateProducts(b.ids, b.patch);
    logActivity('product_edit', `${what} · ${changes.length} products`);
    await invalidate(qk.products);
    toast.success(`Updated ${formatNum(changes.length)} products`, {
      duration: 10000,
      action: { label: 'Undo', onClick: async () => {
        try {
          for (const b of batches(changes, 'before')) await bulkUpdateProducts(b.ids, b.patch);
          logActivity('product_edit', `Undid: ${what} · ${changes.length} products`);
          await invalidate(qk.products); toast.success('Change undone');
        } catch (e) { toast.error('Undo failed', { description: errMsg(e) }); }
      } },
    });
  };
}

type PhotoMode = 'keep' | 'upload' | 'library' | 'remove';

function EditDialog({ items, all, onClose, onDone }: { items: Product[]; all: Product[]; onClose(): void; onDone(): void }) {
  const { data: settings } = useSettings();
  const apply = useApply();
  const { data: photos = [] } = usePhotoLibrary();
  const [photoMode, setPhotoMode] = useState<PhotoMode>('keep');
  const [file, setFile] = useState<File | null>(null);
  const [libUrl, setLibUrl] = useState('');
  const [libQ, setLibQ] = useState('');
  const [cat, setCat] = useState('');
  const [sub, setSub] = useState('');
  const [mat, setMat] = useState('');
  const [brand, setBrand] = useState('');
  const [priceMode, setPriceMode] = useState<'' | 'set' | 'pct'>('');
  const [price, setPrice] = useState('');
  const [preview, setPreview] = useState<Change[] | null>(null);
  const [busy, setBusy] = useState(false);

  const categories = uniq([...CATEGORIES, ...all.map((p) => p.category)]);
  const subs = uniq([...subtypesFor(cat || items[0]?.category), ...all.filter((p) => !cat || p.category === cat).map((p) => p.sub_type)]);
  // the selected products' material when they all share one, so the brand choices fit them
  const sharedMat = new Set(items.map((p) => p.material || '')).size === 1 ? items[0]?.material || '' : '';
  const libList = photos.filter((ph) => !libQ || `${ph.name} ${ph.category ?? ''}`.toLowerCase().includes(libQ.toLowerCase())).slice(0, 60);

  const next = async () => {
    const spec: EditSpec = {};
    if (cat) spec.category = cat;
    if (sub.trim()) spec.sub_type = sub.trim();
    if (mat) spec.material = mat;
    if (brand.trim()) spec.brand = brand.trim();
    if (priceMode) {
      const n = Number(price);
      if (price.trim() === '' || !Number.isFinite(n) || (priceMode === 'set' && n < 0)) { toast.error(priceMode === 'set' ? 'Price must be a number, 0 or more' : 'Enter a % like 10 or -5'); return; }
      spec.price = { mode: priceMode, value: n };
    }
    if (photoMode === 'remove') spec.photo_url = null;
    if (photoMode === 'library') { if (!libUrl) { toast.error('Pick a photo from the library'); return; } spec.photo_url = libUrl; }
    if (photoMode === 'upload') {
      if (!file) { toast.error('Choose a photo to upload'); return; }
      setBusy(true);
      try { spec.photo_url = await uploadPublic('product-images', `products/${Date.now()}.${file.name.split('.').pop() || 'jpg'}`, file); }
      catch (e) { toast.error('Upload failed', { description: errMsg(e) }); setBusy(false); return; }
      setBusy(false);
    }
    if (!Object.keys(spec).length) { toast.error('Choose at least one thing to change'); return; }
    const c = planEdit(items, spec);
    if (!c.length) { toast.info('Nothing to change: the selected products already have these values'); return; }
    setPreview(c);
  };

  const save = async () => {
    if (!preview) return;
    setBusy(true);
    try { await apply(preview, `Edited ${[...new Set(preview.flatMap((c) => Object.keys(c.after) as EditField[]))].map((k) => LABEL[k]).join(', ')}`); onDone(); }
    catch (e) { toast.error('Save failed', { description: errMsg(e) }); } finally { setBusy(false); }
  };

  if (preview) return <PreviewDialog changes={preview} busy={busy} onBack={() => setPreview(null)} onSave={save} onClose={onClose} />;

  const PhotoBtn = ({ m, icon, label }: { m: PhotoMode; icon: React.ReactNode; label: string }) => (
    <button type="button" onClick={() => setPhotoMode(m)} className={cn('flex h-9 items-center justify-center gap-1.5 rounded-lg border px-3 text-sm', photoMode === m ? 'border-ink bg-ink text-surface' : 'border-line text-ink-2 hover:border-line-strong')}>{icon}{label}</button>
  );

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} size="lg" title={`Edit ${formatNum(items.length)} product${items.length === 1 ? '' : 's'}`} description="Only what you set is changed. You'll see a preview before anything is saved."
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={busy} onClick={next}>Preview changes</Button></>}>
      <div className="grid gap-5">
        <section className="grid gap-2">
          <h3 className="text-sm font-medium text-ink">Cover image</h3>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <PhotoBtn m="keep" icon={null} label="Keep" />
            <PhotoBtn m="upload" icon={<ImageUp className="size-4" />} label="Upload" />
            <PhotoBtn m="library" icon={<Images className="size-4" />} label="Library" />
            <PhotoBtn m="remove" icon={<ImageOff className="size-4" />} label="Remove" />
          </div>
          {photoMode === 'upload' && (
            <label className="flex cursor-pointer items-center gap-3 rounded-xl border-2 border-dashed border-line p-3 hover:border-gold">
              {file ? <img src={URL.createObjectURL(file)} alt="" className="size-14 rounded-lg bg-white object-contain" /> : <ImageUp className="size-6 text-gold" />}
              <span className="text-sm text-ink-2">{file ? file.name : 'Choose a photo or take one'}</span>
              <input type="file" accept="image/*" className="sr-only" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
            </label>
          )}
          {photoMode === 'library' && (
            <div className="grid gap-2">
              <SearchInput value={libQ} onChange={setLibQ} placeholder={`Search ${photos.length} photos…`} />
              {photos.length ? (
                <div className="grid max-h-64 grid-cols-[repeat(auto-fill,minmax(76px,1fr))] gap-2 overflow-y-auto p-0.5">
                  {libList.map((ph) => (
                    <button key={ph.id} type="button" onClick={() => setLibUrl(ph.file_url)} title={ph.name}
                      className={cn('relative aspect-square overflow-hidden rounded-lg border bg-white', libUrl === ph.file_url ? 'border-gold ring-2 ring-gold' : 'border-line')}>
                      <img src={ph.file_url} alt={ph.name} loading="lazy" className="absolute inset-0 size-full object-contain p-1" />
                    </button>
                  ))}
                </div>
              ) : <p className="text-sm text-muted">The Photo Library is empty. Upload photos there first, or use Upload.</p>}
            </div>
          )}
        </section>

        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Category"><Select value={cat} onChange={(e) => setCat(e.target.value)}><option value="">Keep as is</option>{categories.map((c) => <option key={c}>{c}</option>)}</Select></Field>
          <Field label="Sub-category" hint="Pick one or type a new name">
            <Input list="pe-subs" value={sub} onChange={(e) => setSub(e.target.value)} placeholder="Keep as is" />
            <datalist id="pe-subs">{subs.map((s) => <option key={s} value={s} />)}</datalist>
          </Field>
          <Field label="Material"><Select value={mat} onChange={(e) => setMat(e.target.value)}><option value="">Keep as is</option>{(settings?.materials ?? MATERIALS).map((m) => <option key={m}>{m}</option>)}</Select></Field>
          <Field label="Brand">
            <BrandPicker value={brand} onChange={setBrand} material={mat || sharedMat} used={all.filter((p) => !(mat || sharedMat) || p.material === (mat || sharedMat)).map((p) => p.brand)} placeholder="Keep as is" />
          </Field>
          <Field label="Price">
            <Select value={priceMode} onChange={(e) => setPriceMode(e.target.value as typeof priceMode)}><option value="">Keep as is</option><option value="set">Set to (SAR)</option><option value="pct">Raise / lower by %</option></Select>
          </Field>
          {priceMode && <Field label={priceMode === 'set' ? 'New price (SAR)' : 'Change by % (e.g. 10 or -5)'}><Input type="number" step="0.01" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} /></Field>}
        </div>
      </div>
    </Dialog>
  );
}

function PreviewDialog({ changes, busy, onBack, onSave, onClose }: { changes: Change[]; busy: boolean; onBack(): void; onSave(): void; onClose(): void }) {
  const show = (k: EditField, v: unknown) => k === 'photo_url'
    ? (v ? <img src={String(v)} alt="" className="inline-block size-8 rounded bg-white object-contain align-middle" /> : <span className="text-muted">no photo</span>)
    : k === 'price' ? (v == null ? <span className="text-muted">—</span> : formatSAR(Number(v)))
    : (v ? String(v) : <span className="text-muted">—</span>);
  const fields = [...new Set(changes.flatMap((c) => Object.keys(c.after) as EditField[]))];
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} size="lg" title={`This will change ${formatNum(changes.length)} product${changes.length === 1 ? '' : 's'}`}
      description={`${fields.map((k) => LABEL[k]).join(', ')} · you can undo for 10 seconds after saving.`}
      footer={<><Button onClick={onBack}>Back</Button><Button variant="primary" loading={busy} onClick={onSave}><Check />Save {formatNum(changes.length)}</Button></>}>
      <div className="max-h-[55vh] divide-y divide-line overflow-y-auto rounded-xl border border-line">
        {changes.slice(0, 200).map((c) => (
          <div key={c.id} className="grid gap-1 p-3">
            <p className="truncate text-sm font-medium text-ink">{c.name}</p>
            {(Object.keys(c.after) as EditField[]).map((k) => (
              <p key={k} className="flex flex-wrap items-center gap-1.5 text-xs text-ink-2">
                <span className="w-24 shrink-0 text-muted">{LABEL[k]}</span>
                <span className="line-through decoration-muted/60">{show(k, c.before[k])}</span>→<span className="font-medium text-ink">{show(k, c.after[k])}</span>
              </p>
            ))}
          </div>
        ))}
        {changes.length > 200 && <p className="p-3 text-center text-xs text-muted">…and {formatNum(changes.length - 200)} more</p>}
      </div>
    </Dialog>
  );
}

const RENAME_FIELDS = { category: 'Category', sub_type: 'Sub-category', material: 'Material', brand: 'Brand' } as const;
type RenameField = keyof typeof RENAME_FIELDS;

function RenameDialog({ all, onClose }: { all: Product[]; onClose(): void }) {
  const apply = useApply();
  const [field, setField] = useState<RenameField>('sub_type');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [preview, setPreview] = useState<Change[] | null>(null);
  const [busy, setBusy] = useState(false);
  const counts = useMemo(() => {
    const m = new Map<string, number>();
    all.forEach((p) => { const v = p[field]?.trim(); if (v) m.set(v, (m.get(v) || 0) + 1); });
    return [...m].sort((a, b) => a[0].localeCompare(b[0]));
  }, [all, field]);

  const next = () => {
    if (!from) { toast.error(`Choose the ${RENAME_FIELDS[field].toLowerCase()} to rename`); return; }
    if (!to.trim()) { toast.error('Type the new name'); return; }
    const c = planRename(all, field, from, to);
    if (!c.length) { toast.info('Nothing to change'); return; }
    setPreview(c);
  };
  const save = async () => {
    if (!preview) return;
    setBusy(true);
    try { await apply(preview, `Renamed ${RENAME_FIELDS[field]} "${from}" → "${to.trim()}"`); onClose(); }
    catch (e) { toast.error('Save failed', { description: errMsg(e) }); } finally { setBusy(false); }
  };

  if (preview) return <PreviewDialog changes={preview} busy={busy} onBack={() => setPreview(null)} onSave={save} onClose={onClose} />;
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} size="sm" title="Rename everywhere" description="Changes the name on every product that uses it. You'll see a preview first."
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" onClick={next}>Preview changes</Button></>}>
      <div className="grid gap-3">
        <Field label="What to rename"><Select value={field} onChange={(e) => { setField(e.target.value as RenameField); setFrom(''); }}>{Object.entries(RENAME_FIELDS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
        <Field label="Current name"><Select value={from} onChange={(e) => { setFrom(e.target.value); if (!to) setTo(e.target.value); }}><option value="">Choose…</option>{counts.map(([v, n]) => <option key={v} value={v}>{v} · {n}</option>)}</Select></Field>
        <Field label="New name"><Input value={to} onChange={(e) => setTo(e.target.value)} placeholder="e.g. End Cap" /></Field>
      </div>
    </Dialog>
  );
}
