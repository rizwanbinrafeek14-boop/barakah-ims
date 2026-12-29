import { useEffect, useMemo, useState } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import * as DM from '@radix-ui/react-dropdown-menu';
import { ReceiptText, Check, FileText, MessageCircle, MoreHorizontal, Pencil, Plus, ScanText, Printer, Send, Trash2, Truck, X, Ban } from 'lucide-react';
import { Button, Card, ConfirmDialog, Dialog, EmptyState, FilterPanel, PageHeader, SearchInput, Select, Skeleton, Table, Td } from '@/components/ui';
import { CompanyTag, QuotStatusBadge } from '@/components/shared';
import { useCustomers, useInvalidate, useInvoices, useProducts, useQuotations, useReserved, useSettings, qk } from '@/data/queries';
import { shortages } from '@/domain/stock';
import { must, sb } from '@/lib/supabase';
import { usePerms, logActivity } from '@/lib/auth';
import { COMPANIES, type CompanyCode, type Quotation, type QuotationStatus } from '@/domain/types';
import { COMPANY_NAMES } from '@/domain/companies';
import { normalizeQuotStatus, QUOTATION_STATUSES } from '@/domain/status';
import { formatSAR, lineTotal, savedVatRate } from '@/domain/money';
import { errMsg, fmtDate } from '@/lib/utils';
import { QuotationEditor } from './QuotationEditor';
import { openWhatsApp, whatsappText } from './whatsapp';
import { CreateInvoiceDialog } from '@/features/invoices/CreateInvoiceDialog';

