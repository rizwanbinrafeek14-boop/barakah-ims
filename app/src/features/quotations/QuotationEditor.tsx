import { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Plus, Search, Trash2, Type } from 'lucide-react';
import { Button, Dialog, Field, Input, Select, Textarea } from '@/components/ui';
import { useCustomers, useInvalidate, useProducts, useReserved, useSettings, qk } from '@/data/queries';
import { isSchemaError, must, sb } from '@/lib/supabase';
import { parseTerms } from '@/domain/quotePrint';
import { nextDocNo } from '@/data/docNumbers';
import { useAuth, usePerms, logActivity } from '@/lib/auth';
import { COMPANIES, type CompanyCode, type Product, type Quotation } from '@/domain/types';
import { COMPANY_NAMES } from '@/domain/companies';
import { UNITS } from '@/domain/catalogue';
import { formatSAR, lineTotal, totals } from '@/domain/money';
import { normalizeQuotStatus } from '@/domain/status';
import { cn, errMsg, todayISO } from '@/lib/utils';
import { qtyOf, reservedOf } from '@/domain/stock';

export const DELIVERY_TERMS = ['Ex-Works Dammam', 'Ex-Works Al Khobar', 'DDP', 'FOB', 'CIF', 'As per discussion'];
const SUGGEST = {
  validity: ['7 days', '15 days', '30 days'],
  delivery_time: ['Ex-stock', '3 days', '7 days', '2 weeks', '4 weeks'],
  payment_terms: ['Cash', '100% advance', '50% advance / 50% on delivery', 'Credit 30 days', 'As agreed'],
};

interface Line { key: string; product_id: string | null; custom_desc: string; qty: string; unit: string; unit_price: string }
const newLine = (): Line => ({ key: Math.random().toString(36).slice(2), product_id: null, custom_desc: '', qty: '1', unit: 'PCS', unit_price: '' });

/** On hand and reserved at the quotation's company; red when this line asks for more than is free. */
function Availability({ p, co, held, qty }: { p?: Product; co: CompanyCode; held: number; qty: number }) {
  if (!p) return null;
  const free = qtyOf(p, co) - held;
  return <span className={cn('text-[11px] tabular', qty > free ? 'font-semibold text-bad' : 'text-muted')}>{Math.max(0, free)} available{held > 0 && ` (${held} reserved)`}</span>;
}

