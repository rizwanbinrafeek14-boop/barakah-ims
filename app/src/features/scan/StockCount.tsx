import { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { CheckCheck, ClipboardList, Download, FileDown, RotateCcw, ScanLine, Trash2 } from 'lucide-react';
import { Badge, Button, Card, ConfirmDialog, Dialog, EmptyState, Input, PageHeader, Select, StatCard } from '@/components/ui';
import { ProductPicker } from '@/features/products/StockDialogs';
import { useInvalidate, useProducts, qk } from '@/data/queries';
import { recordMovement, zeroAllStock } from '@/data/mutations';
import { COMPANIES, type CompanyCode } from '@/domain/types';
import { COMPANY_NAMES } from '@/domain/companies';
import { qtyOf } from '@/domain/stock';
import { formatSAR } from '@/domain/money';
import { useAuth, usePerms, logActivity } from '@/lib/auth';
import { downloadBlob, errMsg, safeLocal, toCSV, todayISO } from '@/lib/utils';
import { CameraScanner } from './CameraScanner';
import { findScanned } from './ScanDialog';

interface Session { company: CompanyCode; counts: Record<string, number>; order: string[]; started: string }
const KEY = 'bims_stock_count';
/** The saved count, unless it is damaged or for a company this person can't use. */
const load = (allowed: CompanyCode[]): Session | null => {
  try { const s = JSON.parse(safeLocal(KEY) || 'null'); return s && s.counts && Array.isArray(s.order) && allowed.includes(s.company) ? s : null; } catch { return null; }
};

/** Cycle count: scan or pick items, type the physical count, review variances, apply in one go. Saved on this device. */
export default function StockCount() {
  const { data: products = [] } = useProducts();
  const { profile } = useAuth();
  const perms = usePerms();
  const invalidate = useInvalidate();
  const [s, setS] = useState<Session>(() => load(perms.companies) || { company: perms.companies[0] || 'bv', counts: {}, order: [], started: new Date().toISOString() });
  const [scanning, setScanning] = useState(false);
  const [pick, setPick] = useState('');
  const [confirm, setConfirm] = useState(false);
  const [clear, setClear] = useState(false);
  const [busy, setBusy] = useState(false);
  const [flash, setFlash] = useState('');
  useEffect(() => { safeLocal(KEY, JSON.stringify(s)); }, [s]);
  const pmap = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);

  const add = useCallback((id: string, inc = 1) => {
    setS((x) => ({ ...x, counts: { ...x.counts, [id]: (x.counts[id] ?? 0) + inc }, order: [id, ...x.order.filter((o) => o !== id)] }));
    setFlash(id); setTimeout(() => setFlash(''), 900);
  }, []);
  const onScan = useCallback((text: string) => {
    const p = findScanned(products, text);
    if (!p) { toast.error('Unknown code', { description: text }); return; }
    add(p.id); toast.success(`+1 ${p.name}`, { duration: 1200 });
  }, [products, add]);

  const rows = s.order.map((id) => { const p = pmap.get(id); if (!p) return null; const sys = qtyOf(p, s.company); const counted = s.counts[id] ?? 0; return { p, sys, counted, diff: counted - sys }; }).filter(Boolean) as { p: NonNullable<ReturnType<typeof pmap.get>>; sys: number; counted: number; diff: number }[];
  const changed = rows.filter((r) => r.diff !== 0);
  const valueDiff = changed.reduce((a, r) => a + r.diff * (Number(r.p.price) || 0), 0);

  const apply = async () => {
    setBusy(true); let done = 0;
    try {
      for (const r of changed) { await recordMovement(r.p, 'adjustment', s.company, r.counted, { reference: 'Stock count', notes: `Counted ${r.counted}, system ${r.sys}`, userId: profile?.id }); done++; }
      logActivity('stock_count', `Stock count at ${COMPANY_NAMES[s.company]}: ${rows.length} items counted, ${done} adjusted`, { company: s.company });
      toast.success(`Stock count applied — ${done} item(s) adjusted`);
      setS({ company: s.company, counts: {}, order: [], started: new Date().toISOString() });
    } catch (e) { toast.error(`Stopped after ${done} adjustment(s)`, { description: errMsg(e) }); }
    await invalidate(qk.products, qk.movements); setBusy(false); setConfirm(false);
  };
  const exportCsv = () => downloadBlob(toCSV([['Code', 'Product', 'System', 'Counted', 'Difference'], ...rows.map((r) => [r.p.code, r.p.name, r.sys, r.counted, r.diff])]), `stock_count_${s.company}_${todayISO()}.csv`, 'text/csv');

  return (
    <div>
      <PageHeader title="Stock count" subtitle="Scan shelf by shelf, then apply the corrections in one go. Progress is saved on this device."
        actions={<>
          <Select value={s.company} onChange={(e) => setS({ ...s, company: e.target.value as CompanyCode })} className="w-44" disabled={rows.length > 0}>{COMPANIES.filter((c) => perms.canCompany(c)).map((c) => <option key={c} value={c}>{COMPANY_NAMES[c]}</option>)}</Select>
          <Button variant="primary" onClick={() => setScanning(true)}><ScanLine />Scan</Button>
        </>} />
      <div className="mb-4 grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard label="Counted items" value={rows.length} icon={ClipboardList} />
        <StatCard label="Units counted" value={rows.reduce((a, r) => a + r.counted, 0).toLocaleString()} icon={CheckCheck} tone="info" />
        <StatCard label="Differences" value={changed.length} icon={ClipboardList} tone={changed.length ? 'bad' : 'ok'} />
        <StatCard label="Value difference" value={(valueDiff > 0 ? '+' : '') + formatSAR(valueDiff, { compact: true })} icon={ClipboardList} tone={valueDiff < 0 ? 'bad' : 'ok'} />
      </div>
      {perms.isAdmin && <StockTake />}
      <Card className="mb-4 p-3"><p className="mb-2 text-xs font-semibold text-muted">Add an item without scanning</p><ProductPicker value={pick} products={products} onChange={(id) => { if (id) { add(id, 0); setPick(''); } }} /></Card>
      <Card className="overflow-hidden">
        {rows.length === 0 ? <EmptyState icon={ScanLine} title="Nothing counted yet" description="Tap Scan and point the camera at product labels. Every scan adds one; adjust the number by hand for bulk items." action={<Button variant="primary" onClick={() => setScanning(true)}><ScanLine />Start scanning</Button>} /> : (
          <div className="divide-y divide-line">
            {rows.map((r) => (
              <div key={r.p.id} className={`flex flex-wrap items-center gap-3 px-4 py-3 transition ${flash === r.p.id ? 'bg-gold-soft' : ''}`}>
                <div className="min-w-0 flex-1 basis-48"><p className="truncate text-[13.5px] font-semibold text-ink">{r.p.name}</p><p className="font-mono text-xs text-muted">{r.p.code || '—'}</p></div>
                <span className="w-20 text-center text-xs text-muted">System<br /><b className="text-sm text-ink tabular">{r.sys}</b></span>
                <div className="flex items-center gap-1">
                  <Button size="icon-sm" variant="outline" onClick={() => add(r.p.id, -1)} disabled={r.counted <= 0} aria-label="Minus">−</Button>
                  <Input type="number" min="0" inputMode="numeric" value={r.counted} onChange={(e) => setS((x) => ({ ...x, counts: { ...x.counts, [r.p.id]: Math.max(0, parseInt(e.target.value) || 0) } }))} className="w-20 text-center font-semibold tabular" aria-label="Counted" />
                  <Button size="icon-sm" variant="outline" onClick={() => add(r.p.id, 1)} aria-label="Plus">+</Button>
                </div>
                <Badge tone={r.diff === 0 ? 'ok' : r.diff > 0 ? 'info' : 'bad'} className="w-16 justify-center tabular">{r.diff > 0 ? '+' : ''}{r.diff}</Badge>
                <Button size="icon-sm" variant="ghost" onClick={() => setS((x) => { const c = { ...x.counts }; delete c[r.p.id]; return { ...x, counts: c, order: x.order.filter((o) => o !== r.p.id) }; })} aria-label="Remove"><Trash2 /></Button>
              </div>
            ))}
          </div>
        )}
      </Card>
      {rows.length > 0 && (
        <div className="mt-4 flex flex-wrap justify-end gap-2">
          <Button variant="ghost" className="text-bad" onClick={() => setClear(true)}>Discard count</Button>
          <Button variant="ghost" onClick={exportCsv}><Download />CSV</Button>
          {perms.canEdit && <Button variant="primary" disabled={!changed.length} onClick={() => setConfirm(true)}><CheckCheck />Apply {changed.length} correction{changed.length === 1 ? '' : 's'}</Button>}
        </div>
      )}
      <Dialog open={scanning} onOpenChange={setScanning} title={`Counting · ${COMPANY_NAMES[s.company]}`} description="Each scan adds 1. Close when the shelf is done.">
        <CameraScanner onResult={onScan} />
        <div className="mt-3 max-h-40 divide-y divide-line overflow-y-auto rounded-xl border border-line">
          {rows.slice(0, 6).map((r) => <div key={r.p.id} className={`flex justify-between px-3 py-1.5 text-sm ${flash === r.p.id ? 'bg-gold-soft' : ''}`}><span className="truncate">{r.p.name}</span><b className="tabular">{r.counted}</b></div>)}
        </div>
      </Dialog>
      <ConfirmDialog open={confirm} onOpenChange={setConfirm} loading={busy} onConfirm={apply} tone="primary" confirmLabel="Apply corrections" title="Apply stock count?"
        message={<>{changed.length} product(s) at <b>{COMPANY_NAMES[s.company]}</b> will be set to the counted quantity. Each change is logged as an adjustment movement.</>} />
      <ConfirmDialog open={clear} onOpenChange={setClear} onConfirm={() => { setS({ company: s.company, counts: {}, order: [], started: new Date().toISOString() }); setClear(false); }} confirmLabel="Discard" title="Discard this count?" message="Nothing has been changed in stock yet." />
    </div>
  );
}

