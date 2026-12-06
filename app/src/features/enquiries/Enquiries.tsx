import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { Inbox, Plus, Trash2, UploadCloud } from 'lucide-react';
import { Badge, Button, Card, Dialog, EmptyState, Field, Input, PageHeader, SearchInput, Select, Skeleton, Table, Td, Textarea } from '@/components/ui';
import { CompanyTag, SetupNotice } from '@/components/shared';
import { useCustomers, useEnquiries, useInvalidate, useRfqs, qk } from '@/data/queries';
import { must, sb } from '@/lib/supabase';
import { nextDocNo } from '@/data/docNumbers';
import { useAuth, usePerms, logActivity } from '@/lib/auth';
import { COMPANIES, type CompanyCode, type Enquiry, type EnquiryLine, type EnquiryStatus } from '@/domain/types';
import { COMPANY_NAMES } from '@/domain/companies';
import { errMsg, fmtDate, todayISO } from '@/lib/utils';
import { extractVisual, isImage, isPdf, isSheet, readSheets, type SheetData } from './extract';
import { SheetMapper } from './SheetMapper';

export const ENQ_STATUS: Record<EnquiryStatus, { label: string; tone: 'neutral' | 'info' | 'gold' | 'ok' | 'bad' }> = {
  new: { label: 'New', tone: 'info' }, sourcing: { label: 'Sourcing', tone: 'gold' }, quoted: { label: 'Quoted', tone: 'neutral' }, won: { label: 'Won', tone: 'ok' }, lost: { label: 'Lost', tone: 'bad' },
};
const uid = () => Math.random().toString(36).slice(2);
const daysLeft = (d: string | null) => (d ? Math.ceil((new Date(d).getTime() - new Date(todayISO()).getTime()) / 86400000) : null);

