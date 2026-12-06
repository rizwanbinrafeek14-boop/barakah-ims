import { useEffect, useMemo, useState } from 'react';
import { Button, Dialog, Input, Select } from '@/components/ui';
import { detectColumns } from '@/domain/importGuess';
import { normUnit, type EnquiryItem } from '@/domain/enquiryParse';
import { safeLocal } from '@/lib/utils';
import type { SheetData } from './extract';

type Role = '' | 'desc' | 'qty' | 'unit' | 'extra';
const ROLE_LABEL: Record<Role, string> = { '': '— ignore —', desc: 'Description', qty: 'Qty', unit: 'Unit', extra: 'Add to description' };
const cell = (v: unknown) => String(v ?? '').trim();
const numeric = (v: unknown) => /^[\d,.]+$/.test(cell(v)) && cell(v) !== '';
const MAP_KEY = 'bims_enq_map';

/** Guess columns: header words first, then "longest text = description, mostly numbers = qty". */
export function guessMapping(rows: unknown[][]): { roles: Role[]; first: number } {
  const width = Math.max(0, ...rows.slice(0, 40).map((r) => (r as unknown[]).length));
  const roles: Role[] = Array(width).fill('');
  const det = detectColumns(rows);
  if (det) {
    const c = det.cols;
    if (c.name !== undefined) roles[c.name] = 'desc';
    if (c.qty !== undefined) roles[c.qty] = 'qty';
    if (c.unit !== undefined) roles[c.unit] = 'unit';
    for (const k of ['size', 'material', 'grade'] as const) if (c[k] !== undefined && !roles[c[k]!]) roles[c[k]!] = 'extra';
    return { roles, first: det.headerRow + 1 };
  }
  const sample = rows.slice(0, 40);
  let bestText = -1, bestLen = 0, bestNum = -1, bestNumShare = 0;
  for (let c = 0; c < width; c++) {
    const vals = sample.map((r) => r[c]).filter((v) => cell(v));
    if (!vals.length) continue;
    const len = vals.reduce<number>((a, v) => a + (numeric(v) ? 0 : cell(v).length), 0) / vals.length;
    const share = vals.filter(numeric).length / vals.length;
    if (len > bestLen) { bestLen = len; bestText = c; }
    if (share > bestNumShare && share > 0.6 && c !== bestText) { bestNumShare = share; bestNum = c; }
  }
  if (bestText >= 0) roles[bestText] = 'desc';
  if (bestNum >= 0 && bestNum !== bestText) roles[bestNum] = 'qty';
  // No header found: start at the first row that looks like an item (text description + a number after it).
  let first = 0;
  if (bestText >= 0) { const k = rows.findIndex((r) => cell(r[bestText]).length > 3 && r.some((v, c) => c !== bestText && numeric(v))); if (k > 0) first = k; }
  return { roles, first };
}

export function applyMapping(rows: unknown[][], roles: Role[], first: number): EnquiryItem[] {
  const di = roles.indexOf('desc'), qi = roles.indexOf('qty'), ui = roles.indexOf('unit');
  if (di < 0) return [];
  const out: EnquiryItem[] = [];
  for (const r of rows.slice(first)) {
    const base = cell(r[di]);
    if (base.length < 2 || /^(total|sub ?total|vat|grand total|notes?|terms)\b/i.test(base)) continue;
    const extra = roles.flatMap((x, i) => (x === 'extra' && cell(r[i]) ? [cell(r[i])] : []));
    const q = qi >= 0 ? parseFloat(cell(r[qi]).replace(/,/g, '')) : NaN;
    out.push({ desc: [base, ...extra].join(' ').replace(/\s+/g, ' '), qty: Number.isFinite(q) && q > 0 ? q : 1, unit: ui >= 0 && cell(r[ui]) ? normUnit(cell(r[ui])) : 'PCS' });
  }
  return out;
}

