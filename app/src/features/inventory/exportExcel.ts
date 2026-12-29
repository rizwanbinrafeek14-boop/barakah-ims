import type { Product } from '@/domain/types';
import { COMPANIES } from '@/domain/types';
import { COMPANY_NAMES } from '@/domain/companies';
import { CATALOGUE_MATERIALS, MATERIALS } from '@/domain/catalogue';
import { materialOf, sizeRankOf } from '@/domain/shop';
import { isLowStock, qtyOf, stockValue, totalQty } from '@/domain/stock';
import { todayISO } from '@/lib/utils';

export interface ExportGroup { material: string; label: string; color: string; subs: { name: string; items: Product[] }[] }

/** Products by material (built-in order first, then A–Z), then sub-category (A–Z, "General" last), then size. */
export function exportGroups(products: Product[]): ExportGroup[] {
  const mats = new Map<string, Map<string, { name: string; items: Product[] }>>();
  for (const p of products) {
    const raw = materialOf(p);
    const mat = MATERIALS.find((m) => m.toLowerCase() === raw.toLowerCase()) || raw.toUpperCase() || 'No material';
    const sub = p.sub_type?.trim() || 'General';
    const subs = mats.get(mat) ?? mats.set(mat, new Map()).get(mat)!;
    const g = subs.get(sub.toLowerCase()) ?? subs.set(sub.toLowerCase(), { name: sub, items: [] }).get(sub.toLowerCase())!;
    g.items.push(p);
  }
  const rank = (m: string) => (MATERIALS.includes(m) ? MATERIALS.indexOf(m) : m === 'No material' ? 999 : 500);
  return [...mats].sort(([a], [b]) => rank(a) - rank(b) || a.localeCompare(b)).map(([material, subs]) => ({
    material,
    label: CATALOGUE_MATERIALS[material]?.label && CATALOGUE_MATERIALS[material].label !== material ? `${material} — ${CATALOGUE_MATERIALS[material].label}` : material,
    color: CATALOGUE_MATERIALS[material]?.color || '#475569',
    subs: [...subs.values()]
      .sort((a, b) => Number(a.name === 'General') - Number(b.name === 'General') || a.name.localeCompare(b.name, undefined, { numeric: true }))
      .map((s) => ({ ...s, items: s.items.sort((a, b) => sizeRankOf(a) - sizeRankOf(b) || a.name.localeCompare(b.name, undefined, { numeric: true })) })),
  }));
}

const argb = (hex: string) => 'FF' + hex.replace('#', '').toUpperCase();
const NAVY = '#0F1E3D', GOLD = '#F59E0B', LINE = '#D9DEE7';

/**
 * Styled workbook: Summary, "By material" (a coloured banner per material, a band per sub-category, subtotals)
 * and "All Products" (one plain row per product, the sheet Import reads back).
 */
