import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useUI } from '@/lib/ui-store';
import { useProducts } from '@/data/queries';
import type { EditorState } from './ProductEditorPage';
import { ProductDetail } from './ProductDetail';
import { MovementDialog, StockUpdateDialog, TransferDialog } from './StockDialogs';
import { ScanDialog } from '@/features/scan/ScanDialog';

export function GlobalDialogs() {
  const { dialog, close } = useUI();
  const { data: products = [] } = useProducts({ withArchived: true });
  const find = (id?: string) => products.find((p) => p.id === id);
  const nav = useNavigate();
  // Add / Edit product is a full page now; the many "open product form" buttons land there.
  useEffect(() => {
    if (dialog.kind !== 'product-form') return;
    nav(dialog.id ? `/products/${dialog.id}/edit` : '/products/new', { state: { preset: dialog.preset } satisfies EditorState });
    close();
  }, [dialog, nav, close]);
  return (
    <>
      {dialog.kind === 'product-detail' && <ProductDetail open onClose={close} id={dialog.id} />}
      <StockUpdateDialog open={dialog.kind === 'stock-update'} onClose={close} product={dialog.kind === 'stock-update' ? find(dialog.id) : undefined} />
      <TransferDialog open={dialog.kind === 'transfer'} onClose={close} productId={dialog.kind === 'transfer' ? dialog.productId : undefined} />
      {dialog.kind === 'scan' && <ScanDialog open onClose={close} />}
      <MovementDialog open={dialog.kind === 'movement'} onClose={close} productId={dialog.kind === 'movement' ? dialog.productId : undefined} />
    </>
  );
}
