import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { Copy, Plus, Trash2, X } from 'lucide-react';
import { Button, Card, CardHeader, Field, Input, PageHeader, Select } from '@/components/ui';
import { qk, useInvalidate, useProducts, useSettings } from '@/data/queries';
import { saveProduct, type ProductInput } from '@/data/mutations';
import { CATEGORIES, MATERIALS, UNITS, isCatEnabled, subtypesFor } from '@/domain/catalogue';
import { nextSequenceCode, SIZE_CODES } from '@/domain/codes';
import { COMPANY_NAMES } from '@/domain/companies';
import { COMPANIES } from '@/domain/types';
import { useAuth } from '@/lib/auth';
import { errMsg } from '@/lib/utils';

type Row = { size: string; name: string; code: string; price: string; bv: string; is: string; sw: string };
const blank: Row = { size: '', name: '', code: '', price: '', bv: '', is: '', sw: '' };

/** Several products of one family at once: the shared fields are picked once, each row holds what differs. */
export default function AddSeveral() {
  const nav = useNavigate();
  const { profile } = useAuth();
  const invalidate = useInvalidate();
  const { data: products = [] } = useProducts({ withArchived: true });
  const { data: settings } = useSettings();

  const [matChoice, setMatChoice] = useState('CS');
  const [otherMat, setOtherMat] = useState('');
  const [category, setCategory] = useState('Valves');
  const [subType, setSubType] = useState('');
  const [customSub, setCustomSub] = useState(false);
  const [brand, setBrand] = useState('');
  const [unit, setUnit] = useState('PCS');
  const [minQty, setMinQty] = useState('10');
  const [rows, setRows] = useState<Row[]>([{ ...blank }, { ...blank }, { ...blank }]);
  const [saving, setSaving] = useState(false);

  const material = matChoice === 'Other' ? otherMat.trim() : matChoice;
  const subtypes = subtypesFor(category);
  const categories = useMemo(() => {
    const list = CATEGORIES.filter((c) => !material || isCatEnabled(settings?.catMatrix || {}, material, c));
    if (!list.includes(category)) list.push(category);
    return list;
  }, [settings?.catMatrix, material, category]);

  const autoName = (r: Row) => [material, subType.trim(), r.size.trim()].filter(Boolean).join(' ');
  const filled = (r: Row) => !!(r.size.trim() || r.name.trim() || r.code.trim());
  // Rows left without a code get the next codes in the existing sequence, in row order.
  const codes = useMemo(() => {
    const taken = products.map((p) => p.code).concat(rows.map((r) => r.code.trim() || null));
    return rows.map((r) => {
      if (r.code.trim() || !filled(r)) return r.code.trim().toUpperCase();
      const next = nextSequenceCode({ material, category, subtype: subType, size: r.size }, taken)?.code || '';
      if (next) taken.push(next);
      return next;
    });
  }, [rows, products, material, category, subType]);
  const clash = (i: number) => {
    const c = rows[i].code.trim().toLowerCase();
    return !!c && (products.some((p) => (p.code || '').trim().toLowerCase() === c) || rows.some((r, j) => j !== i && r.code.trim().toLowerCase() === c));
  };

  const table = useRef<HTMLTableSectionElement>(null);
  const grew = useRef(false);
  useEffect(() => {
    if (!grew.current) return;
    grew.current = false;
    table.current?.querySelector<HTMLInputElement>('tr:last-child input')?.focus();
  }, [rows.length]);
  const addRow = (from?: Row) => { grew.current = true; setRows((rs) => [...rs, from ? { ...from, code: '' } : { ...blank }]); };
  const setCell = (i: number, k: keyof Row, v: string) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, [k]: v } : r)));

  const submit = async () => {
    if (matChoice === 'Other' && !otherMat.trim()) { toast.error('Type the material name'); return; }
    const todo = rows.map((r, i) => ({ r, i })).filter(({ r }) => filled(r));
    if (!todo.length) { toast.error('Fill in at least one row'); return; }
    if (todo.some(({ r }) => !(r.name.trim() || autoName(r)))) { toast.error('Each row needs a size or a product name'); return; }
    if (todo.some(({ i }) => clash(i))) { toast.error('Another product already uses one of these SKUs'); return; }
    setSaving(true);
    const done: number[] = [];
    try {
      for (const { r, i } of todo) {
        const input = {
          name: r.name.trim() || autoName(r), code: codes[i] || null, material: material || null, category, sub_type: subType.trim() || null,
          size: r.size.trim() || null, brand: brand.trim() || null, unit, price: r.price === '' ? null : Number(r.price), min_qty: Number(minQty) || 0,
          qty_bv: Number(r.bv) || 0, qty_is: Number(r.is) || 0, qty_sw: Number(r.sw) || 0, photo_url: null,
        } as ProductInput;
        await saveProduct(input, { userId: profile?.id });
        done.push(i);
      }
      toast.success(`${done.length} products added`);
    } catch (e) {
      toast.error(done.length ? `${done.length} added, then one failed` : 'Could not add products', { description: errMsg(e) });
    } finally {
      setSaving(false);
      if (done.length) await invalidate(qk.products, qk.movements);
    }
    if (done.length === todo.length) nav('/products');
    else setRows((rs) => rs.filter((_, i) => !done.includes(i))); // saved rows leave the table, so saving again adds no duplicates
  };

  const count = rows.filter(filled).length;
  return (
    <div className="grid gap-5">
      <PageHeader title="Add several" subtitle="Same family, many sizes: pick the shared details once, then one line per product."
        actions={<>
          <Button variant="ghost" onClick={() => nav('/products/new', { replace: true })}>Add one instead</Button>
          <Button onClick={() => nav('/products')}>Cancel</Button>
          <Button variant="primary" loading={saving} onClick={() => void submit()}>Add {count || ''} products</Button>
        </>} />

      <Card>
        <CardHeader title="1. Shared by every row" />
        <div className="grid gap-4 p-5 sm:grid-cols-3">
          <Field label="Material">
            <Select value={matChoice} onChange={(e) => setMatChoice(e.target.value)}>{MATERIALS.map((m) => <option key={m}>{m}</option>)}<option value="Other">Other…</option></Select>
          </Field>
          {matChoice === 'Other' && <Field label="Material name" required><Input value={otherMat} onChange={(e) => setOtherMat(e.target.value)} placeholder="e.g. Duplex 2205" /></Field>}
          <Field label="Category">
            <Select value={category} onChange={(e) => { setCategory(e.target.value); setSubType(''); setCustomSub(false); }}>{categories.map((c) => <option key={c}>{c}</option>)}</Select>
          </Field>
          <Field label="Product family" hint="The sub-type, e.g. Gate Valve">
            {customSub || subtypes.length === 0 ? (
              <div className="flex gap-1.5">
                <Input value={subType} onChange={(e) => setSubType(e.target.value)} placeholder="Type a family" />
                {subtypes.length > 0 && <Button size="icon" variant="ghost" aria-label="Pick from list" onClick={() => { setCustomSub(false); setSubType(''); }}><X /></Button>}
              </div>
            ) : (
              <Select value={subType} onChange={(e) => (e.target.value === '__custom' ? (setCustomSub(true), setSubType('')) : setSubType(e.target.value))}>
                <option value="">— Select —</option>{subtypes.map((s) => <option key={s}>{s}</option>)}<option value="__custom">Other (type it)…</option>
              </Select>
            )}
          </Field>
          <Field label="Brand / manufacturer"><Input value={brand} onChange={(e) => setBrand(e.target.value)} placeholder="e.g. Velan" /></Field>
          <Field label="Unit"><Select value={unit} onChange={(e) => setUnit(e.target.value)}>{UNITS.map((u) => <option key={u}>{u}</option>)}</Select></Field>
          <Field label="Min. qty" hint="Shows it under Low stock"><Input type="number" min="0" value={minQty} onChange={(e) => setMinQty(e.target.value)} /></Field>
        </div>
      </Card>

      <Card>
        <CardHeader title="2. One line per product" subtitle="Leave name or SKU empty to use the grey suggestion. Press Enter on the last line for a new one." />
        <div className="overflow-x-auto p-3 sm:p-5">
          <table className="w-full min-w-[880px] border-separate border-spacing-x-1.5 border-spacing-y-1.5 text-sm">
            <thead>
              <tr className="text-start text-[12px] font-semibold text-ink-2">
                <th className="w-8" /><th className="w-32 text-start">Size</th><th className="text-start">Product name</th><th className="w-40 text-start">SKU</th>
                <th className="w-28 text-start">Price (SAR)</th>
                {COMPANIES.map((c) => <th key={c} className="w-24 text-start" title={`Opening stock at ${COMPANY_NAMES[c]}`}>Stock · {COMPANY_NAMES[c].replace(/^Barakah /, '')}</th>)}
                <th className="w-20" />
              </tr>
            </thead>
            <tbody ref={table}>
              {rows.map((r, i) => (
                <tr key={i} onKeyDown={(e) => { if (e.key === 'Enter' && i === rows.length - 1 && filled(r)) { e.preventDefault(); addRow(); } }}>
                  <td className="text-center text-xs text-muted tabular">{i + 1}</td>
                  <td><Input aria-label={`Size, line ${i + 1}`} value={r.size} onChange={(e) => setCell(i, 'size', e.target.value)} placeholder='e.g. 2"' list="several-sizes" /></td>
                  <td><Input aria-label={`Product name, line ${i + 1}`} value={r.name} onChange={(e) => setCell(i, 'name', e.target.value)} placeholder={autoName(r) || 'Product name'} /></td>
                  <td><Input aria-label={`SKU, line ${i + 1}`} value={r.code} onChange={(e) => setCell(i, 'code', e.target.value.toUpperCase())} placeholder={codes[i] || 'SKU'}
                    className={`font-mono ${clash(i) ? 'border-bad' : ''}`} title={clash(i) ? 'Another product already uses this SKU' : undefined} /></td>
                  <td><Input aria-label={`Price, line ${i + 1}`} type="number" step="0.01" min="0" value={r.price} onChange={(e) => setCell(i, 'price', e.target.value)} /></td>
                  {COMPANIES.map((c) => <td key={c}><Input aria-label={`Opening stock at ${COMPANY_NAMES[c]}, line ${i + 1}`} type="number" min="0" value={r[c]} onChange={(e) => setCell(i, c, e.target.value)} placeholder="0" /></td>)}
                  <td className="whitespace-nowrap">
                    <Button size="icon" variant="ghost" aria-label={`Copy line ${i + 1}`} title="Copy this line below" onClick={() => addRow(r)}><Copy /></Button>
                    <Button size="icon" variant="ghost" aria-label={`Remove line ${i + 1}`} disabled={rows.length === 1} onClick={() => setRows(rows.filter((_, j) => j !== i))}><Trash2 /></Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <datalist id="several-sizes">{SIZE_CODES.map((c) => <option key={c.code} value={c.label} />)}</datalist>
          <Button variant="outline" className="mt-3" onClick={() => addRow()}><Plus />Add line</Button>
        </div>
      </Card>
      <p className="text-xs text-muted">Photos, specifications and documents can be added to each product afterwards from its edit page.</p>
    </div>
  );
}
