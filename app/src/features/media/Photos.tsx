import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { Image as ImageIcon, Ban, Link2, Trash2, Upload, Wand2 } from 'lucide-react';
import { Badge, Button, Card, Checkbox, ConfirmDialog, Dialog, EmptyState, Field, Input, PageHeader, SearchInput, Select, Skeleton } from '@/components/ui';
import { SetupNotice } from '@/components/shared';
import { useInvalidate, usePhotoLibrary, useProducts, qk } from '@/data/queries';
import { bulkUpdateProducts, uploadPublic } from '@/data/mutations';
import { must, sb } from '@/lib/supabase';
import { useAuth, usePerms, logActivity } from '@/lib/auth';
import { CATEGORIES } from '@/domain/catalogue';
import type { PhotoLibraryItem, Product } from '@/domain/types';
import { cn, errMsg } from '@/lib/utils';
import { clearlyWrong, matchScore } from '@/domain/photoMatch';

/** Lowercase with curly quotes and inch/prime marks made plain, so 1/2" finds 1/2” too. */
const norm = (s: string) => s.toLowerCase().replace(/[”“″]/g, '"').replace(/[’‘′]/g, "'");
function words(s: string) { return s.toLowerCase().replace(/\.[a-z0-9]+$/, '').split(/[^a-z0-9"]+/).filter((w) => w.length > 2); }
function score(photo: PhotoLibraryItem, p: Product) { return matchScore(photo.name, p); }

export default function Photos() {
  const { data: photos = [], isLoading, error } = usePhotoLibrary();
  const { data: products = [] } = useProducts();
  const { profile } = useAuth();
  const perms = usePerms();
  const invalidate = useInvalidate();
  const [cat, setCat] = useState('');
  const [q, setQ] = useState('');
  const [up, setUp] = useState(false);
  const [upCat, setUpCat] = useState(CATEGORIES[0]);
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [assign, setAssign] = useState<PhotoLibraryItem | null>(null);
  const [auto, setAuto] = useState(false);
  const [fix, setFix] = useState(false);
  const [del, setDel] = useState<PhotoLibraryItem | null>(null);
  const cats = useMemo(() => [...new Set(photos.map((p) => p.category).filter(Boolean) as string[])].sort(), [photos]);
  const list = photos.filter((p) => (!cat || p.category === cat) && (!q || `${p.name} ${p.category}`.toLowerCase().includes(q.toLowerCase())));
  const usage = useMemo(() => { const m = new Map<string, number>(); products.forEach((p) => p.photo_url && m.set(p.photo_url, (m.get(p.photo_url) || 0) + 1)); return m; }, [products]);

  const upload = async () => {
    if (!files.length) return;
    setBusy(true);
    try {
      for (const f of files) {
        const path = `library/${upCat.replace(/[^\w]+/g, '_')}/${Date.now()}_${f.name.replace(/[^\w.-]+/g, '_')}`;
        const url = await uploadPublic('product-images', path, f);
        must(await sb.from('photo_library').insert({ name: f.name.replace(/\.[^.]+$/, ''), category: upCat, file_url: url, file_path: path, uploaded_by: profile?.id ?? null }));
      }
      await invalidate(qk.photos); toast.success(`Uploaded ${files.length} photo(s)`); setUp(false); setFiles([]);
    } catch (e) { toast.error('Upload failed', { description: errMsg(e) }); } finally { setBusy(false); }
  };
  const remove = async () => {
    if (!del) return;
    try {
      must(await sb.from('photo_library').delete().eq('id', del.id));
      if (del.file_path) await sb.storage.from('product-images').remove([del.file_path]);
      await invalidate(qk.photos); toast.success('Photo deleted'); setDel(null);
    } catch (e) { toast.error('Delete failed', { description: errMsg(e) }); }
  };

  return (
    <div>
      <PageHeader title="Photo library" subtitle={error ? undefined : `${photos.length} photos · reuse one photo across many products`}
        actions={!error && perms.canEdit && <>
          {perms.isAdmin && <Button variant="ghost" onClick={() => setAuto(true)} disabled={!photos.length}><Wand2 /><span className="hidden sm:inline">Auto-assign</span></Button>}
          {perms.isAdmin && <Button variant="ghost" onClick={() => setFix(true)} disabled={!photos.length}><Ban /><span className="hidden sm:inline">Fix wrong photos</span></Button>}
          <Button variant="primary" onClick={() => setUp(true)}><Upload />Upload</Button>
        </>} />
      {error ? <Card><SetupNotice error={error} feature="Photo library" /></Card> : (
        <>
          <div className="mb-4 flex flex-col gap-3">
            <SearchInput value={q} onChange={setQ} placeholder="Search photos…" className="max-w-lg" />
            <div className="flex flex-wrap gap-1.5">
              {['', ...cats].map((c) => <button key={c || 'all'} onClick={() => setCat(c)} className={cn('rounded-full border px-3 py-1.5 text-[12.5px] font-semibold', cat === c ? 'border-gold bg-gold text-white dark:text-navy' : 'border-line bg-surface text-ink-2')}>{c || 'All'}</button>)}
            </div>
          </div>
          {isLoading ? <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 xl:grid-cols-6">{Array.from({ length: 12 }).map((_, i) => <Skeleton key={i} className="aspect-square rounded-2xl" />)}</div>
            : list.length === 0 ? <Card><EmptyState icon={ImageIcon} title="No photos" description="Upload product photos once and assign them to many products." /></Card>
            : (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 xl:grid-cols-6">
                {list.map((p) => (
                  <Card key={p.id} className="group overflow-hidden">
                    <div className="relative aspect-square bg-surface-2">
                      <img src={p.file_url} alt={p.name} loading="lazy" className="size-full object-cover" />
                      {usage.get(p.file_url) ? <Badge tone="ok" className="absolute start-2 top-2">{usage.get(p.file_url)} products</Badge> : null}
                      <div className="absolute inset-x-2 bottom-2 flex gap-1 opacity-100 transition sm:opacity-0 sm:group-hover:opacity-100">
                        {perms.canEdit && <Button size="sm" variant="secondary" className="flex-1" onClick={() => setAssign(p)}><Link2 />Assign</Button>}
                        {perms.isAdmin && <Button size="icon-sm" variant="secondary" className="text-bad" onClick={() => setDel(p)} aria-label="Delete"><Trash2 /></Button>}
                      </div>
                    </div>
                    <div className="px-3 py-2"><p className="truncate text-[12.5px] font-semibold text-ink">{p.name}</p><p className="truncate text-[11px] text-muted">{p.category}</p></div>
                  </Card>
                ))}
              </div>
            )}
        </>
      )}
      <Dialog open={up} onOpenChange={setUp} title="Upload photos" footer={<><Button onClick={() => setUp(false)}>Cancel</Button><Button variant="primary" loading={busy} onClick={upload} disabled={!files.length}>Upload {files.length || ''}</Button></>}>
        <div className="grid gap-3">
          <Field label="Category"><Select value={upCat} onChange={(e) => setUpCat(e.target.value)}>{CATEGORIES.map((c) => <option key={c}>{c}</option>)}</Select></Field>
          <label className="flex cursor-pointer flex-col items-center gap-2 rounded-xl border-2 border-dashed border-line-strong p-6 text-center hover:border-gold">
            <Upload className="size-6 text-gold" /><span className="text-sm font-semibold text-ink-2">{files.length ? `${files.length} photo(s) selected` : 'Choose photos'}</span>
            <span className="text-xs text-muted">Tip: name files like the product (e.g. “gate valve flanged.jpg”) so auto-assign can match them.</span>
            <input type="file" accept="image/*" multiple className="hidden" onChange={(e) => setFiles(Array.from(e.target.files || []))} />
          </label>
        </div>
      </Dialog>
      {assign && <AssignDialog photo={assign} products={products} onClose={() => setAssign(null)} />}
      {fix && <FixWrongDialog photos={photos} products={products} onClose={() => setFix(false)} />}
      {auto && <AutoAssignDialog photos={photos} products={products} onClose={() => setAuto(false)} />}
      <ConfirmDialog open={!!del} onOpenChange={(v) => !v && setDel(null)} onConfirm={remove} title="Delete this photo?" message="Products already using it keep their photo link, but the image file is removed." />
    </div>
  );
}

function AssignDialog({ photo, products, onClose }: { photo: PhotoLibraryItem; products: Product[]; onClose(): void }) {
  const invalidate = useInvalidate();
  const [q, setQ] = useState(words(photo.name).slice(0, 2).join(' '));
  const [onlyEmpty, setOnlyEmpty] = useState(true);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  // Every product matching the words (all fields, quotes normalised); the photo filter is counted separately so hidden ones are visible.
  const { list, withPhoto } = useMemo(() => {
    const ws = norm(q).split(/\s+/).filter(Boolean);
    const hits = products.filter((p) => { const hay = norm(`${p.name} ${p.code || ''} ${p.material || ''} ${p.size || ''} ${p.brand || ''} ${p.category || ''} ${p.sub_type || ''}`); return ws.every((w) => hay.includes(w)); });
    const empty = hits.filter((p) => !p.photo_url);
    return { list: onlyEmpty ? empty : hits, withPhoto: hits.length - empty.length };
  }, [products, q, onlyEmpty]);
  const SHOW = 300; // rendering cap only; Select all still takes every match
  const apply = async () => {
    setBusy(true);
    try { await bulkUpdateProducts([...sel], { photo_url: photo.file_url }); logActivity('photo_assign', `Assigned photo ${photo.name} to ${sel.size} products`); await invalidate(qk.products); toast.success(`Photo assigned to ${sel.size} products`); onClose(); }
    catch (e) { toast.error('Failed', { description: errMsg(e) }); } finally { setBusy(false); }
  };
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()} size="lg" title="Assign photo to products" description={photo.name}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={busy} disabled={!sel.size} onClick={apply}>Assign to {sel.size}</Button></>}>
      <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-center">
        <img src={photo.file_url} alt="" className="size-14 rounded-xl object-cover" />
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter products…" className="flex-1" />
        <Checkbox checked={onlyEmpty} onChange={setOnlyEmpty} label="Only without photo" />
      </div>
      <div className="mb-2 flex flex-wrap items-center gap-2"><Button size="sm" variant="ghost" onClick={() => setSel(new Set(list.map((p) => p.id)))}>Select all {list.length}</Button><Button size="sm" variant="ghost" onClick={() => setSel(new Set())}>Clear</Button>
        {onlyEmpty && withPhoto > 0 && <button type="button" onClick={() => setOnlyEmpty(false)} className="ms-auto text-xs text-muted underline-offset-2 hover:text-ink hover:underline">{withPhoto} more already {withPhoto === 1 ? 'has' : 'have'} a photo · show {withPhoto === 1 ? 'it' : 'them'}</button>}
      </div>
      <div className="max-h-[50vh] divide-y divide-line overflow-y-auto rounded-xl border border-line">
        {list.slice(0, SHOW).map((p) => (
          <label key={p.id} className="flex cursor-pointer items-center gap-3 px-3 py-2 text-sm hover:bg-surface-2">
            <input type="checkbox" checked={sel.has(p.id)} onChange={() => setSel((s) => { const n = new Set(s); if (n.has(p.id)) n.delete(p.id); else n.add(p.id); return n; })} className="size-4 accent-[var(--gold)]" />
            {p.photo_url ? <img src={p.photo_url} alt="" className="size-7 rounded object-cover" /> : <span className="size-7" />}
            <span className="min-w-0 flex-1 truncate">{p.name}</span><span className="font-mono text-xs text-muted">{p.code}</span>
          </label>
        ))}
        {list.length > SHOW && <p className="p-3 text-center text-xs text-muted">Showing {SHOW} of {list.length}. Type more words to narrow it, or use Select all to take every match.</p>}
        {!list.length && <p className="p-6 text-center text-sm text-muted">No products match{onlyEmpty && withPhoto > 0 ? ' without a photo' : ''}</p>}
      </div>
    </Dialog>
  );
}

