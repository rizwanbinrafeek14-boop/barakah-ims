import { useState, type DragEvent } from 'react';
import { ChevronLeft, ChevronRight, FileText, ImagePlus, Images, Paperclip, Star, Upload, X } from 'lucide-react';
import { Badge, Button, Dialog, Input, Select } from '@/components/ui';
import { usePhotoLibrary } from '@/data/queries';
import type { DocDraft } from '@/data/mutations';
import { moveItem, type ImageDraft } from '@/domain/productSpec';
import type { PhotoLibraryItem, ProductDocument, ProductImageKind } from '@/domain/types';
import { cn } from '@/lib/utils';

const GROUPS: { kind: ProductImageKind; title: string; hint: string }[] = [
  { kind: 'gallery', title: 'Product images', hint: 'The first one is the main image on cards and quotations. Drag to reorder.' },
  { kind: 'drawing', title: 'Technical drawings', hint: 'Dimension drawings and cut-aways.' },
  { kind: 'application', title: 'Application images', hint: 'The product installed or in use.' },
];
const fromFile = (file: File, kind: ProductImageKind): ImageDraft => ({ kind, file, file_url: URL.createObjectURL(file), photo_id: null });
const imageFiles = (list: FileList | null) => Array.from(list || []).filter((f) => f.type.startsWith('image/'));

