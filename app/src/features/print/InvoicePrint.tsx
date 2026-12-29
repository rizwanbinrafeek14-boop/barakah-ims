import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import QRCode from 'qrcode';
import { useInvoices } from '@/data/queries';
import { formatSAR } from '@/domain/money';
import { zatcaTLV } from '@/domain/zatca';
import { fmtDate } from '@/lib/utils';
import { InfoGrid, NotFound, PrintFooter, PrintLayout } from './PrintLayout';
import type { CompanyInfo } from '@/domain/companies';
import type { Invoice } from '@/domain/types';

function ZatcaQR({ inv, info }: { inv: Invoice; info: CompanyInfo }) {
  const [src, setSrc] = useState('');
  useEffect(() => {
    const tlv = zatcaTLV({ seller: info.nameEn, vatNumber: info.vat, timestamp: new Date(inv.issued_at).toISOString().replace(/\.\d{3}Z$/, 'Z'), total: Number(inv.total), vat: Number(inv.vat) });
    void QRCode.toDataURL(tlv, { margin: 0, width: 320, errorCorrectionLevel: 'M' }).then(setSrc);
  }, [inv, info]);
  return src ? <img src={src} alt="ZATCA QR" className="size-[30mm]" /> : <div className="size-[30mm]" />;
}

export default function InvoicePrint() {
  const { id } = useParams();
  const { data, isLoading } = useInvoices();
  const inv = data?.find((x) => x.id === id);
  if (isLoading) return null;
  if (!inv) return <NotFound what="Invoice" />;
  const simplified = !inv.client_vat;
  return (
    <PrintLayout defaultCompany={inv.company} lockCompany title={`Invoice ${inv.inv_no}`}>
      {(info) => (
        <>
          {inv.status === 'void' && <div className="pointer-events-none fixed inset-0 grid place-items-center print:absolute"><span className="-rotate-12 text-[90px] font-black text-red-600/15">VOID</span></div>}
          <div className="mb-4 flex items-start justify-between gap-4">
            <div>
              <h1 className="text-[20px] font-extrabold tracking-wide" style={{ color: info.accentColor }}>{simplified ? 'SIMPLIFIED TAX INVOICE' : 'TAX INVOICE'}</h1>
              <p className="text-[15px] font-bold" style={{ color: info.accentColor }} dir="rtl">{simplified ? 'فاتورة ضريبية مبسطة' : 'فاتورة ضريبية'}</p>
              <p className="mt-1 font-mono text-[12px]">{inv.inv_no}</p>
            </div>
            <ZatcaQR inv={inv} info={info} />
          </div>
          <InfoGrid rows={[
            ['Seller · البائع', info.nameEn], ['Invoice date', fmtDate(inv.issued_at, { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })],
            ['Seller VAT', info.vat], ['Seller C.R.', info.cr + (info.license ? ` · Lic. ${info.license}` : '')],
            ['Buyer · المشتري', inv.client],
            ['Buyer VAT', inv.client_vat], ['Buyer address', inv.client_address],
          ]} />
          <table className="mt-4 w-full border-collapse text-[11px]">
            <thead><tr style={{ background: info.accentColor }} className="text-white">
              {['#', 'Description · الوصف', 'Qty', 'Unit price', 'Taxable', `VAT ${inv.vat_rate}%`, 'Total'].map((h, i) => <th key={h} className={`px-2 py-1.5 font-semibold ${i >= 2 ? 'text-end' : 'text-start'}`}>{h}</th>)}
            </tr></thead>
            <tbody>
              {inv.lines.map((l, i) => {
                const vat = Math.round(l.total * Number(inv.vat_rate)) / 100;
                return (
                  <tr key={i} className="border-b border-[#e5e5e5] odd:bg-[#fafafa]">
                    <td className="px-2 py-1.5">{i + 1}</td>
                    <td className="px-2 py-1.5">{l.desc}{l.code && <span className="block font-mono text-[9.5px] text-[#888]">{l.code}</span>}</td>
                    <td className="px-2 py-1.5 text-end">{l.qty} {l.unit}</td>
                    <td className="px-2 py-1.5 text-end">{l.unit_price.toFixed(2)}</td>
                    <td className="px-2 py-1.5 text-end">{l.total.toFixed(2)}</td>
                    <td className="px-2 py-1.5 text-end">{vat.toFixed(2)}</td>
                    <td className="px-2 py-1.5 text-end font-semibold">{(l.total + vat).toFixed(2)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <div className="mt-3 flex justify-end">
            <table className="w-[92mm] text-[12px] [&_td:last-child]:whitespace-nowrap [&_td:last-child]:ps-3"><tbody>
              <tr><td className="py-0.5 text-[#666]">Total excl. VAT · الإجمالي غير شامل الضريبة</td><td className="text-end">{formatSAR(inv.subtotal)}</td></tr>
              <tr><td className="py-0.5 text-[#666]">VAT {inv.vat_rate}% · ضريبة القيمة المضافة</td><td className="text-end">{formatSAR(inv.vat)}</td></tr>
              <tr className="border-t-2" style={{ borderColor: info.accentColor }}><td className="py-1 font-bold">Total incl. VAT · الإجمالي</td><td className="text-end text-[14px] font-extrabold">{formatSAR(inv.total)}</td></tr>
            </tbody></table>
          </div>
          <PrintFooter info={info}>
            {inv.notes && <p className="mb-4 text-[11px] whitespace-pre-line text-[#444]">{inv.notes}</p>}
            <div className="flex items-end justify-between text-[10.5px] text-[#666]">
              <p>{inv.status === 'paid' ? 'PAID — thank you.' : 'Payment due as agreed.'}</p>
              <div className="w-48 border-t border-[#999] pt-1 text-center">Authorised signature & stamp</div>
            </div>
          </PrintFooter>
        </>
      )}
    </PrintLayout>
  );
}
