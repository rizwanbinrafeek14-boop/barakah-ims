import { useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { must, sb, isSchemaError } from '@/lib/supabase';
import type {
  ActivityEntry, Customer, Enquiry, HeatReceipt, Rfq, Invoice, InvoicePayment, PhotoLibraryItem, ProductImage, Product, ProductDocument, Profile, PurchaseOrder,
  Quotation, StockMovement, Supplier, SupplierProduct,
} from '@/domain/types';
import { parseBrands, parseCatMatrix, parseMaterials, type Brand } from '@/domain/catalogue';
import { parseFeatureOff, type FeatureOff } from '@/domain/access';
import { DEFAULT_LOW_THRESHOLD, reservedStock } from '@/domain/stock';
import { DEFAULT_VAT_RATE } from '@/domain/money';
import { parseCompanySettings } from '@/domain/companies';

export const qk = {
  settings: ['settings'] as const,
  products: ['products'] as const,
  movements: ['movements'] as const,
  quotations: ['quotations'] as const,
  pos: ['purchase_orders'] as const,
  customers: ['customers'] as const,
  suppliers: ['suppliers'] as const,
  supplierProducts: ['supplier_products'] as const,
  profiles: ['profiles'] as const,
  documents: ['product_documents'] as const,
  photos: ['photo_library'] as const,
  productImages: ['product_images'] as const,
  activity: ['activity_log'] as const,
  invoices: ['invoices'] as const,
  payments: ['invoice_payments'] as const,
  enquiries: ['enquiries'] as const,
  rfqs: ['rfqs'] as const,
};

/**
 * Fetch every row, 1000 at a time (Supabase caps a single response). Callers end their sort with .order('id'):
 * rows that tie on the sort (two products with one name) can come back in any order, so pages would repeat or skip them.
 */
export async function fetchAll<T>(build: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string; code?: string } | null }>, page = 1000, cap = 100000): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; from < cap; from += page) {
    const rows = must(await build(from, from + page - 1));
    out.push(...rows);
    if (rows.length < page) break;
  }
  return out;
}

/** Tables added by migrations: return [] + flag instead of crashing when not set up yet. */
export class NotSetUpError extends Error { constructor(public table: string) { super(`${table} not set up`); } }
async function optional<T>(table: string, fn: () => Promise<T>): Promise<T> {
  try { return await fn(); } catch (e) { if (isSchemaError(e)) throw new NotSetUpError(table); throw e; }
}

// ── Settings ────────────────────────────────────────────────
export interface AppSettings {
  raw: Record<string, string>;
  lowStockThreshold: number;
  vatRate: number;
  letterheadUrl: string;
  catMatrix: ReturnType<typeof parseCatMatrix>;
  /** built-in materials plus the ones admins added */
  materials: string[];
  brands: Brand[];
  featureOff: FeatureOff;
  company: Record<'bv' | 'is' | 'sw', ReturnType<typeof parseCompanySettings>>;
}
/** A saved number, 0 included (0% VAT); the default only when nothing usable is saved. */
const numOr = (raw: string | undefined, def: number) => { const n = parseFloat(raw || ''); return n >= 0 ? n : def; };
export function useSettings() {
  return useQuery({
    queryKey: qk.settings,
    queryFn: async (): Promise<AppSettings> => {
      const rows = must(await sb.from('settings').select('key,value')) as { key: string; value: string }[];
      const raw: Record<string, string> = {};
      rows.forEach((r) => { raw[r.key] = r.value; });
      return {
        raw,
        lowStockThreshold: numOr(raw.lowStockThreshold, DEFAULT_LOW_THRESHOLD),
        vatRate: numOr(raw.vatRate, DEFAULT_VAT_RATE),
        letterheadUrl: raw.letterheadUrl || '',
        catMatrix: parseCatMatrix(raw.catalogue_matrix),
        materials: parseMaterials(raw.materials),
        brands: parseBrands(raw.brands),
        featureOff: parseFeatureOff(raw.feature_access),
        company: { bv: parseCompanySettings(raw.company_bv), is: parseCompanySettings(raw.company_is), sw: parseCompanySettings(raw.company_sw) },
      };
    },
    staleTime: 5 * 60_000,
  });
}
export async function saveSetting(key: string, value: string) {
  must(await sb.from('settings').upsert({ key, value, updated_at: new Date().toISOString() }, { onConflict: 'key' }));
}