/** Every image of a product in one ordered list; each group shows its own kind. Library picks link, never re-upload. */
export function ImageManager({ images, onChange, docs, onDocs, savedDocs }: {
  images: ImageDraft[]; onChange(next: ImageDraft[]): void;
  docs: DocDraft[]; onDocs(next: DocDraft[]): void; savedDocs: ProductDocument[];
}) {
  const [pickFor, setPickFor] = useState<ProductImageKind | null>(null);
  const [dragging, setDragging] = useState<number | null>(null);
  const add = (more: ImageDraft[]) => onChange([...images, ...more]);
  const move = (from: number, to: number) => onChange(moveItem(images, from, to));
  const drop = (e: DragEvent, kind: ProductImageKind, at?: number) => {
    e.preventDefault();
    const files = imageFiles(e.dataTransfer.files);
    if (files.length) add(files.map((f) => fromFile(f, kind)));
    else if (dragging != null && at != null && images[dragging]?.kind === kind) move(dragging, at);
    setDragging(null);
  };

  return (
    <div className="grid gap-5">
      {GROUPS.map((g) => {
        const idx = images.map((img, i) => ({ img, i })).filter((x) => x.img.kind === g.kind);
        return (
          <section key={g.kind} onDragOver={(e) => e.preventDefault()} onDrop={(e) => drop(e, g.kind)}>
            <div className="mb-2 flex flex-wrap items-center gap-2">
              <h4 className="text-sm font-semibold text-ink">{g.title}</h4>
              <span className="text-xs text-muted">{g.hint}</span>
              <div className="ms-auto flex gap-1.5">
                <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-line-strong px-3 text-[13px] font-semibold text-ink-2 hover:bg-surface-2">
                  <Upload className="size-4" />Upload
                  <input type="file" accept="image/*" multiple className="hidden" onChange={(e) => { add(imageFiles(e.target.files).map((f) => fromFile(f, g.kind))); e.target.value = ''; }} />
                </label>
                <Button size="sm" variant="outline" onClick={() => setPickFor(g.kind)}><Images />Library</Button>
              </div>
            </div>
            {idx.length === 0 ? (
              <p className="grid place-items-center rounded-2xl border border-dashed border-line-strong px-4 py-6 text-center text-xs text-muted"><ImagePlus className="mb-1 size-5" />Drop images here, upload, or pick from the Photo Library</p>
            ) : (
              <ul className="grid grid-cols-3 gap-2 sm:grid-cols-5">
                {idx.map(({ img, i }, n) => (
                  <li key={img.file_url + i} draggable onDragStart={() => setDragging(i)} onDragEnd={() => setDragging(null)}
                    onDrop={(e) => { e.stopPropagation(); drop(e, g.kind, i); }}
                    className={cn('group relative overflow-hidden rounded-xl border bg-white', dragging === i ? 'opacity-40' : 'border-line', g.kind === 'gallery' && n === 0 && 'ring-2 ring-gold')}>
                    <img src={img.file_url} alt="" className="aspect-square w-full cursor-grab object-contain p-1" />
                    {g.kind === 'gallery' && n === 0 && <Badge tone="gold" className="absolute start-1.5 top-1.5">Main</Badge>}
                    {img.file && <Badge className="absolute end-1.5 top-1.5">New</Badge>}
                    <div className="absolute inset-x-1 bottom-1 flex justify-between gap-1 opacity-100 transition-opacity sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100">
                      <span className="flex gap-1">
                        <IconBtn label="Move earlier" disabled={n === 0} onClick={() => move(i, idx[n - 1].i)}><ChevronLeft /></IconBtn>
                        <IconBtn label="Move later" disabled={n === idx.length - 1} onClick={() => move(i, idx[n + 1].i)}><ChevronRight /></IconBtn>
                      </span>
                      <span className="flex gap-1">
                        {g.kind === 'gallery' && n > 0 && <IconBtn label="Set as main image" onClick={() => move(i, idx[0].i)}><Star /></IconBtn>}
                        <IconBtn label="Remove from this product" onClick={() => onChange(images.filter((_, j) => j !== i))}><X /></IconBtn>
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        );
      })}

      <section>
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <h4 className="text-sm font-semibold text-ink">Datasheets & certifications</h4>
          <span className="text-xs text-muted">PDFs and scans; they also appear under Documents.</span>
          <label className="ms-auto inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-line-strong px-3 text-[13px] font-semibold text-ink-2 hover:bg-surface-2">
            <Paperclip className="size-4" />Attach
            <input type="file" multiple accept=".pdf,image/*,.doc,.docx,.xls,.xlsx" className="hidden"
              onChange={(e) => { onDocs([...docs, ...Array.from(e.target.files || []).map((file) => ({ file, type: /cert|mtc/i.test(file.name) ? 'certificate' as const : 'datasheet' as const }))]); e.target.value = ''; }} />
          </label>
        </div>
        {savedDocs.length + docs.length === 0 ? <p className="text-xs text-muted">None yet.</p> : (
          <div className="grid gap-2 sm:grid-cols-2">
            {savedDocs.map((d) => (
              <a key={d.id} href={d.file_url} target="_blank" rel="noreferrer" className="flex items-center gap-2.5 rounded-xl border border-line px-3 py-2 text-sm hover:bg-surface-2">
                <FileText className="size-4 shrink-0 text-gold" /><span className="min-w-0 flex-1 truncate">{d.name}</span><Badge>{d.type || 'file'}</Badge>
              </a>
            ))}
            {docs.map((d, i) => (
              <div key={d.file.name + i} className="flex items-center gap-2 rounded-xl border border-dashed border-line-strong px-3 py-1.5 text-sm">
                <FileText className="size-4 shrink-0 text-muted" /><span className="min-w-0 flex-1 truncate">{d.file.name}</span>
                <Select aria-label="Document type" value={d.type} onChange={(e) => onDocs(docs.map((x, j) => (j === i ? { ...x, type: e.target.value as DocDraft['type'] } : x)))} className="h-8 w-36 text-xs">
                  <option value="datasheet">Datasheet</option><option value="certificate">Certificate</option><option value="other">Other</option>
                </Select>
                <IconBtn label="Remove" onClick={() => onDocs(docs.filter((_, j) => j !== i))}><X /></IconBtn>
              </div>
            ))}
          </div>
        )}
      </section>

      <LibraryPicker open={pickFor != null} onClose={() => setPickFor(null)}
        onPick={(p) => { add([{ kind: pickFor!, file_url: p.file_url, photo_id: p.id }]); setPickFor(null); }} />
    </div>
  );
}

function IconBtn({ label, onClick, disabled, children }: { label: string; onClick(): void; disabled?: boolean; children: React.ReactNode }) {
  return (
    <button type="button" aria-label={label} title={label} disabled={disabled} onClick={onClick}
      className="grid size-7 place-items-center rounded-lg bg-navy/80 text-white backdrop-blur hover:bg-navy disabled:opacity-30 [&_svg]:size-3.5">{children}</button>
  );
}

export function LibraryPicker({ open, onClose, onPick }: { open: boolean; onClose(): void; onPick(photo: PhotoLibraryItem): void }) {
  const { data: photos = [], isLoading } = usePhotoLibrary();
  const [q, setQ] = useState('');
  const list = photos.filter((p) => !q || (p.name + ' ' + (p.category || '')).toLowerCase().includes(q.toLowerCase()));
  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()} title="Photo library" size="lg">
      <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search photos…" className="mb-3" />
      {isLoading ? <p className="text-sm text-muted">Loading…</p> : list.length === 0 ? <p className="py-8 text-center text-sm text-muted">No photos found. Upload some under Photo Library.</p> : (
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
          {list.slice(0, 200).map((p) => (
            <button key={p.id} onClick={() => onPick(p)} className="group overflow-hidden rounded-xl border border-line bg-surface-2 text-start hover:border-gold">
              <img src={p.file_url} alt={p.name} loading="lazy" className="aspect-square w-full object-cover transition-opacity group-hover:opacity-90" />
              <span className="block truncate px-2 py-1 text-[11px] text-ink-2">{p.name}</span>
            </button>
          ))}
        </div>
      )}
    </Dialog>
  );
}