export default function Quotations() {
  const { data: quotations = [], isLoading } = useQuotations();
  const { data: products = [] } = useProducts({ withArchived: true });
  const reserved = useReserved();
  const { data: invoices = [] } = useInvoices();
  const invoiced = useMemo(() => new Set(invoices.filter((i) => i.status !== 'void').map((i) => i.quotation_id)), [invoices]);
  const { data: settings } = useSettings();
  const customers = useCustomers();
  const perms = usePerms();
  const invalidate = useInvalidate();
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState('');
  const [co, setCo] = useState<'' | CompanyCode>('');
  const [st, setSt] = useState<'' | QuotationStatus>('');
  const [editing, setEditing] = useState<Quotation | 'new' | null>(null);
  const [prefill, setPrefill] = useState<{ lines: []; client_ref: string; client: string; contact: string; customer_id: string } | null>(null);
  const [viewed, setViewing] = useState<Quotation | null>(null);
  const viewing = viewed && (quotations.find((x) => x.id === viewed.id) || viewed); // the current copy, also after an edit
  const [deleting, setDeleting] = useState<Quotation | null>(null);
  const [busy, setBusy] = useState(false);
  const [invoicing, setInvoicing] = useState<Quotation | null>(null);
  const pmap = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const vatRate = settings?.vatRate ?? 15;

  useEffect(() => {
    const id = params.get('open');
    if (id && quotations.length) { const x = quotations.find((z) => z.id === id); if (x) setViewing(x); params.delete('open'); setParams(params, { replace: true }); }
    if (params.get('new')) {
      const cid = params.get('customer');
      if (cid && customers.isLoading) return;
      const c = cid ? (customers.data || []).find((x) => x.id === cid) : undefined;
      setPrefill(c ? { lines: [], client_ref: '', customer_id: c.id, client: c.company || c.name, contact: [c.company && c.name, c.phone].filter(Boolean).join(' · ') } : null);
      if (perms.canEdit) setEditing('new');
      params.delete('new'); params.delete('customer'); setParams(params, { replace: true });
    }
  }, [params, quotations, setParams, customers.isLoading, customers.data, perms.canEdit]);

  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    return quotations.filter((x) => (!s || `${x.client} ${x.quot_no} ${x.client_ref || ''}`.toLowerCase().includes(s)) && (!co || x.company === co) && (!st || normalizeQuotStatus(x.status) === st) && perms.canCompany(x.company));
  }, [quotations, q, co, st, perms]);

  const pipeline = list.filter((x) => ['draft', 'sent'].includes(normalizeQuotStatus(x.status))).reduce((a, x) => a + (Number(x.total) || 0), 0);
  const won = list.filter((x) => normalizeQuotStatus(x.status) === 'accepted').reduce((a, x) => a + (Number(x.total) || 0), 0);

  const setStatus = async (x: Quotation, status: QuotationStatus) => {
    try {
      must(await sb.from('quotations').update({ status }).eq('id', x.id));
      logActivity(`quotation_${status === 'accepted' ? 'accept' : status}`, `${x.quot_no} marked ${status}`, { company: x.company, ref_id: x.quot_no });
      await invalidate(qk.quotations);
      const short = status === 'accepted' ? shortages(x, products, reserved) : [];
      if (short.length) toast.warning(`${x.quot_no} accepted, but not enough free stock`, { duration: 12000, description: short.map((s) => `${s.p.name}: needs ${s.need}, ${s.free} free at ${COMPANY_NAMES[x.company]}`).join(' · ') });
      else toast.success(`${x.quot_no} marked ${status}`);
      setViewing((v) => (v?.id === x.id ? { ...v, status } : v));
    } catch (e) { toast.error('Could not update status', { description: errMsg(e) }); }
  };
  const remove = async () => {
    if (!deleting) return;
    setBusy(true);
    try {
      must(await sb.from('quotation_lines').delete().eq('quotation_id', deleting.id));
      must(await sb.from('quotations').delete().eq('id', deleting.id));
      logActivity('quotation_delete', `Deleted quotation ${deleting.quot_no}`, { company: deleting.company, ref_id: deleting.quot_no });
      await invalidate(qk.quotations);
      toast.success('Quotation deleted'); setDeleting(null); setViewing(null);
    } catch (e) { toast.error('Delete failed', { description: errMsg(e) }); } finally { setBusy(false); }
  };
  const share = (x: Quotation) => {
    const phone = x.customer_id ? (customers.data || []).find((c) => c.id === x.customer_id)?.phone : null;
    openWhatsApp(whatsappText(x, pmap, savedVatRate(x, vatRate)), phone);
  };

  const notInvoiced = (x: Quotation, then: () => void) => {
    if (invoiced.has(x.id)) toast.error(`${x.quot_no} has a tax invoice`, { description: 'Void the invoice first.' }); else then();
  };

  const Actions = ({ x }: { x: Quotation }) => {
    const s = normalizeQuotStatus(x.status);
    const items: { label: string; icon: typeof Check; on(): void; show: boolean; danger?: boolean }[] = [
      { label: 'Print quotation', icon: Printer, on: () => nav(`/quotations/${x.id}/print`), show: true },
      { label: 'Delivery note', icon: Truck, on: () => nav(`/quotations/${x.id}/delivery-note`), show: true },
      { label: 'Share on WhatsApp', icon: MessageCircle, on: () => share(x), show: true },
      { label: 'Issue tax invoice', icon: ReceiptText, on: () => setInvoicing(x), show: perms.canEdit && (s === 'accepted' || s === 'sent') && !invoiced.has(x.id) },
      { label: 'Edit', icon: Pencil, on: () => setEditing(x), show: perms.canEdit && (s === 'draft' || s === 'sent' || perms.isAdmin) },
      { label: 'Mark sent', icon: Send, on: () => setStatus(x, 'sent'), show: perms.canEdit && s === 'draft' },
      { label: 'Mark accepted', icon: Check, on: () => setStatus(x, 'accepted'), show: perms.canEdit && (s === 'sent' || s === 'draft') },
      { label: 'Mark rejected', icon: X, on: () => setStatus(x, 'rejected'), show: perms.canEdit && (s === 'sent' || s === 'draft') },
      { label: 'Cancel', icon: Ban, on: () => notInvoiced(x, () => setStatus(x, 'cancelled')), show: perms.canEdit && s !== 'cancelled' && s !== 'rejected' },
      { label: 'Delete', icon: Trash2, on: () => notInvoiced(x, () => setDeleting(x)), show: perms.isAdmin, danger: true },
    ];
    return (
      <DM.Root>
        <DM.Trigger asChild><Button size="icon-sm" variant="ghost" aria-label="Actions" onClick={(e) => e.stopPropagation()}><MoreHorizontal /></Button></DM.Trigger>
        <DM.Portal>
          <DM.Content align="end" sideOffset={4} onClick={(e) => e.stopPropagation()} className="z-50 min-w-[200px] rounded-xl border border-line bg-surface p-1.5 shadow-pop">
            {items.filter((i) => i.show).map((i) => (
              <DM.Item key={i.label} onSelect={i.on} className={`flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm outline-none data-[highlighted]:bg-surface-2 ${i.danger ? 'text-bad' : 'text-ink-2'}`}><i.icon className="size-4" />{i.label}</DM.Item>
            ))}
          </DM.Content>
        </DM.Portal>
      </DM.Root>
    );
  };

  return (
    <div>
      <PageHeader title="Quotations" subtitle={`${list.length} quotations · ${formatSAR(pipeline, { compact: true })} open · ${formatSAR(won, { compact: true })} won`}
        actions={perms.canEdit && <>{perms.at('manager') && <Button onClick={() => nav('/enquiries')}><ScanText /><span className="hidden sm:inline">Enquiries</span></Button>}<Button variant="primary" onClick={() => setEditing('new')}><Plus />New quotation</Button></>} />
      <FilterPanel active={[co, st].filter(Boolean).length} search={<SearchInput value={q} onChange={setQ} placeholder="Search client, number, reference…" />}>
        <Select value={co} onChange={(e) => setCo(e.target.value as CompanyCode | '')} className="lg:w-40"><option value="">All companies</option>{COMPANIES.map((c) => <option key={c} value={c}>{COMPANY_NAMES[c]}</option>)}</Select>
        <Select value={st} onChange={(e) => setSt(e.target.value as QuotationStatus | '')} className="lg:w-36"><option value="">All statuses</option>{QUOTATION_STATUSES.map((s) => <option key={s} value={s} className="capitalize">{s[0].toUpperCase() + s.slice(1)}</option>)}</Select>
      </FilterPanel>
      <Card className="overflow-hidden">
        {isLoading ? <div className="grid gap-3 p-4">{Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-12" />)}</div>
          : list.length === 0 ? <EmptyState icon={FileText} title="No quotations" description={quotations.length ? 'Nothing matches your filters.' : 'Create your first quotation.'} action={perms.canEdit && !quotations.length ? <Button variant="primary" onClick={() => setEditing('new')}><Plus />New quotation</Button> : undefined} />
          : (
            <>
              <div className="divide-y divide-line md:hidden">
                {list.map((x) => (
                  <div key={x.id} onClick={() => setViewing(x)} className="flex items-center gap-3 px-4 py-3">
                    <div className="min-w-0 flex-1"><p className="truncate text-[13.5px] font-semibold text-ink">{x.client}</p><p className="flex items-center gap-2 text-xs text-muted"><span className="font-mono">{x.quot_no}</span>· {fmtDate(x.quot_date || x.created_at)}</p></div>
                    <div className="text-end"><p className="text-sm font-semibold tabular">{formatSAR(x.total, { compact: true })}</p><QuotStatusBadge status={x.status} /></div>
                    <Actions x={x} />
                  </div>
                ))}
              </div>
              <Table className="hidden md:block" head={['Number', 'Date', 'Client', 'Company', 'Items', 'Total', 'Status', '']}>
                {list.map((x) => (
                  <tr key={x.id} className="cursor-pointer hover:bg-surface-2/60" onClick={() => setViewing(x)}>
                    <Td className="font-mono text-[12.5px] font-semibold text-gold-ink">{x.quot_no}</Td>
                    <Td className="text-[13px] whitespace-nowrap text-muted">{fmtDate(x.quot_date || x.created_at)}</Td>
                    <Td><p className="max-w-[260px] truncate font-semibold text-ink">{x.client}</p>{x.client_ref && <p className="text-xs text-muted">{x.client_ref}</p>}</Td>
                    <Td><CompanyTag co={x.company} /></Td>
                    <Td className="text-muted">{(x.quotation_lines || []).length}</Td>
                    <Td className="font-semibold tabular">{formatSAR(x.total)}</Td>
                    <Td><QuotStatusBadge status={x.status} /></Td>
                    <Td className="text-end"><Actions x={x} /></Td>
                  </tr>
                ))}
              </Table>
            </>
          )}
      </Card>

      {invoicing && <CreateInvoiceDialog quotation={invoicing} onClose={() => setInvoicing(null)} />}
      {editing && <QuotationEditor open onClose={() => { setEditing(null); setPrefill(null); }} quotation={editing === 'new' ? undefined : editing} prefill={prefill} />}

      {viewing && (
        <Dialog open onOpenChange={(v) => !v && setViewing(null)} size="lg" title={viewing.client} description={<span className="font-mono">{viewing.quot_no} · {COMPANY_NAMES[viewing.company]}</span>}
          footer={<>
            <Button variant="ghost" onClick={() => share(viewing)} className="me-auto"><MessageCircle />WhatsApp</Button>
            <Button onClick={() => nav(`/quotations/${viewing.id}/delivery-note`)}><Truck />Delivery note</Button>
            <Button variant="primary" onClick={() => nav(`/quotations/${viewing.id}/print`)}><Printer />Print</Button>
          </>}>
          <div className="mb-4 flex flex-wrap items-center gap-2 text-sm"><QuotStatusBadge status={viewing.status} /><span className="text-muted">{fmtDate(viewing.quot_date || viewing.created_at)}</span>{viewing.contact && <span className="text-muted">· {viewing.contact}</span>}{viewing.client_ref && <span className="text-muted">· Ref {viewing.client_ref}</span>}<span className="ms-auto"><Actions x={viewing} /></span></div>
          <div className="divide-y divide-line rounded-xl border border-line">
            {[...(viewing.quotation_lines || [])].sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0)).map((l, i) => (
              <div key={l.id || i} className="flex items-center gap-3 px-3 py-2.5 text-sm">
                <span className="w-5 text-xs text-muted">{i + 1}</span>
                <span className="min-w-0 flex-1 truncate font-medium text-ink">{l.custom_desc || (l.product_id && pmap.get(l.product_id)?.name) || 'Item'}</span>
                <span className="text-muted tabular">{l.qty} {l.unit} × {Number(l.unit_price).toFixed(2)}</span>
                <span className="w-28 text-end font-semibold tabular">{formatSAR(lineTotal(l))}</span>
              </div>
            ))}
          </div>
          <dl className="ms-auto mt-3 grid max-w-xs grid-cols-2 gap-1 text-sm">
            <dt className="text-muted">Subtotal</dt><dd className="text-end tabular">{formatSAR(viewing.subtotal)}</dd>
            <dt className="text-muted">VAT</dt><dd className="text-end tabular">{formatSAR(viewing.vat)}</dd>
            <dt className="font-semibold">Total</dt><dd className="text-end font-semibold tabular">{formatSAR(viewing.total)}</dd>
          </dl>
          {viewing.notes && <p className="mt-4 rounded-xl bg-surface-2 p-3 text-sm whitespace-pre-line text-ink-2">{viewing.notes}</p>}
        </Dialog>
      )}

      <ConfirmDialog open={!!deleting} onOpenChange={(v) => !v && setDeleting(null)} loading={busy} onConfirm={remove} title={`Delete ${deleting?.quot_no}?`} message="The quotation and its lines are removed permanently." />
    </div>
  );
}