// ── Products ────────────────────────────────────────────────
const activeOnly = (ps: Product[]) => ps.filter((p) => !p.archived_at);
/** Archived products are left out unless `withArchived`: pass it where old records are looked up by id (history, prints). */
export function useProducts(opts: { withArchived?: boolean } = {}) {
  return useQuery({
    queryKey: qk.products,
    queryFn: () => fetchAll<Product>((a, b) => sb.from('products').select('*').order('name').order('id').range(a, b)),
    select: opts.withArchived ? undefined : activeOnly,
    staleTime: 60_000,
  });
}

/** One product's images (012). Throws NotSetUpError before that database update, so the editor can say so. */
export function useProductImages(productId?: string) {
  return useQuery({
    queryKey: [...qk.productImages, productId],
    // with no product it still asks for the table (no rows), so a new product's editor knows whether 012 has been run
    queryFn: () => optional('product_images', async () => must(await (productId ? sb.from('product_images').select('*').eq('product_id', productId).order('sort') : sb.from('product_images').select('*').limit(0))) as ProductImage[]),
    retry: false,
  });
}

/** Every product's gallery images in order, for the card sliders (012); NotSetUpError before. */
export function useGalleryImages() {
  return useQuery({
    queryKey: [...qk.productImages, 'gallery'],
    queryFn: () => optional('product_images', () => fetchAll<Pick<ProductImage, 'product_id' | 'file_url' | 'kind'>>((a, b) => sb.from('product_images').select('product_id, file_url, kind').eq('kind', 'gallery').order('sort').order('id').range(a, b))),
    staleTime: 60_000,
    retry: false,
  });
}

// ── Movements (last 400 days — covers reports, analysis and the movement list) ─
export function useMovements() {
  return useQuery({
    queryKey: qk.movements,
    queryFn: () => {
      const since = new Date(Date.now() - 400 * 864e5).toISOString();
      return fetchAll<StockMovement>((a, b) => sb.from('stock_movements').select('*, profiles(full_name)').gte('created_at', since).order('created_at', { ascending: false }).order('id').range(a, b));
    },
    staleTime: 60_000,
  });
}

export function useQuotations() {
  return useQuery({
    queryKey: qk.quotations,
    queryFn: () => fetchAll<Quotation>((a, b) => sb.from('quotations').select('*, quotation_lines(*)').order('created_at', { ascending: false }).order('id').range(a, b)),
    staleTime: 60_000,
  });
}

export function usePurchaseOrders() {
  return useQuery({
    queryKey: qk.pos,
    queryFn: () => optional('purchase_orders', () => fetchAll<PurchaseOrder>((a, b) => sb.from('purchase_orders').select('*, purchase_order_lines(*)').order('created_at', { ascending: false }).order('id').range(a, b))),
    retry: false,
  });
}

export function useEnquiries() {
  return useQuery({
    queryKey: qk.enquiries,
    queryFn: () => optional('enquiries', () => fetchAll<Enquiry>((a, b) => sb.from('enquiries').select('*').order('created_at', { ascending: false }).order('id').range(a, b))),
    retry: false,
  });
}
export function useRfqs() {
  return useQuery({
    queryKey: qk.rfqs,
    queryFn: () => optional('rfqs', () => fetchAll<Rfq>((a, b) => sb.from('rfqs').select('*').order('created_at', { ascending: true }).order('id').range(a, b))),
    retry: false,
  });
}