export async function exportProductsExcel(products: Product[], threshold: number) {
  const { default: ExcelJS } = await import('exceljs');
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Barakah IMS';
  const groups = exportGroups(products);
  const date = new Date().toLocaleString('en-GB');
  const sum = (ps: Product[], f: (p: Product) => number) => ps.reduce((a, p) => a + f(p), 0);
  const border = { style: 'thin' as const, color: { argb: argb(LINE) } };
  const box = { top: border, left: border, bottom: border, right: border };
  const fill = (hex: string) => ({ type: 'pattern' as const, pattern: 'solid' as const, fgColor: { argb: argb(hex) } });

  const sm = wb.addWorksheet('Summary', { properties: { tabColor: { argb: argb(GOLD) } }, pageSetup: { fitToPage: true, fitToWidth: 1, fitToHeight: 0, paperSize: 9 } }); // filled in below; first tab

  // ── By material ─────────────────────────────────────────────
  const cols = [
    { header: 'Code', key: 'code', width: 16 }, { header: 'Product', key: 'name', width: 46 }, { header: 'Category', key: 'category', width: 18 },
    { header: 'Size', key: 'size', width: 14 }, { header: 'Brand', key: 'brand', width: 14 }, { header: 'Unit', key: 'unit', width: 8 },
    { header: 'BV', key: 'bv', width: 9 }, { header: 'IS', key: 'is', width: 9 }, { header: 'SW', key: 'sw', width: 9 }, { header: 'Total', key: 'total', width: 10 },
    { header: 'Price (SAR)', key: 'price', width: 13 }, { header: 'Value (SAR)', key: 'value', width: 15 }, { header: 'Status', key: 'status', width: 10 },
  ];
  const last = cols.length;
  const ws = wb.addWorksheet('By material', { views: [{ state: 'frozen', ySplit: 4 }], pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, paperSize: 9 } });
  ws.columns = cols.map(({ key, width }) => ({ key, width }));
  const band = (text: string, bg: string, color: string, size: number, height: number) => {
    const r = ws.addRow([text]);
    ws.mergeCells(r.number, 1, r.number, last);
    r.height = height;
    r.getCell(1).font = { bold: true, size, color: { argb: argb(color) } };
    r.getCell(1).fill = fill(bg);
    r.getCell(1).alignment = { vertical: 'middle', indent: 1 };
    return r;
  };
  band('Barakah Group — Products by material', NAVY, '#FFFFFF', 16, 30);
  band(`${products.length} products · ${groups.length} materials · exported ${date}`, NAVY, '#CBD5E1', 10, 18);
  ws.addRow([]);
  const head = ws.addRow(cols.map((c) => c.header));
  head.height = 22;
  head.eachCell((c, i) => {
    c.font = { bold: true, color: { argb: argb('#FFFFFF') } }; c.fill = fill('#1E3A8A'); c.border = box;
    c.alignment = { vertical: 'middle', horizontal: i >= 7 && i <= 12 ? 'right' : 'left', indent: i >= 7 && i <= 12 ? 0 : 1 };
  });
  const totalsRow = (label: string, ps: Product[], bg: string, bold: boolean) => {
    const r = ws.addRow({ code: label, bv: sum(ps, (p) => qtyOf(p, 'bv')), is: sum(ps, (p) => qtyOf(p, 'is')), sw: sum(ps, (p) => qtyOf(p, 'sw')), total: sum(ps, totalQty), value: sum(ps, stockValue) });
    ws.mergeCells(r.number, 1, r.number, 6);
    r.eachCell({ includeEmpty: true }, (c, i) => {
      c.fill = fill(bg); c.border = { top: { style: 'thin', color: { argb: argb('#94A3B8') } } };
      c.font = { bold, italic: !bold, color: { argb: argb(NAVY) } };
      c.numFmt = i === 12 ? '#,##0.00' : '#,##0';
      c.alignment = { horizontal: i >= 7 ? 'right' : 'left', indent: i >= 7 ? 0 : 1 };
    });
  };
  for (const g of groups) {
    ws.addRow([]);
    const all = g.subs.flatMap((s) => s.items);
    band(`${g.label}   ·   ${all.length} products`, g.color, '#FFFFFF', 13, 26);
    for (const s of g.subs) {
      const r = band(`${s.name}  (${s.items.length})`, '#E8EEF9', NAVY, 11, 20);
      r.getCell(1).border = { left: { style: 'thick', color: { argb: argb(g.color) } } };
      s.items.forEach((p, i) => {
        const low = isLowStock(p, threshold);
        const row = ws.addRow({
          code: p.code || '', name: p.name, category: p.category || '', size: p.size || '', brand: p.brand || '', unit: p.unit || 'PCS',
          bv: qtyOf(p, 'bv'), is: qtyOf(p, 'is'), sw: qtyOf(p, 'sw'), total: totalQty(p),
          price: p.price == null ? null : Number(p.price), value: stockValue(p), status: low ? 'LOW' : 'OK',
        });
        row.eachCell({ includeEmpty: true }, (c, col) => {
          c.border = box;
          if (i % 2) c.fill = fill('#F7F9FC');
          if (col >= 7 && col <= 12) { c.alignment = { horizontal: 'right', vertical: 'middle' }; c.numFmt = col >= 11 ? '#,##0.00' : '#,##0'; }
          else c.alignment = { vertical: 'middle', indent: col === 1 || col === 2 ? 1 : 0, horizontal: col === 13 ? 'center' : 'left' };
        });
        row.getCell('code').font = { name: 'Consolas', size: 10, color: { argb: argb('#475569') } };
        row.getCell('total').font = { bold: true };
        const st = row.getCell('status');
        st.font = { bold: true, color: { argb: argb(low ? '#B91C1C' : '#15803D') } };
        st.fill = fill(low ? '#FDE8E8' : '#E7F6EC');
      });
      totalsRow(`Subtotal · ${s.name}`, s.items, '#F1F5F9', false);
    }
    totalsRow(`Total · ${g.material}`, all, '#E2E8F0', true);
  }
  ws.addRow([]);
  totalsRow('GRAND TOTAL', products, '#FDE68A', true);

  // ── Summary ─────────────────────────────────────────────────
  sm.columns = [{ width: 34 }, { width: 14 }, { width: 14 }, { width: 14 }, { width: 14 }, { width: 18 }];
  const t = sm.addRow(['Barakah Group — Inventory summary']); sm.mergeCells(t.number, 1, t.number, 6);
  t.height = 28; t.getCell(1).font = { bold: true, size: 15, color: { argb: argb('#FFFFFF') } }; t.getCell(1).fill = fill(NAVY); t.getCell(1).alignment = { vertical: 'middle', indent: 1 };
  sm.addRow([`Exported ${date}`]).getCell(1).font = { italic: true, color: { argb: argb('#64748B') } };
  sm.addRow([]);
  const sh = sm.addRow(['Material', 'Products', ...COMPANIES.map((c) => c.toUpperCase()), 'Value (SAR)']);
  sh.eachCell((c) => { c.font = { bold: true, color: { argb: argb('#FFFFFF') } }; c.fill = fill('#1E3A8A'); c.border = box; c.alignment = { horizontal: 'center' }; });
  const sumRow = (label: string, ps: Product[], color?: string, bold = false) => {
    const r = sm.addRow([label, ps.length, ...COMPANIES.map((co) => sum(ps, (p) => qtyOf(p, co))), sum(ps, stockValue)]);
    r.eachCell((c, i) => { c.border = box; c.numFmt = i === 6 ? '#,##0.00' : '#,##0'; if (bold) { c.font = { bold: true }; c.fill = fill('#FDE68A'); } });
    if (color) r.getCell(1).border = { ...box, left: { style: 'thick', color: { argb: argb(color) } } };
  };
  for (const g of groups) sumRow(g.label, g.subs.flatMap((s) => s.items), g.color);
  sumRow('All materials', products, undefined, true);
  sm.addRow([]);
  const low = sm.addRow(['Low-stock products', products.filter((p) => isLowStock(p, threshold)).length]);
  low.getCell(1).font = { bold: true, color: { argb: argb('#B91C1C') } };
  sm.addRow(['Companies', COMPANIES.map((c) => `${c.toUpperCase()} = ${COMPANY_NAMES[c]}`).join('   ')]).getCell(1).font = { bold: true };

  // ── All Products: plain rows, read back by Import ───────────
  const flat = wb.addWorksheet('All Products', { views: [{ state: 'frozen', ySplit: 1 }] });
  flat.columns = [
    { header: 'Code', key: 'code', width: 16 }, { header: 'Name', key: 'name', width: 46 }, { header: 'Material', key: 'material', width: 12 },
    { header: 'Category', key: 'category', width: 18 }, { header: 'Sub-type', key: 'sub', width: 22 }, { header: 'Size', key: 'size', width: 14 },
    { header: 'Brand', key: 'brand', width: 14 }, { header: 'Unit', key: 'unit', width: 8 },
    { header: COMPANY_NAMES.bv, key: 'bv', width: 14 }, { header: COMPANY_NAMES.is, key: 'is', width: 12 }, { header: COMPANY_NAMES.sw, key: 'sw', width: 12 },
    { header: 'Total Qty', key: 'total', width: 10 }, { header: 'Unit Price (SAR)', key: 'price', width: 15 }, { header: 'Stock Value (SAR)', key: 'value', width: 17 }, { header: 'Status', key: 'status', width: 9 },
  ];
  for (const g of groups) for (const s of g.subs) for (const p of s.items) flat.addRow({
    code: p.code || '', name: p.name, material: p.material || '', category: p.category || '', sub: p.sub_type || '', size: p.size || '', brand: p.brand || '', unit: p.unit || 'PCS',
    bv: qtyOf(p, 'bv'), is: qtyOf(p, 'is'), sw: qtyOf(p, 'sw'), total: totalQty(p), price: p.price == null ? null : Number(p.price), value: stockValue(p), status: isLowStock(p, threshold) ? 'LOW' : 'OK',
  });
  flat.getRow(1).eachCell((c) => { c.font = { bold: true, color: { argb: argb('#FFFFFF') } }; c.fill = fill('#1E3A8A'); c.border = box; });
  flat.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: flat.columns.length } };
  for (const k of ['bv', 'is', 'sw', 'total']) flat.getColumn(k).numFmt = '#,##0';
  for (const k of ['price', 'value']) flat.getColumn(k).numFmt = '#,##0.00';

  const blob = new Blob([await wb.xlsx.writeBuffer()], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: `Barakah_Inventory_${todayISO()}.xlsx` });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}
