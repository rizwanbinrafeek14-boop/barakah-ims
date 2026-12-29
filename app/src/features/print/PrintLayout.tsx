import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, Printer } from 'lucide-react';
import { Button, Select } from '@/components/ui';
import { safeLocal } from '@/lib/utils';
import { useSettings } from '@/data/queries';
import { COMPANIES, type CompanyCode } from '@/domain/types';
import { COMPANY_NAMES, companyInfo, type CompanyInfo } from '@/domain/companies';

/**
 * Official letterhead pages (rendered from the company PDFs in /brand). `top` / `bottom` are the
 * header and footer bands measured on each page; content is kept between them on every printed page.
 */
export const LETTERHEADS: Record<CompanyCode, { src: string; top: string; bottom: string }> = {
  bv: { src: '/letterheads/bv.jpg', top: '49mm', bottom: '26mm' },
  is: { src: '/letterheads/is.jpg', top: '55mm', bottom: '24mm' },
  sw: { src: '/letterheads/sw.jpg', top: '57mm', bottom: '27mm' },
};

type Paper = 'letterhead' | 'uploaded' | 'plain';
const PaperCtx = createContext<Paper>('letterhead');
export const usePaper = () => useContext(PaperCtx);

const A4_PX = 794; // 210mm at 96dpi

/** Phones lay pages out at device width and then shrink to fit the paper; pin the viewport to A4 width while printing. */
export function printA4() {
  const meta = document.querySelector<HTMLMetaElement>('meta[name="viewport"]');
  const prev = meta?.content;
  const restore = () => { if (meta && prev != null) meta.content = prev; window.removeEventListener('afterprint', restore); };
  if (meta) { meta.content = `width=${A4_PX}`; window.addEventListener('afterprint', restore); }
  setTimeout(() => { window.print(); if (!meta) return; setTimeout(restore, 60000); }, 250);
}

/** On screen, scale the A4 sheet down to fit narrow phones (printing always uses 100%). */
function useFitZoom() {
  const calc = () => Math.min(1, (window.innerWidth - 16) / A4_PX);
  const [z, setZ] = useState(calc);
  useEffect(() => { const f = () => setZ(calc()); window.addEventListener('resize', f); return () => window.removeEventListener('resize', f); }, []);
  return z;
}

/** Screen toolbar + A4 sheet. Children receive the chosen company's letterhead info. */
export function PrintLayout({ defaultCompany, lockCompany, title, children }: { defaultCompany: CompanyCode; /** A tax invoice belongs to the company that issued it. */ lockCompany?: boolean; title: string; children(info: CompanyInfo, co: CompanyCode): ReactNode }) {
  const nav = useNavigate();
  const { data: settings } = useSettings();
  const [co, setCo] = useState<CompanyCode>(defaultCompany);
  const [paper, setPaper] = useState<Paper>(() => (safeLocal('bims_paper') as Paper) || 'letterhead');
  const info = companyInfo(co, settings?.company[co]);
  const uploaded = settings?.letterheadUrl;
  const mode: Paper = paper === 'uploaded' && !uploaded ? 'letterhead' : paper;
  const lh = LETTERHEADS[co];
  const zoom = useFitZoom();
  const font = { fontFamily: '"Plus Jakarta Sans","IBM Plex Sans Arabic",Arial,sans-serif' };
  return (
    <PaperCtx.Provider value={mode}>
      <div className="min-h-dvh bg-surface-3 pb-10 print:bg-white print:pb-0">
        <title>{title}</title>
        {mode === 'letterhead' && <style>{'@media print { @page { size: A4; margin: 0; } }'}</style>}
        <div className="no-print sticky top-0 z-10 flex flex-wrap items-center gap-2 border-b border-line bg-surface/95 px-4 py-3 backdrop-blur">
          <Button variant="ghost" onClick={() => nav(-1)}><ArrowLeft className="rtl:rotate-180" />Back</Button>
          {!lockCompany && <>
            <span className="text-sm text-muted">Print as</span>
            <Select value={co} onChange={(e) => setCo(e.target.value as CompanyCode)} className="w-48" aria-label="Print as">{COMPANIES.map((c) => <option key={c} value={c}>{COMPANY_NAMES[c]}</option>)}</Select>
          </>}
          <span className="text-sm text-muted">Paper</span>
          <Select value={mode} onChange={(e) => { setPaper(e.target.value as Paper); safeLocal('bims_paper', e.target.value); }} className="w-52" aria-label="Paper">
            <option value="letterhead">Company letterhead</option>
            {uploaded && <option value="uploaded">Uploaded letterhead</option>}
            <option value="plain">Plain paper (printed header)</option>
          </Select>
          <Button variant="primary" className="ms-auto" onClick={printA4}><Printer />Print / Save PDF</Button>
        </div>

        {mode === 'letterhead' ? (
          <div className="print-root relative mx-auto mt-6 w-[210mm] bg-white text-[12px] leading-relaxed text-[#111] shadow-pop print:mt-0 print:w-[210mm]"
            style={{ ...font, zoom, minHeight: '297mm', backgroundImage: `url(${lh.src})`, backgroundSize: '210mm 297mm', backgroundRepeat: 'repeat-y' }}>
            {/* Repeats on every printed page (position: fixed in print). */}
            <img src={lh.src} alt="" data-letterhead={co} className="pointer-events-none absolute inset-x-0 top-0 hidden h-[297mm] w-[210mm] print:fixed print:block" />
            <table className="relative w-full border-collapse">
              <thead><tr><td style={{ height: lh.top, padding: 0 }} /></tr></thead>
              <tfoot><tr><td style={{ height: lh.bottom, padding: 0 }} /></tr></tfoot>
              <tbody><tr><td style={{ padding: '0 14mm' }}>{children(info, co)}</td></tr></tbody>
            </table>
          </div>
        ) : (
          <div className="print-root mx-auto mt-6 w-[210mm] bg-white px-[14mm] py-[12mm] text-[12px] leading-relaxed text-[#111] shadow-pop print:mt-0 print:w-[210mm]" style={{ ...font, zoom, minHeight: '297mm' }}>
            {mode === 'uploaded' && uploaded ? <img src={uploaded} alt="" className="mb-4 w-full" /> : <Letterhead info={info} />}
            {children(info, co)}
          </div>
        )}
      </div>
    </PaperCtx.Provider>
  );
}

