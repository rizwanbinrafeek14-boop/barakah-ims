import { useEffect, useMemo, useState, type ReactNode } from 'react';
import * as D from '@radix-ui/react-dialog';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ChevronDown, ClipboardList, ClipboardPlus, CornerDownLeft, Search } from 'lucide-react';
import { Button } from '@/components/ui';
import { useUI } from '@/lib/ui-store';
import { NAV } from '@/lib/nav';
import { useCanSee } from '@/lib/access';
import { useProducts } from '@/data/queries';
import { cart, useCart } from '@/lib/cart';
import { COMPANY_COLORS, COMPANY_NAMES } from '@/domain/companies';
import { EMPTY_FIND, matchesFind } from '@/domain/find';
import { formatNum } from '@/domain/money';
import { similarProducts } from '@/domain/shop';
import { qtyOf } from '@/domain/stock';
import { COMPANIES, type Product } from '@/domain/types';
import { cn } from '@/lib/utils';

/** Code, size, material and brand, then the stock at each company's store (red when it has none). */
function Details({ p }: { p: Product }) {
  return (
    <>
      <span className="block truncate text-xs text-muted">{[p.code || 'No code', p.size, p.material, p.brand].filter(Boolean).join(' · ')}</span>
      <span className="mt-0.5 flex flex-wrap gap-x-3 text-xs tabular">
        {COMPANIES.map((co) => (
          <span key={co} title={COMPANY_NAMES[co]} className="inline-flex items-center gap-1 text-ink-2">
            <span className="size-1.5 rounded-full" style={{ background: COMPANY_COLORS[co] }} />{COMPANY_NAMES[co].split(' ')[0]}
            <b className={cn('font-semibold', qtyOf(p, co) > 0 ? 'text-ink' : 'text-bad')}>{formatNum(qtyOf(p, co))}</b>
          </span>
        ))}
      </span>
    </>
  );
}

const FEW = 5;
function SimilarGroup({ title, items, onOpen, quote }: { title: string; items: Product[]; onOpen(p: Product): void; quote(p: Product): ReactNode }) {
  const [all, setAll] = useState(false);
  if (!items.length) return null;
  return (
    <section aria-label={title}>
      <h3 className="px-3 pt-3 pb-1 text-xs font-semibold text-muted">{title}</h3>
      {(all ? items : items.slice(0, FEW)).map((p) => (
        <div key={p.id} className="flex items-center gap-2 px-3 py-1.5">
          <button onClick={() => onOpen(p)} className="min-w-0 flex-1 text-start"><span className="block text-sm font-medium text-ink hover:underline">{p.name}</span><Details p={p} /></button>
          {quote(p)}
        </div>
      ))}
      {!all && items.length > FEW && <button onClick={() => setAll(true)} className="px-3 py-1.5 text-xs font-semibold text-gold-ink hover:underline">Show all {items.length}</button>}
    </section>
  );
}

function Similar({ p, products, ...rest }: { p: Product; products: Product[]; onOpen(p: Product): void; quote(p: Product): ReactNode }) {
  const { sameSize, otherSizes } = useMemo(() => similarProducts(p, products), [p, products]);
  return (
    <div className="mx-2 mb-2 rounded-xl border border-line pb-2">
      <SimilarGroup title="Similar in the same size" items={sameSize} {...rest} />
      <SimilarGroup title="Other sizes" items={otherSizes} {...rest} />
      {!sameSize.length && !otherSizes.length && <p className="px-3 pt-3 text-xs text-muted">No similar products</p>}
      <Button variant="ghost" size="sm" className="mx-1 mt-1" onClick={() => rest.onOpen(p)}>Open full details</Button>
    </div>
  );
}

