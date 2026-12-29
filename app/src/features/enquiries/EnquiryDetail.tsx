import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { toast } from 'sonner';
import { ArrowLeft, Check, FileSpreadsheet, FileText, Mail, MessageCircle, MessageSquare, Plus, Printer, Send, Trash2, Upload } from 'lucide-react';
import { Badge, Button, Card, ConfirmDialog, Dialog, Input, Select, Skeleton, Textarea } from '@/components/ui';
import { CompanyTag } from '@/components/shared';
import { useEnquiries, useInvalidate, useRfqs, useSuppliers, qk } from '@/data/queries';
import { must, sb } from '@/lib/supabase';
import { nextDocNo } from '@/data/docNumbers';
import { useAuth, usePerms, logActivity } from '@/lib/auth';
import type { Enquiry, EnquiryLine, EnquiryStatus, Rfq, RfqStatus } from '@/domain/types';
import { formatSAR } from '@/domain/money';
import { cn, errMsg, fmtDate } from '@/lib/utils';
import { QuotationEditor } from '@/features/quotations/QuotationEditor';
import { ENQ_STATUS } from './Enquiries';
import { downloadRfqExcel, openRfqEmail, openRfqWhatsApp, readRfqReply } from './rfqShare';

const uid = () => Math.random().toString(36).slice(2);
const num = (v: string) => (v === '' ? null : Number(v));
const MARKUPS = [5, 10, 15, 20, 25, 50, 100];
const r2 = (n: number) => Math.round(n * 100) / 100;
const RFQ_TONE: Record<RfqStatus, 'neutral' | 'info' | 'ok' | 'bad'> = { draft: 'neutral', sent: 'info', replied: 'ok', declined: 'bad' };

