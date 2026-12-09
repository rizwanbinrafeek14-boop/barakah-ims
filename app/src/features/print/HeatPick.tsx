import { useEffect, useState } from 'react';
import { useHeatNumbers } from '@/data/queries';
import type { CompanyCode, HeatReceipt } from '@/domain/types';

/**
 * Heat numbers to print per line, chosen on screen from the product's receipts (database update 016).
 * `latest`: start each line on the newest heat received at this company (delivery notes); otherwise blank.
 */
export function useHeatPicks(lines: { product_id: string | null }[], company: CompanyCode, latest: boolean) {
  const { data: heats = [] } = useHeatNumbers(lines.map((l) => l.product_id).filter(Boolean) as string[]);
  const optionsFor = (pid: string | null) => {
    const mine = heats.filter((h) => h.product_id === pid);
    const here = mine.filter((h) => h.company === company);
    return [...new Map((here.length ? here : mine).map((h) => [h.heat_no, h])).values()]; // one entry per heat, newest first
  };
  const [pick, setPick] = useState<string[]>([]);
  const ready = heats.length;
  useEffect(() => { setPick(lines.map((l) => (latest ? optionsFor(l.product_id)[0]?.heat_no || '' : ''))); }, [ready, lines.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (i: number, v: string) => setPick((p) => p.map((x, j) => (j === i ? v : x)));
  return { pick, set, optionsFor, any: pick.some(Boolean), receipts: heats };
}

/** A select on screen, plain text on paper. Nothing at all when the product has no heat numbers. */
export function HeatPick({ options, value, onChange }: { options: HeatReceipt[]; value: string; onChange(v: string): void }) {
  if (!options.length) return null;
  return (
    <>
      <select aria-label="Heat no." value={value} onChange={(e) => onChange(e.target.value)} className="rounded border border-[#ccc] bg-white px-1 py-0.5 font-mono text-[10px] print:hidden">
        <option value="">— heat no. —</option>
        {options.map((h) => <option key={h.heat_no} value={h.heat_no}>{h.heat_no}</option>)}
      </select>
      {value && <span className="hidden font-mono print:inline">{value}</span>}
    </>
  );
}