export function useCustomers() {
  return useQuery({
    queryKey: qk.customers,
    queryFn: () => optional('customers', () => fetchAll<Customer>((a, b) => sb.from('customers').select('*').order('name').order('id').range(a, b))),
    retry: false,
  });
}

export function useSuppliers(enabled = true) {
  return useQuery({
    queryKey: qk.suppliers,
    enabled,
    queryFn: () => optional('suppliers', () => fetchAll<Supplier>((a, b) => sb.from('suppliers').select('*').order('name').order('id').range(a, b))),
    retry: false,
  });
}
export function useSupplierProducts(enabled = true) {
  return useQuery({
    queryKey: qk.supplierProducts,
    enabled,
    queryFn: () => optional('supplier_products', () => fetchAll<SupplierProduct>((a, b) => sb.from('supplier_products').select('*').order('id').range(a, b))),
    retry: false,
  });
}

export function useProfiles(enabled = true) {
  return useQuery({
    queryKey: qk.profiles,
    enabled,
    queryFn: async () => must(await sb.from('profiles').select('*').order('created_at')) as Profile[],
  });
}

export function useDocuments() {
  return useQuery({
    queryKey: qk.documents,
    queryFn: () => fetchAll<ProductDocument>((a, b) => sb.from('product_documents').select('*, products(name)').order('created_at', { ascending: false }).order('id').range(a, b)),
  });
}

export function usePhotoLibrary() {
  return useQuery({
    queryKey: qk.photos,
    queryFn: () => optional('photo_library', () => fetchAll<PhotoLibraryItem>((a, b) => sb.from('photo_library').select('*').order('created_at', { ascending: false }).order('id').range(a, b))),
    retry: false,
  });
}

export function useActivity(limit: number) {
  return useQuery({
    queryKey: [...qk.activity, limit],
    queryFn: () => optional('activity_log', async () => must(await sb.from('activity_log').select('*').order('created_at', { ascending: false }).limit(limit)) as ActivityEntry[]),
    retry: false,
  });
}

export function useInvalidate() {
  const qc = useQueryClient();
  return (...keys: (readonly string[])[]) => Promise.all(keys.map((k) => qc.invalidateQueries({ queryKey: k })));
}

/** Receipts with heat numbers for these products, newest first (database update 016; NotSetUpError before). */
export function useHeatNumbers(productIds: string[]) {
  const ids = [...new Set(productIds)].sort();
  return useQuery({
    queryKey: ['heat_numbers', ids.join(',')],
    queryFn: () => optional('stock_movements.heat_no', async () => ids.length ? must(await sb.from('stock_movements')
      .select('id, product_id, company, qty, created_at, heat_no, mtc_doc_id')
      .in('product_id', ids).not('heat_no', 'is', null).order('created_at', { ascending: false })) as HeatReceipt[] : []),
    retry: false,
  });
}

/** Payments against tax invoices (database update 014); NotSetUpError before it is run. */
export function useInvoicePayments() {
  return useQuery({
    queryKey: qk.payments,
    queryFn: () => optional('invoice_payments', () => fetchAll<InvoicePayment>((a, b) => sb.from('invoice_payments').select('*').order('paid_on').order('id').range(a, b))),
    retry: false,
  });
}

/**
 * Stock held by accepted quotations not yet invoiced (before invoices are set up, nothing is released).
 * `except` leaves one quotation out, so editing it doesn't count its own lines against itself.
 */
export function useReserved(except?: string) {
  const { data: quotations } = useQuotations();
  const { data: invoices } = useInvoices();
  return useMemo(() => reservedStock((quotations || []).filter((q) => q.id !== except), invoices || []), [quotations, invoices, except]);
}

export function useInvoices() {
  return useQuery({
    queryKey: qk.invoices,
    queryFn: () => optional('invoices', () => fetchAll<Invoice>((a, b) => sb.from('invoices').select('*').order('created_at', { ascending: false }).order('id').range(a, b))),
    retry: false,
  });
}