/** Shows the first rows of the spreadsheet; the columns are pre-selected and can be corrected with one click. The choice is remembered per layout. */
export function SheetMapper({ file, sheets, onDone, onCancel }: { file: string; sheets: SheetData[]; onDone(items: EnquiryItem[]): void; onCancel(): void }) {
  const [si, setSi] = useState(() => { const k = sheets.findIndex((s) => detectColumns(s.rows)); return k >= 0 ? k : 0; });
  const rows = sheets[si].rows;
  const sig = useMemo(() => rows.slice(0, 6).map((r) => r.map(cell).join('|').toLowerCase()).join('~').slice(0, 200), [rows]);
  const [roles, setRoles] = useState<Role[]>([]);
  const [first, setFirst] = useState(0);
  useEffect(() => {
    try {
      const saved = JSON.parse(safeLocal(MAP_KEY) || '{}')[sheets[si].rows[0]?.map(cell).join('|').toLowerCase() || ''];
      if (saved?.roles) { setRoles(saved.roles); setFirst(saved.first); return; }
    } catch { /* ignore */ }
    const g = guessMapping(rows); setRoles(g.roles); setFirst(g.first);
  }, [si, rows, sheets, sig]);
  const width = roles.length;
  const items = useMemo(() => applyMapping(rows, roles, first), [rows, roles, first]);
  const setRole = (c: number, r: Role) => setRoles((rs) => rs.map((x, i) => (i === c ? r : r === 'desc' || r === 'qty' || r === 'unit' ? (x === r ? '' : x) : x)));
  const use = () => {
    try { const all = JSON.parse(safeLocal(MAP_KEY) || '{}'); all[rows[0]?.map(cell).join('|').toLowerCase() || ''] = { roles, first }; safeLocal(MAP_KEY, JSON.stringify(all)); } catch { /* ignore */ }
    onDone(items);
  };
  return (
    <Dialog open onOpenChange={(v) => !v && onCancel()} size="xl" title={`Match columns — ${file}`} description="Check which column is the Description, Qty and Unit. Rows above “first item row” are skipped. Your choice is remembered for this layout."
      footer={<><Button onClick={onCancel}>Cancel</Button><Button variant="primary" disabled={!items.length} onClick={use}>Use {items.length} items</Button></>}>
      <div className="grid gap-3">
        <div className="flex flex-wrap items-center gap-3 text-sm">
          {sheets.length > 1 && <Select value={si} onChange={(e) => setSi(Number(e.target.value))} className="w-48" aria-label="Sheet">{sheets.map((s, i) => <option key={s.name} value={i}>Sheet: {s.name}</option>)}</Select>}
          <label className="flex items-center gap-2 text-muted">First item row <Input type="number" min="1" value={first + 1} onChange={(e) => setFirst(Math.max(0, Number(e.target.value) - 1))} className="h-9 w-20" aria-label="First item row" /></label>
        </div>
        <div className="max-h-[42vh] overflow-auto rounded-xl border border-line">
          <table className="w-full text-[12.5px]">
            <thead className="sticky top-0 bg-surface"><tr><th className="w-8" />{Array.from({ length: width }, (_, c) => (
              <th key={c} className="min-w-[140px] p-1.5 text-start"><Select value={roles[c] || ''} onChange={(e) => setRole(c, e.target.value as Role)} className={`h-8 text-xs ${roles[c] ? 'border-gold bg-gold-soft font-semibold' : ''}`} aria-label={`Column ${c + 1} meaning`}>{(Object.keys(ROLE_LABEL) as Role[]).map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}</Select></th>
            ))}</tr></thead>
            <tbody className="divide-y divide-line">
              {rows.slice(0, 14).map((r, i) => (
                <tr key={i} className={i < first ? 'bg-surface-2/70 text-muted line-through decoration-transparent' : ''}>
                  <td className="px-2 text-[11px] text-muted tabular">{i + 1}</td>
                  {Array.from({ length: width }, (_, c) => <td key={c} className={`max-w-[260px] truncate px-2 py-1.5 ${i >= first && roles[c] ? 'font-medium text-ink' : ''}`} title={cell(r[c])}>{cell(r[c])}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!roles.includes('desc') && <p className="rounded-lg bg-warn-soft px-3 py-2 text-sm text-warn">Choose which column is the Description.</p>}
        {items.length > 0 && <p className="text-sm text-muted">Preview: <b className="text-ink">{items[0].desc}</b> — {items[0].qty} {items[0].unit}{items.length > 1 ? ` · and ${items.length - 1} more` : ''}</p>}
      </div>
    </Dialog>
  );
}
