import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { CheckCircle2 } from 'lucide-react';
import { Button, Dialog, EmptyState } from '@/components/ui';
import { useInvalidate, useProducts, qk } from '@/data/queries';
import { bulkUpdateProducts } from '@/data/mutations';
import { subtypeMismatches } from '@/domain/importGuess';
import { logActivity } from '@/lib/auth';
import { useUI } from '@/lib/ui-store';
import { errMsg } from '@/lib/utils';

/** Lists products whose name says a different sub-type than the one saved, and fixes them. */
export function SubtypeCheckDialog({ open, onClose }: { open: boolean; onClose(): void }) {
  const { data: products = [] } = useProducts();
  const { open: openDialog } = useUI();
  const invalidate = useInvalidate();
  const [busy, setBusy] = useState<string | null>(null);
  const rows = useMemo(() => (open ? subtypeMismatches(products) : []), [products, open]);

  const fix = async (list: typeof rows, key: string) => {
    setBusy(key);
    try {
      // Sub-type-only fixes go in one update per sub-type; renames are one product at a time.
      const bySub = new Map<string, string[]>();
      for (const r of list) {
        if (r.rename) await bulkUpdateProducts([r.p.id], { name: r.rename, ...(r.wrongSub && { sub_type: r.suggested }) });
        else bySub.set(r.suggested, [...(bySub.get(r.suggested) || []), r.p.id]);
      }
      for (const [sub, ids] of bySub) await bulkUpdateProducts(ids, { sub_type: sub });
      logActivity('product_edit', `Tidied ${list.length} product(s): ${list.slice(0, 20).map((r) => `${r.p.code || r.p.name}${r.wrongSub ? ` sub-type → ${r.suggested}` : ''}${r.rename ? ` name → ${r.rename}` : ''}`).join(', ')}`);
      await invalidate(qk.products);
      toast.success(`Fixed ${list.length} product${list.length === 1 ? '' : 's'}`);
    } catch (e) { toast.error('Could not fix sub-types', { description: errMsg(e) }); } finally { setBusy(null); }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()} size="lg" title="Check sub-types"
      description="Products filed under the wrong sub-type, or whose name spells the sub-type another way (e.g. CONCENTRIC REDUCER → CON RED). Check each suggestion before fixing.">
      {rows.length === 0 ? <EmptyState icon={CheckCircle2} title="All sub-types look right" description="Every product is filed under the sub-type its name says, using the standard words." /> : (
        <div className="grid grid-cols-1 gap-3">
          <div className="flex items-center gap-2">
            <p className="flex-1 text-sm text-muted">{rows.length} product{rows.length === 1 ? '' : 's'} to check</p>
            <Button size="sm" variant="primary" loading={busy === 'all'} disabled={!!busy} onClick={() => void fix(rows, 'all')}>Fix all</Button>
          </div>
          <div className="divide-y divide-line rounded-xl border border-line">
            {rows.map((r) => (
              <div key={r.p.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-sm">
                <span className="min-w-0 flex-1 basis-56">
                  <span className="block truncate font-semibold text-ink">{r.p.name}</span>
                  <span className="font-mono text-xs text-muted">{r.p.code || '—'}</span>
                </span>
                <span className="grid gap-0.5 text-xs">
                  {r.wrongSub && <span>Sub-type: <span className="text-bad line-through">{r.p.sub_type || 'None'}</span> → <span className="font-semibold text-ok">{r.suggested}</span></span>}
                  {r.rename && <span className="break-words">Rename: <span className="font-semibold text-ok">{r.rename}</span></span>}
                </span>
                <Button size="sm" variant="ghost" onClick={() => openDialog({ kind: 'product-detail', id: r.p.id })}>Open</Button>
                <Button size="sm" loading={busy === r.p.id} disabled={!!busy} onClick={() => void fix([r], r.p.id)}>Fix</Button>
              </div>
            ))}
          </div>
        </div>
      )}
    </Dialog>
  );
}
