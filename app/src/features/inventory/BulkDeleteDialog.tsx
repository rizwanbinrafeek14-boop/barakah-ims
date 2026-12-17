import { useState } from 'react';
import { toast } from 'sonner';
import { ConfirmDialog } from '@/components/ui';
import { qk, useInvalidate } from '@/data/queries';
import { deleteOrArchive } from '@/data/mutations';
import { errMsg } from '@/lib/utils';
import type { Product } from '@/domain/types';

/** Deletes the products; those with stock movements or quotations are archived instead, so past reports stay right. */
export function BulkDeleteDialog({ items, open, onOpenChange, onDone }: { items: Product[]; open: boolean; onOpenChange(o: boolean): void; onDone(): void }) {
  const invalidate = useInvalidate();
  const [deleting, setDeleting] = useState(false);
  const run = async () => {
    setDeleting(true);
    try {
      const { deleted: del, archived: arch } = await deleteOrArchive(items);
      toast.success([del && `Deleted ${del}`, arch && `archived ${arch} with history`].filter(Boolean).join(', ').replace(/^./, (c) => c.toUpperCase()) || 'Nothing to change');
    } catch (e) { toast.error('Could not delete everything', { description: errMsg(e) }); }
    await invalidate(qk.products, qk.movements, qk.documents, qk.quotations);
    setDeleting(false); onOpenChange(false); onDone();
  };
  return (
    <ConfirmDialog open={open} onOpenChange={onOpenChange} loading={deleting} onConfirm={run} title={`Delete ${items.length} product${items.length === 1 ? '' : 's'}?`}
      message="Products with stock movements or quotations are archived instead, so past reports stay right. The others are removed completely; that can't be undone." confirmLabel={`Delete ${items.length}`} />
  );
}
