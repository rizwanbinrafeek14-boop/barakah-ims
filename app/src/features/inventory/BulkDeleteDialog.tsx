import { useState } from 'react';
import { toast } from 'sonner';
import { ConfirmDialog } from '@/components/ui';
import { qk, useInvalidate } from '@/data/queries';
import { deleteBlocker, deleteProduct, setArchived } from '@/data/mutations';
import { errMsg } from '@/lib/utils';
import type { Product } from '@/domain/types';

/** Deletes the products; those with stock movements or quotations are archived instead, so past reports stay right. */
export function BulkDeleteDialog({ items, open, onOpenChange, onDone }: { items: Product[]; open: boolean; onOpenChange(o: boolean): void; onDone(): void }) {
  const invalidate = useInvalidate();
  const [deleting, setDeleting] = useState(false);
  const run = async () => {
    setDeleting(true);
    let del = 0, arch = 0;
    try {
      for (const p of items) {
        if (await deleteBlocker(p)) { if (!p.archived_at) { await setArchived(p, true); arch++; } } else { await deleteProduct(p); del++; }
      }
      toast.success([del && `Deleted ${del}`, arch && `archived ${arch} with history`].filter(Boolean).join(', ').replace(/^./, (c) => c.toUpperCase()) || 'Nothing to change');
    } catch (e) { toast.error(`Stopped after ${del + arch} products`, { description: errMsg(e) }); }
    await invalidate(qk.products, qk.movements, qk.documents, qk.quotations);
    setDeleting(false); onOpenChange(false); onDone();
  };
  return (
    <ConfirmDialog open={open} onOpenChange={onOpenChange} loading={deleting} onConfirm={run} title={`Delete ${items.length} product${items.length === 1 ? '' : 's'}?`}
      message="Products with stock movements or quotations are archived instead, so past reports stay right. The others are removed completely; that can't be undone." confirmLabel={`Delete ${items.length}`} />
  );
}