function AutoAssignDialog({ photos, products, onClose }: { photos: PhotoLibraryItem[]; products: Product[]; onClose(): void }) {
  const invalidate = useInvalidate();
  const [busy, setBusy] = useState(false);
  const suggestions = useMemo(() => {
    const out: { product: Product; photo: PhotoLibraryItem; score: number }[] = [];
    for (const p of products) {
      if (p.photo_url) continue;
      let best: { photo: PhotoLibraryItem; score: number } | null = null;
      for (const ph of photos) { const s = score(ph, p); if (s >= 2 && (!best || s > best.score)) best = { photo: ph, score: s }; }
      if (best) out.push({ product: p, ...best });
    }
    return out.slice(0, 2000);
  }, [photos, products]);
  const [skip, setSkip] = useState<Set<string>>(new Set());
  const apply = async () => {
    setBusy(true);
    try {
      const byPhoto = new Map<string, string[]>();
      suggestions.filter((s) => !skip.has(s.product.id)).forEach((s) => byPhoto.set(s.photo.file_url, [...(byPhoto.get(s.photo.file_url) || []), s.product.id]));
      for (const [url, ids] of byPhoto) await bulkUpdateProducts(ids, { photo_url: url });
      const n = suggestions.length - skip.size;
      logActivity('photo_assign', `Auto-assigned photos to ${n} products`);
      await invalidate(qk.products); toast.success(`Photos assigned to ${n} products`); onClose();
    } catch (e) { toast.error('Failed', { description: errMsg(e) }); } finally { setBusy(false); }
  };
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()} size="lg" title="Auto-assign photos" description="Matches photo names and categories to products that have no photo. Untick anything that looks wrong."
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={busy} disabled={suggestions.length - skip.size <= 0} onClick={apply}>Apply {suggestions.length - skip.size}</Button></>}>
      {suggestions.length === 0 ? <EmptyState icon={Wand2} title="No confident matches" description="Name photo files after the products (e.g. “ball valve threaded”) to improve matching." /> : (
        <div className="max-h-[55vh] divide-y divide-line overflow-y-auto rounded-xl border border-line">
          {suggestions.map((s) => (
            <label key={s.product.id} className="flex cursor-pointer items-center gap-3 px-3 py-2 text-sm hover:bg-surface-2">
              <input type="checkbox" checked={!skip.has(s.product.id)} onChange={() => setSkip((k) => { const n = new Set(k); if (n.has(s.product.id)) n.delete(s.product.id); else n.add(s.product.id); return n; })} className="size-4 accent-[var(--gold)]" />
              <img src={s.photo.file_url} alt="" className="size-9 rounded-lg object-cover" />
              <span className="min-w-0 flex-1"><span className="block truncate font-medium text-ink">{s.product.name}</span><span className="block truncate text-xs text-muted">→ {s.photo.name}</span></span>
            </label>
          ))}
        </div>
      )}
    </Dialog>
  );
}

