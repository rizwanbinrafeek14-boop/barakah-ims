import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { X } from 'lucide-react';
import { Button, Dialog, Field, Input } from '@/components/ui';
import { ProductThumb } from '@/components/shared';
import { qk, useInvalidate, useProducts } from '@/data/queries';
import { makeCard } from '@/data/mutations';
import { groupKey } from '@/domain/shop';
import type { CompanyCode, Product } from '@/domain/types';
import { ProductSearchList } from '@/features/products/SimilarProducts';
import { errMsg } from '@/lib/utils';

/** Name a product card (a sub-category, e.g. "45° Elbow BMI & GMI") and pick the products on it. */
export function MakeCardDialog({ onClose, onMade }: { onClose(): void; onMade(key: string): void }) {
  const { data: products = [] } = useProducts();
  const invalidate = useInvalidate();
  const [name, setName] = useState('');
  const [picks, setPicks] = useState<Product[]>([]);
  const [co, setCo] = useState<'' | CompanyCode>('');
  const [saving, setSaving] = useState(false);
  const linked = products.length === 0 || products.some((p) => 'card_id' in p); // database update 017
  const families = useMemo(() => [...new Set(products.map((p) => p.sub_type?.trim()).filter(Boolean))].sort() as string[], [products]);

  const create = async () => {
    const title = name.trim();
    if (!title || !picks.length) return;
    setSaving(true);
    try {
      const ids = picks.map((p) => p.id);
      await makeCard(title, ids, linked);
      await invalidate(qk.products);
      toast.success(`Card “${title}” made`, { description: `${ids.length} product${ids.length === 1 ? '' : 's'}` });
      onMade(groupKey({ ...picks[0], sub_type: title, card_id: linked ? ids[0] : null }).key);
    } catch (e) { toast.error('Could not make the card', { description: errMsg(e) }); } finally { setSaving(false); }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} size="lg" title="Make product card" description="A card is a sub-category: the products on it are shown together, with a picture of each in its slider."
      footer={<>
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="primary" loading={saving} disabled={!name.trim() || !picks.length} onClick={() => void create()}>Make card{picks.length > 0 && ` · ${picks.length}`}</Button>
      </>}>
      <div className="grid gap-4">
        <Field label="Card name (sub-category)" required hint="Becomes the product family (sub-type) of every product on the card">
          <Input value={name} onChange={(e) => setName(e.target.value)} list="card-families" placeholder="e.g. 45° Elbow BMI & GMI" autoFocus />
        </Field>
        <datalist id="card-families">{families.map((f) => <option key={f} value={f} />)}</datalist>
        {picks.length > 0 && (
          <ul className="divide-y divide-line rounded-xl border border-line" aria-label="Products on the new card">
            {picks.map((p) => (
              <li key={p.id} className="flex items-center gap-3 px-3 py-2">
                <ProductThumb url={p.photo_url} p={p} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm text-ink">{p.name}</span>
                  <span className="block truncate text-xs text-muted"><span className="font-mono">{p.code || '—'}</span>{p.sub_type && <> · was {p.sub_type}</>}</span>
                </span>
                <Button size="icon-sm" variant="ghost" aria-label={`Remove ${p.name}`} onClick={() => setPicks(picks.filter((x) => x.id !== p.id))}><X /></Button>
              </li>
            ))}
          </ul>
        )}
        <div>
          <p className="mb-2 text-sm font-semibold text-ink">Add products</p>
          <ProductSearchList products={products} exclude={picks.map((p) => p.id)} onPick={(p) => setPicks([...picks, p])} family={picks[0]} co={co} onCo={setCo} />
        </div>
        {!linked && <p className="text-xs text-muted">Only products in the same category group together until <b>database update 017</b> is run (Settings → Database setup).</p>}
      </div>
    </Dialog>
  );
}
