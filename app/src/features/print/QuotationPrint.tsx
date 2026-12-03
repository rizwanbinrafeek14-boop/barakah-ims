import { useParams } from 'react-router-dom';
import { useProducts, useQuotations, useSettings } from '@/data/queries';
import { formatSAR, lineTotal, totals } from '@/domain/money';
import { fmtDate } from '@/lib/utils';
import { DocTitle, InfoGrid, NotFound, PrintFooter, PrintLayout } from './PrintLayout';

export default function QuotationPrint() {
  const { id } = useParams();
  const { data: quotations, isLoading } = useQuotations();
  const { data: products = [] } = useProducts();
  const { data: settings } = useSettings();
  const q = quotations?.find((x) => x.id === id);
  if (isLoading) return null;
  if (!q) return <NotFound what="Quotation" />;
  const vatRate = settings?.vatRate ?? 15;
  const lines = [...(q.quotation_lines || [])].sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));
  const t = totals(lines, vatRate);
  const name = (l: (typeof lines)[number]) => l.custom_desc || products.find((p) => p.id === l.product_id)?.name || 'Item';
  const code = (l: (typeof lines)[number]) => (l.product_id ? products.find((p) => p.id === l.product_id)?.code : null);
  return (
    <PrintLayout defaultCompany={q.company} title={`Quotation ${q.quot_no}`}>
      {(info) => (
        <>
          <DocTitle en="QUOTATION" ar="عرض سعر" accent={info.accentColor} />
          <InfoGrid rows={[['To', q.client], ['Quotation no.', q.quot_no], ['Attention', q.contact], ['Date', fmtDate(q.quot_date || q.created_at)], ['Your ref.', q.client_ref], ['Delivery', q.delivery]]} />
          <table className="mt-4 w-full border-collapse text-[11.5px]">
            <thead>
              <tr style={{ background: info.accentColor }} className="text-white">
                {['#', 'Description', 'Qty', 'Unit', 'Unit price (SAR)', 'Total (SAR)'].map((h, i) => <th key={h} className={`px-2 py-1.5 font-semibold ${i >= 2 ? 'text-end' : 'text-start'}`}>{h}</th>)}
              </tr>
            </thead>
            <tbody>
              {lines.map((l, i) => (
                <tr key={l.id || i} className="border-b border-[#e5e5e5] odd:bg-[#fafafa]">
                  <td className="px-2 py-1.5 align-top">{i + 1}</td>
                  <td className="px-2 py-1.5">{name(l)}{code(l) && <span className="block font-mono text-[10px] text-[#888]">{code(l)}</span>}</td>
                  <td className="px-2 py-1.5 text-end">{l.qty}</td>
                  <td className="px-2 py-1.5 text-end">{l.unit || 'PCS'}</td>
                  <td className="px-2 py-1.5 text-end">{Number(l.unit_price || 0).toFixed(2)}</td>
                  <td className="px-2 py-1.5 text-end font-semibold">{lineTotal(l).toFixed(2)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="mt-3 flex justify-end">
            <table className="w-64 text-[12px]">
              <tbody>
                <tr><td className="py-0.5 text-[#666]">Subtotal · المجموع</td><td className="text-end">{formatSAR(t.subtotal)}</td></tr>
                <tr><td className="py-0.5 text-[#666]">VAT {vatRate}% · الضريبة</td><td className="text-end">{formatSAR(t.vat)}</td></tr>
                <tr className="border-t-2" style={{ borderColor: info.accentColor }}><td className="py-1 font-bold">Total · الإجمالي</td><td className="text-end text-[14px] font-extrabold">{formatSAR(t.total)}</td></tr>
              </tbody>
            </table>
          </div>
          <PrintFooter info={info}>
            <div className="grid grid-cols-2 gap-6 text-[11px]">
              <div><p className="mb-1 font-bold" style={{ color: info.accentColor }}>Terms & conditions</p><p className="whitespace-pre-line text-[#444]">{q.notes || 'Validity: 30 days.'}</p><p className="mt-1 text-[#444]">This quotation is valid for 30 days from the date above.</p></div>
              <div className="text-end"><p className="text-[#666]">For {info.nameEn}</p><div className="mt-12 ms-auto w-48 border-t border-[#999] pt-1 text-center text-[10px] text-[#777]">Authorised signature & stamp</div></div>
            </div>
          </PrintFooter>
        </>
      )}
    </PrintLayout>
  );
}
