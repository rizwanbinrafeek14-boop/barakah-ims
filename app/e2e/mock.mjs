// Mock Supabase for Playwright: fake session + in-memory tables served over route interception.
const REF = 'cmxmqofpnwyftliwuvgp';
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');

export function fixtures(nProducts = 400) {
  const mats = ['CS', 'SS', 'GI', 'BMI', 'PVC', 'Brass'];
  const cats = [['Valves', ['Gate Valve', 'Ball Valve', 'Check Valve'], 'GV'], ['Fittings', ['Elbow', 'Tee', 'Coupling'], 'EL'], ['Flanges', ['Blind', 'Slip-On'], 'FLBL'], ['Pipes & Tubes', ['ERW Pipe', 'Seamless Pipe (SMLS)'], 'PERW'], ['Fasteners', ['Stud Bolt', 'Hex Bolt'], 'SB']];
  const sizes = ['1/2"', '3/4"', '1"', '2"', '3"', '4"', '6"'];
  const rnd = (i, m) => (i * 9301 + 49297) % 233280 % m;
  const products = Array.from({ length: nProducts }, (_, i) => {
    const mat = mats[i % mats.length]; const [cat, subs, tc] = cats[i % cats.length]; const sub = subs[i % subs.length]; const size = sizes[i % sizes.length];
    return {
      id: `p${i}`, name: `${mat} ${sub} ${size} ${['150#', 'SCH40', 'PN16', 'NPT'][i % 4]}`, code: `${mat}${tc}${size.replace(/\D/g, '')}-${String(i).padStart(3, '0')}`,
      material: mat, category: cat, sub_type: sub, unit: cat === 'Pipes & Tubes' ? 'MTR' : 'PCS', size, brand: ['Velan', 'Crane', 'KSB', null][i % 4], description: null,
      price: Math.round((rnd(i, 900) + 15) * 100) / 100, qty_bv: i % 11 === 0 ? 2 : rnd(i, 120), qty_is: i % 11 === 0 ? 1 : rnd(i + 3, 80), qty_sw: i % 11 === 0 ? 0 : rnd(i + 7, 60),
      min_qty: 10, photo_url: null, card_id: null, created_at: '2026-01-01T00:00:00Z', updated_at: null, created_by: 'u1',
    };
  });
  const now = Date.now();
  const stock_movements = Array.from({ length: 160 }, (_, i) => {
    const t = ['in', 'out', 'out', 'transfer'][i % 4]; const q = rnd(i, 30) + 1;
    return { id: `m${i}`, product_id: `p${rnd(i, Math.min(nProducts, 60))}`, type: t, qty: q, qty_change: t === 'transfer' ? (i % 8 === 3 ? -q : q) : null, company: ['bv', 'is', 'sw'][i % 3], reference: i % 3 ? `DN-${1000 + i}` : null, notes: null, created_by: 'u1', created_at: new Date(now - (i / 160) * 20 * 864e5).toISOString(), profiles: { full_name: 'Rizwan Admin' } };
  });
  const quotations = Array.from({ length: 14 }, (_, i) => ({
    id: `q${i}`, quot_no: `QT-${['BV', 'IS', 'SW'][i % 3]}-2026-${String(i + 1).padStart(4, '0')}`, company: ['bv', 'is', 'sw'][i % 3], client: ['Saudi Aramco Contractor', 'Al Khobar MEP Co.', 'Dammam Fabrication', 'Eastern Province Utilities'][i % 4],
    status: ['draft', 'sent', 'accepted', 'rejected', 'approved'][i % 5], contact: 'Eng. Ahmed', client_ref: `RFQ-${300 + i}`, delivery: 'Ex-Works Dammam', notes: 'Payment 30 days. Validity 30 days.',
    subtotal: 1000 * (i + 1), vat: 150 * (i + 1), total: 1150 * (i + 1), quot_date: new Date(now - i * 2 * 864e5).toISOString().slice(0, 10), customer_id: i % 2 ? 'c1' : null, created_by: 'u1', created_at: new Date(now - i * 2 * 864e5).toISOString(),
    quotation_lines: [0, 1, 2].map((j) => ({ id: `ql${i}${j}`, quotation_id: `q${i}`, product_id: `p${i + j}`, custom_desc: null, qty: 5 + j, unit: 'PCS', unit_price: 100 + j * 25, total: (5 + j) * (100 + j * 25), sort_order: j })),
  }));
  const settings = [{ key: 'lowStockThreshold', value: '10' }, { key: 'vatRate', value: '15' }];
  const profiles = [
    { id: 'u1', username: 'rizwan', full_name: 'Rizwan Admin', email: 'admin@example.com', role: 'admin', company_access: 'all', status: 'active', last_login: new Date().toISOString(), created_at: '2026-01-01T00:00:00Z' },
    { id: 'u2', username: 'sales1', full_name: 'Sara Sales', email: 'sales@example.com', role: 'manager', company_access: 'bv', status: 'active', last_login: null, created_at: '2026-02-01T00:00:00Z' },
  ];
  const customers = [{ id: 'c1', name: 'Eng. Ahmed Al-Qahtani', company: 'Al Khobar MEP Co.', phone: '+966 55 123 4567', email: 'ahmed@mep.sa', vat_number: '300000000000003', cr_number: '2050000000', address: 'Al Khobar', notes: null, created_at: '2026-03-01T00:00:00Z' }];
  const suppliers = [{ id: 's1', name: 'Gulf Valve Supply', contact_person: 'Faisal', phone: '+966 13 800 0000', email: 'sales@gvs.sa', vat_number: null, cr_number: null, address: 'Dammam 2nd Industrial', payment_terms: '30 days', notes: null, created_at: '2026-03-01T00:00:00Z' }, { id: 's2', name: 'Eastern Pipes Trading', contact_person: null, phone: null, email: null, vat_number: null, cr_number: null, address: null, payment_terms: null, notes: null, created_at: '2026-03-02T00:00:00Z' }];
  const supplier_products = [{ id: 'sp1', supplier_id: 's1', product_id: 'p0', supplier_code: 'GV-150-2', last_price: 410, lead_time_days: 7, notes: null, updated_at: new Date().toISOString() }, { id: 'sp2', supplier_id: 's2', product_id: 'p0', supplier_code: null, last_price: 395, lead_time_days: 14, notes: null, updated_at: new Date().toISOString() }];
  const purchase_orders = [{ id: 'po1', po_no: 'PO-BV-2026-0001', supplier: 'Gulf Valve Supply', supplier_id: 's1', company: 'bv', status: 'pending', expected_date: '2026-12-20', reference: 'INV-778', notes: null, created_by: 'u1', created_at: new Date().toISOString(), updated_at: null, purchase_order_lines: [{ id: 'pol1', po_id: 'po1', product_id: 'p0', product_name: products[0].name, qty_ordered: 20, qty_received: 0, unit_price: 410 }] }];
  const activity_log = Array.from({ length: 12 }, (_, i) => ({ id: `a${i}`, user_id: 'u1', user_name: 'Rizwan Admin', user_role: 'admin', type: ['login', 'product_add', 'stock_transfer', 'po_create'][i % 4], details: ['Logged in', 'Added CS Gate Valve 2"', 'Transferred 5 × SS Elbow', 'PO PO-BV-2026-0001'][i % 4], company: 'bv', product_id: null, ref_id: null, created_at: new Date(now - i * 3600e3).toISOString() }));
  return { products, stock_movements, quotations, settings, profiles, customers, suppliers, supplier_products, purchase_orders, activity_log, invoices: [], enquiries: [], rfqs: [], chat_rooms: [{ id: 'r1', kind: 'channel', name: 'General', is_public: true, min_role: 'viewer', last_message_at: null, last_message_preview: null, created_at: '2026-01-01T00:00:00Z', chat_members: [{ user_id: 'u1', last_read_at: null, muted: false }] }], chat_messages: [], chat_members: [], product_documents: [], photo_library: [], quotation_lines: [], purchase_order_lines: [], doc_counters: [] };
}

