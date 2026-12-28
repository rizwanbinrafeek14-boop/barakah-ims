import { useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Package } from 'lucide-react';
import { Dialog } from '@/components/ui';
import { ProductArt } from '@/components/ProductArt';
import { useReserved } from '@/data/queries';
import { COMPANY_COLORS, COMPANY_NAMES } from '@/domain/companies';
import type { Slide } from '@/domain/shop';
import { qtyOf, reservedOf, stockElsewhere, storeStock, totalQty } from '@/domain/stock';
import { COMPANIES, type Product } from '@/domain/types';
import { formatNum } from '@/domain/money';
import { cn } from '@/lib/utils';

/** A card's pictures: swipe on a phone, arrows or dots on a computer. */
export function CardSlides({ slides, p, onOpen, className }: { slides: Slide[]; p?: Pick<Product, 'name' | 'sub_type' | 'material'>; onOpen?(): void; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState(0);
  if (!slides.length) return <div onClick={onOpen} className={cn('grid place-items-center bg-surface-2', className)}>{p ? <ProductArt p={p} className="size-[80%]" /> : <Package className="size-7 text-muted/50" />}</div>;
  const go = (i: number) => {
    const el = ref.current; if (!el) return;
    const rtl = getComputedStyle(el).direction === 'rtl' ? -1 : 1;
    el.scrollTo({ left: rtl * ((i + slides.length) % slides.length) * el.clientWidth, behavior: 'smooth' });
  };
  const arrow = 'absolute top-1/2 hidden size-7 -translate-y-1/2 place-items-center rounded-full bg-surface/90 text-ink shadow-sm opacity-0 transition-opacity group-hover/slides:opacity-100 focus-visible:opacity-100 sm:grid';
  return (
    <div className={cn('group/slides relative overflow-hidden bg-white', className)}>
      <div ref={ref} onScroll={(e) => setAt(Math.round(Math.abs(e.currentTarget.scrollLeft) / (e.currentTarget.clientWidth || 1)))}
        className="flex size-full snap-x snap-mandatory overflow-x-auto overscroll-x-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {slides.map((s, i) => (
          <div key={s.url} onClick={onOpen} className="relative size-full shrink-0 snap-center">
            <img src={s.url} alt={s.label || ''} loading={i ? 'lazy' : undefined} draggable={false} className="size-full object-contain p-1.5 sm:p-2" />
            {s.label && <span className="absolute start-1.5 bottom-1.5 max-w-[80%] truncate rounded bg-ink/75 px-1.5 py-0.5 text-[10px] font-medium text-surface">{s.label}</span>}
          </div>
        ))}
      </div>
      {slides.length > 1 && <>
        <button type="button" aria-label="Previous picture" onClick={(e) => { e.stopPropagation(); go(at - 1); }} className={cn(arrow, 'start-1.5')}><ChevronLeft className="size-4 rtl:rotate-180" /></button>
        <button type="button" aria-label="Next picture" onClick={(e) => { e.stopPropagation(); go(at + 1); }} className={cn(arrow, 'end-1.5')}><ChevronRight className="size-4 rtl:rotate-180" /></button>
        <div className="absolute end-1.5 bottom-1.5 flex gap-1">
          {slides.map((s, i) => <button key={s.url} type="button" aria-label={`Picture ${i + 1} of ${slides.length}`} onClick={(e) => { e.stopPropagation(); go(i); }}
            className={cn('size-1.5 rounded-full transition-colors', i === at ? 'bg-ink' : 'bg-ink/25')} />)}
        </div>
      </>}
    </div>
  );
}

