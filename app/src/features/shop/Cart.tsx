import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { FileText, ShoppingCart, Trash2 } from 'lucide-react';
import { Button, Card, ConfirmDialog, EmptyState, Input, PageHeader } from '@/components/ui';
import { ProductThumb } from '@/components/shared';
import { useProducts } from '@/data/queries';
import { formatNum, formatSAR } from '@/domain/money';
import { totalQty } from '@/domain/stock';
import { usePerms } from '@/lib/auth';
import { cart, useCart } from '@/lib/cart';
import { QuotationEditor } from '@/features/quotations/QuotationEditor';

export default function Cart() {
  const lines = useCart();
  const { data: products = [] } = useProducts();
  const perms = usePerms();
  const nav = useNavigate();
  const [quoting, setQuoting] = useState(false);
  const [clearing, setClearing] = useState(false);
  const pmap = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);

  const rows = lines.map((l) => ({ ...l, p: pmap.get(l.product_id) }));
  const priced = rows.filter((r) => r.p?.price);
  const subtotal = priced.reduce((a, r) => a + r.qty * Number(r.p!.price), 0);
  const unpriced = rows.length - priced.length;

  const prefill = {
    client_ref: '',
    lines: rows.filter((r) => r.p).map((r) => ({ product_id: r.p!.id, custom_desc: '', qty: String(r.qty), unit: r.p!.unit || 'PCS', unit_price: r.p!.price ? String(r.p!.price) : '' })),
  };

  return (
    <div>
      <PageHeader title="Quote cart" subtitle={lines.length ? `${lines.length} ${lines.length === 1 ? 'product' : 'products'} ready for a quotation` : undefined}
        actions={<Link to="/shop"><Button><ShoppingCart />Continue shopping</Button></Link>} />

      {!rows.length ? (
        <Card><EmptyState icon={ShoppingCart} title="The cart is empty" description="Add products from the shop, then create the quotation here." action={<Link to="/shop"><Button variant="primary">Open the shop</Button></Link>} /></Card>
      ) : (
        <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
          <Card className="divide-y divide-line">
            {rows.map(({ product_id, qty, p }) => (
              <div key={product_id} className="flex flex-wrap items-center gap-3 p-4 sm:flex-nowrap">
                <ProductThumb url={p?.photo_url} p={p} className="size-12" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm text-ink">{p?.name || 'Product no longer exists'}</p>
                  {p && <p className="truncate text-xs text-muted"><span className="font-mono">{p.code || '—'}</span>{[p.brand, p.material, p.size].filter(Boolean).map((x) => ` · ${x}`).join('')} · {formatNum(totalQty(p))} in stock</p>}
                </div>
                <div className="ms-auto flex items-center gap-3">
                  <Input type="number" min={1} inputMode="numeric" aria-label="Quantity" value={qty} disabled={!p}
                    onChange={(e) => cart.setQty(product_id, Math.max(1, Math.floor(Number(e.target.value)) || 1))} className="h-9 w-20 text-end tabular" />
                  <span className="w-28 text-end text-sm text-ink-2 tabular">{p?.price ? formatSAR(qty * Number(p.price)) : 'On request'}</span>
                  <Button variant="ghost" size="icon-sm" aria-label="Remove" onClick={() => cart.remove(product_id)}><Trash2 /></Button>
                </div>
              </div>
            ))}
          </Card>

          <Card className="grid gap-4 p-5 lg:sticky lg:top-20">
            <div className="flex items-baseline justify-between">
              <span className="text-sm text-muted">Subtotal before VAT</span>
              <span className="text-xl font-medium text-ink tabular">{formatSAR(subtotal)}</span>
            </div>
            {unpriced > 0 && <p className="text-xs text-muted">{unpriced} {unpriced === 1 ? 'product has' : 'products have'} no list price. Set {unpriced === 1 ? 'it' : 'them'} in the quotation.</p>}
            {perms.canEdit
              ? <Button variant="primary" className="w-full" disabled={!prefill.lines.length} onClick={() => setQuoting(true)}><FileText />Create quotation</Button>
              : <p className="text-xs text-muted">Your role can view the cart but not create quotations.</p>}
            <button onClick={() => setClearing(true)} className="justify-self-center text-sm text-muted hover:text-ink">Empty cart</button>
          </Card>
        </div>
      )}

      {quoting && <QuotationEditor open onClose={() => setQuoting(false)} prefill={prefill} onSaved={() => { cart.clear(); nav('/quotations'); }} />}
      <ConfirmDialog open={clearing} onOpenChange={setClearing} title="Empty the cart?" message="This removes every product from the quote cart." confirmLabel="Empty cart" onConfirm={() => { cart.clear(); setClearing(false); }} />
    </div>
  );
}
