import { useParams } from 'react-router-dom';
import { usePurchaseOrders, useSettings, useSuppliers } from '@/data/queries';
import { formatSAR, lineTotal, totals } from '@/domain/money';
import { fmtDate } from '@/lib/utils';
import { DocTitle, InfoGrid, NotFound, PrintFooter, PrintLayout } from './PrintLayout';

export default function PoPrint() {
  const { id } = useParams();
  const { data: pos, isLoading } = usePurchaseOrders();
  const { data: settings } = useSettings();
  const sup = useSuppliers();
  const po = pos?.find((x) => x.id === id);
  if (isLoading) return null;
  if (!po) return <NotFound what="Purchase order" />;
  const s = (sup.data || []).find((x) => x.id === po.supplier_id);
  const vatRate = settings?.vatRate ?? 15;
  const lines = po.purchase_order_lines || [];
  const t = totals(lines.map((l) => ({ qty: l.qty_ordered, unit_price: l.unit_price })), vatRate);
  return (
    <PrintLayout defaultCompany={po.company} title={`Purchase Order ${po.po_no}`}>
      {(info) => (
        <>
          <DocTitle en="PURCHASE ORDER" ar="أمر شراء" accent={info.accentColor} />
          <InfoGrid rows={[['Supplier', po.supplier || s?.name], ['PO no.', po.po_no], ['Contact', [s?.contact_person, s?.phone].filter(Boolean).join(' · ')], ['Date', fmtDate(po.created_at)], ['Supplier ref.', po.reference], ['Expected', po.expected_date ? fmtDate(po.expected_date) : null], ['Payment', s?.payment_terms]]} />
          <table className="mt-4 w-full border-collapse text-[11.5px]">
            <thead><tr style={{ background: info.accentColor }} className="text-white">{['#', 'Description', 'Qty', 'Unit price (SAR)', 'Total (SAR)'].map((h, i) => <th key={h} className={`px-2 py-1.5 font-semibold ${i >= 2 ? 'text-end' : 'text-start'}`}>{h}</th>)}</tr></thead>
            <tbody>
              {lines.map((l, i) => (
                <tr key={l.id || i} className="border-b border-[#e5e5e5] odd:bg-[#fafafa]">
                  <td className="px-2 py-1.5">{i + 1}</td><td className="px-2 py-1.5">{l.product_name}</td><td className="px-2 py-1.5 text-end">{l.qty_ordered}</td>
                  <td className="px-2 py-1.5 text-end">{Number(l.unit_price || 0).toFixed(2)}</td><td className="px-2 py-1.5 text-end font-semibold">{lineTotal({ qty: l.qty_ordered, unit_price: l.unit_price }).toFixed(2)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="mt-3 flex justify-end">
            <table className="w-64 text-[12px]"><tbody>
              <tr><td className="py-0.5 text-[#666]">Subtotal</td><td className="text-end">{formatSAR(t.subtotal)}</td></tr>
              <tr><td className="py-0.5 text-[#666]">VAT {vatRate}%</td><td className="text-end">{formatSAR(t.vat)}</td></tr>
              <tr className="border-t-2" style={{ borderColor: info.accentColor }}><td className="py-1 font-bold">Total</td><td className="text-end text-[14px] font-extrabold">{formatSAR(t.total)}</td></tr>
            </tbody></table>
          </div>
          <PrintFooter info={info}>
            {po.notes && <p className="mb-4 text-[11px] whitespace-pre-line text-[#444]"><b>Notes:</b> {po.notes}</p>}
            <div className="text-end text-[11px]"><p className="text-[#666]">For {info.nameEn}</p><div className="mt-12 ms-auto w-48 border-t border-[#999] pt-1 text-center text-[10px] text-[#777]">Authorised signature</div></div>
          </PrintFooter>
        </>
      )}
    </PrintLayout>
  );
}