/** Finds products whose current photo is clearly a different item (by the photo's name) and lets the admin clear them. */
function FixWrongDialog({ photos, products, onClose }: { photos: PhotoLibraryItem[]; products: Product[]; onClose(): void }) {
  const invalidate = useInvalidate();
  const [busy, setBusy] = useState(false);
  const bad = useMemo(() => {
    const byUrl = new Map(photos.map((ph) => [ph.file_url, ph]));
    return products.flatMap((p) => { const ph = p.photo_url ? byUrl.get(p.photo_url) : undefined; return ph && clearlyWrong(ph.name, p) ? [{ product: p, photo: ph }] : []; });
  }, [photos, products]);
  const [keep, setKeep] = useState<Set<string>>(new Set());
  const n = bad.length - keep.size;
  const apply = async () => {
    setBusy(true);
    try {
      await bulkUpdateProducts(bad.filter((b) => !keep.has(b.product.id)).map((b) => b.product.id), { photo_url: null });
      logActivity('photo_assign', `Cleared ${n} wrongly assigned product photos`);
      await invalidate(qk.products); toast.success(`Cleared ${n} wrong photos. Run Auto-assign again.`); onClose();
    } catch (e) { toast.error('Failed', { description: errMsg(e) }); } finally { setBusy(false); }
  };
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()} size="lg" title="Fix wrong photos" description="Products whose photo is a different item (wrong type, angle or material). Untick any that are actually right, then clear the rest."
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="danger" loading={busy} disabled={n <= 0} onClick={apply}>Clear {n} photos</Button></>}>
      {bad.length === 0 ? <EmptyState icon={ImageIcon} title="No clear mistakes found" description="Only photos with descriptive names (e.g. “elbow 90 stainless”) can be checked." /> : (
        <div className="max-h-[55vh] divide-y divide-line overflow-y-auto rounded-xl border border-line">
          {bad.map(({ product, photo }) => (
            <label key={product.id} className="flex cursor-pointer items-center gap-3 px-3 py-2 text-sm hover:bg-surface-2">
              <input type="checkbox" checked={!keep.has(product.id)} onChange={() => setKeep((k) => { const x = new Set(k); if (x.has(product.id)) x.delete(product.id); else x.add(product.id); return x; })} className="size-4 accent-[var(--gold)]" />
              <img src={photo.file_url} alt="" className="size-9 rounded-lg object-cover" />
              <span className="min-w-0 flex-1"><span className="block truncate font-medium text-ink">{product.name}</span><span className="block truncate text-xs text-muted">has photo “{photo.name}”</span></span>
            </label>
          ))}
        </div>
      )}
    </Dialog>
  );
}
