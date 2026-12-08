import { must, sb } from '@/lib/supabase';
import { logActivity } from '@/lib/auth';
import type { CompanyCode, MovementType, Product } from '@/domain/types';
import { COMPANIES } from '@/domain/types';
import { movementColumns, qtyOf } from '@/domain/stock';
import { COMPANY_NAMES } from '@/domain/companies';
import { mainImage, type ImageDraft } from '@/domain/productSpec';

export async function uploadPublic(bucket: string, path: string, file: File): Promise<string> {
  must(await sb.storage.from(bucket).upload(path, file, { upsert: true, contentType: file.type || undefined }));
  return sb.storage.from(bucket).getPublicUrl(path).data.publicUrl;
}
function ext(f: File) { return (f.name.split('.').pop() || 'bin').toLowerCase().replace(/[^a-z0-9]/g, ''); }
function safeName(n: string) { return n.replace(/[^\w.-]+/g, '_').slice(-80); }

export type ProductInput = Omit<Product, 'id' | 'created_at' | 'updated_at' | 'created_by'>;

export type DocDraft = { file: File; type: 'datasheet' | 'certificate' | 'other' };

/** Uploads a new image once, into the Photo Library, so any product can reuse it without uploading it again. */
async function libraryPhoto(f: File, userId?: string | null) {
  const path = `library/${Date.now()}_${safeName(f.name)}`;
  const file_url = await uploadPublic('product-images', path, f);
  const row = must(await sb.from('photo_library').insert({ name: f.name.replace(/\.[^.]+$/, ''), category: 'Products', file_url, file_path: path, uploaded_by: userId ?? null }).select('id').single()) as { id: string };
  return { file_url, photo_id: row.id };
}

/**
 * Saves a product. With `images` (database update 012) the ordered images replace the product's image list and the
 * first gallery image becomes photo_url; without it only photoFile/photo_url are used, as before 012.
 * `supplier` (admins) records the supplier and purchase price in the admin-only supplier_products list.
 */
export async function saveProduct(input: ProductInput, opts: {
  id?: string; photoFile?: File | null; docFiles?: (File | DocDraft)[]; userId?: string | null;
  images?: ImageDraft[]; supplier?: { supplierId: string; price: number | null; code?: string | null } | null;
}) {
  let photo_url = input.photo_url;
  if (opts.photoFile) photo_url = await uploadPublic('product-images', `products/${Date.now()}.${ext(opts.photoFile)}`, opts.photoFile);
  let images: Omit<ImageDraft, 'file'>[] | undefined;
  if (opts.images) {
    images = [];
    for (const img of opts.images) images.push(img.file ? { kind: img.kind, ...(await libraryPhoto(img.file, opts.userId)) } : { kind: img.kind, file_url: img.file_url, photo_id: img.photo_id });
    photo_url = mainImage(images);
  }
  const row = { ...input, photo_url, updated_at: new Date().toISOString() };
  let saved: Product;
  if (opts.id) {
    saved = must(await sb.from('products').update(row).eq('id', opts.id).select().single()) as Product;
    logActivity('product_edit', `Edited ${saved.name}`, { product_id: saved.id });
  } else {
    saved = must(await sb.from('products').insert({ ...row, created_by: opts.userId ?? null }).select().single()) as Product;
    logActivity('product_add', `Added ${saved.name}`, { product_id: saved.id });
    // Opening stock is recorded as movements so reports reconcile
    const opening = COMPANIES.map((co) => ({ co, q: qtyOf(saved, co) })).filter((x) => x.q > 0);
    if (opening.length) {
      await sb.from('stock_movements').insert(opening.map(({ co, q }) => ({ product_id: saved.id, type: 'in', company: co, ...movementColumns(q), reference: 'Opening stock', notes: 'New product', created_by: opts.userId ?? null })));
    }
  }
  if (images) {
    must(await sb.from('product_images').delete().eq('product_id', saved.id));
    if (images.length) must(await sb.from('product_images').insert(images.map((img, sort) => ({ ...img, product_id: saved.id, sort }))));
  }
  if (opts.supplier) {
    must(await sb.from('supplier_products').upsert({ supplier_id: opts.supplier.supplierId, product_id: saved.id, last_price: opts.supplier.price, supplier_code: opts.supplier.code ?? null, updated_at: new Date().toISOString() }, { onConflict: 'supplier_id,product_id' }));
  }
  for (const d of opts.docFiles || []) {
    const f = d instanceof File ? d : d.file;
    const url = await uploadPublic('product-docs', `docs/${saved.id}/${Date.now()}_${safeName(f.name)}`, f);
    const n = f.name.toLowerCase();
    const type = !(d instanceof File) ? d.type : n.includes('mtc') ? 'mtc' : n.includes('datasheet') || n.includes('ds') ? 'datasheet' : f.type.startsWith('image/') ? 'photo' : 'other';
    must(await sb.from('product_documents').insert({ product_id: saved.id, name: f.name, type, file_url: url, file_size: f.size, uploaded_by: opts.userId ?? null }));
  }
  return saved;
}

