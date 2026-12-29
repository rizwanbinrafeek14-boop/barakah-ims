import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { FileSpreadsheet, UploadCloud } from 'lucide-react';
import { Badge, Button, Checkbox, Dialog, Field, Input, Select } from '@/components/ui';
import { useInvalidate, useProducts, qk } from '@/data/queries';
import { must, sb } from '@/lib/supabase';
import { useAuth, logActivity } from '@/lib/auth';
import { CATEGORIES, subtypesFor } from '@/domain/catalogue';
import { COMPANIES, type CompanyCode, type Product } from '@/domain/types';
import { COMPANY_NAMES } from '@/domain/companies';
import { detectColumns, guessCategory, guessMaterial, guessSubtype, importChanges, parseQty, splitThree } from '@/domain/importGuess';
import { recordOpeningStock, setStock } from '@/data/mutations';
import { sameItemKey } from '@/domain/duplicates';
import { errMsg } from '@/lib/utils';

interface Row {
  include: boolean; name: string; code: string; size: string; material: string | null; category: string; sub_type: string | null; unit: string; brand: string; price: number | null; qty: number; duplicate: boolean;
  /** the saved product with this code: the row updates it instead of adding a new one */
  existing: Product | null;
  /** cells exactly as in the file (empty = leave the product's value alone) and the per-company stock columns, if any */
  file: { size: string; material: string; category: string; sub_type: string; unit: string; brand: string; hasQty: boolean; cos: Record<CompanyCode, number> | null };
}

