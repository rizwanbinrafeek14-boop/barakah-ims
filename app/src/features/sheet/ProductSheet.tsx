import { useEffect, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Download, FileText, Link2, Printer } from 'lucide-react';
import { must, sb } from '@/lib/supabase';
import { COMPANIES, type CompanyCode, type ProductImageKind } from '@/domain/types';
import { companyInfo } from '@/domain/companies';
import { formatSAR } from '@/domain/money';

/** What database update 015 hands out to anyone with the link: catalogue facts only. */
interface Sheet {
  id: string; name: string; code: string | null; brand: string | null; model_number: string | null;
  category: string | null; sub_type: string | null; material: string | null; size: string | null; unit: string | null;
  description: string | null; short_description: string | null; pressure_rating: string | null; connection_type: string | null;
  end_connection: string | null; standard: string | null; coating: string | null; origin: string | null;
  specs: Record<string, string> | null; price: number | null; in_stock: boolean; photo_url: string | null;
  images: { file_url: string; kind: ProductImageKind }[]; documents: { name: string; type: string; file_url: string }[];
}

/** Public product page for customers: /sheet/<id>?co=bv. Prints as a one-page PDF. */
export default function ProductSheet() {
  const { id = '' } = useParams();
  const [params] = useSearchParams();
  const co = (COMPANIES as string[]).includes(params.get('co') || '') ? (params.get('co') as CompanyCode) : 'bv';
  const info = companyInfo(co);
  const { data: s, isLoading, error } = useQuery({
    queryKey: ['product_sheet', id],
    queryFn: async () => must(await sb.rpc('product_sheet', { p_id: id })) as Sheet | null,
    retry: false, enabled: /^[0-9a-f-]{36}$/i.test(id),
  });
  const gallery = s ? (s.images.filter((i) => i.kind === 'gallery').map((i) => i.file_url).concat(s.images.length ? [] : s.photo_url ? [s.photo_url] : [])) : [];
  const [main, setMain] = useState<string | null>(null);
  useEffect(() => { setMain(gallery[0] || null); document.title = s ? `${s.name} · ${info.nameEn}` : info.nameEn; }, [s?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (isLoading) return <div className="grid min-h-dvh place-items-center bg-white text-sm text-[#666]">Loading…</div>;
  if (!s || error) return <div className="grid min-h-dvh place-items-center bg-white p-6 text-center text-[#333]"><div><p className="text-lg font-bold">This product link isn’t available</p><p className="mt-1 text-sm text-[#666]">It may have been removed. Please ask us for a new link.</p></div></div>;

  const facts: [string, string | null][] = [
    ['Item code', s.code], ['Brand / manufacturer', s.brand], ['Model number', s.model_number], ['Category', [s.category, s.sub_type].filter(Boolean).join(' · ') || null],
    ['Material', s.material], ['Size / diameter', s.size], ['Pressure rating', s.pressure_rating], ['Connection type', s.connection_type],
    ['End connection', s.end_connection], ['Standard / specification', s.standard], ['Coating / finish', s.coating], ['Country of origin', s.origin],
    ...Object.entries(s.specs || {}) as [string, string][], ['Unit', s.unit],
  ];
  const extra = (kind: ProductImageKind) => s.images.filter((i) => i.kind === kind);
  const copy = async () => { try { await navigator.clipboard.writeText(location.href); toast.success('Link copied'); } catch { toast.error('Copy the address from the browser bar'); } };

  return (
    <div className="min-h-dvh bg-[#f4f5f7] text-[#111] print:bg-white">
      <div className="mx-auto max-w-4xl p-4 sm:p-8 print:max-w-none print:p-0">
        <div className="mb-4 flex flex-wrap items-center justify-end gap-2 print:hidden">
          <button onClick={() => void copy()} className="inline-flex h-10 items-center gap-2 rounded-xl border border-[#ddd] bg-white px-4 text-sm font-semibold hover:bg-[#fafafa]"><Link2 className="size-4" />Copy link</button>
          <button onClick={() => window.print()} className="inline-flex h-10 items-center gap-2 rounded-xl px-4 text-sm font-semibold text-white" style={{ background: info.accentColor }}><Printer className="size-4" />Save as PDF</button>
        </div>
        <article className="overflow-hidden rounded-2xl bg-white shadow-sm print:rounded-none print:shadow-none">
          <header className="flex flex-col gap-2 border-b-4 px-6 py-4 sm:flex-row sm:items-center sm:justify-between sm:gap-4" style={{ borderColor: info.accentColor }}>
            <div><p className="text-[15px] font-extrabold tracking-wide" style={{ color: info.accentColor }}>{info.nameEn}</p><p className="text-[13px] font-bold" dir="rtl" style={{ color: info.accentColor }}>{info.nameAr}</p></div>
            <p className="text-[11px] leading-5 text-[#555] sm:text-end">{info.phone}<br />{info.email}{info.website && <><br />{info.website}</>}</p>
          </header>
          <div className="grid gap-6 p-6 sm:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
            <div>
              <div className="grid aspect-square place-items-center overflow-hidden rounded-xl border border-[#eee] bg-white">
                {main ? <img src={main} alt={s.name} className="size-full object-contain" /> : <span className="text-sm text-[#999]">No photo</span>}
              </div>
              {gallery.length > 1 && <div className="mt-2 flex flex-wrap gap-2 print:hidden">{gallery.map((u) => <button key={u} onClick={() => setMain(u)} aria-label="Show this photo" className={`size-14 overflow-hidden rounded-lg border ${u === main ? 'border-[#111]' : 'border-[#e5e5e5]'}`}><img src={u} alt="" className="size-full object-contain" /></button>)}</div>}
            </div>
            <div>
              <h1 className="text-2xl font-extrabold leading-tight">{s.name}</h1>
              {s.code && <p className="mt-1 font-mono text-sm text-[#666]">{s.code}</p>}
              {s.short_description && <p className="mt-3 text-[15px] text-[#333]">{s.short_description}</p>}
              <div className="mt-4 flex flex-wrap items-center gap-3">
                <span className={`rounded-full px-3 py-1 text-xs font-bold ${s.in_stock ? 'bg-[#e6f6ec] text-[#14733a]' : 'bg-[#f3f3f3] text-[#555]'}`}>{s.in_stock ? 'Available from stock' : 'Available on order'}</span>
                <span className="text-xl font-extrabold">{s.price != null ? <>{formatSAR(Number(s.price))} <span className="text-xs font-semibold text-[#777]">/ {s.unit || 'PCS'} excl. VAT</span></> : <span className="text-base text-[#555]">Price on request</span>}</span>
              </div>
              <table className="mt-5 w-full text-[13px]"><tbody>
                {facts.filter(([, v]) => v).map(([k, v]) => <tr key={k} className="border-b border-[#eee]"><th className="w-[42%] py-1.5 pe-3 text-start font-medium text-[#666]">{k}</th><td className="py-1.5 font-semibold">{v}</td></tr>)}
              </tbody></table>
            </div>
          </div>
          {s.description && <section className="break-inside-avoid px-6 pb-6"><h2 className="mb-1 text-sm font-bold uppercase tracking-wider text-[#666]">Description</h2><p className="whitespace-pre-line text-[14px] text-[#333]">{s.description}</p></section>}
          {(['drawing', 'application'] as const).map((k) => extra(k).length > 0 && (
            <section key={k} className="break-inside-avoid px-6 pb-6"><h2 className="mb-2 text-sm font-bold uppercase tracking-wider text-[#666]">{k === 'drawing' ? 'Technical drawings' : 'Applications'}</h2>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">{extra(k).map((i) => <img key={i.file_url} src={i.file_url} alt="" className="aspect-[4/3] w-full rounded-lg border border-[#eee] object-contain" />)}</div>
            </section>
          ))}
          {s.documents.length > 0 && (
            <section className="break-inside-avoid px-6 pb-6"><h2 className="mb-2 text-sm font-bold uppercase tracking-wider text-[#666]">Datasheets & certificates</h2>
              <div className="grid gap-2 sm:grid-cols-2">{s.documents.map((d) => (
                <a key={d.file_url} href={d.file_url} target="_blank" rel="noopener noreferrer" className="flex items-center gap-3 rounded-xl border border-[#e5e5e5] px-3 py-2.5 text-sm hover:bg-[#fafafa]">
                  <FileText className="size-5 shrink-0" style={{ color: info.accentColor }} /><span className="min-w-0 flex-1 truncate font-semibold">{d.name}</span><span className="text-[11px] capitalize text-[#777]">{d.type}</span><Download className="size-4 text-[#999] print:hidden" />
                </a>))}</div>
            </section>
          )}
          <footer className="border-t border-[#eee] px-6 py-3 text-center text-[11px] text-[#777]">{info.address}</footer>
        </article>
      </div>
    </div>
  );
}
