import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { CheckCircle2 } from 'lucide-react';
import { Button, Dialog, EmptyState } from '@/components/ui';
import { useInvalidate, useProducts, qk } from '@/data/queries';
import { bulkUpdateProducts } from '@/data/mutations';
import { productIssues, type ProductFix } from '@/domain/importGuess';
import { logActivity } from '@/lib/auth';
import { useUI } from '@/lib/ui-store';
import { errMsg } from '@/lib/utils';

/** Lists products whose name says a different material, category or sub-type than the one saved, and fixes them. */
export function SubtypeCheckDialog({ open, onClose }: { open: boolean; onClose(): void }) {
  const { data: products = [] } = useProducts();
  const { open: openDialog } = useUI();
  const invalidate = useInvalidate();
  const [busy, setBusy] = useState<string | null>(null);
  const rows = useMemo(() => (open ? productIssues(products) : []), [products, open]);

  const fix = async (list: typeof rows, key: string) => {
    setBusy(key);
    try {
      // Same change for many products goes in one update; renames are one product at a time.
      const same = new Map<string, string[]>();
      for (const r of list) {
        if (r.fix.name) await bulkUpdateProducts([r.p.id], r.fix);
        else { const k = JSON.stringify(r.fix); same.set(k, [...(same.get(k) || []), r.p.id]); }
      }
      for (const [k, ids] of same) await bulkUpdateProducts(ids, JSON.parse(k) as ProductFix);
      logActivity('product_edit', `Checked products, fixed ${list.length}: ${list.slice(0, 20).map((r) => `${r.p.code || r.p.name} (${Object.entries(r.fix).map(([f, v]) => `${f} → ${v}`).join(', ')})`).join('; ')}`);
      await invalidate(qk.products);
      toast.success(`Fixed ${list.length} product${list.length === 1 ? '' : 's'}`);
    } catch (e) { toast.error('Could not fix products', { description: errMsg(e) }); } finally { setBusy(null); }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()} size="lg" title="Check products"
      description="Products whose name says a different material, category or sub-type than the one saved, and names that spell CON RED / ECC RED another way. Check each suggestion before fixing.">
      {rows.length === 0 ? <EmptyState icon={CheckCircle2} title="All products look right" description="Every product's material, category and sub-type match its name." /> : (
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
                  {r.fix.material && <Change label="Material" from={r.p.material} to={r.fix.material} />}
                  {r.fix.category && <Change label="Category" from={r.p.category} to={r.fix.category} />}
                  {r.fix.sub_type && <Change label="Sub-type" from={r.p.sub_type} to={r.fix.sub_type} />}
                  {r.fix.name && <span className="break-words">Rename: <span className="font-semibold text-ok">{r.fix.name}</span></span>}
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

const Change = ({ label, from, to }: { label: string; from: string | null; to: string }) => (
  <span>{label}: <span className="text-bad line-through">{from || 'None'}</span> → <span className="font-semibold text-ok">{to}</span></span>
);