export function CommandPalette() {
  const { paletteOpen, setPaletteOpen, open } = useUI();
  const { t } = useTranslation();
  const canSee = useCanSee();
  const nav = useNavigate();
  const { data: products = [] } = useProducts();
  const [q, setQ] = useState('');
  const [idx, setIdx] = useState(0);
  const [chosen, setChosen] = useState<string | null>(null);
  const lines = useCart();

  useEffect(() => { if (!paletteOpen) { setQ(''); setIdx(0); setChosen(null); } }, [paletteOpen]);

  const results = useMemo(() => {
    const s = q.trim().toLowerCase();
    const pages = NAV.flatMap((g) => g.items).filter((i) => canSee(i) && (!s || t(`nav.${i.key}`).toLowerCase().includes(s)))
      .map((i) => ({ id: 'nav-' + i.key, label: t(`nav.${i.key}`), sub: 'Page', icon: i.icon, run: () => (i.action ? open({ kind: 'transfer' }) : nav(i.to!)) }));
    const prods = !s ? [] : products.filter((p) => matchesFind(p, { ...EMPTY_FIND, text: s })).slice(0, 30);
    return [...prods.map((product) => ({ id: product.id, product })), ...pages.slice(0, s ? 6 : 12)];
  }, [q, products, canSee, t, nav, open]);

  const go = (run: () => void) => { setPaletteOpen(false); run(); };
  const choose = (i: number) => {
    const r = results[i]; if (!r) return;
    if ('product' in r) setChosen((c) => (c === r.id ? null : r.id)); else go(r.run);
  };
  const showProduct = (p: Product) => go(() => open({ kind: 'product-detail', id: p.id }));
  const canQuote = canSee({ key: 'cart' });
  const quote = (p: Product) => {
    if (!canQuote) return null;
    const n = lines.find((l) => l.product_id === p.id)?.qty;
    return (
      <Button variant="secondary" size="sm" className="shrink-0" aria-label={`Add ${p.name} to quote`} onClick={() => cart.add(p.id)}>
        <ClipboardPlus />{n ? `Added · ${n}` : <span>Add<span className="max-sm:hidden"> to quote</span></span>}
      </Button>
    );
  };

  return (
    <D.Root open={paletteOpen} onOpenChange={setPaletteOpen}>
      <D.Portal>
        <D.Overlay className="fixed inset-0 z-50 bg-navy/40 backdrop-blur-[2px]" />
        <D.Content className="fixed start-1/2 top-[10vh] z-50 w-[calc(100%-24px)] max-w-xl overflow-hidden rounded-2xl border border-line bg-surface shadow-pop outline-none ltr:-translate-x-1/2 rtl:translate-x-1/2 animate-fade-up">
          <D.Title className="sr-only">Search</D.Title>
          <D.Description className="sr-only">Search products and pages</D.Description>
          <div className="flex items-center gap-3 border-b border-line px-4">
            <Search className="size-5 text-muted" />
            <input autoFocus value={q} onChange={(e) => { setQ(e.target.value); setIdx(0); setChosen(null); }}
              onKeyDown={(e) => {
                if (e.key === 'ArrowDown') { e.preventDefault(); setIdx((i) => Math.min(i + 1, results.length - 1)); }
                if (e.key === 'ArrowUp') { e.preventDefault(); setIdx((i) => Math.max(i - 1, 0)); }
                if (e.key === 'Enter') { e.preventDefault(); const r = results[idx]; if (r && 'product' in r && chosen === r.id) showProduct(r.product); else choose(idx); } // Enter again opens the full details
              }}
              placeholder="Search products by name, code or size — or jump to a page"
              className="h-14 flex-1 bg-transparent text-[15px] text-ink outline-none placeholder:text-muted" />
          </div>
          <div className="max-h-[60vh] overflow-y-auto p-2">
            {results.length === 0 && <p className="px-3 py-8 text-center text-sm text-muted">No matches for “{q}”.</p>}
            {results.map((r, i) => ('product' in r ? (
              <div key={r.id}>
                <div onMouseEnter={() => setIdx(i)} className={cn('flex items-center gap-2 rounded-xl px-3 py-2.5', i === idx && 'bg-surface-2')}>
                  <button onClick={() => { setIdx(i); choose(i); }} aria-expanded={chosen === r.id} className="flex min-w-0 flex-1 items-center gap-2 text-start">
                    <span className="min-w-0 flex-1"><span className="block text-sm font-semibold text-ink">{r.product.name}</span><Details p={r.product} /></span>
                    <ChevronDown className={cn('size-4 shrink-0 text-muted transition-transform', chosen === r.id && 'rotate-180')} />
                  </button>
                  {quote(r.product)}
                </div>
                {chosen === r.id && <Similar p={r.product} products={products} onOpen={showProduct} quote={quote} />}
              </div>
            ) : (
              <button key={r.id} onMouseEnter={() => setIdx(i)} onClick={() => choose(i)}
                className={cn('flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-start', i === idx && 'bg-surface-2')}>
                <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-gold-soft text-gold-ink"><r.icon className="size-4" /></span>
                <span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold text-ink">{r.label}</span><span className="block truncate text-xs text-muted">{r.sub}</span></span>
                {i === idx && <CornerDownLeft className="size-4 text-muted" />}
              </button>
            )))}
          </div>
          {canQuote && lines.length > 0 && (
            <div className="border-t border-line p-2">
              <Button variant="primary" className="w-full" onClick={() => go(() => nav('/cart'))}><ClipboardList />Go to quote cart · {lines.length}</Button>
            </div>
          )}
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}
