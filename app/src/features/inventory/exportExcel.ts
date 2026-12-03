import type { Product } from '@/domain/types';
import { COMPANIES } from '@/domain/types';
import { COMPANY_NAMES } from '@/domain/companies';
import { isLowStock, qtyOf, stockValue, totalQty } from '@/domain/stock';

export async function exportProductsExcel(products: Product[], threshold: number) {
  const XLSX = await import('xlsx');
  const rows = products.map((p) => ({
    Code: p.code || '', Name: p.name, Material: p.material || '', Category: p.category || '', 'Sub-type': p.sub_type || '', Size: p.size || '', Brand: p.brand || '', Unit: p.unit || 'PCS',
    'Barakah Valves': qtyOf(p, 'bv'), 'Iron Spring': qtyOf(p, 'is'), 'Stable Way': qtyOf(p, 'sw'), 'Total Qty': totalQty(p),
    'Unit Price (SAR)': p.price ?? '', 'Stock Value (SAR)': stockValue(p), Status: isLowStock(p, threshold) ? 'LOW' : 'OK',
  }));
  const summary = [
    { Metric: 'Products', Value: products.length },
    ...COMPANIES.map((co) => ({ Metric: `Units · ${COMPANY_NAMES[co]}`, Value: products.reduce((a, p) => a + qtyOf(p, co), 0) })),
    { Metric: 'Total stock value (SAR)', Value: Math.round(products.reduce((a, p) => a + stockValue(p), 0) * 100) / 100 },
    { Metric: 'Low-stock products', Value: products.filter((p) => isLowStock(p, threshold)).length },
    { Metric: 'Exported', Value: new Date().toLocaleString('en-GB') },
  ];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(summary), 'Summary');
  const ws = XLSX.utils.json_to_sheet(rows);
  ws['!cols'] = [14, 42, 10, 18, 18, 14, 14, 8, 10, 10, 10, 10, 14, 16, 8].map((w) => ({ wch: w }));
  XLSX.utils.book_append_sheet(wb, ws, 'All Products');
  XLSX.writeFile(wb, `Barakah_Inventory_${new Date().toISOString().slice(0, 10)}.xlsx`);
}
