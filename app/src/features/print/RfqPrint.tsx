import { useParams } from 'react-router-dom';
import { useEnquiries, useRfqs } from '@/data/queries';
import { fmtDate } from '@/lib/utils';
import { DocTitle, InfoGrid, NotFound, PrintFooter, PrintLayout } from './PrintLayout';

/** Request for Quotation to a supplier. Shows only what the supplier needs: no customer name, no prices. */
export default function RfqPrint() {
  const { id } = useParams();
  const { data: rfqs, isLoading } = useRfqs();
  const { data: enquiries } = useEnquiries();
  const rfq = rfqs?.find((x) => x.id === id);
  const enq = enquiries?.find((e) => e.id === rfq?.enquiry_id);
  if (isLoading) return null;
  if (!rfq) return <NotFound what="RFQ" />;
  return (
    <PrintLayout defaultCompany={rfq.company} title={`RFQ ${rfq.rfq_no}`}>
      {(info) => (
        <>
          <DocTitle en="REQUEST FOR QUOTATION" ar="طلب عرض سعر" accent={info.accentColor} />
          <InfoGrid rows={[['To', rfq.supplier_name], ['RFQ no.', rfq.rfq_no], ['Contact', [rfq.supplier_phone, rfq.supplier_email].filter(Boolean).join(' · ')], ['Date', fmtDate(rfq.created_at)], ['Reply by', enq?.due_date ? fmtDate(enq.due_date) : null]]} />
          <p className="mt-3 text-[11.5px] text-[#444]">Dear Sir/Madam, please quote your best price and delivery for the items below.</p>
          <table className="mt-3 w-full border-collapse text-[11.5px]">
            <thead><tr style={{ background: info.accentColor }} className="text-white">{['#', 'Description', 'Qty', 'Unit', 'Unit price', 'Lead time'].map((h, i) => <th key={h} className={`px-2 py-1.5 font-semibold ${i >= 2 ? 'text-center' : 'text-start'}`}>{h}</th>)}</tr></thead>
            <tbody>
              {rfq.lines.map((l, i) => (
                <tr key={l.line_id} className="border-b border-[#e5e5e5]" style={{ breakInside: 'avoid' }}>
                  <td className="px-2 py-2 align-top">{i + 1}</td><td className="px-2 py-2 align-top whitespace-pre-line">{l.desc}</td>
                  <td className="px-2 py-2 text-center align-top">{l.qty}</td><td className="px-2 py-2 text-center align-top">{l.unit}</td>
                  <td className="w-24 border-s border-[#e5e5e5]" /><td className="w-24 border-s border-[#e5e5e5]" />
                </tr>
              ))}
            </tbody>
          </table>
          <PrintFooter info={info}>
            <p className="mb-4 text-[11px] text-[#444]">Please also confirm: origin / brand, certificates (if required), validity of offer and payment terms.</p>
            <div className="text-end text-[11px]"><p className="text-[#666]">For {info.nameEn}</p><div className="mt-12 ms-auto w-48 border-t border-[#999] pt-1 text-center text-[10px] text-[#777]">Authorised signature</div></div>
          </PrintFooter>
        </>
      )}
    </PrintLayout>
  );
}
