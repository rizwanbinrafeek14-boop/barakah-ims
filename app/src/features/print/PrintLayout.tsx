import { useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, Printer } from 'lucide-react';
import { Button, Checkbox, Select } from '@/components/ui';
import { useSettings } from '@/data/queries';
import { COMPANIES, type CompanyCode } from '@/domain/types';
import { COMPANY_NAMES, companyInfo, type CompanyInfo } from '@/domain/companies';

/** Screen toolbar + A4 sheet. Children receive the chosen company's letterhead info. */
export function PrintLayout({ defaultCompany, title, children }: { defaultCompany: CompanyCode; title: string; children(info: CompanyInfo, co: CompanyCode): ReactNode }) {
  const nav = useNavigate();
  const { data: settings } = useSettings();
  const [co, setCo] = useState<CompanyCode>(defaultCompany);
  const [useLetterhead, setUseLetterhead] = useState(false);
  const info = companyInfo(co, settings?.company[co]);
  const letterhead = settings?.letterheadUrl;
  return (
    <div className="min-h-dvh bg-surface-3 pb-10 print:bg-white print:pb-0">
      <title>{title}</title>
      <div className="no-print sticky top-0 z-10 flex flex-wrap items-center gap-2 border-b border-line bg-surface/95 px-4 py-3 backdrop-blur">
        <Button variant="ghost" onClick={() => nav(-1)}><ArrowLeft className="rtl:rotate-180" />Back</Button>
        <span className="text-sm text-muted">Print as</span>
        <Select value={co} onChange={(e) => setCo(e.target.value as CompanyCode)} className="w-48">{COMPANIES.map((c) => <option key={c} value={c}>{COMPANY_NAMES[c]}</option>)}</Select>
        {letterhead && <Checkbox checked={useLetterhead} onChange={setUseLetterhead} label="Use uploaded letterhead" />}
        <Button variant="primary" className="ms-auto" onClick={() => window.print()}><Printer />Print / Save PDF</Button>
      </div>
      <div className="print-root mx-auto mt-6 w-full max-w-[210mm] bg-white px-[14mm] py-[12mm] text-[12px] leading-relaxed text-[#111] shadow-pop print:mt-0" style={{ minHeight: '297mm', fontFamily: '"Plus Jakarta Sans","IBM Plex Sans Arabic",Arial,sans-serif' }}>
        {useLetterhead && letterhead ? <img src={letterhead} alt="" className="mb-4 w-full" /> : <Letterhead info={info} />}
        {children(info, co)}
      </div>
    </div>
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
  return (
    <footer className="mt-8 break-inside-avoid">
      {children}
      <p className="mt-6 border-t border-[#ddd] pt-2 text-center text-[9.5px] text-[#777]">{info.address} · {info.addressAr}</p>
    </footer>
  );
}

export function NotFound({ what }: { what: string }) {
  const nav = useNavigate();
  return <div className="grid min-h-dvh place-items-center"><div className="text-center"><p className="font-bold">{what} not found</p><Button className="mt-3" onClick={() => nav(-1)}>Go back</Button></div></div>;
}
