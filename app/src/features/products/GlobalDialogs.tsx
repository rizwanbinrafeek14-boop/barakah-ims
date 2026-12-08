import { useUI } from '@/lib/ui-store';
import { useProducts } from '@/data/queries';
import { ProductForm } from './ProductForm';
import { ProductDetail } from './ProductDetail';
import { MovementDialog, StockUpdateDialog, TransferDialog } from './StockDialogs';
import { ScanDialog } from '@/features/scan/ScanDialog';

export function GlobalDialogs() {
  const { dialog, close } = useUI();
  const { data: products = [] } = useProducts();
  const find = (id?: string) => products.find((p) => p.id === id);
  return (
    <>
      <ProductForm open={dialog.kind === 'product-form'} onClose={close} product={dialog.kind === 'product-form' ? find(dialog.id) : undefined} preset={dialog.kind === 'product-form' ? dialog.preset : undefined} />
      {dialog.kind === 'product-detail' && <ProductDetail open onClose={close} id={dialog.id} />}
      <StockUpdateDialog open={dialog.kind === 'stock-update'} onClose={close} product={dialog.kind === 'stock-update' ? find(dialog.id) : undefined} />
      <TransferDialog open={dialog.kind === 'transfer'} onClose={close} productId={dialog.kind === 'transfer' ? dialog.productId : undefined} />
      {dialog.kind === 'scan' && <ScanDialog open onClose={close} />}
      <MovementDialog open={dialog.kind === 'movement'} onClose={close} productId={dialog.kind === 'movement' ? dialog.productId : undefined} />
    </>
  );
}
