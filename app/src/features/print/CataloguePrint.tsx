import { useMemo, useState } from 'react';
import { sizeBuckets } from '@/domain/shop';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Printer } from 'lucide-react';
import { Button, Checkbox, Select } from '@/components/ui';
import { useProducts, useSettings } from '@/data/queries';
import { CATALOGUE_MATERIALS, CATALOGUE_SUBTYPES, CATEGORIES, normalizeCat } from '@/domain/catalogue';
import { COMPANIES } from '@/domain/types';
import { COMPANY_INFO, companyInfo } from '@/domain/companies';
import { totalQty } from '@/domain/stock';
import { Logo } from '@/components/Logo';
import { printA4 } from './PrintLayout';

// Known names first, in their list order; anything else after, A–Z.
const rank = (order: string[], v: string) => { const i = order.indexOf(v); return i < 0 ? order.length : i; };

/** Customer-facing product catalogue / price list, grouped by material, then category, then sub-type. */
export default function CataloguePrint() {
  const [params] = useSearchParams();
  const nav = useNavigate();
  const { data: products = [] } = useProducts();
  const { data: settings } = useSettings();
  const [prices, setPrices] = useState(false);
  const [stock, setStock] = useState(true);
  const [onlyStock, setOnlyStock] = useState(false);
  const [photos, setPhotos] = useState(true);
  const [cols, setCols] = useState('3');
  const mat = params.get('material') || ''; const cat = params.get('category') || ''; const q = (params.get('q') || '').toLowerCase();

  const groups = useMemo(() => {
    const list = products.filter((p) => (!mat || p.material === mat) && (!cat || normalizeCat(p.category) === cat) && (!q || `${p.name} ${p.code} ${p.size}`.toLowerCase().includes(q)) && (!onlyStock || totalQty(p) > 0));
    const known = Object.keys(CATALOGUE_MATERIALS).filter((m) => !CATALOGUE_MATERIALS[m].categoryPage);
    const mats = [...new Set(list.map((p) => p.material || 'Other'))].sort((a, b) => rank(known, a) - rank(known, b) || a.localeCompare(b));
    return mats.map((m) => {
      const inMat = list.filter((p) => (p.material || 'Other') === m);
      const cats = CATEGORIES.map((c) => {
        const inCat = inMat.filter((p) => normalizeCat(p.category) === c);
        const order = CATALOGUE_SUBTYPES[c] || [];
        const subs = [...new Set(inCat.map((p) => p.sub_type || 'General'))].sort((a, b) => rank(order, a) - rank(order, b) || a.localeCompare(b));
        return { c, subs: subs.map((s) => ({ s, items: inCat.filter((p) => (p.sub_type || 'General') === s).sort((a, b) => a.name.localeCompare(b.name)) })) };
      }).filter((g) => g.subs.length);
      return { m, label: CATALOGUE_MATERIALS[m]?.label || m, cats };
    });
  }, [products, mat, cat, q, onlyStock]);
  const count = groups.reduce((a, g) => a + g.cats.reduce((b, c) => b + c.subs.reduce((n, s) => n + s.items.length, 0), 0), 0);
  const title = ['Product catalogue', mat, cat].filter(Boolean).join(' · ');

  return (
    <div className="min-h-dvh bg-surface-3 print:bg-white">
      <title>{`Barakah Group — ${title}`}</title>
      <div className="no-print sticky top-0 z-10 flex flex-wrap items-center gap-3 border-b border-line bg-surface/95 px-4 py-3 backdrop-blur">
        <Button variant="ghost" onClick={() => nav(-1)}><ArrowLeft className="rtl:rotate-180" />Back</Button>
        <Checkbox checked={photos} onChange={setPhotos} label="Photos" />
        <Checkbox checked={prices} onChange={setPrices} label="Prices" />
        <Checkbox checked={stock} onChange={setStock} label="Availability" />
        <Checkbox checked={onlyStock} onChange={setOnlyStock} label="Only in-stock items" />
        <Select value={cols} onChange={(e) => setCols(e.target.value)} className="w-32"><option value="2">2 columns</option><option value="3">3 columns</option><option value="4">4 columns</option></Select>
        <span className="text-sm text-muted">{count} products</span>
        <Button variant="primary" className="ms-auto" onClick={printA4}><Printer />Print / Save PDF</Button>
      </div>
      <div className="print-root mx-auto my-6 w-full max-w-[210mm] bg-white px-[12mm] py-[10mm] text-[#111] shadow-pop print:my-0" style={{ fontFamily: '"Plus Jakarta Sans",Arial,sans-serif' }}>
        <header className="mb-6 flex items-end justify-between border-b-[3px] border-[#0f1f3d] pb-4">
          <div>
            <Logo variant="navy" className="mb-2 h-10 w-auto" />
            <h1 className="text-[26px] leading-tight font-extrabold text-[#0f1f3d]">{title}</h1>
            <p className="mt-1 text-[11px] text-[#555]">{COMPANIES.map((co) => companyInfo(co, settings?.company[co]).nameEn).join('  ·  ')}</p>
          </div>
          <div className="text-end text-[10px] text-[#555]"><p>{new Date().toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })}</p><p>{COMPANY_INFO.bv.phone}</p><p>www.barakahims.com</p></div>
        </header>
        {groups.map((mg) => (
          <section key={mg.m} className="mb-8">
            <h2 className="mb-3 border-b-2 border-[#d97706] pb-1 text-[17px] font-extrabold text-[#0f1f3d] uppercase" style={{ breakAfter: 'avoid' }}>{mg.label}</h2>
            {mg.cats.map((g) => (
          <section key={g.c} className="mb-6">
            <h3 className="mb-2 rounded-md bg-[#0f1f3d] px-3 py-1.5 text-[13px] font-bold text-white" style={{ breakAfter: 'avoid' }}>{mg.label} — {g.c}</h3>
            {g.subs.map((s) => (
              <div key={s.s} className="mb-4">
                <h4 className="mb-2 border-b border-[#e5e5e5] pb-1 text-[11.5px] font-bold text-[#d97706]" style={{ breakAfter: 'avoid' }}>{s.s} <span className="font-normal text-[#999]">({s.items.length})</span></h4>
                <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0,1fr))` }}>
                  {sizeBuckets(s.items).map((bk) => [
                    bk.items.length > 1 && <p key={bk.key} className="mt-1 text-[10px] font-bold text-[#0f1f3d]" style={{ gridColumn: '1 / -1', breakAfter: 'avoid' }}>{bk.title} <span className="font-normal text-[#999]">· {bk.items.length}</span></p>,
                    ...bk.items.map((p) => (
                    <div key={p.id} className="flex gap-2 rounded-md border border-[#e8e8e8] p-2" style={{ breakInside: 'avoid' }}>
                      {photos && <div className="size-[16mm] shrink-0 overflow-hidden rounded bg-[#f4f4f5]">{p.photo_url && <img src={p.photo_url} alt="" className="size-full object-cover" />}</div>}
                      <div className="min-w-0 text-[9px] leading-snug">
                        <p className="line-clamp-2 text-[9.5px] font-bold">{p.name}</p>
                        <p className="font-mono text-[8.5px] text-[#666]">{p.code || ''}</p>
                        {(p.size || p.brand) && <p className="text-[#666]">{[p.size, p.brand].filter(Boolean).join(' · ')}</p>}
                        <p className="mt-0.5 flex gap-2">
                          {prices && p.price != null && <b>SAR {Number(p.price).toFixed(2)}</b>}
                          {stock && <span className={totalQty(p) > 0 ? 'text-[#059669]' : 'text-[#999]'}>{totalQty(p) > 0 ? '● In stock' : '○ On request'}</span>}
                        </p>
                      </div>
                    </div>
                  ))])}
                </div>
              </div>
            ))}
          </section>
            ))}
          </section>
        ))}
        {!groups.length && <p className="py-20 text-center text-[#888]">No products match.</p>}
        <footer className="mt-6 border-t border-[#ddd] pt-2 text-center text-[9px] text-[#888]">Prices in SAR excl. VAT, subject to change. Contact us for a formal quotation.</footer>
      </div>
    </div>
  );
}
