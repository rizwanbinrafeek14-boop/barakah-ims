import { useState } from 'react';
import { toast } from 'sonner';
import { Download, FileText, FolderOpen, Image as ImageIcon, Trash2, Upload } from 'lucide-react';
import { Badge, Button, Card, ConfirmDialog, Dialog, EmptyState, Field, FilterPanel, PageHeader, SearchInput, Select, Skeleton } from '@/components/ui';
import { ProductPicker } from '@/features/products/StockDialogs';
import { useDocuments, useInvalidate, useProducts, qk } from '@/data/queries';
import { uploadPublic } from '@/data/mutations';
import { must, sb } from '@/lib/supabase';
import { useAuth, usePerms } from '@/lib/auth';
import type { ProductDocument } from '@/domain/types';
import { errMsg, fmtDate } from '@/lib/utils';

const TYPES = [['datasheet', 'Datasheet'], ['mtc', 'Mill test cert.'], ['photo', 'Photo'], ['other', 'Other']] as const;
const size = (b: number | null) => (!b ? '' : b > 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.ceil(b / 1024)} KB`);

export default function Documents() {
  const { data: docs = [], isLoading } = useDocuments();
  const { data: products = [] } = useProducts();
  const { profile } = useAuth();
  const perms = usePerms();
  const invalidate = useInvalidate();
  const [q, setQ] = useState('');
  const [type, setType] = useState('');
  const [up, setUp] = useState(false);
  const [pid, setPid] = useState('');
  const [dtype, setDtype] = useState('datasheet');
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [del, setDel] = useState<ProductDocument | null>(null);
  const list = docs.filter((d) => (!type || d.type === type) && (!q || `${d.name} ${d.products?.name || ''}`.toLowerCase().includes(q.toLowerCase())));

  const upload = async () => {
    if (!pid || !files.length) { toast.error('Choose a product and at least one file'); return; }
    setBusy(true);
    try {
      for (const f of files) {
        const url = await uploadPublic('product-docs', `docs/${pid}/${Date.now()}_${f.name.replace(/[^\w.-]+/g, '_')}`, f);
        must(await sb.from('product_documents').insert({ product_id: pid, name: f.name, type: dtype, file_url: url, file_size: f.size, uploaded_by: profile?.id ?? null }));
      }
      await invalidate(qk.documents); toast.success(`Uploaded ${files.length} file(s)`); setUp(false); setFiles([]); setPid('');
    } catch (e) { toast.error('Upload failed', { description: errMsg(e) }); } finally { setBusy(false); }
  };
  const remove = async () => {
    if (!del) return;
    try { must(await sb.from('product_documents').delete().eq('id', del.id)); await invalidate(qk.documents); toast.success('Document removed'); setDel(null); }
    catch (e) { toast.error('Delete failed', { description: errMsg(e) }); }
  };

  return (
    <div>
      <PageHeader title="Documents" subtitle={`${docs.length} files attached to products`} actions={perms.canEdit && <Button variant="primary" onClick={() => setUp(true)}><Upload />Upload</Button>} />
      <FilterPanel active={type ? 1 : 0} search={<SearchInput value={q} onChange={setQ} placeholder="Search file or product name…" />}>
        <Select value={type} onChange={(e) => setType(e.target.value)} className="lg:w-44"><option value="">All types</option>{TYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select>
      </FilterPanel>
      {isLoading ? <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-20 rounded-2xl" />)}</div>
        : list.length === 0 ? <Card><EmptyState icon={FolderOpen} title="No documents" description="Attach datasheets and mill test certificates to products." /></Card>
        : (
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {list.map((d) => (
              <Card key={d.id} className="flex items-center gap-3 p-3">
                <span className="grid size-11 shrink-0 place-items-center overflow-hidden rounded-xl bg-gold-soft text-gold-ink">
                  {d.type === 'photo' || /\.(png|jpe?g|webp|gif)$/i.test(d.name) ? <img src={d.file_url} alt="" className="size-full object-cover" onError={(e) => { (e.target as HTMLImageElement).style.display = 'none'; }} /> : d.type === 'photo' ? <ImageIcon className="size-5" /> : <FileText className="size-5" />}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13.5px] font-semibold text-ink">{d.name}</p>
                  <p className="truncate text-xs text-muted">{d.products?.name || 'Unknown product'}</p>
                  <p className="mt-0.5 flex items-center gap-1.5 text-[11px] text-muted"><Badge>{TYPES.find(([v]) => v === d.type)?.[1] || d.type || 'File'}</Badge>{size(d.file_size)} · {fmtDate(d.created_at)}</p>
                </div>
                <a href={d.file_url} target="_blank" rel="noreferrer" className="rounded-lg p-2 text-muted hover:bg-surface-2 hover:text-ink" aria-label="Open"><Download className="size-4" /></a>
                {perms.isAdmin && <Button size="icon-sm" variant="ghost" className="text-bad" onClick={() => setDel(d)} aria-label="Delete"><Trash2 /></Button>}
              </Card>
            ))}
          </div>
        )}
      <Dialog open={up} onOpenChange={setUp} title="Upload documents" footer={<><Button onClick={() => setUp(false)}>Cancel</Button><Button variant="primary" loading={busy} onClick={upload}>Upload</Button></>}>
        <div className="grid gap-3">
          <Field label="Product" required><ProductPicker value={pid} onChange={setPid} products={products} /></Field>
          <Field label="Type"><Select value={dtype} onChange={(e) => setDtype(e.target.value)}>{TYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select></Field>
          <label className="flex cursor-pointer flex-col items-center gap-2 rounded-xl border-2 border-dashed border-line-strong p-6 text-center hover:border-gold">
            <Upload className="size-6 text-gold" /><span className="text-sm font-semibold text-ink-2">{files.length ? files.map((f) => f.name).join(', ') : 'Choose files'}</span>
            <input type="file" multiple className="hidden" onChange={(e) => setFiles(Array.from(e.target.files || []))} />
          </label>
        </div>
      </Dialog>
      <ConfirmDialog open={!!del} onOpenChange={(v) => !v && setDel(null)} onConfirm={remove} title="Delete this document?" message={del?.name} />
    </div>
  );
}