/** "245 PCS · 3 Stores": opens the stock at each company's store. */
export function StockSummary({ items, title, className }: { items: Product[]; title: string; className?: string }) {
  const [open, setOpen] = useState(false);
  const { total, stores } = storeStock(items);
  const unit = items[0]?.unit || 'PCS';
  return (
    // the dialog's clicks bubble through React to the card; stop them here so they don't open it
    <span onClick={(e) => e.stopPropagation()} className={cn('min-w-0', className)}>
      <button type="button" onClick={() => setOpen(true)} title="Stock at each store"
        className={cn('max-w-full truncate rounded-md px-1 text-start font-medium tabular underline decoration-dotted underline-offset-2 hover:bg-surface-2', total ? 'text-ink-2' : 'text-bad')}>
        {total ? `${formatNum(total)} ${unit} · ${stores} ${stores === 1 ? 'Store' : 'Stores'}` : 'Out of stock'}
      </button>
      {open && <StockBreakdown items={items} title={title} onClose={() => setOpen(false)} />}
    </span>
  );
}

/** Stock at each company: on hand, held by accepted quotations, available; and, for several variants, each one. */
export function StockBreakdown({ items, title, onClose }: { items: Product[]; title: string; onClose(): void }) {
  const reserved = useReserved();
  const { per, total } = storeStock(items);
  const unit = items[0]?.unit || 'PCS';
  const held = (co?: (typeof COMPANIES)[number]) => items.reduce((a, p) => a + reservedOf(reserved, p.id, co), 0);
  const available = Math.max(0, total - held());
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} size={items.length > 1 ? 'lg' : 'md'} title={title} description="Stock at each store">
      <div className="grid gap-4">
        <ul className="divide-y divide-line rounded-xl border border-line">
          {per.map(({ co, qty }) => {
            const r = held(co), other = stockElsewhere(per, co);
            return (
              <li key={co} className="flex flex-wrap items-center gap-x-3 gap-y-0.5 px-3 py-2.5">
                <span className="size-2 shrink-0 rounded-full" style={{ background: COMPANY_COLORS[co] }} />
                <span className="min-w-0 flex-1 truncate text-sm font-semibold text-ink">{COMPANY_NAMES[co]}</span>
                <span className={cn('text-sm font-semibold tabular', qty ? 'text-ink' : 'text-bad')}>{formatNum(qty)} {unit}</span>
                {r > 0 && <span className="basis-full ps-5 text-xs text-muted tabular"><span className="font-semibold text-warn">{formatNum(r)} reserved</span> · {formatNum(Math.max(0, qty - r))} available</span>}
                {other && total > 0 && <span className="basis-full ps-5 text-xs text-muted">None here · {formatNum(other.qty)} at {COMPANY_NAMES[other.co]}</span>}
              </li>
            );
          })}
        </ul>
        <p className="flex items-baseline justify-between gap-2 rounded-xl bg-surface-2 px-3 py-2.5">
          <span className="text-sm font-semibold text-ink">Total available</span>
          <span className="text-end"><span className="text-lg font-semibold text-ink tabular">{formatNum(available)} {unit}</span>
            {held() > 0 && <span className="block text-xs text-muted tabular">{formatNum(total)} on hand · {formatNum(held())} reserved</span>}</span>
        </p>
        {items.length > 1 && (
          <div className="overflow-x-auto rounded-xl border border-line">
            <table className="w-full text-sm">
              <thead className="bg-surface-2 text-xs text-muted"><tr><th className="px-3 py-2 text-start font-medium">Variant</th>{COMPANIES.map((co) => <th key={co} title={COMPANY_NAMES[co]} className="px-2 py-2 text-end font-medium">{co.toUpperCase()}</th>)}<th className="px-3 py-2 text-end font-medium">Total</th></tr></thead>
              <tbody className="divide-y divide-line">
                {items.map((p) => (
                  <tr key={p.id}>
                    <td className="max-w-56 px-3 py-2"><span className="block truncate text-ink">{p.name}</span><span className="block truncate font-mono text-[11px] text-muted">{[p.code, p.brand, p.size].filter(Boolean).join(' · ') || '—'}</span></td>
                    {COMPANIES.map((co) => <td key={co} className={cn('px-2 py-2 text-end tabular', qtyOf(p, co) ? 'text-ink' : 'text-bad')}>{formatNum(qtyOf(p, co))}</td>)}
                    <td className="px-3 py-2 text-end font-semibold tabular">{formatNum(totalQty(p))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </Dialog>
  );
}
