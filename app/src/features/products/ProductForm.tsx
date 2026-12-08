import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { Camera, Hash, ImagePlus, Paperclip, Wand2, X } from 'lucide-react';
import { Button, Dialog, Field, Input, Select, Textarea } from '@/components/ui';
import { useProducts, useSettings, useInvalidate, qk, usePhotoLibrary } from '@/data/queries';
import { saveProduct, type ProductInput } from '@/data/mutations';
import { CATEGORIES, MATERIALS, UNITS, isCatEnabled, subtypesFor } from '@/domain/catalogue';
import { assembleCode, nextSequenceCode, SCHEDULES, SIZE_CODES } from '@/domain/codes';
import { COMPANY_NAMES } from '@/domain/companies';
import { COMPANIES, type Product } from '@/domain/types';
import { useAuth } from '@/lib/auth';
import { errMsg } from '@/lib/utils';

const empty: ProductInput = {
  name: '', code: '', material: 'CS', category: 'Valves', sub_type: '', unit: 'PCS', size: '', brand: '', description: '',
  price: null, qty_bv: 0, qty_is: 0, qty_sw: 0, min_qty: 10, photo_url: null,
};

/** preset: starting values for a new product, e.g. "Add variant" from a product card. */
export function ProductForm({ open, onClose, product, preset }: { open: boolean; onClose(): void; product?: Product; preset?: Partial<Product> }) {
  const { data: products = [] } = useProducts();
  const { data: settings } = useSettings();
  const { profile } = useAuth();
  const invalidate = useInvalidate();
  const [f, setF] = useState<ProductInput>(empty);
  const [otherMat, setOtherMat] = useState('');
  const [customSub, setCustomSub] = useState(false);
  const [photo, setPhoto] = useState<File | null>(null);
  const [docs, setDocs] = useState<File[]>([]);
  const [builder, setBuilder] = useState(false);
  const [cb, setCb] = useState({ schedule: '', size: '', suffix: '' });
  const [libOpen, setLibOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (product) {
      const { id: _i, created_at: _c, updated_at: _u, created_by: _b, ...rest } = product; void _i; void _c; void _u; void _b;
      const known = MATERIALS.includes(product.material || '');
      setF({ ...empty, ...rest, material: known ? product.material : 'Other' });
      setOtherMat(known ? '' : product.material || '');
      setCustomSub(!!product.sub_type && !subtypesFor(product.category).includes(product.sub_type));
    } else {
      const sub = preset?.sub_type;
      setF({ ...empty, ...preset }); setOtherMat(''); setCustomSub(!!sub && !subtypesFor(preset?.category).includes(sub));
    }
    setPhoto(null); setDocs([]); setBuilder(false); setCb({ schedule: '', size: '', suffix: '' });
  }, [open, product, preset]);

  const set = <K extends keyof ProductInput>(k: K, v: ProductInput[K]) => setF((s) => ({ ...s, [k]: v }));
  const material = f.material === 'Other' ? otherMat.trim() : f.material || '';
  const subtypes = subtypesFor(f.category);

  // Category list filtered by the admin matrix — but always keep the product's current category.
  const categories = useMemo(() => {
    const m = settings?.catMatrix || {};
    const list = CATEGORIES.filter((c) => !material || isCatEnabled(m, material, c));
    if (f.category && !list.includes(f.category)) list.push(f.category);
    return list;
  }, [settings?.catMatrix, material, f.category]);

  const builderCode = assembleCode({ material, category: f.category || '', subtype: f.sub_type || '', ...cb });

  const genSequence = () => {
    const r = nextSequenceCode({ material, category: f.category || '', subtype: f.sub_type || '', size: f.size || '' }, products.filter((p) => p.id !== product?.id).map((p) => p.code));
    if (!r) { toast.error('Pick a material, category and sub-type first'); return; }
    set('code', r.code);
    toast.success(`${r.code}`, { description: r.previous ? `Next after ${String(r.previous).padStart(3, '0')}` : 'First in this series' });
  };

  const duplicateCode = f.code && products.some((p) => p.id !== product?.id && (p.code || '').trim().toLowerCase() === f.code!.trim().toLowerCase());

  const submit = async () => {
    if (!f.name.trim()) { toast.error('Product name is required'); return; }
    if (f.material === 'Other' && !otherMat.trim()) { toast.error('Type the material name'); return; }
    setSaving(true);
    try {
      const input: ProductInput = {
        ...f, name: f.name.trim(), code: f.code?.trim() || null, material: material || null,
        sub_type: f.sub_type?.trim() || null, size: f.size?.trim() || null, brand: f.brand?.trim() || null, description: f.description?.trim() || null,
        price: f.price == null || (f.price as unknown) === '' ? null : Number(f.price),
        min_qty: Number(f.min_qty) || 0,
        qty_bv: Number(f.qty_bv) || 0, qty_is: Number(f.qty_is) || 0, qty_sw: Number(f.qty_sw) || 0,
      };
      if (product) { input.qty_bv = product.qty_bv; input.qty_is = product.qty_is; input.qty_sw = product.qty_sw; } // stock changes go through Update Stock
      const saved = await saveProduct(input, { id: product?.id, photoFile: photo, docFiles: docs, userId: profile?.id });
      await invalidate(qk.products, qk.movements, qk.documents);
      toast.success(product ? 'Product updated' : 'Product added', { description: saved.name });
      onClose();
    } catch (e) {
      toast.error('Could not save product', { description: errMsg(e) });
    } finally { setSaving(false); }
  };

  const preview = photo ? URL.createObjectURL(photo) : f.photo_url;

  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()} size="lg" title={product ? 'Edit product' : 'Add product'}
      description={product ? product.code || undefined : 'Fill in the details. Code can be generated from your existing sequence.'}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={saving} onClick={submit}>{product ? 'Save changes' : 'Add product'}</Button></>}>
      <div className="grid gap-4">
        <Field label="Product name" required><Input value={f.name} onChange={(e) => set('name', e.target.value)} placeholder="e.g. CS Gate Valve 150# 2&quot;" autoFocus /></Field>

        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Material">
            <Select value={f.material || ''} onChange={(e) => set('material', e.target.value)}>
              {MATERIALS.map((m) => <option key={m}>{m}</option>)}<option value="Other">Other…</option>
            </Select>
          </Field>
          {f.material === 'Other' && <Field label="Material name" required><Input value={otherMat} onChange={(e) => setOtherMat(e.target.value)} placeholder="e.g. Aluminium" /></Field>}
          <Field label="Category">
            <Select value={f.category || ''} onChange={(e) => { set('category', e.target.value); set('sub_type', ''); setCustomSub(false); }}>
              {categories.map((c) => <option key={c}>{c}</option>)}
            </Select>
          </Field>
          <Field label="Sub-type">
            {customSub || subtypes.length === 0 ? (
              <div className="flex gap-1.5">
                <Input value={f.sub_type || ''} onChange={(e) => set('sub_type', e.target.value)} placeholder="Type a sub-type" />
                {subtypes.length > 0 && <Button size="icon" variant="ghost" title="Pick from list" onClick={() => { setCustomSub(false); set('sub_type', ''); }}><X /></Button>}
              </div>
            ) : (
              <Select value={f.sub_type || ''} onChange={(e) => (e.target.value === '__custom' ? (setCustomSub(true), set('sub_type', '')) : set('sub_type', e.target.value))}>
                <option value="">— Select —</option>
                {subtypes.map((s) => <option key={s}>{s}</option>)}
                <option value="__custom">Other (type it)…</option>
              </Select>
            )}
          </Field>
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Size / spec"><Input value={f.size || ''} onChange={(e) => set('size', e.target.value)} placeholder='e.g. 2" PN16' /></Field>
          <Field label="Product code" error={duplicateCode ? 'Another product already uses this code' : undefined} className="sm:col-span-2">
            <div className="flex gap-1.5">
              <Input value={f.code || ''} onChange={(e) => set('code', e.target.value.toUpperCase())} placeholder="e.g. CSGV40-009" className="font-mono" />
              <Button variant="outline" onClick={genSequence} title="Next code in your existing sequence"><Hash />Next</Button>
              <Button variant="ghost" size="icon" onClick={() => setBuilder((b) => !b)} title="Code builder"><Wand2 /></Button>
            </div>
          </Field>
        </div>

        {builder && (
          <div className="grid gap-3 rounded-xl border border-dashed border-line-strong bg-surface-2/60 p-3 sm:grid-cols-4">
            <Field label="Schedule / class"><Select value={cb.schedule} onChange={(e) => setCb({ ...cb, schedule: e.target.value })}><option value="">None</option>{SCHEDULES.map((s) => <option key={s}>{s}</option>)}</Select></Field>
            <Field label="Size code"><Select value={cb.size} onChange={(e) => setCb({ ...cb, size: e.target.value })}><option value="">None</option>{SIZE_CODES.map((s) => <option key={s.code} value={s.code}>{s.label}</option>)}</Select></Field>
            <Field label="Suffix"><Input value={cb.suffix} onChange={(e) => setCb({ ...cb, suffix: e.target.value })} placeholder="e.g. RF" /></Field>
            <div className="flex flex-col justify-end gap-1.5">
              <p className="truncate rounded-lg bg-surface px-3 py-2 font-mono text-sm font-semibold text-ink">{builderCode || <span className="text-xs font-normal text-muted">Select a sub-type</span>}</p>
              <Button size="sm" variant="primary" disabled={!builderCode} onClick={() => { set('code', builderCode); setBuilder(false); }}>Use this code</Button>
            </div>
          </div>
        )}

        <div className="grid gap-4 sm:grid-cols-4">
          <Field label="Unit"><Select value={f.unit || 'PCS'} onChange={(e) => set('unit', e.target.value)}>{[...new Set([...UNITS, f.unit || 'PCS'])].map((u) => <option key={u}>{u}</option>)}</Select></Field>
          <Field label="Unit price (SAR)"><Input type="number" step="0.01" min="0" value={f.price ?? ''} onChange={(e) => set('price', e.target.value === '' ? null : (e.target.value as unknown as number))} /></Field>
          <Field label="Brand"><Input value={f.brand || ''} onChange={(e) => set('brand', e.target.value)} placeholder="e.g. Velan" /></Field>
          <Field label="Min. qty" hint="Highlights the item on Low Stock"><Input type="number" min="0" value={f.min_qty ?? ''} onChange={(e) => set('min_qty', e.target.value as unknown as number)} /></Field>
        </div>

        {!product ? (
          <div className="grid grid-cols-3 gap-3">
            {COMPANIES.map((co) => (
              <Field key={co} label={`Opening qty · ${COMPANY_NAMES[co]}`}>
                <Input type="number" min="0" value={f[`qty_${co}`] ?? 0} onChange={(e) => set(`qty_${co}`, e.target.value as unknown as number)} />
              </Field>
            ))}
          </div>
        ) : (
          <p className="rounded-xl bg-surface-2 px-3 py-2 text-xs text-muted">To change quantities use <b className="text-ink-2">Update stock</b> — every change is then recorded as a stock movement.</p>
        )}

        <Field label="Description"><Textarea value={f.description || ''} onChange={(e) => set('description', e.target.value)} rows={2} /></Field>

        <div className="grid gap-3 sm:grid-cols-2">
          <div className="flex items-center gap-3 rounded-xl border border-line p-3">
            <div className="grid size-16 shrink-0 place-items-center overflow-hidden rounded-lg bg-surface-2">
              {preview ? <img src={preview} alt="" className="size-full object-cover" /> : <ImagePlus className="size-6 text-muted" />}
            </div>
            <div className="flex flex-wrap gap-1.5">
              <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-line-strong px-3 text-[13px] font-semibold text-ink-2 hover:bg-surface-2">
                <Camera className="size-4" />Photo
                <input type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => setPhoto(e.target.files?.[0] || null)} />
              </label>
              <Button size="sm" variant="outline" onClick={() => setLibOpen(true)}>Library</Button>
              {(preview) && <Button size="sm" variant="ghost" onClick={() => { setPhoto(null); set('photo_url', null); }}>Remove</Button>}
            </div>
          </div>
          <label className="flex cursor-pointer items-center gap-3 rounded-xl border border-dashed border-line-strong p-3 hover:bg-surface-2">
            <Paperclip className="size-5 text-muted" />
            <span className="min-w-0 text-sm"><b className="text-ink-2">Attach documents</b><span className="block truncate text-xs text-muted">{docs.length ? docs.map((d) => d.name).join(', ') : 'Datasheets, MTCs, PDFs'}</span></span>
            <input type="file" multiple className="hidden" onChange={(e) => setDocs(Array.from(e.target.files || []))} />
          </label>
        </div>
      </div>
      <LibraryPicker open={libOpen} onClose={() => setLibOpen(false)} onPick={(url) => { setPhoto(null); set('photo_url', url); setLibOpen(false); }} />
    </Dialog>
  );
}

export function LibraryPicker({ open, onClose, onPick }: { open: boolean; onClose(): void; onPick(url: string): void }) {
  const { data: photos = [], isLoading } = usePhotoLibrary();
  const [q, setQ] = useState('');
  const list = photos.filter((p) => !q || (p.name + ' ' + (p.category || '')).toLowerCase().includes(q.toLowerCase()));
  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()} title="Photo library" size="lg">
      <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search photos…" className="mb-3" />
      {isLoading ? <p className="text-sm text-muted">Loading…</p> : list.length === 0 ? <p className="py-8 text-center text-sm text-muted">No photos found. Upload some under Photo Library.</p> : (
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
          {list.slice(0, 200).map((p) => (
            <button key={p.id} onClick={() => onPick(p.file_url)} className="group overflow-hidden rounded-xl border border-line bg-surface-2 text-start hover:border-gold">
              <img src={p.file_url} alt={p.name} loading="lazy" className="aspect-square w-full object-cover transition-opacity group-hover:opacity-90" />
              <span className="block truncate px-2 py-1 text-[11px] text-ink-2">{p.name}</span>
            </button>
          ))}
        </div>
      )}
    </Dialog>
  );
}
