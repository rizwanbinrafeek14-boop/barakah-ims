import { useMemo, useState } from 'react';
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ArrowDownLeft, ArrowUpRight, Download, FileSpreadsheet, Mail, Scale, FileText } from 'lucide-react';
import { Badge, Card, CardHeader, HeaderActions, PageHeader, Select, StatCard, Table, Td } from '@/components/ui';
import { CompanyTag } from '@/components/shared';
import { useMovements, useProducts, useQuotations, useSettings } from '@/data/queries';
import { COMPANIES, type CompanyCode } from '@/domain/types';
import { COMPANY_NAMES } from '@/domain/companies';
import { isLowStock, movementDelta, movementQty, qtyOf } from '@/domain/stock';
import { formatNum, formatSAR, round2 } from '@/domain/money';
import { normalizeQuotStatus } from '@/domain/status';
import { dayISO, downloadBlob, fmtDate, toCSV } from '@/lib/utils';

function monthKey(d: string | Date) { const x = new Date(d); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}`; }
function monthLabel(k: string) { const [y, m] = k.split('-'); return new Date(+y, +m - 1, 1).toLocaleDateString('en-GB', { month: 'short', year: '2-digit' }); }

export default function Reports() {
  const { data: products = [] } = useProducts({ withArchived: true });
  const { data: movements = [] } = useMovements();
  const { data: quotations = [] } = useQuotations();
  const { data: settings } = useSettings();
  const months = useMemo(() => Array.from({ length: 12 }, (_, i) => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - i); return monthKey(d); }), []);
  const [month, setMonth] = useState(months[0]);
  const [co, setCo] = useState<'' | CompanyCode>('');
  const pmap = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);

  const inMonth = useMemo(() => movements.filter((m) => monthKey(m.created_at) === month && (!co || m.company === co) && m.type !== 'transfer'), [movements, month, co]);
  // In and out are goods moving; a counting correction (or the stock take reset) shows in the log only
  const totalIn = inMonth.filter((m) => m.type === 'in').reduce((a, m) => a + movementQty(m), 0);
  const totalOut = inMonth.filter((m) => m.type === 'out').reduce((a, m) => a + movementQty(m), 0);
  const top = useMemo(() => {
    const m = new Map<string, number>();
    inMonth.filter((x) => x.type === 'out').forEach((x) => m.set(x.product_id, (m.get(x.product_id) || 0) + movementQty(x)));
    return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8);
  }, [inMonth]);
  const trend = useMemo(() => [...months].reverse().map((k) => {
    const ms = movements.filter((m) => monthKey(m.created_at) === k && (!co || m.company === co) && m.type !== 'transfer');
    return { month: monthLabel(k), In: ms.filter((m) => m.type === 'in').reduce((a, m) => a + movementQty(m), 0), Out: ms.filter((m) => m.type === 'out').reduce((a, m) => a + movementQty(m), 0) };
  }), [movements, months, co]);
  const qMonth = quotations.filter((q) => monthKey(q.quot_date || q.created_at) === month && (!co || q.company === co));
  const qByStatus = ['draft', 'sent', 'accepted', 'rejected', 'cancelled'].map((s) => ({ s, n: qMonth.filter((q) => normalizeQuotStatus(q.status) === s).length, v: qMonth.filter((q) => normalizeQuotStatus(q.status) === s).reduce((a, q) => a + (Number(q.total) || 0), 0) }));
  const decided = qByStatus.find((x) => x.s === 'accepted')!.n + qByStatus.find((x) => x.s === 'rejected')!.n;
  const conv = decided ? Math.round((qByStatus.find((x) => x.s === 'accepted')!.n / decided) * 100) : null;
  const companies = (co ? [co] : COMPANIES).map((c) => ({ c, units: products.reduce((a, p) => a + qtyOf(p, c), 0), value: products.reduce((a, p) => a + qtyOf(p, c) * (Number(p.price) || 0), 0), skus: products.filter((p) => qtyOf(p, c) > 0).length }));

  const reportRows = () => [
    [`Barakah Group — Monthly report ${monthLabel(month)}${co ? ' — ' + COMPANY_NAMES[co] : ''}`], [],
    ['Units in', totalIn], ['Units out', totalOut], ['Net', totalIn - totalOut], [],
    ['Top movers (units out)'], ...top.map(([id, n]) => [pmap.get(id)?.name || id, pmap.get(id)?.code || '', n]), [],
    ['Company', 'Units', 'Value (SAR)', 'Products in stock'], ...companies.map((x) => [COMPANY_NAMES[x.c], x.units, round2(x.value), x.skus]), [],
    ['Quotations', 'Count', 'Value (SAR)'], ...qByStatus.map((x) => [x.s, x.n, round2(x.v)]), [],
    ['Movement log'], ['Date', 'Product', 'Code', 'Type', 'Company', 'Qty', 'Reference'],
    ...inMonth.map((m) => [dayISO(m.created_at), pmap.get(m.product_id)?.name, pmap.get(m.product_id)?.code, m.type, COMPANY_NAMES[m.company] || m.company, movementDelta(m) || movementQty(m), m.reference]),
  ];
  const csv = () => toCSV(reportRows());
  const file = `Barakah_Report_${month}${co ? '_' + co.toUpperCase() : ''}.csv`;
  const exportExcel = async () => {
    const XLSX = await import('xlsx');
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(reportRows()), 'Report');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(products.filter((p) => isLowStock(p, settings?.lowStockThreshold ?? 10)).map((p) => ({ Code: p.code, Name: p.name, BV: p.qty_bv, IS: p.qty_is, SW: p.qty_sw }))), 'Low stock');
    XLSX.writeFile(wb, file.replace('.csv', '.xlsx'));
  };
  const email = () => {
    downloadBlob(csv(), file, 'text/csv');
    const body = `Monthly report ${monthLabel(month)}\n\nUnits in: ${totalIn}\nUnits out: ${totalOut}\nNet: ${totalIn - totalOut}\nQuotations: ${qMonth.length}${conv != null ? ` (conversion ${conv}%)` : ''}\n\nThe full CSV has been downloaded — please attach it.`;
    window.location.href = `mailto:?subject=${encodeURIComponent(`Barakah IMS report — ${monthLabel(month)}`)}&body=${encodeURIComponent(body)}`;
  };

  return (
    <div>
      <PageHeader title="Reports" subtitle={`${monthLabel(month)}${co ? ' · ' + COMPANY_NAMES[co] : ' · all companies'}`}
        actions={<HeaderActions items={[
          { label: 'CSV', icon: Download, onClick: () => downloadBlob(csv(), file, 'text/csv') },
          { label: 'Excel', icon: FileSpreadsheet, onClick: () => void exportExcel() },
          { label: 'Email', icon: Mail, onClick: email },
        ]} />} />
      <div className="mb-4 grid grid-cols-2 gap-2 sm:flex">
        <Select value={month} onChange={(e) => setMonth(e.target.value)} className="sm:w-36">{months.map((m) => <option key={m} value={m}>{monthLabel(m)}</option>)}</Select>
        <Select value={co} onChange={(e) => setCo(e.target.value as CompanyCode | '')} className="sm:w-44"><option value="">All companies</option>{COMPANIES.map((c) => <option key={c} value={c}>{COMPANY_NAMES[c]}</option>)}</Select>
      </div>
      <div className="mb-5 grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard label="Units in" value={formatNum(totalIn)} icon={ArrowDownLeft} tone="ok" />
        <StatCard label="Units out" value={formatNum(totalOut)} icon={ArrowUpRight} tone="bad" />
        <StatCard label="Net change" value={(totalIn - totalOut > 0 ? '+' : '') + formatNum(totalIn - totalOut)} icon={Scale} tone="info" />
        <StatCard label="Quotations" value={formatNum(qMonth.length)} sub={conv != null ? `${conv}% won of decided` : 'No decisions yet'} icon={FileText} />
      </div>
      <div className="grid gap-4 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader title="12-month trend" subtitle="Units in and out (excluding internal transfers)" />
          <div className="h-[280px] p-3">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={trend} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="month" tick={{ fontSize: 11, fill: 'var(--muted)' }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: 11, fill: 'var(--muted)' }} axisLine={false} tickLine={false} allowDecimals={false} />
                <Tooltip cursor={{ fill: 'var(--surface-2)' }} contentStyle={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 12, fontSize: 12 }} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="In" fill="var(--green)" radius={[4, 4, 0, 0]} maxBarSize={22} />
                <Bar dataKey="Out" fill="var(--gold)" radius={[4, 4, 0, 0]} maxBarSize={22} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
        <Card>
          <CardHeader title="Top movers" subtitle="Units out this month" />
          <div className="divide-y divide-line">
            {top.map(([id, n], i) => (
              <div key={id} className="flex items-center gap-3 px-5 py-2.5 text-sm">
                <span className="grid size-6 place-items-center rounded-md bg-gold-soft text-[11px] font-semibold text-gold-ink">{i + 1}</span>
                <span className="min-w-0 flex-1 truncate font-medium text-ink">{pmap.get(id)?.name || 'Deleted product'}</span><span className="font-semibold tabular">{n}</span>
              </div>
            ))}
            {!top.length && <p className="px-5 py-8 text-center text-sm text-muted">No outgoing stock this month</p>}
          </div>
        </Card>
        <Card>
          <CardHeader title="Stock on hand" subtitle="Right now" />
          <div className="grid gap-2 p-4">
            {companies.map((x) => (
              <div key={x.c} className="flex items-center justify-between rounded-xl border border-line px-3 py-2.5"><CompanyTag co={x.c} /><span className="text-end text-sm"><b className="tabular">{formatNum(x.units)}</b> units<br /><span className="text-xs text-muted">{formatSAR(x.value, { compact: true })} · {x.skus} products</span></span></div>
            ))}
          </div>
        </Card>
        <Card>
          <CardHeader title="Quotations this month" />
          <div className="divide-y divide-line">
            {qByStatus.map((x) => <div key={x.s} className="flex items-center justify-between px-5 py-2.5 text-sm"><span className="capitalize">{x.s}</span><span className="flex items-center gap-3"><Badge>{x.n}</Badge><b className="w-24 text-end tabular">{formatSAR(x.v, { compact: true })}</b></span></div>)}
          </div>
        </Card>
        <Card className="overflow-hidden">
          <CardHeader title="Movement log" subtitle={`${inMonth.length} entries`} />
          <div className="max-h-[320px] overflow-y-auto">
            <Table head={['Date', 'Product', 'Qty']} className="[&_table]:min-w-0">
              {inMonth.slice(0, 200).map((m) => { const d = movementDelta(m); return <tr key={m.id}><Td className="text-xs text-muted">{fmtDate(m.created_at, { day: '2-digit', month: 'short' })}</Td><Td className="max-w-[180px] truncate text-[13px]">{pmap.get(m.product_id)?.name || '—'}</Td><Td className={`font-semibold tabular ${d > 0 ? 'text-ok' : d < 0 ? 'text-bad' : ''}`}>{d > 0 ? '+' : d < 0 ? '−' : ''}{movementQty(m)}</Td></tr>; })}
            </Table>
          </div>
        </Card>
      </div>
    </div>
  );
}
