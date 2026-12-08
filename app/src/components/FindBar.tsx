import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { ChevronDown, Search, X } from 'lucide-react';
import { EMPTY_FIND, findOptions, isFinding, type FindQuery } from '@/domain/find';
import type { Product } from '@/domain/types';
import { cn } from '@/lib/utils';

type Facet = 'size' | 'standard' | 'material' | 'category';

/**
 * Glass search panel: type anything, narrow with Size / Standard / Material / Category chips; all combine.
 * live: results follow as you type (default). Off, it waits for Search / Enter (the Catalogue jumps to Products).
 */
export function FindBar({ products, value, onSearch, live = true, className }: { products: Product[]; value: FindQuery; onSearch(q: FindQuery): void; live?: boolean; className?: string }) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const opts = useMemo(() => findOptions(products), [products]);

  // Typing is debounced; picking a chip applies at once.
  useEffect(() => {
    if (!live || draft.text === value.text) return;
    const t = setTimeout(() => onSearch(draft), 250);
    return () => clearTimeout(t);
  }, [draft, live]); // eslint-disable-line react-hooks/exhaustive-deps
  const pick = (patch: Partial<FindQuery>) => { const q = { ...draft, ...patch }; setDraft(q); if (live) onSearch(q); };
  const submit = (e?: FormEvent) => { e?.preventDefault(); onSearch(draft); };

  const chips: { k: Facet; label: string; list: string[] }[] = [
    { k: 'size', label: 'Size', list: opts.sizes },
    { k: 'standard', label: 'Standard', list: opts.standards },
    { k: 'material', label: 'Material', list: opts.materials },
    { k: 'category', label: 'Category', list: opts.categories },
  ];

  return (
    <form onSubmit={submit} role="search" data-glass className={cn('fg-stage relative isolate mb-4 overflow-hidden rounded-3xl p-3 sm:p-4', className)}>
      {/* the colour the glass blurs */}
      <div aria-hidden className="pointer-events-none absolute -top-20 -left-12 -z-10 size-56 rounded-full bg-gold/35 blur-3xl" />
      <div aria-hidden className="pointer-events-none absolute -right-12 -bottom-24 -z-10 size-64 rounded-full bg-sky-400/25 blur-3xl" />

      <div className="fg-glass rounded-[22px] p-2.5">
        <span aria-hidden className="fg-shine" />
        <div className="fg-row relative flex items-center gap-2 rounded-xl ps-3">
          <Search className="size-5 shrink-0 text-white/80" />
          <input type="search" value={draft.text} onChange={(e) => setDraft({ ...draft, text: e.target.value })}
            placeholder="Search name, code, brand, size…" aria-label="Search products"
            className="h-12 min-w-0 flex-1 bg-transparent text-[16px] text-white outline-none placeholder:text-white/60 [&::-webkit-search-cancel-button]:hidden" />
          {draft.text && (
            <button type="button" aria-label="Clear text" onClick={() => pick({ text: '' })} className="grid size-8 shrink-0 place-items-center rounded-full text-white/80 hover:bg-white/15">
              <X className="size-4" />
            </button>
          )}
          <button type="submit" aria-label="Search" className="m-1 flex h-10 shrink-0 items-center gap-1.5 rounded-lg bg-gold px-4 text-sm font-semibold text-navy shadow-[0_0_18px_color-mix(in_srgb,var(--gold)_45%,transparent)] transition hover:brightness-110 active:scale-95">
            <Search className="size-4" /><span className="hidden sm:inline">Search</span>
          </button>
        </div>

        <div className="relative mt-2.5 grid grid-cols-2 items-center gap-2 sm:flex sm:flex-wrap">
          {chips.map(({ k, label, list }) => (
            <label key={k} className={cn('relative flex min-w-0 items-center rounded-full border text-sm transition-colors',
              draft[k] ? 'border-gold bg-gold/90 text-navy shadow-[0_0_14px_color-mix(in_srgb,var(--gold)_40%,transparent)]' : 'fg-row border-transparent text-white')}>
              {draft[k] && <span className="ps-3.5 text-xs font-semibold opacity-70">{label}</span>}
              <select aria-label={label} value={draft[k]} onChange={(e) => pick({ [k]: e.target.value })}
                className={cn('h-9 w-full min-w-0 cursor-pointer appearance-none truncate bg-transparent pe-8 font-semibold outline-none sm:w-auto', draft[k] ? 'ps-1.5' : 'ps-3.5')}>
                <option value="" className="bg-surface text-ink">{label}</option>
                {list.map((v) => <option key={v} value={v} className="bg-surface text-ink">{v}</option>)}
              </select>
              <ChevronDown className="pointer-events-none absolute end-2.5 size-4 opacity-70" />
            </label>
          ))}
          {isFinding(draft) && (
            <button type="button" onClick={() => pick(EMPTY_FIND)} className="col-span-2 justify-self-end rounded-full px-3 py-1.5 sm:ms-auto text-sm text-white/80 hover:bg-white/15 hover:text-white">
              Clear all
            </button>
          )}
        </div>
      </div>
    </form>
  );
}
