import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Search } from 'lucide-react';
import { Button, Input, Select } from '@/components/ui';
import { findOptions, type FindBy, type FindQuery } from '@/domain/find';
import type { Product } from '@/domain/types';
import { cn } from '@/lib/utils';

const TABS: { by: FindBy; label: string }[] = [
  { by: 'product', label: 'Product' },
  { by: 'size', label: 'Size' },
  { by: 'standard', label: 'Standard' },
  { by: 'material', label: 'Material' },
];

/** "Find by Product / Size / Standard / Material" + category, applied with Search (or Enter). */
export function FindBar({ products, value, onSearch, className }: { products: Product[]; value: FindQuery; onSearch(q: FindQuery): void; className?: string }) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const opts = useMemo(() => findOptions(products), [products]);
  const set = (patch: Partial<FindQuery>) => setDraft((d) => ({ ...d, ...patch }));
  const submit = (e?: FormEvent) => { e?.preventDefault(); onSearch(draft); };
  const field = 'h-auto border-0 bg-transparent p-0 text-[15px] shadow-none focus:ring-0 focus-visible:ring-0';
  const label = 'block text-[10.5px] font-semibold tracking-[0.12em] text-muted uppercase';
  const pick = (k: 'size' | 'standard' | 'material', list: string[], all: string) => (
    <Select aria-label={all} value={draft[k]} onChange={(e) => set({ [k]: e.target.value })} className={field}>
      <option value="">{all}</option>
      {list.map((v) => <option key={v}>{v}</option>)}
    </Select>
  );

  return (
    <form onSubmit={submit} className={cn('mb-4 overflow-hidden rounded-2xl border border-line bg-surface shadow-card', className)}>
      <div role="tablist" aria-label="Find by" className="flex border-b border-line">
        <span className="hidden items-center bg-navy px-4 text-[11px] font-semibold tracking-[0.14em] text-white uppercase sm:flex">Find by</span>
        {TABS.map((t) => (
          <button key={t.by} type="button" role="tab" aria-selected={draft.by === t.by} onClick={() => set({ by: t.by })}
            className={cn('relative min-w-0 flex-1 px-2 py-3 text-sm font-medium transition-colors',
              draft.by === t.by ? 'bg-surface text-ink after:absolute after:inset-x-0 after:bottom-0 after:h-[3px] after:bg-gold' : 'bg-surface-2/60 text-ink-2 hover:text-ink')}>
            {t.label}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)_auto] sm:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_auto]">
        <label className="col-span-2 border-b border-line px-4 py-2.5 sm:col-span-1 sm:border-e sm:border-b-0">
          <span className={label}>{TABS.find((t) => t.by === draft.by)?.label}</span>
          {draft.by === 'product' && <Input type="search" value={draft.text} onChange={(e) => set({ text: e.target.value })} placeholder="Name, code, brand…" className={field} />}
          {draft.by === 'size' && pick('size', opts.sizes, 'Choose…')}
          {draft.by === 'standard' && pick('standard', opts.standards, 'Choose…')}
          {draft.by === 'material' && pick('material', opts.materials, 'Choose…')}
        </label>
        <label className="px-4 py-2.5">
          <span className={label}>Category</span>
          <Select value={draft.category} onChange={(e) => set({ category: e.target.value })} className={field}>
            <option value="">All categories</option>
            {opts.categories.map((c) => <option key={c}>{c}</option>)}
          </Select>
        </label>
        <Button type="submit" variant="primary" className="h-full rounded-none px-6 text-[15px]"><Search />Search</Button>
      </div>
    </form>
  );
}