function Letterhead({ info }: { info: CompanyInfo }) {
  return (
    <header className="mb-5 border-b-[3px] pb-3" style={{ borderColor: info.accentColor }}>
      <div className="flex items-start justify-between gap-4">
        <div className="flex items-center gap-3">
          {info.logoUrl && <img src={info.logoUrl} alt="" className="h-16 w-auto object-contain" />}
          <div>
            <p className="text-[17px] leading-tight font-extrabold tracking-tight" style={{ color: info.accentColor }}>{info.nameEn}</p>
            <p className="mt-0.5 max-w-[360px] text-[10px] text-[#555]">{info.taglineEn}</p>
          </div>
        </div>
        <div className="text-end" dir="rtl">
          <p className="text-[16px] leading-tight font-bold" style={{ color: info.accentColor }}>{info.nameAr}</p>
          <p className="mt-0.5 max-w-[300px] text-[10px] text-[#555]">{info.taglineAr}</p>
        </div>
      </div>
      <div className="mt-2 flex flex-wrap justify-between gap-x-4 text-[10px] text-[#444]">
        <span>C.R. {info.cr}</span><span>VAT {info.vat}</span><span>{info.phone}</span><span>{info.email}</span>
      </div>
    </header>
  );
}

export function DocTitle({ en, ar, accent }: { en: string; ar: string; accent: string }) {
  return (
    <div className="mb-4 flex items-center justify-center gap-3">
      <span className="h-px flex-1" style={{ background: accent, opacity: 0.3 }} />
      <h1 className="text-[18px] font-extrabold tracking-[0.2em]" style={{ color: accent }}>{en}</h1>
      <span className="text-[15px] font-bold" style={{ color: accent }} dir="rtl">{ar}</span>
      <span className="h-px flex-1" style={{ background: accent, opacity: 0.3 }} />
    </div>
  );
}

export function InfoGrid({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <div className="grid grid-cols-2 gap-x-6 gap-y-1 rounded-md border border-[#ddd] p-3 text-[11.5px]">
      {rows.filter(([, v]) => v).map(([k, v]) => (
        <div key={k} className="flex gap-2"><span className="w-24 shrink-0 text-[#777]">{k}</span><span className="font-semibold">{v}</span></div>
      ))}
    </div>
  );
}

export function PrintFooter({ info, children }: { info: CompanyInfo; children?: ReactNode }) {
  const paper = usePaper();
  return (
    <footer className="mt-8 break-inside-avoid">
      {children}
      {paper !== 'letterhead' && <p className="mt-6 border-t border-[#ddd] pt-2 text-center text-[9.5px] text-[#777]">{info.address} · {info.addressAr}</p>}
    </footer>
  );
}

export function NotFound({ what }: { what: string }) {
  const nav = useNavigate();
  return <div className="grid min-h-dvh place-items-center"><div className="text-center"><p className="font-bold">{what} not found</p><Button className="mt-3" onClick={() => nav(-1)}>Go back</Button></div></div>;
}
