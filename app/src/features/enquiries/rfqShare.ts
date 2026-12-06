import type { Enquiry, Rfq } from '@/domain/types';
import { COMPANY_INFO } from '@/domain/companies';
import { fmtDate } from '@/lib/utils';

export function rfqText(e: Enquiry, r: Rfq): string {
  const co = COMPANY_INFO[r.company]?.nameEn || 'Barakah Group';
  const out = [`*${co}*`, `*Request for Quotation ${r.rfq_no}*`, `Date: ${fmtDate(new Date().toISOString())}`, '', 'Dear Sir/Madam, please quote your best price for:', ''];
  r.lines.forEach((l, i) => out.push(`${i + 1}. ${l.desc} — ${l.qty} ${l.unit}`));
  out.push('', 'Please confirm: unit price, availability / lead time, origin or brand, validity and payment terms.');
  if (e.due_date) out.push(`Kindly reply by ${fmtDate(e.due_date)}.`);
  out.push('', 'Thank you.');
  return out.join('\n');
}

export function openRfqWhatsApp(e: Enquiry, r: Rfq) {
  const digits = (r.supplier_phone || '').replace(/\D/g, '');
  window.open(`https://wa.me/${digits}?text=${encodeURIComponent(rfqText(e, r))}`, '_blank', 'noopener');
}

export function openRfqEmail(e: Enquiry, r: Rfq) {
  const co = COMPANY_INFO[r.company]?.nameEn || 'Barakah Group';
  const body = rfqText(e, r).replace(/\*/g, '');
  window.location.href = `mailto:${encodeURIComponent(r.supplier_email || '')}?subject=${encodeURIComponent(`RFQ ${r.rfq_no} – ${co}`)}&body=${encodeURIComponent(body)}`;
}

/** Excel the supplier can fill in (price, lead time, remarks) and send back. Column A is the line number used when importing the reply. */
export async function downloadRfqExcel(e: Enquiry, r: Rfq) {
  const XLSX = await import('xlsx');
  const co = COMPANY_INFO[r.company]?.nameEn || 'Barakah Group';
  const rows: unknown[][] = [[co], [`Request for Quotation ${r.rfq_no}`], [`To: ${r.supplier_name}`], e.due_date ? [`Reply by: ${fmtDate(e.due_date)}`] : [], [],
    ['#', 'Description', 'Qty', 'Unit', 'Unit price', 'Lead time', 'Remarks'],
    ...r.lines.map((l, i) => [i + 1, l.desc, l.qty, l.unit, '', '', ''])];
  const ws = XLSX.utils.aoa_to_sheet(rows);
  ws['!cols'] = [{ wch: 5 }, { wch: 60 }, { wch: 8 }, { wch: 8 }, { wch: 14 }, { wch: 16 }, { wch: 28 }];
  const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, 'RFQ');
  XLSX.writeFile(wb, `${r.rfq_no}.xlsx`);
}

/** Read prices back from a returned RFQ Excel. Rows are matched by the "#" column. */
export async function readRfqReply(file: File): Promise<{ prices: Map<number, number>; notes: string }> {
  const XLSX = await import('xlsx');
  const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' });
  const rows = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[wb.SheetNames[0]], { header: 1, blankrows: false, defval: '' });
  const h = rows.findIndex((r) => String(r[0]).trim() === '#');
  if (h < 0) throw new Error('This does not look like an RFQ file from this app (no "#" column).');
  const head = rows[h].map((c) => String(c).toLowerCase());
  const pc = head.findIndex((c) => c.includes('price')), lc = head.findIndex((c) => c.includes('lead')), rc = head.findIndex((c) => c.includes('remark'));
  const prices = new Map<number, number>(); const notes: string[] = [];
  for (const r of rows.slice(h + 1)) {
    const n = Number(r[0]); const p = parseFloat(String(r[pc] ?? '').replace(/,/g, ''));
    if (Number.isFinite(n) && Number.isFinite(p) && p > 0) prices.set(n, p);
    const extra = [lc >= 0 && r[lc] ? `lead ${r[lc]}` : '', rc >= 0 ? r[rc] : ''].filter(Boolean).join(', ');
    if (extra && Number.isFinite(n)) notes.push(`#${n}: ${extra}`);
  }
  return { prices, notes: notes.join('; ') };
}