export function ImportDialog({ open, onClose }: { open: boolean; onClose(): void }) {
  const { data: products = [] } = useProducts({ withArchived: true });
  const { profile } = useAuth();
  const invalidate = useInvalidate();
  const [file, setFile] = useState<File | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [target, setTarget] = useState<CompanyCode | 'all'>('bv');
  const [catOverride, setCatOverride] = useState('');
  const [subOverride, setSubOverride] = useState('');
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [err, setErr] = useState('');

  const byCode = useMemo(() => new Map(products.filter((p) => !p.archived_at && p.code).map((p) => [p.code!.trim().toLowerCase(), p])), [products]);
  const archivedCodes = useMemo(() => new Set(products.filter((p) => p.archived_at && p.code).map((p) => p.code!.trim().toLowerCase())), [products]);
  // the same item already saved under another code is a duplicate too (it made the double CPVC couplings)
  const items = useMemo(() => new Map(products.map((p) => [sameItemKey(p), p.id])), [products]);

  const reset = () => { setFile(null); setRows([]); setErr(''); setProgress(0); setCatOverride(''); setSubOverride(''); };

  const read = async (f: File) => {
    setFile(f); setErr(''); setRows([]);
    try {
      const XLSX = await import('xlsx');
      const wb = XLSX.read(await f.arrayBuffer(), { type: 'array' });
      // Use the first sheet that has a product header; in this app's own export that is "All Products" (one plain row per product)
      let data: unknown[][] = []; let det: ReturnType<typeof detectColumns> = null;
      for (const name of [...wb.SheetNames].sort((a, b) => Number(b === 'All Products') - Number(a === 'All Products'))) {
        const rows = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[name], { header: 1, blankrows: false, defval: '' });
        const d = detectColumns(rows);
        if (d) { data = rows; det = d; break; }
      }
      if (!det) { setErr('Could not find a "Name" or "Description" column in the first 30 rows of any sheet. Add a header row and try again.'); return; }
      const c = det.cols;
      const get = (r: unknown[], k: keyof typeof c) => (c[k] === undefined ? '' : String(r[c[k]!] ?? '').trim());
      const out: Row[] = [];
      const seen = new Set<string>(); // the same item, or the same code, twice in one file is added once
      for (const r of data.slice(det.headerRow + 1)) {
        const name = get(r, 'name');
        if (!name || name.length < 2) continue;
        const grade = get(r, 'grade');
        const text = `${name} ${grade}`;
        const fileCat = get(r, 'category') && CATEGORIES.find((x) => x.toLowerCase() === get(r, 'category').toLowerCase());
        // a Category cell that is not one of the app's categories ("CAP", "BALL VALVE") is the sub-category, kept as written
        const fileSub = get(r, 'sub_type') || (fileCat ? '' : get(r, 'category'));
        const guessed = guessCategory(`${fileSub} ${text}`);
        const category = fileCat || (guessed === 'Fittings' && /^f(cs|ss)\b/i.test(name) ? 'Forged Steel Fittings' : guessed);
        const code = get(r, 'code');
        const size = [get(r, 'size'), grade].filter(Boolean).join(' · ');
        const priceRaw = parseFloat(get(r, 'price').replace(/,/g, ''));
        const key = sameItemKey({ name, size });
        const codeKey = code && `code:${code.toLowerCase()}`;
        const repeated = seen.has(key) || (!!codeKey && seen.has(codeKey));
        const existing = (code && byCode.get(code.toLowerCase())) || null;
        const sameItem = items.get(key);
        const hasCos = c.bv !== undefined || c.is !== undefined || c.sw !== undefined;
        out.push({
          include: true, name, code, size, material: guessMaterial(text, get(r, 'material')), category, sub_type: fileSub || guessSubtype(text, category),
          unit: (get(r, 'unit') || 'PCS').toUpperCase(), brand: get(r, 'brand'), price: priceRaw >= 0 ? priceRaw : null,
          qty: parseQty(c.qty === undefined ? 0 : r[c.qty]), existing,
          // a different saved product is the same item, the code belongs to an archived product, or the item is twice in this file
          duplicate: !existing && ((!!code && archivedCodes.has(code.toLowerCase())) || !!sameItem) || repeated,
          file: {
            size, material: get(r, 'material') ? guessMaterial(text, get(r, 'material')) ?? '' : '', category: fileCat || '', sub_type: fileSub, unit: get(r, 'unit').toUpperCase(), brand: get(r, 'brand'),
            hasQty: c.qty !== undefined || hasCos,
            cos: hasCos ? { bv: parseQty(c.bv === undefined ? 0 : r[c.bv]), is: parseQty(c.is === undefined ? 0 : r[c.is]), sw: parseQty(c.sw === undefined ? 0 : r[c.sw]) } : null,
          },
        });
        seen.add(key); if (codeKey) seen.add(codeKey);
      }
      out.forEach((x) => { if (x.duplicate) x.include = false; });
      if (!out.length) setErr('No product rows found under the header.');
      setRows(out);
    } catch (e) { setErr('Could not read this file: ' + errMsg(e)); }
  };

  // stock an import row sets on its company columns, or on the chosen company from a single Qty column
  const stockFor = (r: Row): Record<CompanyCode, number> | null => {
    if (r.file.cos) return r.file.cos;
    if (!r.file.hasQty) return null;
    if (target === 'all') { const q = splitThree(r.qty); return { bv: q[0], is: q[1], sw: q[2] }; }
    return { bv: r.existing?.qty_bv ?? 0, is: r.existing?.qty_is ?? 0, sw: r.existing?.qty_sw ?? 0, [target]: r.qty };
  };
  const changesOf = (r: Row) => (r.existing ? importChanges(r.existing, { name: r.name, price: r.price, ...r.file }, stockFor(r)) : null);
  const chosen = rows.filter((r) => r.include && (!r.existing || changesOf(r)!.changed.length > 0));
  const counts = { add: rows.filter((r) => !r.existing && !r.duplicate).length, update: rows.filter((r) => r.existing && !r.duplicate && changesOf(r)!.changed.length).length };
  const same = rows.filter((r) => r.existing && !r.duplicate && !changesOf(r)!.changed.length).length;
  const save = async () => {
    if (!chosen.length) return;
    setBusy(true); setProgress(0);
    let done = 0, updated = 0;
    const adds = chosen.filter((r) => !r.existing), ups = chosen.filter((r) => r.existing);
    try {
      // updates, 8 at a time; stock goes through setStock so each change is a movement in the history
      for (let i = 0; i < ups.length; i += 8) {
        await Promise.all(ups.slice(i, i + 8).map(async (r) => {
          const { patch, stock } = changesOf(r)!;
          if (Object.keys(patch).length) must(await sb.from('products').update({ ...patch, updated_at: new Date().toISOString() }).eq('id', r.existing!.id));
          if (stock) await setStock(r.existing!, stock, { reference: 'Excel update', notes: file?.name || 'Excel import', userId: profile?.id ?? null });
        }));
        updated += ups.slice(i, i + 8).length; done = updated; setProgress(Math.round((done / chosen.length) * 100));
      }
      for (let i = 0; i < adds.length; i += 200) {
        const batch = adds.slice(i, i + 200).map((r) => {
          const s = stockFor(r) ?? { bv: 0, is: 0, sw: 0 };
          const q = COMPANIES.map((co) => s[co]);
          return {
            name: r.name, code: r.code || null, size: r.size || null, material: r.material, unit: r.unit, brand: r.brand || null, price: r.price,
            category: catOverride || r.category, sub_type: subOverride || r.sub_type, description: null, min_qty: 10,
            qty_bv: q[0], qty_is: q[1], qty_sw: q[2], created_by: profile?.id ?? null,
          };
        });
        const inserted = must(await sb.from('products').insert(batch).select('id,qty_bv,qty_is,qty_sw')) as { id: string; qty_bv: number; qty_is: number; qty_sw: number }[];
        done += batch.length; setProgress(Math.round((done / chosen.length) * 100));
        const lost = await recordOpeningStock(inserted, 'Excel import', file?.name || null, profile?.id);
        // their codes now exist, so importing the same file again sets the stock through the history
        if (lost) throw new Error(`The last ${inserted.length} products were added with stock 0: their opening stock could not be recorded (${lost}). Import the file again to add it.`);
      }
      const added = done - updated;
      logActivity('product_import', `Imported ${file?.name}: ${added} added, ${updated} updated`);
      toast.success([added && `Added ${added}`, updated && `updated ${updated}`].filter(Boolean).join(', ').replace(/^./, (c) => c.toUpperCase()) + ' products');
      await invalidate(qk.products, qk.movements);
      reset(); onClose();
    } catch (e) {
      toast.error(`Import stopped after ${done} products`, { description: errMsg(e) });
      await invalidate(qk.products, qk.movements);
    } finally { setBusy(false); }
  };

  const setRow = (i: number, patch: Partial<Row>) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v && !busy) { reset(); onClose(); } }} size="xl" title="Import products from Excel"
      description="Reads the first sheet with a product header (Description, Code, Size, Qty, Unit, Material, Brand, Price). A row whose code already exists updates that product; empty cells leave it as it is."
      footer={rows.length ? <>
        <Button onClick={reset} disabled={busy}>Choose another file</Button>
        <Button variant="primary" loading={busy} disabled={!chosen.length} onClick={save}>{busy ? `Importing… ${progress}%` : `Import ${chosen.length} product${chosen.length === 1 ? '' : 's'}`}</Button>
      </> : undefined}>
      {!rows.length ? (
        <label className="flex cursor-pointer flex-col items-center gap-3 rounded-2xl border-2 border-dashed border-line-strong p-10 text-center hover:border-gold hover:bg-gold-soft/30"
          onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) void read(f); }}>
          <UploadCloud className="size-10 text-gold" />
          <span className="text-[15px] font-semibold text-ink">Drop an Excel or CSV file here</span>
          <span className="text-sm text-muted">or click to browse · .xlsx, .xls, .csv</span>
          {file && <Badge tone="info"><FileSpreadsheet className="size-3" />{file.name}</Badge>}
          {err && <p className="max-w-md text-sm text-bad">{err}</p>}
          <input type="file" accept=".xlsx,.xls,.csv" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) void read(f); }} />
        </label>
      ) : (
        <div className="grid gap-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Put the quantities into"><Select value={target} onChange={(e) => setTarget(e.target.value as CompanyCode | 'all')}>{COMPANIES.map((c) => <option key={c} value={c}>{COMPANY_NAMES[c]}</option>)}<option value="all">Split across all three</option></Select></Field>
            <Field label="Category for new rows" hint="Leave empty to use the detected one"><Select value={catOverride} onChange={(e) => { setCatOverride(e.target.value); setSubOverride(''); }}><option value="">Auto-detect per row</option>{CATEGORIES.map((c) => <option key={c}>{c}</option>)}</Select></Field>
            <Field label="Sub-type for new rows"><Select value={subOverride} disabled={!catOverride} onChange={(e) => setSubOverride(e.target.value)}><option value="">Auto-detect per row</option>{subtypesFor(catOverride).map((s) => <option key={s}>{s}</option>)}</Select></Field>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <Badge tone="info">{rows.length} rows found</Badge>
            {counts.add > 0 && <Badge tone="ok">{counts.add} new</Badge>}
            {counts.update > 0 && <Badge tone="info">{counts.update} will update</Badge>}
            {same > 0 && <Badge>{same} unchanged</Badge>}
            {rows.some((r) => r.duplicate) && <Badge tone="warn">{rows.filter((r) => r.duplicate).length} duplicates skipped</Badge>}
            <Button size="sm" variant="ghost" onClick={() => setRows((rs) => rs.map((r) => ({ ...r, include: true })))}>Tick all</Button>
            <Button size="sm" variant="ghost" onClick={() => setRows((rs) => rs.map((r) => ({ ...r, include: false })))}>Untick all</Button>
          </div>
          <div className="max-h-[48vh] overflow-auto rounded-xl border border-line">
            <table className="w-full min-w-[900px] text-[13px]">
              <thead className="sticky top-0 bg-surface-2 text-xs font-medium text-muted">
                <tr>{['', 'Name', 'Code', 'Size', 'Material', 'Category', 'Sub-type', 'Qty', 'Unit'].map((h) => <th key={h} className="px-2 py-2 text-start">{h}</th>)}</tr>
              </thead>
              <tbody className="divide-y divide-line">
                {rows.slice(0, 1000).map((r, i) => { const ch = changesOf(r); const on = chosen.includes(r); return (
                  <tr key={i} className={on ? '' : 'opacity-50'}>
                    <td className="px-2 py-1"><Checkbox checked={on} onChange={(v) => setRow(i, { include: v })} /></td>
                    <td className="px-2 py-1"><Input value={r.name} onChange={(e) => setRow(i, { name: e.target.value })} className="h-8 min-w-[220px] text-[13px]" /></td>
                    <td className="px-2 py-1 font-mono text-xs">{r.code || '—'}
                      {r.duplicate ? <Badge tone="warn" className="ms-1">duplicate</Badge>
                        : ch ? <Badge tone={ch.changed.length ? 'info' : undefined} className="ms-1">{ch.changed.length ? `update ${ch.changed.join(', ')}` : 'unchanged'}</Badge> : null}</td>
                    <td className="px-2 py-1">{r.size || '—'}</td>
                    <td className="px-2 py-1">{r.material || '—'}</td>
                    <td className="px-2 py-1">{catOverride || r.category}</td>
                    <td className="px-2 py-1">{subOverride || r.sub_type || '—'}</td>
                    <td className="px-2 py-1 font-semibold tabular">{r.qty}</td>
                    <td className="px-2 py-1">{r.unit}</td>
                  </tr>
                ); })}
              </tbody>
            </table>
            {rows.length > 1000 && <p className="p-2 text-center text-xs text-muted">Showing the first 1000 rows for review — all {rows.length} ticked rows will be imported.</p>}
          </div>
        </div>
      )}
    </Dialog>
  );
}
