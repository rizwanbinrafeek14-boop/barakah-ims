import { useMemo } from 'react';
import { Badge, Button, Dialog, EmptyState } from '@/components/ui';
import { useProducts } from '@/data/queries';
import { totalQty } from '@/domain/stock';
import { useUI } from '@/lib/ui-store';
import type { Product } from '@/domain/types';
import { CheckCircle2 } from 'lucide-react';

function norm(s: string) { return s.toLowerCase().replace(/["'`]/g, '').replace(/\s+/g, ' ').trim(); }

/** Groups products sharing a code, or the same name + size. */
export function DuplicatesDialog({ open, onClose }: { open: boolean; onClose(): void }) {
  const { data: products = [] } = useProducts({ withArchived: true });
  const { open: openDialog } = useUI();
  const groups = useMemo(() => {
    if (!open) return [];
    const byKey = new Map<string, { reason: string; items: Product[] }>();
    for (const p of products) {
      const keys: [string, string][] = [];
      if (p.code?.trim()) keys.push(['code:' + norm(p.code), `Same code “${p.code}”`]);
      keys.push(['name:' + norm(p.name) + '|' + norm(p.size || ''), 'Same name and size']);
      for (const [k, reason] of keys) {
        const g = byKey.get(k) || { reason, items: [] };
        g.items.push(p); byKey.set(k, g);
      }
    }
    const seen = new Set<string>();
    return [...byKey.values()].filter((g) => g.items.length > 1).filter((g) => {
      const sig = g.items.map((p) => p.id).sort().join(',');
      if (seen.has(sig)) return false; seen.add(sig); return true;
    }).slice(0, 300);
  }, [products, open]);
  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()} size="lg" title="Possible duplicates" description="Open a product to edit, move its stock, or delete it.">
      {groups.length === 0 ? <EmptyState icon={CheckCircle2} title="No duplicates found" description="No two products share a code or the same name and size." /> : (
        <div className="grid gap-3">
          <p className="text-sm text-muted">{groups.length} groups found</p>
          {groups.map((g, i) => (
            <div key={i} className="rounded-xl border border-line">
              <p className="border-b border-line bg-surface-2/60 px-3 py-2 text-xs font-semibold text-ink-2">{g.reason}</p>
              {g.items.map((p) => (
                <div key={p.id} className="flex items-center gap-3 px-3 py-2 text-sm">
                  <span className="min-w-0 flex-1"><span className="block truncate font-semibold text-ink">{p.name}</span><span className="font-mono text-xs text-muted">{p.code || '—'} · {p.size || '—'}</span></span>
                  <Badge>{totalQty(p)} in stock</Badge>
                  <Button size="sm" variant="ghost" onClick={() => openDialog({ kind: 'product-detail', id: p.id })}>Open</Button>
                </div>
              ))}
            </div>
          ))}
        </div>
      )}
    </Dialog>
  );
}