export function sessionStorageEntry(uid = 'u1') {
  const exp = Math.floor(Date.now() / 1000) + 3600 * 24;
  const user = { id: uid, aud: 'authenticated', role: 'authenticated', email: 'admin@example.com', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' };
  const token = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: uid, exp, role: 'authenticated', aud: 'authenticated', email: user.email, session_id: 's' })}.sig`;
  return { key: `sb-${REF}-auth-token`, value: JSON.stringify({ access_token: token, refresh_token: 'r', expires_at: exp, expires_in: 86400, token_type: 'bearer', user }) };
}

/** Very small PostgREST emulation: eq/in/gte filters, order, range, single, insert/update/delete/upsert. */
export async function installMock(page, db, opts = {}) {
  const writes = [];
  if (opts.loggedIn !== false) {
    const s = sessionStorageEntry(opts.user);
    await page.addInitScript(([k, v]) => { try { localStorage.setItem(k, v); } catch (e) {} }, [s.key, s.value]);
  }
  await page.route(/supabase\.co\/auth\/v1\/.*/, async (route) => {
    const url = route.request().url();
    if (url.includes('/token')) {
      const s = JSON.parse(sessionStorageEntry().value);
      return route.fulfill({ json: s });
    }
    if (url.includes('/user')) return route.fulfill({ json: JSON.parse(sessionStorageEntry(opts.user).value).user });
    if (url.includes('/logout')) return route.fulfill({ status: 204, body: '' });
    if (url.includes('/signup')) return route.fulfill({ json: { user: { id: 'new' + Date.now(), email: 'x' }, session: null } });
    return route.fulfill({ json: {} });
  });
  await page.route(/supabase\.co\/storage\/v1\/.*/, (route) => route.fulfill({ json: { Key: 'x' } }));
  await page.route(/supabase\.co\/rest\/v1\/.*/, async (route) => {
    const req = route.request();
    const u = new URL(req.url());
    const table = u.pathname.split('/rest/v1/')[1];
    if (opts.missing?.includes(table)) return route.fulfill({ status: 404, json: { code: 'PGRST205', message: `Could not find the table 'public.${table}' in the schema cache` } });
    const rows = (db[table] ||= []);
    const method = req.method();
    const filters = [...u.searchParams.entries()].filter(([k]) => !['select', 'order', 'limit', 'offset', 'on_conflict', 'columns'].includes(k));
    const match = (r) => filters.every(([k, v]) => {
      const [op, ...rest] = v.split('.'); const val = rest.join('.');
      if (op === 'eq') return String(r[k]) === val;
      if (op === 'neq') return String(r[k]) !== val;
      if (op === 'gte') return String(r[k]) >= val;
      if (op === 'lte') return String(r[k]) <= val;
      if (op === 'in') return val.replace(/^\(|\)$/g, '').split(',').map((x) => x.replace(/"/g, '')).includes(String(r[k]));
      if (op === 'not' && val === 'is.null') return r[k] != null;
      if (op === 'not' && val.startsWith('in.')) return !val.slice(3).replace(/^\(|\)$/g, '').split(',').map((x) => x.replace(/"/g, '')).includes(String(r[k]));
      if (op === 'is') return val === 'null' ? r[k] == null : true;
      return true;
    });
    const single = (req.headers()['accept'] || '').includes('vnd.pgrst.object');
    const respond = (data) => {
      if (single) return data.length ? route.fulfill({ json: data[0] }) : route.fulfill({ status: 406, json: { code: 'PGRST116', message: 'no rows' } });
      return route.fulfill({ json: data, headers: { 'content-range': `0-${Math.max(0, data.length - 1)}/${data.length}` } });
    };
    if (method === 'GET' || method === 'HEAD') {
      let out = rows.filter(match);
      const order = u.searchParams.get('order');
      if (order) {
        const keys = order.split(',').map((o) => o.split('.'));
        // like Postgres, rows that tie on every sort key come back in any order unless the sort ends on a unique id
        const tie = keys.at(-1)[0] === 'id' ? () => 0 : (() => { const r = new Map(); return (a, b) => { for (const x of [a, b]) if (!r.has(x)) r.set(x, Math.random()); return r.get(a) - r.get(b); }; })();
        out = [...out].sort((a, b) => { for (const [col, dir] of keys) { const c = (String(a[col]) < String(b[col]) ? -1 : String(a[col]) > String(b[col]) ? 1 : 0) * (dir === 'desc' ? -1 : 1); if (c) return c; } return tie(a, b); });
      }
      const range = req.headers()['range'];
      const off = parseInt(u.searchParams.get('offset') || '0'); const lim = u.searchParams.get('limit');
      if (range) { const [a, b] = range.split('-').map(Number); out = out.slice(a, b + 1); }
      else if (lim) out = out.slice(off, off + parseInt(lim));
      if (table === 'product_documents') out = out.map((d) => ({ ...d, products: { name: db.products.find((p) => p.id === d.product_id)?.name } }));
      return respond(out);
    }
    const body = req.postData() ? JSON.parse(req.postData()) : null;
    writes.push({ method, table, body, query: u.search });
    if (method === 'POST') {
      const list = (Array.isArray(body) ? body : [body]).map((r) => ({ id: r.id || `${table}_${Math.random().toString(36).slice(2, 9)}`, created_at: new Date().toISOString(), ...r }));
      const conflict = u.searchParams.get('on_conflict');
      for (const r of list) {
        const key = conflict || 'id';
        const i = rows.findIndex((x) => x[key] === r[key] && (conflict || r.id));
        if ((req.headers()['prefer'] || '').includes('merge-duplicates') && i >= 0) rows[i] = { ...rows[i], ...r }; else rows.push(r);
      }
      if (table === 'rpc') return route.fulfill({ json: null });
      return respond(list);
    }
    if (method === 'PATCH') { const hit = rows.filter(match); hit.forEach((r) => Object.assign(r, body)); return respond(hit); }
    if (method === 'DELETE') { const keep = rows.filter((r) => !match(r)); const gone = rows.length - keep.length; db[table] = keep; return respond(Array(gone).fill({})); }
    return route.fulfill({ json: [] });
  });
  await page.route(/supabase\.co\/rest\/v1\/rpc\/.*/, async (route) => {
    const fn = route.request().url().split('/rpc/')[1];
    if (fn.startsWith('next_doc_no')) { const b = JSON.parse(route.request().postData() || '{}'); db._seq = (db._seq || 0) + 1; return route.fulfill({ json: `${b.p_prefix}-${String(db._seq).padStart(4, '0')}` }); }
    if (fn.startsWith('chat_unread') || fn.startsWith('chat_search')) return route.fulfill({ json: [] });
    // Same rules as migration 013; logged as the product PATCH + movement POST the database would make.
    const b = JSON.parse(route.request().postData() || '{}');
    const adjust = (company, delta, set, type, notes) => {
      const p = (db.products || []).find((x) => x.id === b.p_product);
      if (!p) throw new Error('Product not found');
      const col = `qty_${company}`, old = Number(p[col] || 0), next = set ?? old + delta, d = next - old;
      if (next < 0) throw new Error(`Only ${old} in stock`);
      if (!d) return next;
      p[col] = next;
      writes.push({ method: 'PATCH', table: 'products', body: { [col]: next }, query: `?id=eq.${p.id}` });
      const m = { id: `mv_${Math.random().toString(36).slice(2, 9)}`, product_id: p.id, type: type ?? (d > 0 ? 'in' : 'out'), company, qty: Math.abs(d), qty_change: d, reference: b.p_reference ?? null,
        notes: set == null ? notes ?? null : [notes, `Set to ${set} (was ${old})`].filter(Boolean).join(' · '), created_at: new Date().toISOString() };
      (db.stock_movements ||= []).push(m); writes.push({ method: 'POST', table: 'stock_movements', body: m, query: '' });
      return next;
    };
    try {
      if (fn.startsWith('adjust_stock')) return route.fulfill({ json: adjust(b.p_company, b.p_delta, b.p_set, b.p_type, b.p_notes) });
      if (fn.startsWith('receive_stock')) { // migration 016: add + log with heat number and MTC
        if (!(b.p_qty > 0)) throw new Error('Quantity must be more than 0');
        adjust(b.p_company, b.p_qty, null, 'in', b.p_notes);
        const m = db.stock_movements.at(-1); m.heat_no = b.p_heat_no?.trim() || null; m.mtc_doc_id = b.p_mtc_doc || null;
        return route.fulfill({ json: m.id });
      }
      if (fn.startsWith('receive_po_line')) { // migration 023: stock, line and order together, never more than ordered
        const po = (db.purchase_orders || []).find((o) => (o.purchase_order_lines || []).some((l) => l.id === b.p_line)); if (!po) throw new Error('Purchase order line not found');
        const l = po.purchase_order_lines.find((x) => x.id === b.p_line), left = l.qty_ordered - (l.qty_received || 0);
        if (b.p_qty > left) throw new Error(`Only ${left} still to receive`);
        b.p_product = l.product_id; b.p_reference = po.po_no; adjust(po.company, b.p_qty, null, 'in', `PO receipt · ${po.supplier || ''}`);
        const m = db.stock_movements.at(-1); m.heat_no = b.p_heat_no?.trim() || null; m.mtc_doc_id = b.p_mtc_doc || null;
        l.qty_received = (l.qty_received || 0) + b.p_qty;
        po.status = po.purchase_order_lines.every((x) => (x.qty_received || 0) >= x.qty_ordered) ? 'received' : 'partial';
        return route.fulfill({ json: po.status });
      }
      if (fn.startsWith('zero_all_stock')) { // migration 018: admins only; each non-zero quantity logged, then set to 0
        const held = (db.products || []).filter((p) => ['bv', 'is', 'sw'].some((c) => Number(p[`qty_${c}`] || 0) !== 0));
        if (b.p_check) return route.fulfill({ json: held.length });
        if (db.profiles?.[0]?.role !== 'admin') throw new Error('Only an admin can reset all stock');
        for (const p of held) for (const c of ['bv', 'is', 'sw']) { const q = Number(p[`qty_${c}`] || 0); if (!q) continue;
          const m = { id: `mv_${Math.random().toString(36).slice(2, 9)}`, product_id: p.id, type: 'adjustment', company: c, qty: Math.abs(q), qty_change: -q, reference: b.p_reference ?? null, notes: `Reset to 0 for stock take (was ${q})`, created_at: new Date().toISOString() };
          (db.stock_movements ||= []).push(m); writes.push({ method: 'POST', table: 'stock_movements', body: m, query: '' }); p[`qty_${c}`] = 0; }
        return route.fulfill({ json: held.length });
      }
      if (fn.startsWith('issue_invoice')) { // migration 020: number, invoice and stock together, or nothing
        const inv = { ...b.p_invoice }, lines = inv.lines || [], co = b.p_deduct;
        if (co) for (const l of lines) { const p = (db.products || []).find((x) => x.id === l.product_id), q = Math.round(Number(l.qty) || 0);
          if (p && q > 0 && Number(p[`qty_${co}`] || 0) < q) throw new Error(`Only ${Number(p[`qty_${co}`] || 0)} in stock`); }
        db._seq = (db._seq || 0) + 1;
        Object.assign(inv, { id: `inv_${Math.random().toString(36).slice(2, 9)}`, inv_no: `INV-${inv.company.toUpperCase()}-${new Date().getFullYear()}-${String(db._seq).padStart(4, '0')}`, status: 'issued', stock_deducted: !!co, created_at: new Date().toISOString() });
        (db.invoices ||= []).push(inv); writes.push({ method: 'POST', table: 'invoices', body: inv, query: '' });
        if (co) for (const l of lines) { const q = Math.round(Number(l.qty) || 0); if (l.product_id && q > 0) { b.p_product = l.product_id; b.p_reference = inv.inv_no; adjust(co, -q, null, 'out', `Invoice to ${inv.client ?? ''}`); } }
        const qt = (db.quotations || []).find((x) => x.id === inv.quotation_id); if (qt) qt.status = 'accepted';
        return route.fulfill({ json: inv });
      }
      if (fn.startsWith('void_invoice')) { // migration 022: admins only; puts back the stock the invoice took
        if (db.profiles?.[0]?.role !== 'admin') throw new Error('Only an admin can void an invoice');
        const inv = (db.invoices || []).find((x) => x.id === b.p_id); if (!inv) throw new Error('Invoice not found');
        if (inv.status === 'void') throw new Error(`Invoice ${inv.inv_no} is already void`);
        inv.status = 'void'; writes.push({ method: 'PATCH', table: 'invoices', body: { status: 'void' }, query: `?id=eq.${inv.id}` });
        let back = 0;
        if (inv.stock_deducted) for (const m of (db.stock_movements || []).filter((x) => x.reference === inv.inv_no && x.type === 'out')) {
          b.p_product = m.product_id; b.p_reference = inv.inv_no; adjust(m.company, -m.qty_change, null, 'in', `Invoice ${inv.inv_no} voided`); back -= m.qty_change; }
        return route.fulfill({ json: back });
      }
      if (fn.startsWith('transfer_stock')) { adjust(b.p_from, -b.p_qty, null, 'transfer', b.p_notes); adjust(b.p_to, b.p_qty, null, 'transfer', b.p_notes); return route.fulfill({ json: null }); }
    } catch (e) { return route.fulfill({ status: 400, json: { code: 'P0001', message: e.message } }); }
    if (fn.startsWith('product_sheet')) { // same whitelist as migration 015
      const { p_id } = JSON.parse(route.request().postData() || '{}');
      const p = (db.products || []).find((x) => x.id === p_id && !x.archived_at);
      if (!p) return route.fulfill({ json: null });
      const pick = ['id', 'name', 'code', 'brand', 'model_number', 'category', 'sub_type', 'material', 'size', 'unit', 'description', 'short_description', 'pressure_rating', 'connection_type', 'end_connection', 'standard', 'coating', 'origin', 'specs', 'photo_url'];
      return route.fulfill({ json: { ...Object.fromEntries(pick.map((k) => [k, p[k] ?? null])), price: p.show_price === false ? null : p.price, in_stock: (p.qty_bv || 0) + (p.qty_is || 0) + (p.qty_sw || 0) > 0,
        images: (db.product_images || []).filter((i) => i.product_id === p.id).map((i) => ({ file_url: i.file_url, kind: i.kind })),
        documents: (db.product_documents || []).filter((d) => d.product_id === p.id && ['datasheet', 'certificate'].includes(d.type)).map((d) => ({ name: d.name, type: d.type, file_url: d.file_url })) } });
    }
    return route.fulfill({ json: null });
  });
  return writes;
}
