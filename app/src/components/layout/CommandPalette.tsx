import { useEffect, useMemo, useState } from 'react';
import * as D from '@radix-ui/react-dialog';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { CornerDownLeft, Package, Search } from 'lucide-react';
import { useUI } from '@/lib/ui-store';
import { NAV } from '@/lib/nav';
import { usePerms } from '@/lib/auth';
import { useProducts } from '@/data/queries';
import { totalQty } from '@/domain/stock';
import { cn } from '@/lib/utils';

export function CommandPalette() {
  const { paletteOpen, setPaletteOpen, open } = useUI();
  const { t } = useTranslation();
  const perms = usePerms();
  const nav = useNavigate();
  const { data: products = [] } = useProducts();
  const [q, setQ] = useState('');
  const [idx, setIdx] = useState(0);

  useEffect(() => { if (!paletteOpen) { setQ(''); setIdx(0); } }, [paletteOpen]);

  const results = useMemo(() => {
    const s = q.trim().toLowerCase();
    const pages = NAV.flatMap((g) => g.items).filter((i) => (!i.role || perms.at(i.role)) && (!s || t(`nav.${i.key}`).toLowerCase().includes(s)))
      .map((i) => ({ id: 'nav-' + i.key, label: t(`nav.${i.key}`), sub: 'Page', icon: i.icon, run: () => (i.action ? open({ kind: 'transfer' }) : nav(i.to!)) }));
    const prods = !s ? [] : products.filter((p) => p.name.toLowerCase().includes(s) || (p.code || '').toLowerCase().includes(s) || (p.size || '').toLowerCase().includes(s))
      .slice(0, 30).map((p) => ({ id: p.id, label: p.name, sub: `${p.code || 'No code'} · ${totalQty(p)} in stock`, icon: Package, run: () => open({ kind: 'product-detail', id: p.id }) }));
    return [...prods, ...pages.slice(0, s ? 6 : 12)];
  }, [q, products, perms, t, nav, open]);

  const choose = (i: number) => { const r = results[i]; if (!r) return; setPaletteOpen(false); r.run(); };

  return (
    <D.Root open={paletteOpen} onOpenChange={setPaletteOpen}>
      <D.Portal>
        <D.Overlay className="fixed inset-0 z-50 bg-navy/40 backdrop-blur-[2px]" />
        <D.Content className="fixed start-1/2 top-[10vh] z-50 w-[calc(100%-24px)] max-w-xl overflow-hidden rounded-2xl border border-line bg-surface shadow-pop outline-none ltr:-translate-x-1/2 rtl:translate-x-1/2 animate-fade-up">
          <D.Title className="sr-only">Search</D.Title>
          <D.Description className="sr-only">Search products and pages</D.Description>
          <div className="flex items-center gap-3 border-b border-line px-4">
            <Search className="size-5 text-muted" />
            <input autoFocus value={q} onChange={(e) => { setQ(e.target.value); setIdx(0); }}
              onKeyDown={(e) => {
                if (e.key === 'ArrowDown') { e.preventDefault(); setIdx((i) => Math.min(i + 1, results.length - 1)); }
                if (e.key === 'ArrowUp') { e.preventDefault(); setIdx((i) => Math.max(i - 1, 0)); }
                if (e.key === 'Enter') { e.preventDefault(); choose(idx); }
              }}
              placeholder="Search products by name, code or size — or jump to a page"
              className="h-14 flex-1 bg-transparent text-[15px] text-ink outline-none placeholder:text-muted" />
          </div>
          <div className="max-h-[60vh] overflow-y-auto p-2">
            {results.length === 0 && <p className="px-3 py-8 text-center text-sm text-muted">No matches for “{q}”.</p>}
            {results.map((r, i) => (
              <button key={r.id} onMouseEnter={() => setIdx(i)} onClick={() => choose(i)}
                className={cn('flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-start', i === idx && 'bg-surface-2')}>
                <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-gold-soft text-gold-ink"><r.icon className="size-4" /></span>
                <span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold text-ink">{r.label}</span><span className="block truncate text-xs text-muted">{r.sub}</span></span>
                {i === idx && <CornerDownLeft className="size-4 text-muted" />}
              </button>
            ))}
          </div>
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}
