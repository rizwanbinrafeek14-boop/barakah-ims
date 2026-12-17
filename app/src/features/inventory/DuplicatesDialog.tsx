import { useMemo, useState } from 'react';
import { Badge, Button, Checkbox, Dialog, EmptyState } from '@/components/ui';
import { useProducts } from '@/data/queries';
import { totalQty } from '@/domain/stock';
import { useUI } from '@/lib/ui-store';
import { usePerms } from '@/lib/auth';
import { duplicateGroups } from '@/domain/duplicates';
import { BulkDeleteDialog } from './BulkDeleteDialog';
import type { Product } from '@/domain/types';
import { CheckCircle2 } from 'lucide-react';

/** Products sharing a code, or the same item under different codes. Admins delete the extra copies here. */
export function DuplicatesDialog({ open, onClose }: { open: boolean; onClose(): void }) {
  const { data: products = [] } = useProducts({ withArchived: true });
  const { open: openDialog } = useUI();
  const { isAdmin } = usePerms();
  const [del, setDel] = useState<Product[]>([]);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  // archived copies are already out of the way
  const groups = useMemo(() => (open ? duplicateGroups(products.filter((p) => !p.archived_at)).slice(0, 300) : []), [products, open]);
  // keep the first of each group, tick the rest; a product kept in one group is never ticked from another
  const selectExtras = () => {
    const keep = new Set(groups.map((g) => g.items[0].id));
    setPicked(new Set(groups.flatMap((g) => g.items.slice(1).map((p) => p.id)).filter((id) => !keep.has(id))));
  };
  const toggle = (id: string, v: boolean) => setPicked((s) => { const n = new Set(s); if (v) n.add(id); else n.delete(id); return n; });
  return (
    <>
    <Dialog open={open} onOpenChange={(v) => !v && onClose()} size="lg" title="Possible duplicates" description="Keep one of each and delete the extra copies. A copy with sales or movements is archived instead.">
      {groups.length === 0 ? <EmptyState icon={CheckCircle2} title="No duplicates found" description="No two products share a code or the same name and size." /> : (
        <div className="grid gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <p className="mr-auto text-sm text-muted">{groups.length} groups found</p>
            {isAdmin && <>
              <Button size="sm" variant="secondary" onClick={selectExtras}>Select extra copies</Button>
              {picked.size > 0 && <Button size="sm" variant="ghost" onClick={() => setPicked(new Set())}>Clear</Button>}
              <Button size="sm" variant="danger" disabled={!picked.size} onClick={() => setDel(products.filter((p) => picked.has(p.id)))}>Delete selected ({picked.size})</Button>
            </>}
          </div>
          {groups.map((g, i) => (
            <div key={i} className="rounded-xl border border-line">
              <p className="border-b border-line bg-surface-2/60 px-3 py-2 text-xs font-semibold text-ink-2">{g.reason}</p>
              {g.items.map((p) => (
                <div key={p.id} className="flex items-center gap-3 px-3 py-2 text-sm">
                  {isAdmin && <Checkbox checked={picked.has(p.id)} onChange={(v) => toggle(p.id, v)} label={<span className="sr-only">Select {p.code || p.name}</span>} />}
                  <span className="min-w-0 flex-1"><span className="block truncate font-semibold text-ink">{p.name}</span><span className="font-mono text-xs text-muted">{p.code || '—'} · {p.size || '—'}</span></span>
                  <Badge>{totalQty(p)} in stock</Badge>
                  <Button size="sm" variant="ghost" onClick={() => openDialog({ kind: 'product-detail', id: p.id })}>Open</Button>
                  {isAdmin && <Button size="sm" variant="ghost" className="text-bad" aria-label={`Delete ${p.code || p.name}`} onClick={() => setDel([p])}>Delete</Button>}
                </div>
              ))}
            </div>
          ))}
        </div>
      )}
    </Dialog>
    <BulkDeleteDialog items={del} open={del.length > 0} onOpenChange={(o) => !o && setDel([])} onDone={() => { setDel([]); setPicked(new Set()); }} />
    </>
  );
}
