import { useParams } from 'react-router-dom';
import { useDocuments, useProducts, useQuotations } from '@/data/queries';
import { fmtDate } from '@/lib/utils';
import { HeatPick, useHeatPicks } from './HeatPick';
import { DocTitle, InfoGrid, NotFound, PrintFooter, PrintLayout } from './PrintLayout';

export default function DeliveryNotePrint() {
  const { id } = useParams();
  const { data: quotations, isLoading } = useQuotations();
  const { data: products = [] } = useProducts({ withArchived: true });
  const { data: docs = [] } = useDocuments();
  const q = quotations?.find((x) => x.id === id);
  const lines = [...(q?.quotation_lines || [])].sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));
  const heat = useHeatPicks(lines, q?.company || 'bv', true);
  if (isLoading) return null;
  if (!q) return <NotFound what="Quotation" />;
  const chosen = [...new Set(heat.pick.filter(Boolean))];
  const hasHeats = lines.some((l) => heat.optionsFor(l.product_id).length);
  const hide = hasHeats && !heat.any ? ' print:hidden' : '';
  return (
    <PrintLayout defaultCompany={q.company} title={`Delivery Note ${q.quot_no}`}>
      {(info) => (
        <>
          <DocTitle en="DELIVERY NOTE" ar="مذكرة تسليم" accent={info.accentColor} />
          <InfoGrid rows={[['Deliver to', q.client], ['DN ref.', q.quot_no.replace(/^QT/, 'DN')], ['Attention', q.contact], ['Date', fmtDate(new Date().toISOString())], ['Client ref.', q.client_ref], ['Delivery', q.delivery], ['Against', `Quotation ${q.quot_no}`]]} />
          <table className="mt-4 w-full border-collapse text-[11.5px]">
            <thead><tr style={{ background: info.accentColor }} className="text-white">{['#', 'Description', 'Code', 'Qty', 'Unit', ...(hasHeats ? ['Heat no.'] : []), 'Remarks'].map((h, i) => <th key={h} className={`px-2 py-1.5 font-semibold ${i === 3 ? 'text-end' : 'text-start'}${h === 'Heat no.' ? hide : ''}`}>{h}</th>)}</tr></thead>
            <tbody>
              {lines.map((l, i) => {
                const p = l.product_id ? products.find((x) => x.id === l.product_id) : null;
                return (
                  <tr key={l.id || i} className="border-b border-[#e5e5e5]">
                    <td className="px-2 py-2">{i + 1}</td><td className="px-2 py-2">{l.custom_desc || p?.name || 'Item'}</td><td className="px-2 py-2 font-mono text-[10px]">{p?.code || ''}</td>
                    <td className="px-2 py-2 text-end font-bold">{l.qty}</td><td className="px-2 py-2">{l.unit || 'PCS'}</td>
                    {hasHeats && <td className={`px-2 py-2${hide}`}><HeatPick options={heat.optionsFor(l.product_id)} value={heat.pick[i] || ''} onChange={(v) => heat.set(i, v)} /></td>}
                    <td className="w-32 px-2 py-2" />
                  </tr>
                );
              })}
            </tbody>
          </table>
          {chosen.length > 0 && (
            <p className="mt-3 text-[10.5px] text-[#444]">Mill test certificates: {chosen.map((h) => {
              const r = heat.receipts.find((x) => x.heat_no === h && x.mtc_doc_id && docs.some((d) => d.id === x.mtc_doc_id));
              return `heat ${h}${r ? ' (attached)' : ' (on request)'}`;
            }).join(', ')}.</p>
          )}
          <PrintFooter info={info}>
            <p className="mb-8 text-[11px] text-[#444]">Received the above goods in good order and condition.</p>
            <div className="grid grid-cols-2 gap-10 text-center text-[10.5px] text-[#666]">
              <div><div className="h-16 rounded border border-[#ccc]" /><p className="mt-1">Delivered by — name, signature & date</p></div>
              <div><div className="h-16 rounded border border-[#ccc]" /><p className="mt-1">Received by — name, signature, stamp & date</p></div>
            </div>
          </PrintFooter>
        </>
      )}
    </PrintLayout>
  );
}