export default function EnquiryDetail() {
  const { id } = useParams();
  const nav = useNavigate();
  const { data: enquiries = [], isLoading } = useEnquiries();
  const { data: allRfqs = [] } = useRfqs();
  const invalidate = useInvalidate();
  const src = enquiries.find((e) => e.id === id);
  const [enq, setEnq] = useState<Enquiry | null>(null);
  const [rfqs, setRfqs] = useState<Rfq[]>([]);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [sending, setSending] = useState(false);
  const [quoting, setQuoting] = useState(false);
  const [confirmQuote, setConfirmQuote] = useState(false);
  const [delRfq, setDelRfq] = useState<Rfq | null>(null);
  const seeded = useRef<string>('');

  // Seed local edit state once per enquiry (and again after a save refreshes it).
  useEffect(() => {
    if (!src) return;
    const sig = JSON.stringify(src);
    if (!dirty && seeded.current !== sig) { setEnq(src); seeded.current = sig; }
  }, [src, dirty]);
  const mine = useMemo(() => allRfqs.filter((r) => r.enquiry_id === id), [allRfqs, id]);
  useEffect(() => { if (!dirty) setRfqs(mine); }, [mine, dirty]);

  if (isLoading) return <div className="grid gap-3"><Skeleton className="h-10 w-64" /><Skeleton className="h-64" /></div>;
  if (!src || !enq) return <Card className="p-8 text-center"><p className="font-semibold">Enquiry not found</p><Button className="mt-3" onClick={() => nav('/enquiries')}>Back to enquiries</Button></Card>;

  const edit = (fn: () => void) => { fn(); setDirty(true); };
  const setLine = (i: number, p: Partial<EnquiryLine>) => edit(() => setEnq((e) => e && { ...e, lines: e.lines.map((l, j) => (j === i ? { ...l, ...p } : l)) }));
  const priceOf = (r: Rfq, lineId: string) => r.lines.find((l) => l.line_id === lineId)?.price ?? null;
  const setPrice = (rid: string, lineId: string, price: number | null) => edit(() => setRfqs((rs) => rs.map((r) => (r.id !== rid ? r : { ...r, lines: r.lines.map((l) => (l.line_id === lineId ? { ...l, price } : l)), status: r.status === 'declined' ? r.status : price != null ? 'replied' : r.status }))));
  const costOf = (l: EnquiryLine) => { const r = rfqs.find((x) => x.id === l.pick); return r ? priceOf(r, l.id) : null; };
  const best = (l: EnquiryLine) => { const ps = rfqs.map((r) => priceOf(r, l.id)).filter((p): p is number => p != null && p > 0); return ps.length ? Math.min(...ps) : null; };

  /** Selling price: from the chosen markup on the picked supplier's cost, otherwise what you typed. */
  const sellOf = (l: EnquiryLine) => { const c = costOf(l); return l.markup != null && c != null ? r2(c * (1 + l.markup / 100)) : l.sell; };
  /** Without its supplier a line keeps the selling price it had. */
  const unpick = (l: EnquiryLine): EnquiryLine => ({ ...l, sell: sellOf(l), markup: null, pick: null });
  const lines = enq.lines;
  const applyAll = (m: number | null) => edit(() => setEnq((e) => e && { ...e, lines: e.lines.map((l) => ({ ...l, markup: m })) }));
  const totCost = lines.reduce((a, l) => a + (costOf(l) ?? 0) * l.qty, 0);
  const totSell = lines.reduce((a, l) => a + (sellOf(l) ?? 0) * l.qty, 0);
  const unpriced = lines.filter((l) => !sellOf(l)).length;

  const persist = async (): Promise<boolean> => {
    setSaving(true);
    try {
      must(await sb.from('enquiries').update({ lines: enq.lines.map((l) => ({ ...l, sell: sellOf(l) })), status: enq.status, due_date: enq.due_date || null, client: enq.client, contact: enq.contact, client_ref: enq.client_ref, notes: enq.notes, updated_at: new Date().toISOString() }).eq('id', enq.id));
      for (const r of rfqs) {
        const o = mine.find((x) => x.id === r.id);
        if (o && JSON.stringify([o.lines, o.status, o.reply_notes]) !== JSON.stringify([r.lines, r.status, r.reply_notes])) must(await sb.from('rfqs').update({ lines: r.lines, status: r.status, reply_notes: r.reply_notes, updated_at: new Date().toISOString() }).eq('id', r.id));
      }
      setDirty(false); await Promise.all([invalidate(qk.enquiries), invalidate(qk.rfqs)]); toast.success('Saved'); return true;
    } catch (e) { toast.error('Could not save', { description: errMsg(e) }); return false; } finally { setSaving(false); }
  };

  const markSent = async (r: Rfq) => {
    if (r.status !== 'draft') return;
    try {
      must(await sb.from('rfqs').update({ status: 'sent', sent_at: new Date().toISOString() }).eq('id', r.id));
      if (enq.status === 'new') must(await sb.from('enquiries').update({ status: 'sourcing' }).eq('id', enq.id));
      // also in the copy being edited, or saving other changes would put the old status back
      setRfqs((rs) => rs.map((x) => (x.id === r.id && x.status === 'draft' ? { ...x, status: 'sent' } : x)));
      setEnq((e) => e && (e.status === 'new' ? { ...e, status: 'sourcing' } : e));
      await Promise.all([invalidate(qk.enquiries), invalidate(qk.rfqs)]);
    } catch (e) { toast.error('Could not update RFQ status', { description: errMsg(e) }); }
  };
  const importReply = async (r: Rfq, file: File) => {
    try {
      const { prices, notes } = await readRfqReply(file);
      if (!prices.size) { toast.error('No prices found in that file'); return; }
      edit(() => setRfqs((rs) => rs.map((x) => (x.id !== r.id ? x : { ...x, status: 'replied', reply_notes: [x.reply_notes, notes].filter(Boolean).join('; ') || null, lines: x.lines.map((l, i) => (prices.has(i + 1) ? { ...l, price: prices.get(i + 1)! } : l)) }))));
      toast.success(`${prices.size} prices imported. Review, then Save.`);
    } catch (e) { toast.error('Could not read reply', { description: errMsg(e) }); }
  };
  const removeRfq = async () => {
    if (!delRfq) return;
    try {
      const gone = must(await sb.from('rfqs').delete().eq('id', delRfq.id).select('id')) as { id: string }[]; // no rows: not allowed
      if (!gone.length) throw new Error('Nothing was removed.');
      edit(() => setEnq((e) => e && { ...e, lines: e.lines.map((l) => (l.pick === delRfq.id ? unpick(l) : l)) }));
      await invalidate(qk.rfqs); setDelRfq(null); toast.success('RFQ removed');
    } catch (e) { toast.error('Only an admin can delete RFQs', { description: errMsg(e) }); }
  };

  const discuss = async () => {
    const { data, error } = await sb.rpc('chat_thread', { p_ref_type: 'enquiry', p_ref_id: enq!.id, p_name: `${enq!.enq_no} · ${enq!.client || 'Enquiry'}` });
    if (error) return void toast.error(error.message.includes('chat_thread') ? 'Run the Team chat database step first (Settings → Database setup).' : error.message);
    nav(`/chat?room=${data}`);
  };
  const startQuote = async () => { if (dirty && !(await persist())) return; setQuoting(true); };
  const prefill = {
    client_ref: enq.client_ref || '', client: enq.client, contact: enq.contact || '', customer_id: enq.customer_id || '', company: enq.company, enquiryId: enq.id,
    lines: lines.map((l) => ({ product_id: null, custom_desc: l.desc, qty: String(l.qty), unit: l.unit, unit_price: sellOf(l) != null ? String(sellOf(l)) : '' })),
  };

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-start gap-3">
        <Button variant="ghost" size="icon" aria-label="Back" onClick={() => nav('/enquiries')}><ArrowLeft className="rtl:rotate-180" /></Button>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2"><h1 className="text-xl font-medium text-ink sm:text-2xl">{enq.client}</h1><Badge tone={ENQ_STATUS[enq.status]?.tone}>{ENQ_STATUS[enq.status]?.label}</Badge><CompanyTag co={enq.company} /></div>
          <p className="text-sm text-muted"><span className="font-mono">{enq.enq_no}</span> · received {fmtDate(enq.received_date || enq.created_at)}{enq.client_ref ? ` · ref ${enq.client_ref}` : ''}{enq.contact ? ` · ${enq.contact}` : ''}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Select value={enq.status} onChange={(e) => edit(() => setEnq({ ...enq, status: e.target.value as EnquiryStatus }))} className="w-36" aria-label="Status">{Object.entries(ENQ_STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</Select>
          <Input type="date" value={enq.due_date || ''} onChange={(e) => edit(() => setEnq({ ...enq, due_date: e.target.value }))} className="w-40" aria-label="Reply needed by" title="Reply needed by" />
          <Button variant={dirty ? 'primary' : 'secondary'} loading={saving} disabled={!dirty} onClick={() => void persist()}>{dirty ? 'Save changes' : 'Saved'}</Button>
        </div>
      </div>

      <Card className="p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-[15px] font-semibold text-ink">Supplier RFQs <span className="font-normal text-muted">({rfqs.length})</span></h2>
          <Button size="sm" variant="primary" onClick={() => (dirty ? void persist().then((ok) => ok && setSending(true)) : setSending(true))}><Send />Send RFQ to suppliers</Button>
        </div>
        {rfqs.length === 0 ? <p className="text-sm text-muted">No RFQs yet. Send the items to one or more suppliers by WhatsApp, email, print or Excel, then enter their prices below.</p> : (
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {rfqs.map((r) => (
              <div key={r.id} className="rounded-xl border border-line p-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0"><p className="truncate font-semibold text-ink">{r.supplier_name}</p><p className="font-mono text-[11px] text-muted">{r.rfq_no} · {r.lines.length} items{r.sent_at ? ` · sent ${fmtDate(r.sent_at)}` : ''}</p></div>
                  <Select value={r.status} onChange={(e) => edit(() => setRfqs((rs) => rs.map((x) => (x.id === r.id ? { ...x, status: e.target.value as RfqStatus } : x))))} className="h-8 w-28 text-xs" aria-label="RFQ status">{(['draft', 'sent', 'replied', 'declined'] as RfqStatus[]).map((s) => <option key={s} value={s}>{s[0].toUpperCase() + s.slice(1)}</option>)}</Select>
                </div>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  <Button size="sm" variant="outline" onClick={() => { openRfqWhatsApp(enq, r); void markSent(r); }} disabled={!r.supplier_phone} title={r.supplier_phone ? '' : 'No phone saved for this supplier'}><MessageCircle />WhatsApp</Button>
                  <Button size="sm" variant="outline" onClick={() => { openRfqEmail(enq, r); void markSent(r); }} disabled={!r.supplier_email} title={r.supplier_email ? '' : 'No email saved for this supplier'}><Mail />Email</Button>
                  <Button size="sm" variant="outline" onClick={() => { nav(`/rfqs/${r.id}/print`); void markSent(r); }}><Printer />Print / PDF</Button>
                  <Button size="sm" variant="outline" onClick={() => { void downloadRfqExcel(enq, r); void markSent(r); }}><FileSpreadsheet />Excel</Button>
                  <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-line px-2.5 text-[12.5px] font-semibold text-ink-2 hover:bg-surface-2"><Upload className="size-3.5" />Import reply<input type="file" accept=".xlsx,.xls,.csv" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) void importReply(r, f); e.target.value = ''; }} /></label>
                  <Button size="icon-sm" variant="ghost" className="text-bad" aria-label="Delete RFQ" onClick={() => setDelRfq(r)}><Trash2 /></Button>
                </div>
                <Input value={r.reply_notes || ''} onChange={(e) => edit(() => setRfqs((rs) => rs.map((x) => (x.id === r.id ? { ...x, reply_notes: e.target.value } : x))))} placeholder="Reply notes: lead time, validity, payment terms…" className="mt-2 h-8 text-xs" />
              </div>
            ))}
          </div>
        )}
      </Card>

      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
          <div><h2 className="text-[15px] font-semibold text-ink">Items, supplier prices and your selling price</h2><p className="text-xs text-muted">Enter each supplier’s price. The lowest is highlighted. Tick the supplier you’ll buy from, then type your selling price. Costs never appear on the quotation.</p></div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1020px] text-sm">
            <thead><tr className="border-b border-line bg-surface-2/60 text-start text-xs font-medium text-muted">
              <th className="px-3 py-2 text-start">#</th><th className="px-3 py-2 text-start">Customer’s description</th><th className="px-3 py-2 text-start">Qty</th><th className="px-3 py-2 text-start">Unit</th>
              {rfqs.map((r) => <th key={r.id} className="px-3 py-2 text-start whitespace-nowrap"><span className="block max-w-[120px] truncate" title={r.supplier_name}>{r.supplier_name}</span><Badge tone={RFQ_TONE[r.status]} className="mt-0.5">{r.status}</Badge></th>)}
              <th className="px-3 py-2 text-start text-gold-ink"><span className="block">Selling price</span><select aria-label="Apply markup to all items" value="" onChange={(e) => e.target.value && applyAll(Number(e.target.value))} className="mt-0.5 rounded-md border border-line bg-surface px-1 py-0.5 text-[10px] font-semibold normal-case"><option value="">Markup all…</option>{MARKUPS.map((m) => <option key={m} value={m}>+{m}% on cost</option>)}</select></th><th className="px-3 py-2 text-end">Margin</th><th className="w-8" />
            </tr></thead>
            <tbody className="divide-y divide-line">
              {lines.map((l, i) => {
                const cost = costOf(l); const bp = best(l);
                const sell = sellOf(l); const margin = cost && sell ? ((sell - cost) / sell) * 100 : null;
                return (
                  <tr key={l.id} className="align-top">
                    <td className="px-3 py-2 text-xs text-muted tabular">{i + 1}</td>
                    <td className="min-w-[260px] px-3 py-2"><Textarea rows={2} value={l.desc} onChange={(e) => setLine(i, { desc: e.target.value })} className="min-h-9 resize-y py-1.5 text-[13px]" aria-label="Description" /></td>
                    <td className="min-w-[88px] px-3 py-2"><Input type="number" min="0" step="any" value={l.qty} onChange={(e) => setLine(i, { qty: Number(e.target.value) })} className="h-9 tabular" aria-label="Qty" /></td>
                    <td className="min-w-[88px] px-3 py-2"><Input value={l.unit} onChange={(e) => setLine(i, { unit: e.target.value.toUpperCase() })} className="h-9" aria-label="Unit" /></td>
                    {rfqs.map((r) => {
                      const has = r.lines.some((x) => x.line_id === l.id); const p = priceOf(r, l.id); const chosen = l.pick === r.id;
                      return (
                        <td key={r.id} className="min-w-[136px] px-3 py-2">
                          {has ? (
                            <div className={cn('flex items-center gap-1 rounded-lg border px-1', chosen ? 'border-gold bg-gold-soft' : p != null && p === bp ? 'border-ok/50 bg-ok-soft' : 'border-line')}>
                              <Input type="number" min="0" step="0.01" value={p ?? ''} onChange={(e) => setPrice(r.id, l.id, num(e.target.value))} placeholder="—" className="h-8 min-w-0 border-0 bg-transparent px-1 shadow-none tabular" aria-label={`${r.supplier_name} price`} />
                              <button type="button" disabled={p == null} onClick={() => setLine(i, chosen ? unpick(l) : { pick: r.id })} className={cn('grid size-6 shrink-0 place-items-center rounded-md', chosen ? 'bg-gold text-white dark:text-navy' : 'text-muted hover:bg-surface-2 disabled:opacity-30')} aria-label="Use this supplier" title="Buy from this supplier"><Check className="size-3.5" /></button>
                            </div>
                          ) : <span className="text-xs text-muted">not asked</span>}
                        </td>
                      );
                    })}
                    <td className="min-w-[210px] px-3 py-2">
                      <div className="flex gap-1">
                        <Input type="number" min="0" step="0.01" value={sell ?? ''} onChange={(e) => setLine(i, { sell: num(e.target.value), markup: null })} placeholder="0.00" className="h-9 min-w-[90px] flex-1 font-semibold tabular" aria-label="Selling price" />
                        <Select value={l.markup != null ? String(l.markup) : ''} onChange={(e) => setLine(i, { markup: e.target.value === '' ? null : Number(e.target.value) })} disabled={cost == null} className="h-9 w-[4.5rem] px-1.5 text-xs" aria-label="Markup on cost" title={cost == null ? 'Tick a supplier price first' : 'Markup on cost'}>
                          <option value="">+%</option>{MARKUPS.map((m) => <option key={m} value={m}>+{m}%</option>)}
                        </Select>
                      </div>
                    </td>
                    <td className="min-w-[72px] px-3 py-2 text-end text-[13px] font-semibold tabular">{margin == null ? <span className="text-muted">—</span> : <span className={margin < 5 ? 'text-bad' : margin < 12 ? 'text-warn' : 'text-ok'}>{margin.toFixed(1)}%</span>}</td>
                    <td className="px-1 py-2"><Button size="icon-sm" variant="ghost" aria-label="Remove item" disabled={lines.length === 1} onClick={() => edit(() => setEnq({ ...enq, lines: lines.filter((_, j) => j !== i) }))}><Trash2 /></Button></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="flex flex-col gap-3 border-t border-line p-4 sm:flex-row sm:items-center sm:justify-between">
          <Button size="sm" variant="outline" onClick={() => edit(() => setEnq({ ...enq, lines: [...lines, { id: uid(), desc: '', qty: 1, unit: 'PCS', sell: null, pick: null }] }))}><Plus />Add item</Button>
          <dl className="flex flex-wrap items-center gap-x-6 gap-y-1 text-sm">
            <div className="flex gap-2"><dt className="text-muted">Cost</dt><dd className="font-semibold tabular">{formatSAR(totCost)}</dd></div>
            <div className="flex gap-2"><dt className="text-muted">Selling (excl. VAT)</dt><dd className="font-semibold text-ink tabular">{formatSAR(totSell)}</dd></div>
            <div className="flex gap-2"><dt className="text-muted">Profit</dt><dd className="font-semibold tabular">{totCost && totSell ? `${formatSAR(totSell - totCost)} (${(((totSell - totCost) / totSell) * 100).toFixed(1)}%)` : '—'}</dd></div>
          </dl>
          <Button onClick={() => void discuss()}><MessageSquare />Discuss</Button>
          <Button variant="primary" onClick={() => (unpriced ? setConfirmQuote(true) : void startQuote())}><FileText />{enq.quotation_id ? 'Create another quotation' : 'Create quotation'}</Button>
        </div>
      </Card>

      {sending && <SendRfq enq={enq} existing={allRfqs} onClose={() => setSending(false)} />}
      {quoting && <QuotationEditor open onClose={() => setQuoting(false)} prefill={prefill} />}
      <ConfirmDialog open={confirmQuote} onOpenChange={setConfirmQuote} title="Some items have no selling price" message={`${unpriced} of ${lines.length} items have no selling price yet. They will start at 0.00 in the quotation and you can fill them there.`} confirmLabel="Continue" tone="primary" onConfirm={() => { setConfirmQuote(false); void startQuote(); }} />
      <ConfirmDialog open={!!delRfq} onOpenChange={(v) => !v && setDelRfq(null)} onConfirm={removeRfq} title="Delete this RFQ?" message={`Removes ${delRfq?.rfq_no} for ${delRfq?.supplier_name} and its prices. Only admins can delete.`} />
    </div>
  );
}

interface Target { key: string; supplier_id: string | null; name: string; phone: string; email: string; on: boolean }

function SendRfq({ enq, existing, onClose }: { enq: Enquiry; existing: Rfq[]; onClose(): void }) {
  const perms = usePerms();
  const { profile } = useAuth();
  const invalidate = useInvalidate();
  const sup = useSuppliers(perms.isAdmin);
  const [picked, setPicked] = useState<Set<string>>(new Set(enq.lines.map((l) => l.id)));
  const [manual, setManual] = useState({ name: '', phone: '', email: '' });
  const [extra, setExtra] = useState<Target[]>([]);
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);

  // Directory suppliers (admins) plus anyone you've sent an RFQ to before (so managers get quick picks too).
  const targets = useMemo(() => {
    const map = new Map<string, Target>();
    for (const s of sup.data || []) map.set(s.name.toLowerCase(), { key: 's' + s.id, supplier_id: s.id, name: s.name, phone: s.phone || '', email: s.email || '', on: false });
    for (const r of existing) { const k = r.supplier_name.toLowerCase(); if (!map.has(k)) map.set(k, { key: 'h' + k, supplier_id: r.supplier_id, name: r.supplier_name, phone: r.supplier_phone || '', email: r.supplier_email || '', on: false }); }
    return [...map.values(), ...extra].sort((a, b) => a.name.localeCompare(b.name));
  }, [sup.data, existing, extra]);
  const already = new Set(existing.filter((r) => r.enquiry_id === enq.id).map((r) => r.supplier_name.toLowerCase()));
  const toggle = (set: Set<string>, k: string) => { const n = new Set(set); if (n.has(k)) n.delete(k); else n.add(k); return n; };
  const lines = enq.lines.filter((l) => picked.has(l.id) && l.desc.trim());

  const create = async () => {
    const t = targets.filter((x) => chosen.has(x.key));
    if (!t.length || !lines.length) return;
    setBusy(true);
    try {
      for (const s of t) {
        const no = await nextDocNo('RFQ', enq.company);
        must(await sb.from('rfqs').insert({ rfq_no: no, enquiry_id: enq.id, company: enq.company, supplier_id: s.supplier_id, supplier_name: s.name, supplier_phone: s.phone || null, supplier_email: s.email || null, status: 'draft', lines: lines.map((l) => ({ line_id: l.id, desc: l.desc, qty: l.qty, unit: l.unit, price: null })), created_by: profile?.id ?? null }));
      }
      logActivity('rfq_create', `Created ${t.length} RFQ(s) for ${enq.enq_no}`, { company: enq.company, ref_id: enq.enq_no });
      await invalidate(qk.rfqs); toast.success(`${t.length} RFQ${t.length > 1 ? 's' : ''} created. Now send them.`); onClose();
    } catch (e) { toast.error('Could not create RFQs', { description: errMsg(e) }); } finally { setBusy(false); }
  };

  return (
    <Dialog open onOpenChange={(v) => !v && onClose()} size="lg" title="Send RFQ to suppliers" description="Choose the suppliers and items. One RFQ is created per supplier; then send each by WhatsApp, email, print or Excel."
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={busy} disabled={!chosen.size || !lines.length} onClick={create}>Create {chosen.size || ''} RFQ{chosen.size === 1 ? '' : 's'}</Button></>}>
      <div className="grid gap-4 md:grid-cols-2">
        <div>
          <p className="mb-2 text-sm font-semibold text-ink">Suppliers</p>
          <div className="max-h-56 divide-y divide-line overflow-y-auto rounded-xl border border-line">
            {targets.length === 0 && <p className="p-3 text-sm text-muted">No suppliers yet. Add one below.</p>}
            {targets.map((t) => (
              <label key={t.key} className="flex cursor-pointer items-center gap-2 px-3 py-2 text-sm hover:bg-surface-2">
                <input type="checkbox" checked={chosen.has(t.key)} onChange={() => setChosen((c) => toggle(c, t.key))} className="size-4 accent-[var(--gold)]" />
                <span className="min-w-0 flex-1"><span className="block truncate font-medium text-ink">{t.name}</span><span className="block truncate text-xs text-muted">{[t.phone, t.email].filter(Boolean).join(' · ') || 'no contact saved'}</span></span>
                {already.has(t.name.toLowerCase()) && <Badge tone="info">already asked</Badge>}
              </label>
            ))}
          </div>
          <div className="mt-3 grid gap-2 rounded-xl border border-dashed border-line-strong p-3">
            <p className="text-xs font-semibold text-muted">Add a supplier for this RFQ</p>
            <Input value={manual.name} onChange={(e) => setManual({ ...manual, name: e.target.value })} placeholder="Supplier name" />
            <div className="grid grid-cols-2 gap-2"><Input value={manual.phone} onChange={(e) => setManual({ ...manual, phone: e.target.value })} placeholder="WhatsApp / phone" /><Input type="email" value={manual.email} onChange={(e) => setManual({ ...manual, email: e.target.value })} placeholder="Email" /></div>
            <Button size="sm" variant="outline" disabled={!manual.name.trim()} onClick={() => { const k = 'm' + uid(); setExtra((x) => [...x, { key: k, supplier_id: null, name: manual.name.trim(), phone: manual.phone.trim(), email: manual.email.trim(), on: true }]); setChosen((c) => new Set(c).add(k)); setManual({ name: '', phone: '', email: '' }); }}><Plus />Add</Button>
          </div>
        </div>
        <div>
          <p className="mb-2 flex items-center justify-between text-sm font-semibold text-ink">Items <button type="button" className="text-xs font-semibold text-gold-ink" onClick={() => setPicked(picked.size === enq.lines.length ? new Set() : new Set(enq.lines.map((l) => l.id)))}>{picked.size === enq.lines.length ? 'Clear' : 'Select all'}</button></p>
          <div className="max-h-[22rem] divide-y divide-line overflow-y-auto rounded-xl border border-line">
            {enq.lines.map((l, i) => (
              <label key={l.id} className="flex cursor-pointer items-start gap-2 px-3 py-2 text-sm hover:bg-surface-2">
                <input type="checkbox" checked={picked.has(l.id)} onChange={() => setPicked((p) => toggle(p, l.id))} className="mt-0.5 size-4 accent-[var(--gold)]" />
                <span className="min-w-0 flex-1"><span className="text-xs text-muted">{i + 1}. </span>{l.desc}<span className="ms-1 text-xs text-muted">— {l.qty} {l.unit}</span></span>
              </label>
            ))}
          </div>
        </div>
      </div>
    </Dialog>
  );
}
