import { isSchemaError, must, sb } from '@/lib/supabase';
import { fetchAll } from './queries';
import { logActivity } from '@/lib/auth';
import type { CompanyCode, Invoice, MovementType, Product, PurchaseOrder, PurchaseOrderLine } from '@/domain/types';
import { nextDocNo } from './docNumbers';
import { COMPANIES } from '@/domain/types';
import { isOpeningMove, movementColumns, OPENING_REFS, qtyOf } from '@/domain/stock';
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
}): Promise<Product & { warning?: string }> {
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
  let warning: string | undefined;
  if (opts.id) {
    // Stock is never written here: the screen's copy can be out of date, and stock only changes through adjust_stock.
    const edit: Partial<typeof row> = { ...row };
    delete edit.qty_bv; delete edit.qty_is; delete edit.qty_sw;
    saved = must(await sb.from('products').update(edit).eq('id', opts.id).select().single()) as Product;
    logActivity('product_edit', `Edited ${saved.name}`, { product_id: saved.id });
  } else {
    saved = must(await sb.from('products').insert({ ...row, created_by: opts.userId ?? null }).select().single()) as Product;
    logActivity('product_add', `Added ${saved.name}`, { product_id: saved.id });
    const lost = await recordOpeningStock([saved], 'Opening stock', 'New product', opts.userId);
    if (lost) { warning = `${saved.name} was added without its opening stock (${lost}). Add it with Update stock.`; saved = { ...saved, qty_bv: 0, qty_is: 0, qty_sw: 0 }; }
  }
  try {
    await saveExtras(saved, images, opts);
  } catch (e) {
    // The product exists by now: an error here would have the person save, and so add, it a second time.
    if (opts.id) throw e;
    warning = [warning, `${saved.name} was added, but not all of its photos, supplier or documents (${(e as Error).message}). Open it to add them.`].filter(Boolean).join(' ');
  }
  return { ...saved, warning };
}

