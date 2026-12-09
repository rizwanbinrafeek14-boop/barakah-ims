import { useMemo, useState } from 'react';
import { Boxes, Check, Plus, Search, X } from 'lucide-react';
import { Button, Card, CardHeader, Input, Select } from '@/components/ui';
import { ProductThumb } from '@/components/shared';
import { COMPANY_NAMES } from '@/domain/companies';
import { groupKey } from '@/domain/shop';
import { qtyOf } from '@/domain/stock';
import { COMPANIES, type CompanyCode, type Product } from '@/domain/types';
import { formatNum } from '@/domain/money';
import { useUI } from '@/lib/ui-store';

/** Stock at each store in one line; a store with none is red. */
function Stores({ p }: { p: Product }) {
  return (
    <span className="flex gap-2 font-mono text-[11px] tabular">
      {COMPANIES.map((co) => <span key={co} title={`${COMPANY_NAMES[co]}: ${qtyOf(p, co)}`} className={qtyOf(p, co) ? 'text-ink-2' : 'text-bad'}>{co.toUpperCase()} {formatNum(qtyOf(p, co))}</span>)}
    </span>
  );
}

/**
 * Search products by name, SKU, brand or size (phone or computer) and pick one. With a company chosen, only products
 * in stock there are listed, so staff see which store has an item. With nothing typed, `family` products are suggested.
 */
export function ProductSearchList({ products, exclude, onPick, family, cardOf, co, onCo, disabled }: {
  products: Product[]; exclude: string[]; onPick(p: Product): void; family?: Product; cardOf?: string | null;
  co: '' | CompanyCode; onCo(co: '' | CompanyCode): void; disabled?: boolean;
}) {
  const [q, setQ] = useState('');
  const results = useMemo(() => {
    const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const key = family && groupKey({ ...family, card_id: null }).key;
    const pool = products.filter((p) => !p.archived_at && !exclude.includes(p.id) && (!co || qtyOf(p, co) > 0));
    const hits = words.length
      ? pool.filter((p) => { const t = `${p.name} ${p.code || ''} ${p.brand || ''} ${p.size || ''} ${p.material || ''}`.toLowerCase(); return words.every((w) => t.includes(w)); })
      : co ? pool : key ? pool.filter((p) => groupKey({ ...p, card_id: null }).key === key) : [];
    return hits.slice(0, 20);
  }, [q, co, products, exclude, family]);

  return (
    <div className="grid gap-3">
      <div className="flex flex-col gap-2 sm:flex-row">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
          <Input type="search" aria-label="Search similar products" value={q} onChange={(e) => setQ(e.target.value)} disabled={disabled} placeholder="Search name, SKU, brand or size" className="ps-9" />
        </div>
        <Select aria-label="Company" value={co} onChange={(e) => onCo(e.target.value as '' | CompanyCode)} disabled={disabled} className="sm:w-52">
          <option value="">All companies</option>{COMPANIES.map((c) => <option key={c} value={c}>In stock · {COMPANY_NAMES[c]}</option>)}
        </Select>
      </div>
      {!disabled && (
        <div>
          <p className="mb-1.5 text-xs text-muted">{q.trim() ? `${results.length === 20 ? 'First 20' : results.length} matches` : co ? `In stock at ${COMPANY_NAMES[co]}` : family ? 'Suggested: the same product family' : ''}</p>
          {results.length === 0 ? <p className="rounded-xl border border-dashed border-line-strong px-3 py-4 text-center text-xs text-muted">{q.trim() || co ? 'No product matches' : 'Type to search all products'}</p> : (
            <ul className="divide-y divide-line rounded-xl border border-line">
              {results.map((p) => (
                <li key={p.id}>
                  <button type="button" onClick={() => onPick(p)} className="flex w-full items-center gap-3 px-3 py-2 text-start hover:bg-surface-2">
                    <ProductThumb url={p.photo_url} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm text-ink">{p.name}</span>
                      <span className="block truncate text-xs text-muted"><span className="font-mono">{p.code || '—'}</span>{[p.brand, p.size].filter(Boolean).map((x) => ` · ${x}`).join('')}{!!p.card_id && p.card_id !== cardOf && <span className="text-warn"> · on another card</span>}</span>
                      <Stores p={p} />
                    </span>
                    <span className="grid size-8 shrink-0 place-items-center rounded-lg border border-line text-ink-2" aria-hidden><Plus className="size-4" /></span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

/** The product editor's list of products shown on the same card as this one; saved with the product. */
export function SimilarProducts({ self, draft, products, picks, onChange, co, onCo, ready }: {
  self?: Product; draft: Product; products: Product[]; picks: string[]; onChange(ids: string[]): void;
  co: '' | CompanyCode; onCo(co: '' | CompanyCode): void; ready: boolean;
}) {
  const { open } = useUI();
  const byId = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const picked = picks.map((id) => byId.get(id)).filter((p): p is Product => !!p);

  return (
    <Card id="similar-products">
      <CardHeader title="Similar products on this card" subtitle="Shown together as one card, with a picture of each variant in its slider" />
      <div className="grid gap-3 p-5">
        {!ready && <p role="status" className="rounded-xl border border-warn/30 bg-warn-soft px-3 py-2 text-sm text-ink-2">Putting products on one card needs <b>database update 017</b> (Settings → Database setup).</p>}
        {picked.length > 0 && (
          <ul className="divide-y divide-line rounded-xl border border-line" aria-label="Products on this card">
            {picked.map((p) => (
              <li key={p.id} className="flex items-center gap-3 px-3 py-2">
                <ProductThumb url={p.photo_url} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium text-ink">{p.name}</span>
                  <span className="block truncate text-xs text-muted"><span className="font-mono">{p.code || '—'}</span>{[p.brand, p.size].filter(Boolean).map((x) => ` · ${x}`).join('')}</span>
                  <Stores p={p} />
                </span>
                <Button size="icon-sm" variant="ghost" title="Update stock" aria-label={`Update stock of ${p.name}`} onClick={() => open({ kind: 'stock-update', id: p.id })}><Boxes /></Button>
                <Button size="icon-sm" variant="ghost" title="Take off this card" aria-label={`Remove ${p.name}`} onClick={() => onChange(picks.filter((x) => x !== p.id))}><X /></Button>
              </li>
            ))}
          </ul>
        )}
        <ProductSearchList products={products} exclude={self ? [self.id, ...picks] : picks} onPick={(p) => onChange([...picks, p.id])} family={draft}
          cardOf={self?.card_id || self?.id} co={co} onCo={onCo} disabled={!ready} />
        {picked.length > 0 && <p className="flex items-center gap-1.5 text-xs text-muted"><Check className="size-3.5 text-ok" />{picked.length + 1} products on this card. Saved with the product.</p>}
      </div>
    </Card>
  );
}