function LineProduct({ line, products, onPick, onText }: { line: Line; products: Product[]; onPick(p: Product): void; onText(v: string): void }) {
  const [q, setQ] = useState('');
  const [focus, setFocus] = useState(false);
  const selected = line.product_id ? products.find((p) => p.id === line.product_id) : null;
  const hits = useMemo(() => {
    const s = q.trim().toLowerCase(); if (s.length < 2) return [];
    return products.filter((p) => !p.archived_at && (p.name.toLowerCase().includes(s) || (p.code || '').toLowerCase().includes(s))).slice(0, 12);
  }, [q, products]);
  if (selected) return <div className="flex h-10 items-center rounded-xl border border-line bg-surface-2 px-3 text-sm"><span className="min-w-0 flex-1 truncate font-medium text-ink">{selected.name}</span><span className="ms-2 font-mono text-[11px] text-muted">{selected.code}</span></div>;
  return (
    <div className="relative">
      <Search className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
      <Input value={line.custom_desc || q} placeholder="Search product or type a description"
        onFocus={() => setFocus(true)} onBlur={() => setTimeout(() => setFocus(false), 150)}
        onChange={(e) => { setQ(e.target.value); onText(e.target.value); }} className="ps-9" />
      {focus && hits.length > 0 && (
        <div className="absolute inset-x-0 top-11 z-10 max-h-60 overflow-y-auto rounded-xl border border-line bg-surface p-1 shadow-pop">
          {hits.map((p) => (
            <button key={p.id} type="button" onMouseDown={() => onPick(p)} className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-start text-sm hover:bg-surface-2">
              <span className="min-w-0 flex-1 truncate">{p.name}</span><span className="font-mono text-[11px] text-muted">{p.code}</span>{p.price != null && <span className="text-xs text-muted">{formatSAR(p.price)}</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function QuotationEditor({ open, onClose, onSaved, quotation, prefill }: { open: boolean; onClose(): void; onSaved?(): void; quotation?: Quotation; prefill?: { lines: Omit<Line, 'key'>[]; client_ref: string; client?: string; contact?: string; customer_id?: string; company?: CompanyCode; enquiryId?: string } | null }) {
  const { data: products = [] } = useProducts({ withArchived: true }); // a saved line can hold one since archived
  const reserved = useReserved(quotation?.id);
  const { data: settings } = useSettings();
  const customers = useCustomers();
  const { profile } = useAuth();
  const perms = usePerms();
  const invalidate = useInvalidate();
  const vatRate = settings?.vatRate ?? 15;
  const [h, setH] = useState({ company: 'bv' as CompanyCode, quot_date: todayISO(), client: '', customer_id: '', contact: '', client_ref: '', delivery: DELIVERY_TERMS[0], validity: '30 days', delivery_time: '', payment_terms: 'As agreed', notes: 'Prices in SAR.' });
  const [lines, setLines] = useState<Line[]>([newLine()]);
  const [saving, setSaving] = useState<'' | 'draft' | 'sent'>('');

  // Set once the header is saved, so trying again after a dropped connection doesn't make a second quotation
  const created = useRef<{ id: string; quot_no: string } | null>(null);
  const wasDraft = !quotation || normalizeQuotStatus(quotation.status) === 'draft';

  useEffect(() => {
    if (!open) return;
    created.current = null;
    if (quotation) {
      // Quotations saved before migration 011 keep their terms in the notes; lift them into the fields.
      const hasFields = quotation.validity != null || quotation.delivery_time != null || quotation.payment_terms != null;
      const old = parseTerms(quotation.notes);
      setH({ company: quotation.company, quot_date: (quotation.quot_date || quotation.created_at).slice(0, 10), client: quotation.client, customer_id: quotation.customer_id || '', contact: quotation.contact || '', client_ref: quotation.client_ref || '', delivery: quotation.delivery || DELIVERY_TERMS[0],
        validity: hasFields ? quotation.validity || '' : old.validity, delivery_time: hasFields ? quotation.delivery_time || '' : old.delivery, payment_terms: hasFields ? quotation.payment_terms || '' : old.payment, notes: hasFields ? quotation.notes || '' : old.remarks });
      const ls = [...(quotation.quotation_lines || [])].sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));
      setLines(ls.length ? ls.map((l) => ({ key: l.id || Math.random().toString(36), product_id: l.product_id, custom_desc: l.custom_desc || '', qty: String(l.qty ?? 1), unit: l.unit || 'PCS', unit_price: String(l.unit_price ?? '') })) : [newLine()]);
    } else {
      setH((x) => ({ ...x, company: prefill?.company || perms.companies[0] || 'bv', quot_date: todayISO(), client: prefill?.client || '', customer_id: prefill?.customer_id || '', contact: prefill?.contact || '', client_ref: prefill?.client_ref || '' }));
      setLines(prefill?.lines.length ? prefill.lines.map((l) => ({ ...l, key: Math.random().toString(36).slice(2) })) : [newLine()]);
    }
  }, [open, quotation]); // eslint-disable-line react-hooks/exhaustive-deps

  const isItem = (l: Line) => !!l.product_id || !!l.custom_desc.trim();
  const t = totals(lines.filter(isItem).map((l) => ({ qty: l.qty, unit_price: l.unit_price })), vatRate);
  const setLine = (i: number, patch: Partial<Line>) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)));

  const pickCustomer = (id: string) => {
    const c = (customers.data || []).find((x) => x.id === id);
    setH((x) => ({ ...x, customer_id: id, client: c ? c.company || c.name : x.client, contact: c ? (c.company ? c.name : x.contact) + (c.phone ? ` · ${c.phone}` : '') : x.contact }));
  };

  const save = async (status: 'draft' | 'sent') => {
    if (!h.client.trim()) { toast.error('Client name is required'); return; }
    const valid = lines.filter(isItem);
    if (!valid.length) { toast.error('Add at least one line with a product and quantity'); return; }
    const bad = lines.findIndex((l) => (isItem(l) ? !(Number(l.qty) > 0) || Number(l.unit_price) < 0 : Number(l.unit_price) > 0));
    if (bad >= 0) { toast.error(isItem(lines[bad]) ? `Line ${bad + 1} needs a quantity above 0 and a price that isn't negative` : `Line ${bad + 1} has a price but no item`); return; }
    setSaving(status);
    try {
      const header = {
        company: h.company, quot_date: h.quot_date, client: h.client.trim(), customer_id: h.customer_id || null, contact: h.contact || null,
        client_ref: h.client_ref || null, delivery: h.delivery || null, notes: h.notes || null, subtotal: t.subtotal, vat: t.vat, total: t.total,
        validity: h.validity.trim() || null, delivery_time: h.delivery_time.trim() || null, payment_terms: h.payment_terms.trim() || null,
      };
      // Before migration 011 the columns don't exist: keep the terms by writing them into the notes instead.
      const legacy = () => {
        const { validity, delivery_time, payment_terms, ...rest } = header;
        const lines = [validity && `Validity: ${validity}`, delivery_time && `Delivery time: ${delivery_time}`, payment_terms && `Payment terms: ${payment_terms}`, h.notes].filter(Boolean);
        return { ...rest, notes: lines.join('\n') || null };
      };
      const write = async (run: (row: typeof header | ReturnType<typeof legacy>) => PromiseLike<Parameters<typeof must>[0]>) => {
        try { return must(await run(header)); } catch (e) { if (!isSchemaError(e)) throw e; return must(await run(legacy())); }
      };
      const saved = quotation ?? created.current;
      let id = saved?.id; let no = saved?.quot_no;
      if (saved) {
        await write((row) => sb.from('quotations').update({ ...row, status: wasDraft ? status : quotation!.status }).eq('id', saved.id));
      } else {
        no = await nextDocNo('QT', h.company);
        const row = (await write((r) => sb.from('quotations').insert({ ...r, quot_no: no, status, created_by: profile?.id ?? null }).select().single())) as Quotation;
        id = row.id; created.current = { id: row.id, quot_no: no };
      }
      // New lines first, then the old ones go: a dropped connection never leaves the quotation with no lines.
      const added = must(await sb.from('quotation_lines').insert(valid.map((l, i) => {
        const p = l.product_id ? products.find((x) => x.id === l.product_id) : null;
        return { quotation_id: id, product_id: l.product_id, custom_desc: l.product_id ? null : l.custom_desc.trim() || p?.name || null, qty: Number(l.qty), unit: l.unit, unit_price: Number(l.unit_price) || 0, total: lineTotal(l), sort_order: i };
      })).select('id')) as { id: string }[];
      if (saved) {
        let old = sb.from('quotation_lines').delete().eq('quotation_id', saved.id);
        if (added.length) old = old.not('id', 'in', `(${added.map((x) => x.id).join(',')})`);
        must(await old);
      }
      if (!quotation && prefill?.enquiryId) { must(await sb.from('enquiries').update({ quotation_id: id, status: 'quoted', updated_at: new Date().toISOString() }).eq('id', prefill.enquiryId)); await invalidate(qk.enquiries); }
      logActivity(quotation ? 'quotation_edit' : 'quotation_create', `${quotation ? 'Edited' : 'Created'} quotation ${no} for ${h.client}`, { company: h.company, ref_id: no });
      await invalidate(qk.quotations);
      toast.success(quotation ? 'Quotation updated' : `Quotation ${no} created`);
      onSaved?.();
      onClose();
    } catch (e) { toast.error('Could not save quotation', { description: errMsg(e) }); } finally { setSaving(''); }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()} size="xl" title={quotation ? `Edit ${quotation.quot_no}` : 'New quotation'}
      footer={<>
        <div className="me-auto text-sm"><span className="text-muted">Total incl. VAT </span><b className="text-lg text-ink tabular">{formatSAR(t.total)}</b></div>
        <Button onClick={onClose}>Cancel</Button>
        {wasDraft && <Button loading={saving === 'draft'} onClick={() => save('draft')}>Save draft</Button>}
        <Button variant="primary" loading={saving === 'sent'} onClick={() => save('sent')}>{!wasDraft ? 'Save changes' : 'Save & mark sent'}</Button>
      </>}>
      <div className="grid gap-4">
        <div className="grid gap-3 sm:grid-cols-4">
          <Field label="Company"><Select value={h.company} onChange={(e) => setH({ ...h, company: e.target.value as CompanyCode })}>{COMPANIES.filter((c) => perms.canCompany(c)).map((c) => <option key={c} value={c}>{COMPANY_NAMES[c]}</option>)}</Select></Field>
          <Field label="Date"><Input type="date" value={h.quot_date} onChange={(e) => setH({ ...h, quot_date: e.target.value })} /></Field>
          <Field label="Saved customer" className="sm:col-span-2">
            <Select value={h.customer_id} onChange={(e) => pickCustomer(e.target.value)} disabled={customers.isError}>
              <option value="">{customers.isError ? 'Customers not set up yet' : '— None (type client below) —'}</option>
              {(customers.data || []).map((c) => <option key={c.id} value={c.id}>{c.name}{c.company ? ` — ${c.company}` : ''}</option>)}
            </Select>
          </Field>
        </div>
        <div className="grid gap-3 sm:grid-cols-4">
          <Field label="Client" required className="sm:col-span-2"><Input value={h.client} onChange={(e) => setH({ ...h, client: e.target.value })} placeholder="Company or person" /></Field>
          <Field label="Contact"><Input value={h.contact} onChange={(e) => setH({ ...h, contact: e.target.value })} placeholder="Name · phone" /></Field>
          <Field label="Client reference"><Input value={h.client_ref} onChange={(e) => setH({ ...h, client_ref: e.target.value })} placeholder="RFQ / PR no." /></Field>
        </div>

        <div className="rounded-2xl border border-line">
          <div className="hidden grid-cols-[minmax(0,1fr)_80px_96px_110px_110px_36px] gap-2 border-b border-line bg-surface-2/60 px-3 py-2 text-xs font-medium text-muted md:grid">
            <span>Item</span><span>Qty</span><span>Unit</span><span>Unit price</span><span className="text-end">Line total</span><span />
          </div>
          <div className="divide-y divide-line">
            {lines.map((l, i) => (
              <div key={l.key} className="grid grid-cols-2 gap-2 p-3 md:grid-cols-[minmax(0,1fr)_80px_96px_110px_110px_36px] md:items-center">
                <div className="col-span-2 md:col-span-1">
                  <LineProduct line={l} products={products}
                    onPick={(p) => setLine(i, { product_id: p.id, custom_desc: '', unit: p.unit || 'PCS', unit_price: p.price != null ? String(p.price) : l.unit_price })}
                    onText={(v) => setLine(i, { custom_desc: v, product_id: null })} />
                  {l.product_id && <div className="mt-1 flex flex-wrap items-center gap-x-3">
                    <button type="button" onClick={() => setLine(i, { product_id: null })} className="inline-flex items-center gap-1 text-[11px] font-semibold text-muted hover:text-ink"><Type className="size-3" />Change item</button>
                    <Availability p={products.find((p) => p.id === l.product_id)} co={h.company} held={reservedOf(reserved, l.product_id, h.company)} qty={Number(l.qty) || 0} />
                  </div>}
                </div>
                <Input type="number" min="0" step="any" aria-label="Qty" value={l.qty} onChange={(e) => setLine(i, { qty: e.target.value })} className="tabular" />
                <Select aria-label="Unit" value={l.unit} onChange={(e) => setLine(i, { unit: e.target.value })}>{[...new Set([...UNITS, l.unit])].map((u) => <option key={u}>{u}</option>)}</Select>
                <Input type="number" min="0" step="0.01" aria-label="Unit price" placeholder="0.00" value={l.unit_price} onChange={(e) => setLine(i, { unit_price: e.target.value })} className="tabular" />
                <p className="text-end text-sm font-semibold text-ink tabular">{formatSAR(lineTotal(l))}</p>
                <Button size="icon-sm" variant="ghost" aria-label="Remove line" disabled={lines.length === 1} onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))}><Trash2 /></Button>
              </div>
            ))}
          </div>
          <div className="flex flex-col gap-3 border-t border-line p-3 sm:flex-row sm:items-start sm:justify-between">
            <Button size="sm" variant="outline" onClick={() => setLines((ls) => [...ls, newLine()])}><Plus />Add line</Button>
            <dl className="grid min-w-[240px] grid-cols-2 gap-x-6 gap-y-1 text-sm">
              <dt className="text-muted">Subtotal</dt><dd className="text-end font-semibold tabular">{formatSAR(t.subtotal)}</dd>
              <dt className="text-muted">VAT {vatRate}%</dt><dd className="text-end font-semibold tabular">{formatSAR(t.vat)}</dd>
              <dt className="font-semibold text-ink">Total</dt><dd className="text-end text-base font-semibold text-ink tabular">{formatSAR(t.total)}</dd>
            </dl>
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-[1fr_1fr_1.6fr_1fr]">
          {(['validity', 'delivery_time', 'payment_terms'] as const).map((k) => (
            <Field key={k} label={{ validity: 'Validity', delivery_time: 'Delivery time', payment_terms: 'Payment terms' }[k]}>
              <Input list={`qt-${k}`} value={h[k]} onChange={(e) => setH({ ...h, [k]: e.target.value })} placeholder={SUGGEST[k][1]} />
              <datalist id={`qt-${k}`}>{SUGGEST[k].map((s) => <option key={s} value={s} />)}</datalist>
            </Field>
          ))}
          <Field label="Delivery terms"><Select value={h.delivery} onChange={(e) => setH({ ...h, delivery: e.target.value })}>{[...new Set([...DELIVERY_TERMS, h.delivery])].map((d) => <option key={d}>{d}</option>)}</Select></Field>
        </div>
        <Field label="Remarks"><Textarea rows={2} value={h.notes} onChange={(e) => setH({ ...h, notes: e.target.value })} /></Field>
      </div>
    </Dialog>
  );
}