/** Archived products leave every list and picker but keep their history; restoring brings them back. */
export async function setArchived(p: Product, archived: boolean) {
  must(await sb.from('products').update({ archived_at: archived ? new Date().toISOString() : null, updated_at: new Date().toISOString() }).eq('id', p.id));
  logActivity('product_edit', `${archived ? 'Archived' : 'Restored'} ${p.name}`, { product_id: p.id });
}

/**
 * Delete a product. Quotations keep their lines: the line is detached from the product
 * and keeps its description, instead of being deleted like v1 did.
 */
export async function deleteProduct(p: Product) {
  const lines = must(await sb.from('quotation_lines').select('id,custom_desc').eq('product_id', p.id)) as { id: string; custom_desc: string | null }[];
  for (const l of lines) {
    must(await sb.from('quotation_lines').update({ product_id: null, custom_desc: l.custom_desc || `${p.name}${p.code ? ' (' + p.code + ')' : ''}` }).eq('id', l.id));
  }
  await sb.from('purchase_order_lines').update({ product_id: null }).eq('product_id', p.id); // ok if table missing
  await sb.from('supplier_products').delete().eq('product_id', p.id);
  must(await sb.from('product_documents').delete().eq('product_id', p.id));
  must(await sb.from('stock_movements').delete().eq('product_id', p.id));
  must(await sb.from('products').delete().eq('id', p.id));
  logActivity('product_delete', `Deleted ${p.name}${p.code ? ' (' + p.code + ')' : ''}`, { product_id: p.id });
}

async function insertMovement(m: { product_id: string; type: MovementType; company: CompanyCode; delta: number; reference?: string | null; notes?: string | null; userId?: string | null }) {
  must(await sb.from('stock_movements').insert({
    product_id: m.product_id, type: m.type, company: m.company, ...movementColumns(m.delta),
    reference: m.reference || null, notes: m.notes || null, created_by: m.userId ?? null,
  }));
}

/** Set absolute quantities; the difference per company is logged as in/out movements. */
export async function setStock(p: Product, next: Record<CompanyCode, number>, meta: { notes?: string; reference?: string; userId?: string | null }) {
  const update: Record<string, unknown> = { updated_at: new Date().toISOString() };
  const changes: { co: CompanyCode; delta: number }[] = [];
  for (const co of COMPANIES) {
    const delta = (next[co] ?? 0) - qtyOf(p, co);
    if (delta !== 0) { update[`qty_${co}`] = next[co]; changes.push({ co, delta }); }
  }
  if (!changes.length) return 0;
  must(await sb.from('products').update(update).eq('id', p.id));
  for (const c of changes) {
    await insertMovement({ product_id: p.id, type: c.delta > 0 ? 'in' : 'out', company: c.co, delta: c.delta, reference: meta.reference, notes: meta.notes || 'Stock update', userId: meta.userId });
  }
  return changes.length;
}

/** Record an in / out / adjustment (adjustment = set exact quantity for one company). */
export async function recordMovement(p: Product, type: 'in' | 'out' | 'adjustment', company: CompanyCode, qty: number, meta: { reference?: string; notes?: string; userId?: string | null }) {
  const cur = qtyOf(p, company);
  const newQty = type === 'in' ? cur + qty : type === 'out' ? cur - qty : qty;
  if (newQty < 0) throw new Error(`Only ${cur} in stock at ${COMPANY_NAMES[company]}.`);
  const delta = newQty - cur;
  must(await sb.from('products').update({ [`qty_${company}`]: newQty, updated_at: new Date().toISOString() }).eq('id', p.id));
  await insertMovement({ product_id: p.id, type, company, delta, reference: meta.reference, notes: type === 'adjustment' ? `${meta.notes ? meta.notes + ' · ' : ''}Set to ${qty} (was ${cur})` : meta.notes, userId: meta.userId });
}

export async function transferStock(p: Product, from: CompanyCode, to: CompanyCode, qty: number, meta: { reference?: string; notes?: string; userId?: string | null }) {
  if (from === to) throw new Error('Choose two different companies.');
  const avail = qtyOf(p, from);
  if (qty > avail) throw new Error(`Only ${avail} available at ${COMPANY_NAMES[from]}.`);
  must(await sb.from('products').update({ [`qty_${from}`]: avail - qty, [`qty_${to}`]: qtyOf(p, to) + qty, updated_at: new Date().toISOString() }).eq('id', p.id));
  const notes = meta.notes || `Transfer ${COMPANY_NAMES[from]} → ${COMPANY_NAMES[to]}`;
  await insertMovement({ product_id: p.id, type: 'transfer', company: from, delta: -qty, reference: meta.reference, notes, userId: meta.userId });
  await insertMovement({ product_id: p.id, type: 'transfer', company: to, delta: qty, reference: meta.reference, notes, userId: meta.userId });
  logActivity('stock_transfer', `Transferred ${qty} × ${p.name} from ${COMPANY_NAMES[from]} → ${COMPANY_NAMES[to]}`, { product_id: p.id, company: from, ref_id: meta.reference || null });
}

export async function bulkUpdateProducts(ids: string[], patch: Partial<Product>) {
  for (let i = 0; i < ids.length; i += 200) {
    must(await sb.from('products').update({ ...patch, updated_at: new Date().toISOString() }).in('id', ids.slice(i, i + 200)));
  }
}
