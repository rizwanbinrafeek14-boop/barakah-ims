import { useEffect, useMemo, useState, type ClipboardEvent, type KeyboardEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { FileText, Plus, Trash2, X } from 'lucide-react';
import { Button, Card, CardHeader, Field, Input, PageHeader, Select } from '@/components/ui';
import { qk, saveSetting, useInvalidate, useProducts, useSettings } from '@/data/queries';
import { saveProduct, type ProductInput } from '@/data/mutations';
import { CATEGORIES, MATERIALS, UNITS, subtypesFor } from '@/domain/catalogue';
import { COMPANY_NAMES } from '@/domain/companies';
import { COMPANIES, type CompanyCode } from '@/domain/types';
import { familyLink, isBlank, lineProblems, newLine, pastedLines, resolveLines, type QuickLine, type QuickShared } from '@/domain/quickAdd';
import { logActivity, useAuth, usePerms } from '@/lib/auth';
import { errMsg } from '@/lib/utils';

const COLS = 'grid grid-cols-[2rem_7rem_minmax(12rem,1fr)_9rem_7rem_6rem_2.25rem] items-start gap-2';

/** Add many products of one family (one sub-category) at once: shared details once, then one line per size. */
export function QuickAdd({ start }: { start?: Partial<QuickShared> }) {
  const nav = useNavigate();
  const { profile } = useAuth();
  const invalidate = useInvalidate();
  const { data: products = [] } = useProducts({ withArchived: true });
  const { data: settings } = useSettings();
  const { isAdmin } = usePerms();
  const [s, setS] = useState<QuickShared>({ category: 'Valves', family: '', material: 'CS', unit: 'PCS', ...start });
  const [otherMat, setOtherMat] = useState(false);
  const [lines, setLines] = useState<QuickLine[]>(() => [1, 2, 3].map(newLine));
  const [nextKey, setNextKey] = useState(4);
  const [focus, setFocus] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [stockAt, setStockAt] = useState<CompanyCode>('bv');

  useEffect(() => {
    if (focus == null) return;
    document.querySelector<HTMLInputElement>(`[data-size="${focus}"]`)?.focus();
    setFocus(null);
  }, [focus, lines]);

  const families = useMemo(() => [...new Set([...subtypesFor(s.category), ...products.filter((p) => p.category === s.category && p.sub_type).map((p) => p.sub_type!.trim())])].sort(), [products, s.category]);
  const categories = useMemo(() => [...new Set([...CATEGORIES, ...products.map((p) => p.category).filter((c): c is string => !!c)])], [products]);
  const link = useMemo(() => familyLink(products, s), [products, s]);
  const resolved = useMemo(() => resolveLines(s, lines, products.map((p) => p.code), link.codes), [s, lines, products, link]);
  const problems = useMemo(() => lineProblems(lines, resolved, products), [lines, resolved, products]);
  const ready = lines.filter((l) => !isBlank(l));
  const listed = settings?.materials ?? MATERIALS;
  const materials = useMemo(() => [...new Set([...listed, ...products.map((p) => p.material?.trim()).filter((m): m is string => !!m), s.material].filter(Boolean))], [listed, products, s.material]);
  const blocked = !s.family.trim() || ready.length === 0 || problems.some(Boolean);

  const setShared = <K extends keyof QuickShared>(k: K, v: QuickShared[K]) => setS((x) => ({ ...x, [k]: v, ...(k === 'category' ? { family: '' } : {}), ...(k !== 'unit' ? { prefix: undefined } : {}) }));
  const setLine = (key: number, patch: Partial<QuickLine>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const addLines = (after: number | null, add: QuickLine[]) => {
    setLines((ls) => { const at = after == null ? ls.length : ls.findIndex((l) => l.key === after) + 1; return [...ls.slice(0, at), ...add, ...ls.slice(at)]; });
    setNextKey((k) => k + add.length);
  };
  const addLine = (after: number | null = null) => { const l = newLine(nextKey); addLines(after, [l]); setFocus(l.key); };
  const remove = (key: number) => setLines((ls) => (ls.length > 1 ? ls.filter((l) => l.key !== key) : [newLine(nextKey)]));
  // Enter goes to the next line, adding one at the end
  const onKey = (e: KeyboardEvent, i: number) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    if (i < lines.length - 1) setFocus(lines[i + 1].key); else addLine();
  };
  const onPaste = (e: ClipboardEvent, l: QuickLine) => {
    const text = e.clipboardData.getData('text');
    if (!/[\t\n]/.test(text.trim())) return;
    e.preventDefault();
    const rows = pastedLines(text, nextKey);
    if (!rows.length) return;
    addLines(l.key, rows);
    if (isBlank(l)) setLines((ls) => ls.filter((x) => x.key !== l.key));
    toast.success(`${rows.length} line(s) pasted`);
  };

  // admin only (the database refuses others): the typed material joins the list everyone picks from
  const addMaterial = async () => {
    const m = s.material.trim();
    try {
      await saveSetting('materials', JSON.stringify([...listed.filter((x) => !MATERIALS.includes(x)), m]));
      logActivity('settings', `Material added: ${m}`);
      await invalidate(qk.settings);
      setOtherMat(false);
      toast.success(`${m} added to the materials`);
    } catch (e) { toast.error('Could not add the material', { description: errMsg(e) }); }
  };

  const save = async () => {
    if (blocked) return;
    setSaving(true);
    const done: number[] = [];
    const n = (v: string) => (v === '' ? 0 : Number(v));
    try {
      for (const [i, l] of lines.entries()) {
        if (isBlank(l)) continue;
        const { name, code } = resolved[i];
        // only the columns every database version has, so this works before the optional updates too
        const input = {
          name: name.trim(), code: code.trim() || null, category: s.category, sub_type: link.subType, ...(link.cardId && { card_id: link.cardId }), material: s.material.trim() || null,
          unit: s.unit, size: l.size.trim() || null, price: l.price === '' ? null : Number(l.price), qty_bv: 0, qty_is: 0, qty_sw: 0, [`qty_${stockAt}`]: n(l.qty), min_qty: 10, photo_url: null,
        } as ProductInput;
        await saveProduct(input, { userId: profile?.id });
        done.push(l.key);
      }
      toast.success(`${done.length} product(s) added`, { description: `${s.family.trim()} · ${s.category}` });
      await invalidate(qk.products, qk.movements);
      nav('/products');
    } catch (e) {
      // the saved lines leave the table, so trying again never adds them twice
      setLines((ls) => ls.filter((l) => !done.includes(l.key)));
      toast.error(done.length ? `${done.length} added, then stopped` : 'Could not add products', { description: errMsg(e) });
      await invalidate(qk.products, qk.movements);
    } finally { setSaving(false); }
  };

  return (
    <div className="grid gap-5">
      <PageHeader title="Add products" subtitle="Several sizes of one product family at once: type the shared details once, then one line per product."
        actions={<>
          <Button variant="ghost" onClick={() => nav('/products/new?full=1')} title="One product with photos, specifications and documents"><FileText />Full form</Button>
          <Button onClick={() => (window.history.state?.idx > 0 ? nav(-1) : nav('/products'))}>Cancel</Button>
          <Button variant="primary" className="max-sm:hidden" loading={saving} disabled={blocked} onClick={() => void save()}>Save {ready.length || ''} product{ready.length === 1 ? '' : 's'}</Button>
        </>} />

      <Card>
        <CardHeader title="1. Product family" subtitle="Same for every line below" />
        <div className="grid gap-4 p-5 sm:grid-cols-2 xl:grid-cols-4">
          <Field label="Category"><Select value={s.category} onChange={(e) => setShared('category', e.target.value)}>{categories.map((c) => <option key={c}>{c}</option>)}</Select></Field>
          <Field label="Sub-category (family)" required hint={link.count ? `Adds to the existing ${link.subType} (${link.count} product${link.count === 1 ? '' : 's'})` : 'Pick an existing one or type a new one'}>
            <Input value={s.family} onChange={(e) => setShared('family', e.target.value)} list="qa-families" placeholder="e.g. Gate Valve" autoFocus />
            <datalist id="qa-families">{families.map((f) => <option key={f} value={f} />)}</datalist>
          </Field>
          <Field label="Material">
            {otherMat ? (
              <div className="flex gap-1.5">
                <Input value={s.material} onChange={(e) => setShared('material', e.target.value)} placeholder="Type the material, e.g. Duplex" autoFocus />
                {isAdmin && s.material.trim() && !listed.some((m) => m.toLowerCase() === s.material.trim().toLowerCase()) && (
                  <Button variant="ghost" title="Offer this material in every product form" onClick={() => void addMaterial()}>Add to list</Button>
                )}
                <Button size="icon" variant="ghost" aria-label="Pick from the list" onClick={() => { setOtherMat(false); setShared('material', 'CS'); }}><X /></Button>
              </div>
            ) : (
              <Select value={s.material} onChange={(e) => (e.target.value === '__other' ? (setOtherMat(true), setShared('material', '')) : setShared('material', e.target.value))}>
                <option value="">— None —</option>{materials.map((m) => <option key={m}>{m}</option>)}<option value="__other">Other (type it)…</option>
              </Select>
            )}
          </Field>
          <Field label="Unit"><Select value={s.unit} onChange={(e) => setShared('unit', e.target.value)}>{UNITS.map((u) => <option key={u}>{u}</option>)}</Select></Field>
        </div>
      </Card>

      <Card className="overflow-hidden">
        <CardHeader title="2. Products, one per line" subtitle="Name and item code fill in by themselves; type over them to change. Enter adds a line. You can paste rows from Excel: size, price, stock." />
        <div className="overflow-x-auto">
          <div className="min-w-[720px] px-5 pb-4">
            <div className={`${COLS} border-b border-line py-2 text-[11px] font-semibold uppercase tracking-wide text-muted`}>
              <span>#</span><span>Size</span><span>Product name</span><span>Item code</span><span>Price (SAR)</span>
              <select aria-label="Opening stock at" title="Which company gets the opening stock" value={stockAt} onChange={(e) => setStockAt(e.target.value as CompanyCode)}
                className="-my-1 w-full cursor-pointer rounded-md border border-line bg-surface px-1.5 py-1 text-xs font-semibold text-ink uppercase">
                {COMPANIES.map((c) => <option key={c} value={c}>Stock {c.toUpperCase()}</option>)}
              </select><span />
            </div>
            {lines.map((l, i) => {
              const r = resolved[i], err = problems[i], n = i + 1;
              return (
                <div key={l.key} className={`border-b border-line py-2 last:border-b-0 ${err ? 'bg-bad-soft/40' : ''}`}>
                  <div className={COLS} onKeyDown={(e) => onKey(e, i)}>
                    <span className="pt-2 text-xs font-semibold text-muted tabular">{n}</span>
                    <Input data-size={l.key} aria-label={`Size, line ${n}`} value={l.size} onChange={(e) => setLine(l.key, { size: e.target.value })} onPaste={(e) => onPaste(e, l)} placeholder='2"' />
                    <Input aria-label={`Product name, line ${n}`} value={r.name} onChange={(e) => setLine(l.key, { name: e.target.value || null })} className={l.name == null ? 'text-ink-2' : ''} />
                    <Input aria-label={`Item code, line ${n}`} value={r.code} onChange={(e) => setLine(l.key, { code: e.target.value ? e.target.value.toUpperCase() : null })} className={`font-mono text-xs ${l.code == null ? 'text-ink-2' : ''}`} />
                    <Input aria-label={`Price, line ${n}`} type="number" min="0" step="0.01" value={l.price} onChange={(e) => setLine(l.key, { price: e.target.value })} />
                    <Input aria-label={`Stock at ${COMPANY_NAMES[stockAt]}, line ${n}`} type="number" min="0" value={l.qty} onChange={(e) => setLine(l.key, { qty: e.target.value })} placeholder="0" />
                    <Button size="icon" variant="ghost" aria-label={`Remove line ${n}`} onClick={() => remove(l.key)}><Trash2 /></Button>
                  </div>
                  {err && <p role="alert" className="mt-1 ps-10 text-xs font-medium text-bad">{err}</p>}
                </div>
              );
            })}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 border-t border-line px-5 py-3">
          <Button variant="outline" onClick={() => addLine()}><Plus />Add line</Button>
          <p className="text-xs text-muted">{!s.family.trim() ? 'Type the sub-category first.' : `${ready.length} product(s) ready. Empty lines are skipped. Add photos afterwards from the card (Select → Assign photo).`}</p>
          <Button variant="primary" className="ms-auto" loading={saving} disabled={blocked} onClick={() => void save()}>Save {ready.length || ''} product{ready.length === 1 ? '' : 's'}</Button>
        </div>
      </Card>
    </div>
  );
}