/** Admin only: download what the system holds now as a PDF, then set every product's stock to 0 for a full count. */
function StockTake() {
  const { data: products = [], isSuccess: loaded } = useProducts({ withArchived: true });
  const invalidate = useInvalidate();
  const [saved, setSaved] = useState(false);
  const [open, setOpen] = useState(false);
  const [count, setCount] = useState<number | null>(null);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const today = new Date().toLocaleDateString('en-CA'); // local YYYY-MM-DD, not UTC

  const download = async () => {
    setBusy(true);
    try {
      const { stockSheetPdf } = await import('./stockSheetPdf');
      downloadBlob(await stockSheetPdf(products) as BlobPart, `stock-before-count-${today}.pdf`, 'application/pdf');
      setSaved(true);
    } catch (e) { toast.error('Could not make the PDF', { description: errMsg(e) }); }
    setBusy(false);
  };
  const ask = async () => {
    setTyped(''); setCount(null); setOpen(true);
    try { setCount(await zeroAllStock({ check: true })); } catch (e) { setOpen(false); toast.error(errMsg(e)); }
  };
  const reset = async () => {
    setBusy(true);
    try {
      const n = await zeroAllStock({ reference: `Stock take ${today}` });
      logActivity('stock_take', `Stock take: all stock set to 0 (${n} products changed)`);
      toast.success(`All stock set to 0 — ${n} product(s) changed`, { description: 'The old quantities are in the stock history and the PDF.' });
      setOpen(false); setSaved(false);
    } catch (e) { toast.error('Stock not reset', { description: errMsg(e) }); }
    await invalidate(qk.products, qk.movements); setBusy(false);
  };

  return (
    <Card className="mb-4 border-bad/30 p-4">
      <p className="text-sm font-semibold text-ink">Stock take (admin)</p>
      <p className="mt-1 text-xs text-muted">Starting a full count? First save the current stock as a PDF, then set every product at all three companies to 0 and count from scratch.</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button variant="outline" loading={busy && !open} disabled={!loaded} onClick={download}><FileDown />1. Download stock PDF</Button>
        <Button variant="danger" disabled={!saved} onClick={ask} title={saved ? undefined : 'Download the PDF first'}><RotateCcw />2. Set all stock to 0</Button>
      </div>
      <Dialog open={open} onOpenChange={setOpen} size="sm" title="Set all stock to 0?"
        footer={<>
          <Button variant="secondary" onClick={() => setOpen(false)}>Cancel</Button>
          <Button variant="danger" loading={busy} disabled={typed.trim().toUpperCase() !== 'ZERO' || count === null} onClick={reset}>Set to 0</Button>
        </>}>
        <div className="space-y-3 text-sm leading-relaxed text-ink-2">
          <p>{count === null ? 'Counting products…' : <><b>{count}</b> product(s) hold stock. All of them will be set to 0 at every company.</>} Each old quantity is logged in the stock history. This cannot be undone in one step.</p>
          <Input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Type ZERO to confirm" aria-label="Type ZERO to confirm" autoFocus />
        </div>
      </Dialog>
    </Card>
  );
}
