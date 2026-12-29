import { useCallback, useState } from 'react';
import { toast } from 'sonner';
import { ArrowDownLeft, ArrowUpRight, Eye, ScanLine, SearchX } from 'lucide-react';
import { Button, Dialog, Input, Segmented, Select } from '@/components/ui';
import { ProductThumb } from '@/components/shared';
import { useInvalidate, useProducts, qk } from '@/data/queries';
import { recordMovement } from '@/data/mutations';
import { COMPANIES, type CompanyCode, type Product } from '@/domain/types';
import { COMPANY_NAMES } from '@/domain/companies';
import { qtyOf } from '@/domain/stock';
import { useAuth, usePerms } from '@/lib/auth';
import { useUI } from '@/lib/ui-store';
import { errMsg, safeLocal } from '@/lib/utils';
import { CameraScanner, parseScan } from './CameraScanner';

export function findScanned(products: Product[], text: string): Product | undefined {
  const { code, id } = parseScan(text);
  if (id) return products.find((p) => p.id === id);
  const c = (code || '').toLowerCase();
  return products.find((p) => (p.code || '').trim().toLowerCase() === c) || products.find((p) => p.id === code);
}

/** Scan → product card → stock in / out in two taps. Stays open for the next scan. */
export function ScanDialog({ open, onClose }: { open: boolean; onClose(): void }) {
  const { data: products = [] } = useProducts();
  const { profile } = useAuth();
  const perms = usePerms();
  const { open: openDialog } = useUI();
  const invalidate = useInvalidate();
  const [hit, setHit] = useState<Product | null>(null);
  const [miss, setMiss] = useState('');
  const [mode, setMode] = useState<'in' | 'out'>('out');
  const [co, setCo] = useState<CompanyCode>(() => perms.companies.find((c) => c === safeLocal('bims_scan_co')) || perms.companies[0] || 'bv');
  const [qty, setQty] = useState('1');
  const [busy, setBusy] = useState(false);

  const onResult = useCallback((text: string) => {
    const p = findScanned(products, text);
    if (p) { setHit(p); setMiss(''); setQty('1'); } else { setHit(null); setMiss(text); }
  }, [products]);

  const apply = async () => {
    if (!hit) return;
    const n = parseInt(qty);
    if (!n || n < 1) { toast.error('Enter a quantity'); return; }
    setBusy(true);
    try {
      await recordMovement(hit, mode, co, n, { reference: 'Scan', userId: profile?.id });
      await invalidate(qk.products, qk.movements);
      toast.success(`${mode === 'in' ? '+' : '−'}${n} ${hit.name}`, { description: COMPANY_NAMES[co] });
      setHit(null);
    } catch (e) { toast.error('Not saved', { description: errMsg(e) }); } finally { setBusy(false); }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v) { setHit(null); setMiss(''); onClose(); } }} title="Scan a product" description="Point the camera at a QR label or barcode" size="md">
      <CameraScanner onResult={onResult} paused={!!hit} />
      {miss && (
        <div className="mt-3 flex items-center gap-3 rounded-xl border border-warn/30 bg-warn-soft p-3 text-sm">
          <SearchX className="size-5 text-warn" /><span className="min-w-0 flex-1">No product with code <b className="font-mono">{miss}</b></span>
          {perms.canEdit && <Button size="sm" onClick={() => { onClose(); openDialog({ kind: 'product-form' }); }}>Add it</Button>}
        </div>
      )}
      {hit && (
        <div className="mt-3 rounded-2xl border border-gold/40 bg-gold-soft/40 p-3 animate-fade-up">
          <div className="flex items-center gap-3">
            <ProductThumb url={hit.photo_url} p={hit} className="size-12" />
            <div className="min-w-0 flex-1"><p className="truncate font-semibold text-ink">{hit.name}</p><p className="font-mono text-xs text-muted">{hit.code || '—'}</p></div>
            <Button size="sm" variant="ghost" onClick={() => { const id = hit.id; onClose(); setHit(null); openDialog({ kind: 'product-detail', id }); }}><Eye />Details</Button>
          </div>
          <div className="mt-3 grid grid-cols-3 gap-2">
            {COMPANIES.map((c) => (
              <button key={c} disabled={!perms.canCompany(c)} onClick={() => { setCo(c); safeLocal('bims_scan_co', c); }} className={`rounded-xl border px-2 py-1.5 text-start ${co === c ? 'border-gold bg-surface' : 'border-line bg-surface/60'}`}>
                <p className="truncate text-[11px] text-muted">{COMPANY_NAMES[c]}</p><p className="text-lg font-semibold tabular">{qtyOf(hit, c)}</p>
              </button>
            ))}
          </div>
          {perms.canEdit && (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <Segmented value={mode} onChange={setMode} options={[{ value: 'out', label: <span className="flex items-center gap-1"><ArrowUpRight className="size-4" />Out</span> }, { value: 'in', label: <span className="flex items-center gap-1"><ArrowDownLeft className="size-4" />In</span> }]} />
              <Select value={co} onChange={(e) => setCo(e.target.value as CompanyCode)} className="w-auto flex-1 sm:hidden">{perms.companies.map((c) => <option key={c} value={c}>{COMPANY_NAMES[c]}</option>)}</Select>
              <Input type="number" min="1" inputMode="numeric" value={qty} onChange={(e) => setQty(e.target.value)} className="w-20 text-center font-semibold tabular" aria-label="Quantity" />
              <Button variant={mode === 'out' ? 'danger' : 'success'} loading={busy} onClick={apply} className="flex-1">{mode === 'out' ? 'Stock out' : 'Stock in'}</Button>
            </div>
          )}
          <button onClick={() => setHit(null)} className="mt-2 flex w-full items-center justify-center gap-1.5 py-1 text-xs font-semibold text-muted hover:text-ink"><ScanLine className="size-3.5" />Scan next</button>
        </div>
      )}
    </Dialog>
  );
}
