import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import QRCode from 'qrcode';
import { ArrowLeft, Printer } from 'lucide-react';
import { Button, Checkbox, Input, Select } from '@/components/ui';
import { useProducts } from '@/data/queries';
import type { Product } from '@/domain/types';

/** What the QR encodes: the product code (readable by any scanner), or BIMS:<id> when there's no code. */
export function labelPayload(p: Product) { return p.code?.trim() || `BIMS:${p.id}`; }

const SIZES = {
  a4: { label: 'A4 sheet · 3 × 8 (70×37 mm)', cols: 3, w: '70mm', h: '37mm', qr: 26 },
  a4s: { label: 'A4 sheet · 4 × 10 (52×29 mm)', cols: 4, w: '52mm', h: '29.7mm', qr: 20 },
  roll: { label: 'Label printer roll · 50×25 mm', cols: 1, w: '50mm', h: '25mm', qr: 19 },
} as const;

export default function Labels() {
  const [params] = useSearchParams();
  const nav = useNavigate();
  const { data: products = [] } = useProducts();
  const ids = useMemo(() => (params.get('ids') || '').split(',').filter(Boolean), [params]);
  const [size, setSize] = useState<keyof typeof SIZES>('a4');
  const [copies, setCopies] = useState('1');
  const [showPrice, setShowPrice] = useState(false);
  const [qrs, setQrs] = useState<Record<string, string>>({});
  const items = useMemo(() => {
    const list = products.filter((p) => ids.includes(p.id));
    const n = Math.max(1, Math.min(50, parseInt(copies) || 1));
    return list.flatMap((p) => Array.from({ length: n }, () => p));
  }, [products, ids, copies]);

  useEffect(() => {
    const uniq = [...new Map(items.map((p) => [p.id, p])).values()];
    void Promise.all(uniq.map(async (p) => [p.id, await QRCode.toDataURL(labelPayload(p), { margin: 0, width: 240, errorCorrectionLevel: 'M' })] as const))
      .then((pairs) => setQrs(Object.fromEntries(pairs)));
  }, [items]);

  const s = SIZES[size];
  return (
    <div className="min-h-dvh bg-surface-3 print:bg-white">
      <title>Product labels</title>
      <style>{`@media print { @page { size: ${size === 'roll' ? '50mm 25mm' : 'A4'}; margin: ${size === 'roll' ? '0' : '0.5mm 0'}; } }`}</style>
      <div className="no-print sticky top-0 z-10 flex flex-wrap items-center gap-2 border-b border-line bg-surface/95 px-4 py-3 backdrop-blur">
        <Button variant="ghost" onClick={() => nav(-1)}><ArrowLeft className="rtl:rotate-180" />Back</Button>
        <Select value={size} onChange={(e) => setSize(e.target.value as keyof typeof SIZES)} className="w-64">{Object.entries(SIZES).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</Select>
        <span className="text-sm text-muted">Copies each</span><Input type="number" min="1" max="50" value={copies} onChange={(e) => setCopies(e.target.value)} className="w-20" />
        <Checkbox checked={showPrice} onChange={setShowPrice} label="Show price" />
        <span className="text-sm text-muted">{items.length} labels</span>
        <Button variant="primary" className="ms-auto" onClick={() => window.print()} disabled={!items.length}><Printer />Print labels</Button>
      </div>
      {!items.length ? <p className="p-10 text-center text-muted">No products selected. Select products in Products → Select → Print labels.</p> : (
        <div className="mx-auto my-6 bg-white shadow-pop print:m-0 print:shadow-none" style={{ width: `calc(${s.cols} * ${s.w})` }}>
          <div className="grid" style={{ gridTemplateColumns: `repeat(${s.cols}, ${s.w})` }}>
            {items.map((p, i) => (
              <div key={i} className="flex items-center gap-[2mm] overflow-hidden border border-dashed border-[#ddd] px-[2.5mm] text-black print:border-transparent" style={{ width: s.w, height: s.h, breakInside: 'avoid' }}>
                {qrs[p.id] ? <img src={qrs[p.id]} alt="" style={{ width: `${s.qr}mm`, height: `${s.qr}mm` }} /> : <span style={{ width: `${s.qr}mm` }} />}
                <div className="min-w-0 flex-1 leading-tight">
                  <p className="line-clamp-3 text-[8pt] font-semibold">{p.name}</p>
                  <p className="mt-[1mm] font-mono text-[7.5pt] font-semibold">{p.code || '—'}</p>
                  {p.size && <p className="text-[6.5pt] text-[#444]">{p.size}</p>}
                  {showPrice && p.price != null && <p className="text-[8pt] font-semibold">SAR {Number(p.price).toFixed(2)}</p>}
                  <p className="text-[5.5pt] text-[#777]">Barakah Group</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
