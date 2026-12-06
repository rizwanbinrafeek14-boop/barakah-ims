import { useMemo, useState } from 'react';
import { FileSpreadsheet, Image as ImageIcon, Link2Off, Trash2, UploadCloud } from 'lucide-react';
import { Badge, Button, Dialog, Input } from '@/components/ui';
import { useProducts } from '@/data/queries';
import type { Product } from '@/domain/types';
import { matchProduct, normUnit, parseRows, parseText, type EnquiryItem } from '@/domain/enquiryParse';
import { formatSAR } from '@/domain/money';
import { errMsg } from '@/lib/utils';

export interface PrefillLine { product_id: string | null; custom_desc: string; qty: string; unit: string; unit_price: string }
export interface Prefill { lines: PrefillLine[]; client_ref: string }

interface Row extends EnquiryItem { key: string; productId: string | null; include: boolean }

const isImage = (f: File) => f.type.startsWith('image/') || /\.(png|jpe?g|webp|bmp|gif)$/i.test(f.name);

/** Extract line items from a customer's enquiry (Excel/CSV or photo/screenshot) and hand them to the quotation editor. */
export function EnquiryImport({ open, onClose, onDone }: { open: boolean; onClose(): void; onDone(p: Prefill): void }) {
  const { data: products = [] } = useProducts();
  const pmap = useMemo(() => new Map<string, Product>(products.map((p) => [p.id, p])), [products]);
  const [rows, setRows] = useState<Row[]>([]);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');

  const reset = () => { setRows([]); setName(''); setErr(''); setBusy(''); };
  const close = () => { reset(); onClose(); };

  const toRows = (items: EnquiryItem[]): Row[] => items.map((it) => {
    const m = matchProduct(it.desc, products);
    return { ...it, key: Math.random().toString(36).slice(2), productId: m?.product.id ?? null, include: true, unit: m?.product.unit ? normUnit(m.product.unit) : it.unit };
  });

  const read = async (files: File[]) => {
    if (!files.length) return;
    setErr(''); setRows([]); setName(files[0].name.replace(/\.[^.]+$/, ''));
    try {
      const all: EnquiryItem[] = [];
      const images = files.filter(isImage);
      for (const f of files.filter((x) => !isImage(x))) {
        setBusy(`Reading ${f.name}…`);
        const XLSX = await import('xlsx');
        const wb = XLSX.read(await f.arrayBuffer(), { type: 'array' });
        for (const sn of wb.SheetNames) all.push(...parseRows(XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[sn], { header: 1, blankrows: false, defval: '' })));
      }
      if (images.length) {
        const { createWorker } = await import('tesseract.js');
        let i = 0;
        const worker = await createWorker('eng', 1, { workerPath: '/ocr/worker.min.js', corePath: '/ocr', langPath: '/ocr', gzip: true, logger: (m) => { if (m.status === 'recognizing text') setBusy(`Reading image ${i + 1}/${images.length}… ${Math.round(m.progress * 100)}%`); else setBusy('Loading text reader (first time only)…'); } });
        try {
          for (; i < images.length; i++) {
            const { data } = await worker.recognize(images[i]);
            all.push(...parseText(data.text));
          }
        } finally { await worker.terminate(); }
      }
      if (!all.length) setErr('No items found. For photos, use a clear, straight, well-lit picture; for Excel, put a header row with Description and Qty.');
      setRows(toRows(all));
    } catch (e) { setErr('Could not read the enquiry: ' + errMsg(e)); } finally { setBusy(''); }
  };

  const set = (i: number, patch: Partial<Row>) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const chosen = rows.filter((r) => r.include && r.desc.trim());
  const matched = chosen.filter((r) => r.productId).length;
  const create = () => {
    onDone({
      client_ref: name,
      lines: chosen.map((r) => {
        const p = r.productId ? pmap.get(r.productId) : null;
        return { product_id: p?.id ?? null, custom_desc: p ? '' : r.desc.trim(), qty: String(r.qty || 1), unit: r.unit || p?.unit || 'PCS', unit_price: p?.price != null ? String(p.price) : '' };
      }),
    });
    reset();
  };

  return (
    <Dialog open={open} onOpenChange={(v) => !v && close()} size="xl" title="Create quotation from enquiry"
      description="Upload the customer's enquiry as Excel/CSV or as photos/screenshots. Items are read, matched to your inventory, and you review them before the quotation is created."
      footer={<><Button onClick={close}>Cancel</Button><Button variant="primary" disabled={!chosen.length} onClick={create}>Create quotation with {chosen.length} items</Button></>}>
      <div className="grid gap-4">
        <label className="flex cursor-pointer flex-col items-center gap-2 rounded-xl border-2 border-dashed border-line-strong p-6 text-center hover:border-gold">
          <UploadCloud className="size-7 text-gold" />
          <span className="text-sm font-semibold text-ink-2">{name ? `Loaded: ${name}` : 'Choose enquiry file(s)'}</span>
          <span className="flex items-center gap-3 text-xs text-muted"><span className="inline-flex items-center gap-1"><FileSpreadsheet className="size-3.5" />Excel / CSV</span><span className="inline-flex items-center gap-1"><ImageIcon className="size-3.5" />Photo / screenshot (reads text)</span></span>
          <input type="file" multiple accept=".xlsx,.xls,.csv,image/*" className="hidden" disabled={!!busy} onChange={(e) => { void read(Array.from(e.target.files || [])); e.target.value = ''; }} />
        </label>
        {busy && <p className="text-sm font-semibold text-gold" role="status">{busy}</p>}
        {err && <p className="rounded-lg bg-bad/10 px-3 py-2 text-sm text-bad">{err}</p>}
        {rows.length > 0 && (
          <>
            <p className="text-sm text-muted"><b className="text-ink">{chosen.length}</b> items · <b className="text-ink">{matched}</b> matched to inventory (prices filled) · <b className="text-ink">{chosen.length - matched}</b> typed as custom lines. Check the text and quantities, especially for photos.</p>
            <div className="max-h-[48vh] divide-y divide-line overflow-y-auto rounded-xl border border-line">
              {rows.map((r, i) => {
                const p = r.productId ? pmap.get(r.productId) : null;
                return (
                  <div key={r.key} className="grid grid-cols-[auto_minmax(0,1fr)_72px_84px_auto] items-center gap-2 px-3 py-2">
                    <input type="checkbox" checked={r.include} onChange={(e) => set(i, { include: e.target.checked })} className="size-4 accent-[var(--gold)]" aria-label="Include" />
                    <div className="min-w-0">
                      <Input value={r.desc} onChange={(e) => set(i, { desc: e.target.value })} aria-label="Description" />
                      {p ? <p className="mt-1 flex items-center gap-1.5 truncate text-xs text-ok"><Badge tone="ok">Matched</Badge><span className="truncate">{p.name}{p.price != null ? ` · ${formatSAR(p.price)}` : ''}</span><button type="button" onClick={() => set(i, { productId: null })} className="text-muted hover:text-ink" title="Don't link to this product"><Link2Off className="size-3.5" /></button></p>
                        : <p className="mt-1 text-xs text-muted">No inventory match — will be added as a custom line</p>}
                    </div>
                    <Input type="number" min="0" step="any" value={r.qty} onChange={(e) => set(i, { qty: Number(e.target.value) })} aria-label="Qty" className="tabular" />
                    <Input value={r.unit} onChange={(e) => set(i, { unit: e.target.value.toUpperCase() })} aria-label="Unit" />
                    <Button size="icon-sm" variant="ghost" aria-label="Remove" onClick={() => setRows((rs) => rs.filter((_, j) => j !== i))}><Trash2 /></Button>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>
    </Dialog>
  );
}