async function saveExtras(saved: Product, images: Omit<ImageDraft, 'file'>[] | undefined, opts: Parameters<typeof saveProduct>[1]) {
  if (images) {
    // Add the new list first, then drop the old rows: a dropped connection never leaves the product with no images.
    const added = images.length ? must(await sb.from('product_images').insert(images.map((img, sort) => ({ ...img, product_id: saved.id, sort }))).select('id')) as { id: string }[] : [];
    let old = sb.from('product_images').delete().eq('product_id', saved.id);
    if (added.length) old = old.not('id', 'in', `(${added.map((r) => r.id).join(',')})`);
    must(await old);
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
}

/**
 * Records new products' starting stock as 'in' movements, so the stock report adds up. If that fails, their stock is
 * put back to 0 (stock and history always agree) and the reason is returned; it throws only if that reset fails too.
 */
export async function recordOpeningStock(ps: Pick<Product, 'id' | 'qty_bv' | 'qty_is' | 'qty_sw'>[], reference: string, notes: string | null, userId?: string | null): Promise<string | null> {
  const mv = ps.flatMap((p) => COMPANIES.filter((co) => qtyOf(p, co) > 0).map((co) => ({
    product_id: p.id, type: 'in', company: co, ...movementColumns(qtyOf(p, co)), reference, notes, created_by: userId ?? null,
  })));
  if (!mv.length) return null;
  const { error } = await sb.from('stock_movements').insert(mv); // one request, so all or nothing
  if (!error) return null;
  await bulkUpdateProducts([...new Set(mv.map((m) => m.product_id))], { qty_bv: 0, qty_is: 0, qty_sw: 0 });
  return error.message;
}

/** Archived products leave every list and picker but keep their history; restoring brings them back. */
export async function setArchived(p: Product, archived: boolean) {
  must(await sb.from('products').update({ archived_at: archived ? new Date().toISOString() : null, updated_at: new Date().toISOString() }).eq('id', p.id));
  logActivity('product_edit', `${archived ? 'Archived' : 'Restored'} ${p.name}`, { product_id: p.id });
}

/** Why a product can't be deleted (it has history: archive it instead), or null when it can. */
export async function deleteBlocker(p: Product): Promise<string | null> {
  const moves = must(await sb.from('stock_movements').select('reference, notes').eq('product_id', p.id)) as { reference: string | null; notes: string | null }[];
  if (moves.some((m) => !isOpeningMove(m))) return 'it has stock movements';
  const lines = must(await sb.from('quotation_lines').select('id').eq('product_id', p.id).limit(1)) as unknown[];
  if (lines.length) return 'it is on a quotation';
  return null;
}

/**
 * Delete a product that has no history: only a mistake made when adding it (opening stock) is removed with it.
 * A product with movements or quotations is archived instead, so past reports stay as they were.
 */
export async function deleteProduct(p: Product) {
  const why = await deleteBlocker(p);
  if (why) throw new Error(`${p.name} can't be deleted because ${why}. Archive it instead.`);
  await sb.from('purchase_order_lines').update({ product_id: null }).eq('product_id', p.id); // ok if table missing
  await sb.from('supplier_products').delete().eq('product_id', p.id);
  must(await sb.from('product_documents').delete().eq('product_id', p.id));
  must(await sb.from('stock_movements').delete().eq('product_id', p.id).in('reference', OPENING_REFS));
  must(await sb.from('products').delete().eq('id', p.id));
  logActivity('product_delete', `Deleted ${p.name}${p.code ? ' (' + p.code + ')' : ''}`, { product_id: p.id });
}

/**
 * Many products in a few requests (Products → Select, Bulk edit, Duplicates): those with history (movements other
 * than opening stock, or quotation lines) are archived so past reports stay right, the rest deleted. Same rules as
 * deleteBlocker + deleteProduct, one product at a time took ~9 requests each.
 */
export async function deleteOrArchive(ps: Product[]): Promise<{ deleted: number; archived: number }> {
  let deleted = 0, archived = 0;
  for (let i = 0; i < ps.length; i += 100) {
    const chunk = ps.slice(i, i + 100), ids = chunk.map((p) => p.id);
    // paged: a chunk can have more than the 1000 rows one request returns
    const [moves, lines] = await Promise.all([
      fetchAll<{ product_id: string; reference: string | null; notes: string | null }>((a, b) => sb.from('stock_movements').select('product_id, reference, notes').in('product_id', ids).order('id').range(a, b)),
      fetchAll<{ product_id: string }>((a, b) => sb.from('quotation_lines').select('product_id').in('product_id', ids).order('id').range(a, b)),
    ]);
    const history = new Set([...moves.filter((m) => !isOpeningMove(m)).map((m) => m.product_id), ...lines.map((l) => l.product_id)]);
    const toArchive = chunk.filter((p) => history.has(p.id) && !p.archived_at).map((p) => p.id);
    const toDelete = chunk.filter((p) => !history.has(p.id)).map((p) => p.id);
    if (toArchive.length) must(await sb.from('products').update({ archived_at: new Date().toISOString(), updated_at: new Date().toISOString() }).in('id', toArchive));
    if (toDelete.length) {
      await Promise.all([
        sb.from('purchase_order_lines').update({ product_id: null }).in('product_id', toDelete), // ok if table missing
        sb.from('supplier_products').delete().in('product_id', toDelete),
        sb.from('product_documents').delete().in('product_id', toDelete).then(must),
        sb.from('stock_movements').delete().in('product_id', toDelete).in('reference', OPENING_REFS).then(must),
      ]);
      must(await sb.from('products').delete().in('id', toDelete));
    }
    deleted += toDelete.length; archived += toArchive.length;
    const names = (xs: string[]) => chunk.filter((p) => xs.includes(p.id)).map((p) => p.name + (p.code ? ` (${p.code})` : '')).join(', ');
    if (toDelete.length) logActivity('product_delete', `Deleted ${toDelete.length}: ${names(toDelete)}`.slice(0, 2000));
    if (toArchive.length) logActivity('product_edit', `Archived ${toArchive.length} with history: ${names(toArchive)}`.slice(0, 2000));
  }
  return { deleted, archived };
}

async function insertMovement(m: { product_id: string; type: MovementType; company: CompanyCode; delta: number; reference?: string | null; notes?: string | null; userId?: string | null }) {
  must(await sb.from('stock_movements').insert({
    product_id: m.product_id, type: m.type, company: m.company, ...movementColumns(m.delta),
    reference: m.reference || null, notes: m.notes || null, created_by: m.userId ?? null,
  }));
}

type StockMeta = { reference?: string | null; notes?: string | null; userId?: string | null };
const missingFn = (e: { code?: string } | null) => e?.code === 'PGRST202';

/**
 * One stock change in one database step (update 013): the row is locked, changed and logged together, so two
 * people changing the same item at once both count. `set` sets an exact count. Returns the new quantity.
 */
export async function adjustStock(productId: string, company: CompanyCode, change: { delta: number } | { set: number }, type: MovementType | null, meta: StockMeta) {
  const res = await sb.rpc('adjust_stock', {
    p_product: productId, p_company: company, p_delta: 'delta' in change ? change.delta : null, p_set: 'set' in change ? change.set : null,
    p_type: type, p_reference: meta.reference || null, p_notes: meta.notes || null,
  });
  if (!missingFn(res.error)) return must(res) as number;
  // shortcut: until update 013 is run, read then write as before (a change made at the same moment can be lost).
  const fresh = must(await sb.from('products').select('qty_bv,qty_is,qty_sw').eq('id', productId).single()) as Pick<Product, 'qty_bv' | 'qty_is' | 'qty_sw'>;
  const cur = qtyOf(fresh, company);
  const next = 'set' in change ? change.set : cur + change.delta;
  if (next < 0) throw new Error(`Only ${cur} in stock at ${COMPANY_NAMES[company]}.`);
  const delta = next - cur;
  if (!delta) return next;
  must(await sb.from('products').update({ [`qty_${company}`]: next, updated_at: new Date().toISOString() }).eq('id', productId));
  const notes = 'set' in change ? [meta.notes, `Set to ${next} (was ${cur})`].filter(Boolean).join(' · ') : meta.notes;
  await insertMovement({ product_id: productId, type: type ?? (delta > 0 ? 'in' : 'out'), company, delta, reference: meta.reference, notes, userId: meta.userId });
  return next;
}

/**
 * Issues a tax invoice and, with `deductFrom`, takes its lines' stock out of that company: all in one step with
 * database update 020, so a line that is short refuses the whole invoice and nothing is taken twice on a retry.
 */
export async function issueInvoice(fields: Omit<Invoice, 'id' | 'inv_no' | 'status' | 'stock_deducted' | 'created_at'>, deductFrom: CompanyCode | null, products: Product[]): Promise<Invoice> {
  const res = await sb.rpc('issue_invoice', { p_invoice: fields, p_deduct: deductFrom });
  if (!missingFn(res.error)) return must(res) as Invoice;
  // shortcut: until update 020 is run, save then deduct line by line (a line that fails leaves the invoice part-deducted).
  const inv_no = await nextDocNo('INV', fields.company);
  const row = must(await sb.from('invoices').insert({ ...fields, inv_no, status: 'issued', stock_deducted: false }).select().single()) as Invoice;
  if (deductFrom) {
    for (const l of fields.lines) {
      const p = products.find((x) => x.id === l.product_id);
      if (p && l.qty > 0) await recordMovement(p, 'out', deductFrom, Math.round(l.qty), { reference: inv_no, notes: `Invoice to ${fields.client}`, userId: fields.created_by });
    }
    must(await sb.from('invoices').update({ stock_deducted: true }).eq('id', row.id));
  }
  if (fields.quotation_id) await sb.from('quotations').update({ status: 'accepted' }).eq('id', fields.quotation_id).neq('status', 'accepted');
  return { ...row, stock_deducted: !!deductFrom };
}

/**
 * Goods received: adds stock in one step and records the heat number and the mill test certificate (uploaded
 * into the product's documents as an MTC) on the receipt (database update 016).
 */
export async function receiveStock(productId: string, company: CompanyCode, qty: number, meta: ReceiveMeta) {
  return addReceived(productId, company, qty, meta, await uploadMtc(productId, meta));
}

type ReceiveMeta = StockMeta & { heatNo?: string; mtcFile?: File | null };

async function uploadMtc(productId: string, meta: ReceiveMeta): Promise<string | null> {
  const f = meta.mtcFile, heat = meta.heatNo?.trim();
  if (!f) return null;
  const file_url = await uploadPublic('product-docs', `docs/${productId}/${Date.now()}_${safeName(f.name)}`, f);
  const doc = must(await sb.from('product_documents').insert({ product_id: productId, name: heat ? `MTC ${heat} · ${f.name}` : f.name, type: 'mtc', file_url, file_size: f.size, uploaded_by: meta.userId ?? null }).select('id').single()) as { id: string };
  return doc.id;
}

async function addReceived(productId: string, company: CompanyCode, qty: number, meta: ReceiveMeta, mtc: string | null) {
  const heat = meta.heatNo?.trim() || null;
  const res = await sb.rpc('receive_stock', { p_product: productId, p_company: company, p_qty: qty, p_reference: meta.reference || null, p_notes: meta.notes || null, p_heat_no: heat, p_mtc_doc: mtc });
  if (!missingFn(res.error)) return must(res) as string;
  if (heat) throw new Error('Heat numbers need database update 016 (Settings → Database setup).');
  await adjustStock(productId, company, { delta: qty }, 'in', meta);
  return null;
}

/** Receives one purchase order line (update 023): stock, line and order change together, never more than ordered. Returns the order's new status. */
export async function receivePoLine(po: PurchaseOrder, lineId: string, productId: string, qty: number, meta: ReceiveMeta): Promise<string> {
  const mtc = await uploadMtc(productId, meta);
  const res = await sb.rpc('receive_po_line', { p_line: lineId, p_qty: qty, p_heat_no: meta.heatNo?.trim() || null, p_mtc_doc: mtc });
  if (!missingFn(res.error)) return must(res) as string;
  // shortcut: until update 023 is run, read then write (two people receiving in the same second can both count).
  const lines = async () => must(await sb.from('purchase_order_lines').select('*').eq('po_id', po.id)) as PurchaseOrderLine[];
  const l = (await lines()).find((x) => x.id === lineId);
  const left = l ? (l.qty_ordered || 0) - (l.qty_received || 0) : 0;
  if (!l || qty > left) throw new Error(`Only ${Math.max(0, left)} still to receive for ${l?.product_name || 'this product'}`);
  await addReceived(productId, po.company, qty, { ...meta, reference: po.po_no, notes: `PO receipt · ${po.supplier || ''}`.trim() }, mtc);
  must(await sb.from('purchase_order_lines').update({ qty_received: (l.qty_received || 0) + qty }).eq('id', lineId));
  const status = (await lines()).every((x) => !x.product_id || (x.qty_received || 0) >= (x.qty_ordered || 0)) ? 'received' : 'partial';
  must(await sb.from('purchase_orders').update({ status, updated_at: new Date().toISOString() }).eq('id', po.id));
  return status;
}

/**
 * Puts `self` and `picks` on one card led by `lead` (database update 017); products dropped from it get no card.
 * With no picks, `self` leaves its card too.
 */
export async function setCard(self: string, lead: string, picks: string[], dropped: string[]) {
  if (dropped.length) await bulkUpdateProducts(dropped, { card_id: null });
  await bulkUpdateProducts([self, ...picks], { card_id: picks.length ? lead : null });
}

/**
 * A card's products from the variants window (017): `members` point at `lead`; each removed product gets a card of
 * its own, so automatic grouping (same family) doesn't put it straight back.
 */
export async function setCardMembers(lead: string, members: string[], removed: string[]) {
  if (members.length) await bulkUpdateProducts(members, { card_id: lead });
  for (const id of removed) must(await sb.from('products').update({ card_id: id }).eq('id', id));
}

/**
 * A new product card: the products' product family (sub-type) becomes the card's name, so they group together;
 * with database update 017 they are also linked to the first one, so products from other categories join too.
 */
export async function makeCard(name: string, ids: string[], linked: boolean) {
  await bulkUpdateProducts(ids, { sub_type: name, ...(linked && { card_id: ids[0] }) });
}

/**
 * Moves products to an existing card: they take its sub-category, and with database update 017 its link (`lead`);
 * `alsoLink` are the target's own products, linked when that card had no link yet.
 */
export async function moveToCard(title: string, ids: string[], lead: string | null, alsoLink: string[] = []) {
  if (lead && alsoLink.length) await bulkUpdateProducts(alsoLink, { card_id: lead });
  await bulkUpdateProducts(ids, { sub_type: title, ...(lead && { card_id: lead }) });
}

/**
 * One photo becomes the main image of every product in `ids`: their photo_url, and first in their gallery (012),
 * other images kept behind it. A new file goes into the Photo Library once.
 */
export async function assignPhoto(ids: string[], photo: File | { file_url: string; photo_id: string | null }, userId?: string | null) {
  const { file_url, photo_id } = photo instanceof File ? await libraryPhoto(photo, userId) : photo;
  await bulkUpdateProducts(ids, { photo_url: file_url });
  for (let i = 0; i < ids.length; i += 200) {
    const part = ids.slice(i, i + 200);
    let cur: { product_id: string; sort: number }[];
    try { cur = await fetchAll((a, b) => sb.from('product_images').select('product_id, sort').eq('kind', 'gallery').in('product_id', part).neq('file_url', file_url).order('id').range(a, b)); }
    catch (e) { if (isSchemaError(e)) return; throw e; } // before 012 only photo_url exists
    must(await sb.from('product_images').delete().eq('kind', 'gallery').eq('file_url', file_url).in('product_id', part));
    const first = (id: string) => Math.min(0, ...cur.filter((r) => r.product_id === id).map((r) => r.sort));
    must(await sb.from('product_images').insert(part.map((id) => ({ product_id: id, kind: 'gallery', file_url, photo_id, sort: first(id) - 1 }))));
  }
}

/** Set absolute quantities; the difference per company is logged as in/out movements. */
export async function setStock(p: Product, next: Record<CompanyCode, number>, meta: { notes?: string; reference?: string; userId?: string | null }) {
  const changed = COMPANIES.filter((co) => (next[co] ?? 0) !== qtyOf(p, co));
  for (const co of changed) await adjustStock(p.id, co, { set: next[co] ?? 0 }, null, { ...meta, notes: meta.notes || 'Stock update' });
  return changed.length;
}

/** Record an in / out / adjustment (adjustment = set exact quantity for one company). */
export async function recordMovement(p: Product, type: 'in' | 'out' | 'adjustment', company: CompanyCode, qty: number, meta: StockMeta) {
  await adjustStock(p.id, company, type === 'adjustment' ? { set: qty } : { delta: type === 'in' ? qty : -qty }, type, meta);
}

export async function transferStock(p: Product, from: CompanyCode, to: CompanyCode, qty: number, meta: StockMeta) {
  if (from === to) throw new Error('Choose two different companies.');
  const notes = meta.notes || `Transfer ${COMPANY_NAMES[from]} → ${COMPANY_NAMES[to]}`;
  const res = await sb.rpc('transfer_stock', { p_product: p.id, p_from: from, p_to: to, p_qty: qty, p_reference: meta.reference || null, p_notes: notes });
  if (missingFn(res.error)) {
    await adjustStock(p.id, from, { delta: -qty }, 'transfer', { ...meta, notes });
    await adjustStock(p.id, to, { delta: qty }, 'transfer', { ...meta, notes });
  } else must(res);
  logActivity('stock_transfer', `Transferred ${qty} × ${p.name} from ${COMPANY_NAMES[from]} → ${COMPANY_NAMES[to]}`, { product_id: p.id, company: from, ref_id: meta.reference || null });
}

export async function bulkUpdateProducts(ids: string[], patch: Partial<Product>) {
  for (let i = 0; i < ids.length; i += 200) {
    must(await sb.from('products').update({ ...patch, updated_at: new Date().toISOString() }).in('id', ids.slice(i, i + 200)));
  }
}

/**
 * Stock take (update 018, admins only): every product's stock at every company set to 0, each old quantity logged
 * as an adjustment. `check` only counts the products that would change. Throws a plain message before update 018.
 */
export async function zeroAllStock(opts: { reference?: string; check?: boolean } = {}): Promise<number> {
  const { data, error } = await sb.rpc('zero_all_stock', { p_reference: opts.reference ?? 'Stock take', p_check: !!opts.check });
  if (missingFn(error)) throw new Error('Run database update 018 (Settings → Database setup) first');
  if (error) throw error;
  return Number(data) || 0;
}