export default function Enquiries() {
  const { data: enquiries = [], isLoading, error } = useEnquiries();
  const { data: rfqs = [] } = useRfqs();
  const nav = useNavigate();
  const perms = usePerms();
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState('');
  const [st, setSt] = useState<'' | EnquiryStatus>('');
  const [creating, setCreating] = useState(false);
  useEffect(() => { if (params.get('new')) { setCreating(true); params.delete('new'); setParams(params, { replace: true }); } }, [params, setParams]);

  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    return enquiries.filter((e) => (!s || `${e.client} ${e.enq_no} ${e.client_ref || ''}`.toLowerCase().includes(s)) && (!st || e.status === st) && perms.canCompany(e.company));
  }, [enquiries, q, st, perms]);
  const open = enquiries.filter((e) => ['new', 'sourcing'].includes(e.status));
  const overdue = open.filter((e) => (daysLeft(e.due_date) ?? 1) < 0).length;
  const waiting = (e: Enquiry) => rfqs.filter((r) => r.enquiry_id === e.id && r.status === 'sent').length;

  return (
    <div>
      <PageHeader title="Enquiries & RFQs" subtitle={error ? undefined : `${open.length} open${overdue ? ` · ${overdue} overdue` : ''} · ${enquiries.length} total`}
        actions={!error && <Button variant="primary" onClick={() => setCreating(true)}><Plus />New enquiry</Button>} />
      {error ? <Card><SetupNotice error={error} feature="Enquiries" /></Card> : (
        <>
          <div className="mb-4 flex flex-wrap gap-2">
            <SearchInput value={q} onChange={setQ} placeholder="Search client, number, reference…" className="min-w-[220px] flex-1" />
            <Select value={st} onChange={(e) => setSt(e.target.value as '' | EnquiryStatus)} className="w-40" aria-label="Status"><option value="">All statuses</option>{Object.entries(ENQ_STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</Select>
          </div>
          <Card className="overflow-hidden">
            {isLoading ? <div className="grid gap-3 p-4">{Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-12" />)}</div>
              : list.length === 0 ? <EmptyState icon={Inbox} title="No enquiries" description={enquiries.length ? 'Nothing matches your filters.' : 'Upload a customer enquiry (Excel, photo or screenshot) to start. Send RFQs to suppliers, compare prices, then quote.'} action={!enquiries.length ? <Button variant="primary" onClick={() => setCreating(true)}><Plus />New enquiry</Button> : undefined} />
              : (
                <Table head={['Number', 'Received', 'Client', 'Company', 'Items', 'Suppliers', 'Due', 'Status']}>
                  {list.map((e) => {
                    const d = daysLeft(e.due_date); const mine = rfqs.filter((r) => r.enquiry_id === e.id);
                    return (
                      <tr key={e.id} className="cursor-pointer hover:bg-surface-2/60" onClick={() => nav(`/enquiries/${e.id}`)}>
                        <Td className="font-mono text-[12.5px] font-semibold text-gold-ink">{e.enq_no}</Td>
                        <Td className="text-[13px] whitespace-nowrap text-muted">{fmtDate(e.received_date || e.created_at)}</Td>
                        <Td><p className="max-w-[240px] truncate font-semibold text-ink">{e.client}</p>{e.client_ref && <p className="text-xs text-muted">{e.client_ref}</p>}</Td>
                        <Td><CompanyTag co={e.company} /></Td>
                        <Td className="text-muted">{(e.lines || []).length}</Td>
                        <Td className="text-[13px] text-muted">{mine.length ? `${mine.filter((r) => r.status === 'replied').length}/${mine.length} replied${waiting(e) ? ` · ${waiting(e)} waiting` : ''}` : '—'}</Td>
                        <Td className="text-[13px] whitespace-nowrap">{e.due_date ? <span className={d != null && d < 0 && ['new', 'sourcing'].includes(e.status) ? 'font-semibold text-bad' : 'text-muted'}>{fmtDate(e.due_date)}{d != null && d < 0 && ['new', 'sourcing'].includes(e.status) ? ' · overdue' : ''}</span> : '—'}</Td>
                        <Td><Badge tone={ENQ_STATUS[e.status]?.tone || 'neutral'}>{ENQ_STATUS[e.status]?.label || e.status}</Badge></Td>
                      </tr>
                    );
                  })}
                </Table>
              )}
          </Card>
        </>
      )}
      {creating && <NewEnquiry onClose={() => setCreating(false)} onCreated={(id) => { setCreating(false); nav(`/enquiries/${id}`); }} />}
    </div>
  );
}

function NewEnquiry({ onClose, onCreated }: { onClose(): void; onCreated(id: string): void }) {
  const customers = useCustomers();
  const { profile } = useAuth();
  const perms = usePerms();
  const invalidate = useInvalidate();
  const [h, setH] = useState({ company: (perms.companies[0] || 'bv') as CompanyCode, client: '', customer_id: '', contact: '', client_ref: '', received_date: todayISO(), due_date: '', notes: '' });
  const [lines, setLines] = useState<EnquiryLine[]>([]);
  const [busy, setBusy] = useState('');
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');

  const [queue, setQueue] = useState<{ file: string; sheets: SheetData[] }[]>([]);
  const [notice, setNotice] = useState('');
  const add = (items: { desc: string; qty: number; unit: string; unsure?: boolean }[]) => setLines((ls) => [...ls, ...items.map((i) => ({ id: uid(), desc: i.desc, qty: i.qty, unit: i.unit, sell: null, pick: null, unsure: i.unsure }))]);
  const read = async (files: File[]) => {
    if (!files.length) return;
    setErr(''); setNotice('');
    if (!h.client_ref) setH((x) => ({ ...x, client_ref: files[0].name.replace(/\.[^.]+$/, '') }));
    try {
      const sheets = files.filter(isSheet), visual = files.filter((f) => isImage(f) || isPdf(f));
      if (files.length > sheets.length + visual.length) setErr('Some files were skipped. Use Excel, CSV, photos, screenshots or PDF.');
      const qs: { file: string; sheets: SheetData[] }[] = [];
      for (const f of sheets) { setBusy(`Reading ${f.name}…`); qs.push({ file: f.name, sheets: await readSheets(f) }); }
      setQueue((q) => [...q, ...qs.filter((x) => x.sheets.length)]);
      if (visual.length) {
        const r = await extractVisual(visual, setBusy);
        if (!r.items.length) setErr('No items found in the picture. Use a clear, straight, well-lit photo, or type the items below.');
        add(r.items);
        if (r.notice) setNotice(r.notice);
        setH((x) => ({ ...x, client: x.client || r.client || '', client_ref: r.reference || x.client_ref, due_date: x.due_date || r.reply_by || '' }));
      }
    } catch (e) { setErr('Could not read the enquiry: ' + errMsg(e)); } finally { setBusy(''); }
  };
  const pickCustomer = (id: string) => {
    const c = (customers.data || []).find((x) => x.id === id);
    setH((x) => ({ ...x, customer_id: id, client: c ? c.company || c.name : x.client, contact: c ? (c.company ? c.name : x.contact) + (c.phone ? ` · ${c.phone}` : '') : x.contact }));
  };
  const setLine = (i: number, p: Partial<EnquiryLine>) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...p } : l)));
  const valid = lines.filter((l) => l.desc.trim());

  const save = async () => {
    if (!h.client.trim()) { toast.error('Client name is required'); return; }
    if (!valid.length) { toast.error('Add at least one item'); return; }
    setSaving(true);
    try {
      const no = await nextDocNo('ENQ', h.company);
      const row = must(await sb.from('enquiries').insert({
        enq_no: no, company: h.company, customer_id: h.customer_id || null, client: h.client.trim(), contact: h.contact || null, client_ref: h.client_ref || null,
        received_date: h.received_date || null, due_date: h.due_date || null, notes: h.notes || null, status: 'new', lines: valid.map(({ unsure: _u, ...l }) => ({ ...l, desc: l.desc.trim() })), created_by: profile?.id ?? null,
      }).select().single()) as Enquiry;
      logActivity('enquiry_create', `Created enquiry ${no} for ${h.client}`, { company: h.company, ref_id: no });
      await invalidate(qk.enquiries); toast.success(`Enquiry ${no} created`); onCreated(row.id);
    } catch (e) { toast.error('Could not save enquiry', { description: errMsg(e) }); } finally { setSaving(false); }
  };

  return (
    <>
    {queue[0] && <SheetMapper file={queue[0].file} sheets={queue[0].sheets} onCancel={() => setQueue((q) => q.slice(1))} onDone={(items) => { add(items); setQueue((q) => q.slice(1)); }} />}
    <Dialog open onOpenChange={(v) => !v && !queue.length && onClose()} size="xl" title="New enquiry" description="Upload what the customer sent, or type the items. The customer's exact wording is kept, so your quotation can reply to it line by line."
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={saving} disabled={!!busy} onClick={save}>Create enquiry{valid.length ? ` with ${valid.length} items` : ''}</Button></>}>
      <div className="grid gap-4">
        <div className="grid gap-3 sm:grid-cols-4">
          <Field label="Company"><Select value={h.company} onChange={(e) => setH({ ...h, company: e.target.value as CompanyCode })}>{COMPANIES.filter((c) => perms.canCompany(c)).map((c) => <option key={c} value={c}>{COMPANY_NAMES[c]}</option>)}</Select></Field>
          <Field label="Received"><Input type="date" value={h.received_date} onChange={(e) => setH({ ...h, received_date: e.target.value })} /></Field>
          <Field label="Reply needed by"><Input type="date" value={h.due_date} onChange={(e) => setH({ ...h, due_date: e.target.value })} /></Field>
          <Field label="Saved customer"><Select value={h.customer_id} onChange={(e) => pickCustomer(e.target.value)} disabled={customers.isError}><option value="">— None —</option>{(customers.data || []).map((c) => <option key={c.id} value={c.id}>{c.name}{c.company ? ` — ${c.company}` : ''}</option>)}</Select></Field>
        </div>
        <div className="grid gap-3 sm:grid-cols-4">
          <Field label="Client" required className="sm:col-span-2"><Input value={h.client} onChange={(e) => setH({ ...h, client: e.target.value })} placeholder="Company or person" /></Field>
          <Field label="Contact"><Input value={h.contact} onChange={(e) => setH({ ...h, contact: e.target.value })} placeholder="Name · phone" /></Field>
          <Field label="Client reference"><Input value={h.client_ref} onChange={(e) => setH({ ...h, client_ref: e.target.value })} placeholder="RFQ / PR no." /></Field>
        </div>
        <label className="flex cursor-pointer items-center gap-3 rounded-xl border-2 border-dashed border-line-strong p-4 hover:border-gold">
          <UploadCloud className="size-6 shrink-0 text-gold" />
          <span className="text-sm"><b className="text-ink-2">Upload enquiry</b> — Excel / CSV, photos, screenshots or PDF<br /><span className="text-xs text-muted">Photos and PDFs are read by AI; Excel lets you confirm the columns. Always check the lines.</span></span>
          <input type="file" multiple accept=".xlsx,.xls,.csv,.pdf,image/*" className="hidden" disabled={!!busy} onChange={(e) => { void read(Array.from(e.target.files || [])); e.target.value = ''; }} />
        </label>
        {busy && <p className="text-sm font-semibold text-gold" role="status">{busy}</p>}
        {err && <p className="rounded-lg bg-bad/10 px-3 py-2 text-sm text-bad">{err}</p>}
        {notice && <p className="rounded-lg bg-warn-soft px-3 py-2 text-sm text-warn">{notice}</p>}
        <div className="rounded-2xl border border-line">
          <div className="max-h-[40vh] divide-y divide-line overflow-y-auto">
            {lines.map((l, i) => (
              <div key={l.id} className={`grid grid-cols-[28px_minmax(0,1fr)_72px_84px_36px] items-center gap-2 px-3 py-2 ${l.unsure ? 'bg-warn-soft/60' : ''}`} title={l.unsure ? 'Not sure about this line — please check' : undefined}>
                <span className="text-xs text-muted tabular">{i + 1}</span>
                <Input value={l.desc} onChange={(e) => setLine(i, { desc: e.target.value, unsure: false })} aria-label="Description" />
                <Input type="number" min="0" step="any" value={l.qty} onChange={(e) => setLine(i, { qty: Number(e.target.value) })} aria-label="Qty" className="tabular" />
                <Input value={l.unit} onChange={(e) => setLine(i, { unit: e.target.value.toUpperCase() })} aria-label="Unit" />
                <Button size="icon-sm" variant="ghost" aria-label="Remove" onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))}><Trash2 /></Button>
              </div>
            ))}
          </div>
          <div className="p-3"><Button size="sm" variant="outline" onClick={() => setLines((ls) => [...ls, { id: uid(), desc: '', qty: 1, unit: 'PCS', sell: null, pick: null }])}><Plus />Add item</Button></div>
        </div>
        <Field label="Notes"><Textarea rows={2} value={h.notes} onChange={(e) => setH({ ...h, notes: e.target.value })} placeholder="Anything special the customer asked for" /></Field>
      </div>
    </Dialog>
    </>
  );
}
