import type { ReactNode } from 'react';
import { useParams } from 'react-router-dom';
import { useCustomers, useProducts, useProfiles, useQuotations, useSettings } from '@/data/queries';
import { lineTotal, savedVatRate, totals } from '@/domain/money';
import { amountInWords, parseTerms, splitContact } from '@/domain/quotePrint';
import { NotFound, PrintFooter, PrintLayout } from './PrintLayout';
import { HeatPick, useHeatPicks } from './HeatPick';

const money = (n: number) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dmy = (d: string) => { const [y, m, day] = d.slice(0, 10).split('-'); return `${day}-${m}-${y}`; };
const cell = 'border border-[#555] px-1.5 py-1';

/** Bilingual tax quotation laid out like the companies' own quotation form (IST-QTN). */
export default function QuotationPrint() {
  const { id } = useParams();
  const { data: quotations, isLoading } = useQuotations();
  const { data: products = [] } = useProducts({ withArchived: true });
  const { data: settings } = useSettings();
  const { data: customers = [] } = useCustomers();
  const { data: profiles = [] } = useProfiles();
  const q = quotations?.find((x) => x.id === id);
  const lines = [...(q?.quotation_lines || [])].sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));
  const heat = useHeatPicks(lines, q?.company || 'bv', false); // optional on quotations: pick on screen to print it
  if (isLoading) return null;
  if (!q) return <NotFound what="Quotation" />;

  const vatRate = savedVatRate(q, settings?.vatRate ?? 15);
  const t = totals(lines, vatRate);
  const product = (pid: string | null) => (pid ? products.find((p) => p.id === pid) : undefined);
  const cust = customers.find((c) => c.id === q.customer_id);
  const attn = splitContact(q.contact);
  const terms = parseTerms(q.notes);
  const issuer = profiles.find((p) => p.id === q.created_by);

  return (
    <PrintLayout defaultCompany={q.company} title={`Quotation ${q.quot_no}`}>
      {(info) => (
        <div className="text-[11px] text-black">
          <div className="mb-3 text-center leading-tight">
            <p className="text-[17px] font-semibold" dir="rtl">التسعيرة</p>
            <h1 className="text-[20px] font-semibold tracking-wide">QUOTATION</h1>
          </div>

          <div className="mb-3 flex items-start justify-between gap-6">
            <div className="min-w-0 flex-1">
              <p className="font-semibold underline">CUSTOMER</p>
              <p className="mb-2 text-[12px] font-semibold uppercase">{q.client}</p>
              <dl className="grid grid-cols-[92px_1fr] gap-y-0.5">
                <Row k="Address" v={cust?.address} />
                <Row k="Email" v={cust?.email} />
                <Row k="Mobile" v={cust?.phone} />
                <Row k="Attention" v={attn.name} />
                <Row k="Attn Mobile" v={attn.phone} />
                <Row k="Cust VAT No" v={cust?.vat_number} />
              </dl>
            </div>
            <table className="w-[86mm] shrink-0 border-collapse">
              <tbody>
                {([['Quotation No', q.quot_no], ['PR No', q.client_ref], ['Date', dmy(q.quot_date || q.created_at)], ['Validity', q.validity || terms.validity], ['Delivery', q.delivery_time || terms.delivery || q.delivery], ['Payment terms', q.payment_terms || terms.payment]] as const).map(([k, v]) => (
                  <tr key={k}><th className={`${cell} w-[30mm] text-start font-semibold`}>{k}</th><td className={`${cell} font-semibold uppercase`}>{v}</td></tr>
                ))}
              </tbody>
            </table>
          </div>

          <table className="w-full border-collapse text-[10.5px]">
            <thead className="bg-[#f2f2f2]">
              <tr>{['Sl No.', 'Item Code', 'Description', 'UOM', 'Qty', 'Unit Price', 'Amount', 'Discount', 'VAT', 'Line Total'].map((h) => <th key={h} className={`${cell} font-semibold`}>{h}</th>)}</tr>
            </thead>
            <tbody>
              {lines.map((l, i) => {
                const p = product(l.product_id);
                const amount = lineTotal(l);
                const vat = Math.round(amount * vatRate) / 100;
                return (
                  <tr key={l.id || i} className="break-inside-avoid">
                    <td className={`${cell} text-center`}>{i + 1}</td>
                    <td className={`${cell} text-center font-mono text-[9.5px]`}>{p?.code || 'GNRL'}</td>
                    <td className={`${cell} uppercase`}>{l.custom_desc || p?.name || 'Item'}
                      {heat.optionsFor(l.product_id).length > 0 && <span className="ms-1 inline-flex items-center gap-1 normal-case">{heat.pick[i] && <span className="hidden print:inline">· Heat no.</span>}<HeatPick options={heat.optionsFor(l.product_id)} value={heat.pick[i] || ''} onChange={(v) => heat.set(i, v)} /></span>}</td>
                    <td className={`${cell} text-center uppercase`}>{l.unit || 'PCS'}</td>
                    <td className={`${cell} text-center tabular-nums`}>{l.qty}</td>
                    <td className={`${cell} text-end tabular-nums`}>{money(Number(l.unit_price) || 0)}</td>
                    <td className={`${cell} text-end tabular-nums`}>{money(amount)}</td>
                    <td className={`${cell} text-end tabular-nums`}>0.00</td>
                    <td className={`${cell} text-end tabular-nums`}>{money(vat)}</td>
                    <td className={`${cell} text-end tabular-nums`}>{money(amount + vat)}</td>
                  </tr>
                );
              })}
              <tr><td className={cell} /><td className={cell} /><td className={`${cell} h-14 align-top`} colSpan={8}><span className="font-semibold">REMARKS :</span> <span className="whitespace-pre-line">{terms.remarks}</span></td></tr>
            </tbody>
          </table>

          <div className="break-inside-avoid">
          <div className="grid grid-cols-[1fr_92mm] border border-t-0 border-[#555]">
            <div className="flex flex-col border-e border-[#555]">
              <div className="grid flex-1 grid-cols-2">
                <div className="border-e border-[#555] p-1.5 leading-snug">
                  <p>Issued by:</p>
                  <p>Name : <span className="uppercase">{issuer?.full_name || ''}</span></p>
                  <p>Mobile : {info.phone}</p>
                  <p>Email : {info.email}</p>
                </div>
                <div className="p-1.5 font-semibold">Accepted By</div>
              </div>
              <p className="border-t border-[#555] p-1.5 font-semibold">{amountInWords(t.total)}</p>
            </div>
            <table className="w-full border-collapse">
              <tbody>
                <Total ar="المبلغ الإجمالي" en="Sub Total" v={money(t.subtotal)} />
                <Total ar="خصم" en="Discount" v="0.00" />
                <Total en="After Discount" v={money(t.subtotal)} />
                <Total ar="ضريبة" en={`VAT (${vatRate}%)`} v={money(t.vat)} />
                <Total ar="المجموع الكلي" en="Total (SAR)" v={money(t.total)} strong />
              </tbody>
            </table>
          </div>

          <div className="mt-10 grid grid-cols-2 gap-16 text-[11px] font-semibold">
            <div className="flex justify-between border-t border-[#555] pt-1"><span>Received by :</span><span dir="rtl">المستلم</span></div>
            <div className="flex justify-between border-t border-[#555] pt-1"><span>Sales dept :</span><span dir="rtl">قسم المبيعات</span></div>
          </div>
          </div>
          <PrintFooter info={info} />
        </div>
      )}
    </PrintLayout>
  );
}

function Row({ k, v }: { k: string; v: ReactNode }) {
  return <><dt className="font-semibold">{k}</dt><dd>: {v}</dd></>;
}

function Total({ ar, en, v, strong }: { ar?: string; en: string; v: string; strong?: boolean }) {
  return (
    <tr className={strong ? 'text-[12px] font-semibold' : undefined}>
      <td className="border-b border-[#555] px-1.5 py-1 text-end font-semibold" dir="rtl">{ar}</td>
      <td className="border-b border-s border-[#555] px-1.5 py-1">{en}</td>
      <td className="border-b border-s border-[#555] px-1.5 py-1 text-end tabular-nums">{v}</td>
    </tr>
  );
}
