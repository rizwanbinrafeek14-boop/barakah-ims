// End-to-end flows against the mocked Supabase. Run: node e2e/flows.mjs  (needs `vite preview` on :4173)
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { fixtures, installMock } from './mock.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');
const BASE = process.env.BASE || 'http://localhost:4173';

const browser = await chromium.launch({ args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
let failures = 0;
async function flow(name, fn, opts = {}) {
  const ctx = await browser.newContext({ permissions: ['microphone'], ...(opts.touch && { isMobile: true, hasTouch: true }), viewport: opts.phone ? { width: 390, height: 844 } : { width: 1366, height: 860 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const db = fixtures(60);
  const writes = await installMock(page, db, opts.mock || {});
  try {
    await fn({ page, db, writes });
    assert.deepEqual(errors, [], 'page errors');
    console.log('✓', name);
  } catch (e) {
    failures++;
    console.log('✗', name, '\n   ', e.message.split('\n').slice(0, 6).join('\n    '));
    await page.screenshot({ path: `/tmp/claude-0/-home-user-barakah-ims/fde53505-8fa1-5cd1-9321-6a4677e61432/scratchpad/fail-${name.replace(/\W+/g, '_')}.png` }).catch(() => {});
  }
  await ctx.close();
}
const w = (writes, table, method) => writes.filter((x) => x.table === table && (!method || x.method === method));

/** A photo of a typed enquiry. */
async function enquiryPhoto(page) {
  const p = await page.context().newPage();
  await p.setContent('<body style="margin:40px;font:28px Arial;background:#fff"><p>1. Gate valve 4 inch 150# CS flanged - 6 NOS</p><p>2. Gasket spiral wound 4 inch 150# - 12 PCS</p><p>3. Pipe seamless 6 inch SCH40 - 20 MTR</p></body>');
  const buffer = await p.screenshot(); await p.close();
  return { name: 'enq.png', mimeType: 'image/png', buffer };
}

await flow('login screen signs in', async ({ page, writes }) => {
  await page.goto(BASE + '/');
  await page.getByLabel('Email').fill('admin@example.com');
  await page.locator('input[type=password]').fill('secret123');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByText('Units in stock').waitFor();
  assert.ok(w(writes, 'profiles', 'PATCH').some((x) => x.body.last_login), 'last login saved');
}, { mock: { loggedIn: false } });

await flow('add product with opening stock', async ({ page, writes }) => {
  await page.goto(BASE + '/products/new?full=1');
  await page.getByLabel('Product name').fill('CS Gate Valve 2" 150# test');
  await page.getByLabel('Opening stock · Barakah Valves').fill('12');
  await page.getByRole('button', { name: 'Add product' }).last().click();
  await page.getByText('Product added').waitFor();
  const ins = w(writes, 'products', 'POST')[0];
  assert.equal(ins.body.name, 'CS Gate Valve 2" 150# test'); assert.equal(Number(ins.body.qty_bv), 12);
  const mv = w(writes, 'stock_movements', 'POST')[0];
  assert.ok(mv, 'opening stock movement'); assert.equal(mv.body[0].qty, 12); assert.equal(mv.body[0].qty_change, 12);
});

await flow('add products line by line: shared family, names and codes filled in, opening stock logged', async ({ page, writes, db }) => {
  await page.goto(BASE + '/products/new');
  await page.getByLabel('Sub-category (family)').fill('Zeta Valve');
  await page.getByLabel('Size, line 1').fill('2"');
  await page.getByLabel('Stock at Barakah Valves, line 1').fill('7');
  await page.getByLabel('Price, line 2').press('Tab'); // nothing typed on line 2 yet
  await page.getByLabel('Size, line 2').fill('3"');
  await page.getByLabel('Product name, line 2').fill('Zeta special valve');
  await page.getByLabel('Size, line 3').press('Enter'); // Enter on the last line adds a 4th
  await page.getByLabel('Size, line 4').waitFor();
  assert.equal(await page.getByLabel('Product name, line 1').inputValue(), 'CS Zeta Valve 2"');
  const code1 = await page.getByLabel('Item code, line 1').inputValue();
  assert.equal(code1, 'CSZETA2-001');
  assert.equal(await page.getByLabel(/Stock at Iron Spring/).count(), 0, 'opening stock only at Barakah Valves');
  // a name that already exists is stopped
  await page.getByLabel('Product name, line 3').fill(db.products[0].name);
  await page.getByText('A product with this name already exists').waitFor();
  assert.ok(await page.getByRole('button', { name: /^Save 3 products$/ }).first().isDisabled());
  await page.getByLabel('Remove line 3').click();
  await page.getByRole('button', { name: /^Save 2 products$/ }).first().click();
  await page.getByText('2 product(s) added').waitFor();
  const ins = w(writes, 'products', 'POST').map((x) => x.body);
  assert.deepEqual(ins.map((b) => b.name), ['CS Zeta Valve 2"', 'Zeta special valve']);
  assert.ok(ins.every((b) => b.category === 'Valves' && b.sub_type === 'Zeta Valve' && b.unit === 'PCS' && b.qty_is === 0 && b.qty_sw === 0));
  assert.equal(ins[0].code, code1); assert.equal(Number(ins[0].qty_bv), 7);
  const mv = w(writes, 'stock_movements', 'POST');
  assert.equal(mv.length, 1); assert.equal(mv[0].body[0].qty, 7);
});

await flow('edit product keeps category & unit; images added before old ones go', async ({ page, writes, db }) => {
  const p = db.products.find((x) => x.category === 'Pipes & Tubes');
  db.product_images = [{ id: 'old1', product_id: p.id, file_url: 'https://x/old.jpg', kind: 'gallery', sort: 0 }];
  await page.goto(BASE + `/products/${p.id}/edit`);
  await page.getByRole('button', { name: 'Save changes' }).last().waitFor();
  p.qty_bv = 3; // sold by someone else while the page was open
  await page.getByRole('button', { name: 'Save changes' }).last().click();
  await page.getByText('Product saved').waitFor();
  const up = w(writes, 'products', 'PATCH')[0];
  assert.equal(up.body.category, 'Pipes & Tubes'); assert.equal(up.body.unit, 'MTR');
  assert.ok(!('qty_bv' in up.body) && !('qty_is' in up.body) && !('qty_sw' in up.body), 'an edit never writes stock');
  assert.equal(p.qty_bv, 3, 'the sale is kept');
  const img = writes.filter((x) => x.table === 'product_images').map((x) => x.method);
  assert.deepEqual(img, ['POST', 'DELETE'], 'insert first, then delete');
  assert.deepEqual(db.product_images.map((x) => x.file_url), ['https://x/old.jpg'], 'one row left, same image');
});

await flow('a card slides through its products\' pictures and shows stock per store', async ({ page, db }) => {
  const [a, b] = db.products.filter((x) => x.unit === 'PCS');
  Object.assign(a, { name: 'ZETA 45 Elbow BMI', sub_type: '45° Elbow', brand: 'BMI', qty_bv: 100, qty_is: 0, qty_sw: 50 });
  Object.assign(b, { name: 'ZETA 45 Elbow GMI', sub_type: 'Street Elbow', brand: 'GMI', qty_bv: 20, qty_is: 0, qty_sw: 30 });
  db.product_images = [{ id: 'i1', product_id: a.id, file_url: 'https://x/a1.jpg', kind: 'gallery', sort: 0 }, { id: 'i2', product_id: a.id, file_url: 'https://x/a2.jpg', kind: 'gallery', sort: 1 },
    { id: 'i3', product_id: b.id, file_url: 'https://x/b1.jpg', kind: 'gallery', sort: 0 }];
  a.card_id = a.id; b.card_id = a.id; // on one card (the card's own window is tested below)
  await page.goto(BASE + '/products?q=zeta');
  await page.getByRole('button', { name: 'Picture 3 of 3' }).waitFor(); // two of BMI, one of GMI, on one card
  await page.getByRole('button', { name: '200 PCS · 2 Stores' }).click();
  const dlg = page.getByRole('dialog', { name: '45° Elbow' });
  await dlg.getByText('None here · 120 at Barakah Valves').waitFor();
  await dlg.getByText('200 PCS', { exact: true }).last().waitFor();
  assert.equal(await dlg.getByRole('row').count(), 3, 'header + both variants');
});

await flow('admin adds materials: in Settings, and from Add products with "Add to list"', async ({ page, db }) => {
  await page.goto(BASE + '/settings?tab=catalogue');
  await page.getByLabel('New material').fill('Duplex 2205');
  await page.getByRole('button', { name: 'Add material' }).click();
  await page.getByText('Material added: Duplex 2205').waitFor();
  assert.deepEqual(JSON.parse(db.settings.find((r) => r.key === 'materials').value), ['Duplex 2205']);
  await page.getByRole('checkbox', { name: 'Duplex 2205 Valves' }).waitFor(); // a row in the category table too
  await page.goto(BASE + '/catalogue');
  await page.getByRole('link', { name: /Duplex 2205/ }).waitFor();
  await page.goto(BASE + '/products/new');
  const mat = page.locator('select').filter({ has: page.locator('option[value="__other"]') });
  await mat.selectOption('Duplex 2205');
  await mat.selectOption('__other');
  await page.getByPlaceholder('Type the material, e.g. Duplex').fill('Inconel');
  await page.getByRole('button', { name: 'Add to list' }).click();
  await page.getByText('Inconel added to the materials').waitFor();
  assert.equal(await mat.inputValue(), 'Inconel', 'back to the list with the new material picked');
  assert.deepEqual(JSON.parse(db.settings.find((r) => r.key === 'materials').value), ['Duplex 2205', 'Inconel']);
});

await flow('Add sizes from a card opens the line page filled in; new lines join the card', async ({ page, writes, db }) => {
  const [a, b] = db.products.filter((x) => x.unit === 'PCS');
  for (const [p, n, c] of [[a, 'ZETA Coupling 1"', 'BIZC150-007'], [b, 'ZETA Coupling 2"', 'BIZC150-004']]) Object.assign(p, { name: n, code: c, sub_type: 'ZETA Coupling', category: 'Fittings', material: 'BMI', card_id: a.id });
  await page.goto(BASE + '/products?q=zeta');
  await page.getByRole('button', { name: 'ZETA Coupling', exact: true }).click();
  await page.getByRole('dialog', { name: 'ZETA Coupling' }).getByRole('button', { name: 'Add sizes' }).click();
  await page.waitForURL(/\/products\/new$/);
  assert.equal(await page.getByLabel('Sub-category (family)').inputValue(), 'ZETA Coupling');
  await page.getByText('Adds to the existing ZETA Coupling (2 products)').waitFor();
  const mat = page.locator('select').filter({ has: page.locator('option[value="__other"]') });
  assert.equal(await mat.inputValue(), 'BMI');
  assert.ok(await mat.locator('option').count() >= 12, 'every material offered, not only the typed one');
  await page.getByLabel('Size, line 1').fill('3"');
  assert.equal(await page.getByLabel('Item code, line 1').inputValue(), 'BIZC150-008', 'continues the family code sequence');
  await page.getByLabel('Opening stock at').selectOption('is');
  await page.getByLabel('Stock at Iron Spring, line 1').fill('5');
  await page.getByRole('button', { name: /^Save 1 product$/ }).first().click();
  await page.getByText('1 product(s) added').waitFor();
  const ins = w(writes, 'products', 'POST')[0].body;
  assert.deepEqual([ins.code, ins.qty_bv, ins.qty_is, ins.qty_sw].map(String), ['BIZC150-008', '0', '5', '0'], 'opening stock at the picked company');
  assert.equal(w(writes, 'stock_movements', 'POST')[0].body[0].company, 'is');
  assert.equal(ins.name, 'BMI ZETA Coupling 3"'); assert.equal(ins.sub_type, 'ZETA Coupling'); assert.equal(ins.card_id, a.id); assert.equal(ins.material, 'BMI');
});

await flow('+ on a family in the products list opens the line page filled in', async ({ page, writes, db }) => {
  const [a, b] = db.products.filter((x) => x.unit === 'PCS');
  for (const [p, n, sz] of [[a, 'CPVC ZETA BUSH 1"', '1"'], [b, 'CPVC ZETA BUSH 2"', '2"']]) Object.assign(p, { name: n, size: sz, sub_type: 'Bush', category: 'Fittings', material: 'CPVC', card_id: null });
  await page.addInitScript(() => localStorage.setItem('bims_inv_view2', 'list'));
  await page.goto(BASE + '/products?q=zeta');
  await page.getByRole('button', { name: 'Add sizes to BUSH' }).click();
  await page.waitForURL(/\/products\/new$/);
  assert.equal(await page.getByLabel('Sub-category (family)').inputValue(), 'Bush');
  await page.getByLabel('Size, line 1').fill('3"');
  assert.equal(await page.getByLabel('Product name, line 1').inputValue(), 'CPVC BUSH 3"', 'named like the list family');
  await page.getByRole('button', { name: /^Save 1 product$/ }).first().click();
  await page.getByText('1 product(s) added').waitFor();
  const ins = w(writes, 'products', 'POST')[0].body;
  assert.deepEqual([ins.name, ins.sub_type, ins.material, ins.category, ins.unit], ['CPVC BUSH 3"', 'Bush', 'CPVC', 'Fittings', 'PCS']);
});

await flow('list: product → brand → schedule → sizes; every product listed once', async ({ page, db }) => {
  const items = db.products.filter((x) => x.unit === 'PCS').slice(0, 4);
  ['S/40 BW 2"X1"', 'S/40 BW 3"X2"', 'S/80 BW 2"X1"', 'S/XXS BW 6"X5"'].forEach((n, i) => Object.assign(items[i], { name: `CS CON RED ${n}`, size: null, brand: 'ZETA', material: 'CS', category: 'Fittings', card_id: null, sub_type: null }));
  await page.addInitScript(() => localStorage.setItem('bims_inv_view2', 'list'));
  await page.goto(BASE + '/products');
  await page.getByRole('heading', { name: 'CS', exact: true }).waitFor(); // a heading per material
  assert.equal(await page.getByText(items[0].name).count(), 0, 'closed to begin with');
  await page.getByText('CON RED', { exact: true }).click();
  await page.getByText(items[3].name).waitFor();
  for (const p of items) assert.equal(await page.getByText(p.name, { exact: true }).count(), 1, `${p.name} once`);
  await page.getByText('CON RED', { exact: true }).click();
  await page.getByText(items[0].name).waitFor({ state: 'detached' });
});

await flow('quotation: a typed line without a quantity is refused, and a retry does not make a second quotation', async ({ page, db, writes }) => {
  await page.goto(BASE + '/quotations?new=1');
  const dlg = page.getByRole('dialog');
  await dlg.getByPlaceholder('Company or person').fill('Retry Co');
  await dlg.getByPlaceholder('Search product or type a description').fill('Special item');
  await dlg.getByLabel('Unit price').fill('10');
  await dlg.getByLabel('Qty').fill('0');
  await dlg.getByRole('button', { name: 'Save draft' }).click();
  await page.getByText(/needs a quantity above 0/).waitFor();
  assert.equal(w(writes, 'quotations', 'POST').length, 0);
  await dlg.getByLabel('Qty').fill('2');
  let fail = true;
  await page.route(/rest\/v1\/quotation_lines/, (route) => (fail && route.request().method() === 'POST' ? route.fulfill({ status: 500, json: { message: 'connection lost' } }) : route.fallback()));
  await dlg.getByRole('button', { name: 'Save draft' }).click();
  await page.getByText('Could not save quotation').waitFor();
  fail = false;
  await dlg.getByRole('button', { name: 'Save draft' }).click();
  await dlg.waitFor({ state: 'detached' });
  assert.equal(db.quotations.filter((q) => q.client === 'Retry Co').length, 1);
});

await flow('No photo filter; one photo for a whole family, and for selected products', async ({ page, db }) => {
  const [a, b, d, c] = db.products.filter((x) => x.unit === 'PCS');
  const set = (p, name, photo) => Object.assign(p, { name, material: 'CPVC', category: 'Fittings', sub_type: null, card_id: null, photo_url: photo });
  set(a, 'CPVC ZETA TEE 1"', null); set(b, 'CPVC ZETA TEE 2"', null); set(d, 'CPVC ZETA TEE 3"', 'https://x/d.jpg'); set(c, 'CPVC ZETA ELBOW 1"', null);
  db.photo_library = [{ id: 'ph1', name: 'Tee pic', category: 'Products', file_url: 'https://x/tee.jpg', created_at: '2026-01-01T00:00:00Z' }];
  await page.addInitScript(() => localStorage.setItem('bims_inv_view2', 'list'));
  await page.goto(BASE + '/products?q=zeta');
  await page.getByLabel('No photo').check();
  await page.getByRole('button', { name: 'Photo for ZETA TEE' }).waitFor();
  assert.equal(await page.getByText(d.name).count(), 0, 'products with a photo are hidden');
  await page.getByRole('button', { name: 'Photo for ZETA TEE' }).click();
  const dlg = page.getByRole('dialog', { name: 'Photo · ZETA TEE' });
  await dlg.getByText('For 2 products').waitFor();
  await dlg.getByRole('button', { name: 'Use Tee pic' }).click();
  await page.getByText('Photo assigned to 2 products').waitFor();
  assert.deepEqual([a.photo_url, b.photo_url, d.photo_url], ['https://x/tee.jpg', 'https://x/tee.jpg', 'https://x/d.jpg'], 'the one that had a photo keeps it');
  // a product on its own: Select → Assign photo
  await page.getByRole('button', { name: 'Select', exact: true }).first().click();
  await page.getByText(c.name).click();
  await page.getByRole('button', { name: 'Assign photo' }).click();
  await page.getByRole('dialog', { name: 'Photo · 1 selected' }).getByRole('button', { name: 'Use Tee pic' }).click();
  await page.getByText('Photo assigned to 1 product').waitFor();
  assert.equal(c.photo_url, 'https://x/tee.jpg');
});

await flow('admin adds and removes products on a card from its variants window', async ({ page, db }) => {
  const [a, b, c] = db.products.filter((x) => x.unit === 'PCS');
  Object.assign(a, { name: 'ZETA 45 Elbow BMI', sub_type: '45° Elbow', category: 'Fittings', brand: 'BMI' });
  Object.assign(b, { name: 'ZETA 45 Elbow GMI', sub_type: '45° Elbow', category: 'Fittings', brand: 'GMI' });
  Object.assign(c, { name: 'ZETA Tee KSB', sub_type: 'Tee', category: 'Fittings', brand: 'KSB' });
  await page.goto(BASE + '/products?q=zeta');
  await page.getByRole('button', { name: '45° Elbow', exact: true }).click();
  const dlg = page.getByRole('dialog', { name: '45° Elbow' });
  await dlg.getByRole('button', { name: 'Add products' }).click();
  await dlg.getByLabel('Search similar products').fill('zeta tee');
  await dlg.getByRole('button', { name: new RegExp(c.name) }).getByText('Card: Tee').waitFor(); // its current sub-category
  await dlg.getByRole('button', { name: new RegExp(c.name) }).click();
  await page.getByText(`${c.name} added to this card`).waitFor();
  await dlg.getByRole('button', { name: `Remove ${c.name} from this card` }).waitFor();
  assert.ok(a.card_id && a.card_id === b.card_id && b.card_id === c.card_id, 'all three on one card');
  await dlg.getByRole('button', { name: `Remove ${b.name} from this card` }).click();
  await page.getByText(`${b.name} taken off this card`).waitFor();
  assert.equal(b.card_id, b.id, 'its own card, so it is not grouped back');
  assert.equal(await dlg.getByText(b.name, { exact: true }).count(), 0, 'gone from the window');
  assert.equal(a.card_id, c.card_id);
  await dlg.getByRole('button', { name: 'Rename sub-category' }).click();
  await page.getByLabel('Sub-category name').fill('ZETA Elbows'); // the window's title is the field now
  await page.getByLabel('Sub-category name').press('Enter');
  await page.getByText('Renamed to “ZETA Elbows”').waitFor();
  await page.getByRole('dialog', { name: 'ZETA Elbows' }).waitFor();
  assert.equal(a.sub_type, 'ZETA Elbows'); assert.equal(c.sub_type, 'ZETA Elbows'); assert.equal(b.sub_type, '45° Elbow', 'removed one keeps its own');
});

await flow('admin makes a product card: names the sub-category and picks products', async ({ page, db }) => {
  const a = db.products.find((x) => x.category === 'Valves'), b = db.products.find((x) => x.category === 'Flanges');
  a.name = 'ZETA Gate Valve 2"'; b.name = 'ZETA Blind Flange 2"';
  await page.goto(BASE + '/products');
  await page.getByRole('button', { name: 'Make product card' }).click();
  const dlg = page.getByRole('dialog', { name: 'Make product card' });
  await dlg.getByLabel('Card name (sub-category)').fill('ZETA Set');
  await dlg.getByLabel('Search similar products').fill('0'); // matches most codes: more than one page
  await dlg.getByRole('button', { name: /^Show 30 more · \d+ left$/ }).click();
  assert.ok(await dlg.getByRole('button', { name: /^Show \d+ more/ }).count() <= 1);
  await dlg.getByLabel('Search similar products').fill('zeta');
  await dlg.getByRole('button', { name: new RegExp(a.name.replace('"', '')) }).click();
  await dlg.getByRole('button', { name: new RegExp(b.name.replace('"', '')) }).click();
  await dlg.getByRole('button', { name: 'Make card · 2' }).click();
  await page.getByText('Card “ZETA Set” made').waitFor();
  const card = page.getByRole('dialog', { name: 'ZETA Set' });
  await card.getByText(a.name, { exact: true }).waitFor(); await card.getByText(b.name, { exact: true }).waitFor();
  assert.equal(a.sub_type, 'ZETA Set'); assert.equal(b.sub_type, 'ZETA Set');
  assert.equal(a.card_id, a.id); assert.equal(b.card_id, a.id, 'other category joins through the link');
});

await flow('admin selects products on a card and moves them to another card', async ({ page, db }) => {
  const [a, b, x, c] = db.products.filter((p) => p.unit === 'PCS');
  Object.assign(a, { name: 'ZETA Elbow A', sub_type: 'ZETA Elbow', category: 'Fittings' });
  Object.assign(b, { name: 'ZETA Elbow B', sub_type: 'ZETA Elbow', category: 'Fittings' });
  Object.assign(x, { name: 'ZETA Elbow X', sub_type: 'ZETA Elbow', category: 'Fittings' });
  Object.assign(c, { name: 'ZETA Tee C', sub_type: 'ZETA Tee', category: 'Valves' });
  db.photo_library = [{ id: 'ph1', name: 'Elbow pic', category: 'Products', file_url: 'https://x/elbow.jpg', created_at: '2026-01-01T00:00:00Z' }];
  db.product_images = [{ id: 'g1', product_id: a.id, file_url: 'https://x/old.jpg', kind: 'gallery', sort: 0, photo_id: null }];
  await page.goto(BASE + '/products?q=zeta');
  await page.getByRole('button', { name: 'ZETA Elbow', exact: true }).click();
  const dlg = page.getByRole('dialog', { name: 'ZETA Elbow' });
  await dlg.getByRole('button', { name: 'Select', exact: true }).click();
  await dlg.getByLabel(`Select ${a.name}`).check(); await dlg.getByLabel(`Select ${x.name}`).check();
  await dlg.getByRole('button', { name: 'Assign photo' }).click();
  await dlg.getByRole('button', { name: 'Use Elbow pic' }).click();
  await page.getByText('Photo assigned to 2 products').waitFor();
  assert.equal(a.photo_url, 'https://x/elbow.jpg'); assert.equal(x.photo_url, 'https://x/elbow.jpg');
  const gal = (id) => db.product_images.filter((i) => i.product_id === id).sort((p, q) => p.sort - q.sort).map((i) => i.file_url);
  assert.deepEqual(gal(a.id), ['https://x/elbow.jpg', 'https://x/old.jpg'], 'new main first, old kept behind');
  assert.deepEqual(gal(x.id), ['https://x/elbow.jpg']);
  await dlg.getByRole('button', { name: 'Select', exact: true }).click();
  await dlg.getByLabel(`Select ${b.name}`).check();
  await dlg.getByRole('button', { name: 'Move to card…' }).click();
  await dlg.getByLabel('Search cards').fill('zeta tee');
  await dlg.getByRole('button', { name: /ZETA Tee/ }).click();
  await page.getByText('Moved 1 to “ZETA Tee”').waitFor();
  assert.equal(b.sub_type, 'ZETA Tee'); assert.ok(b.card_id && b.card_id === c.card_id, 'linked to the Tee card, across categories');
  assert.equal(await dlg.getByText(b.name, { exact: true }).count(), 0, 'gone from this card');
  await dlg.getByRole('button', { name: 'Select', exact: true }).click();
  await dlg.getByLabel(`Select ${x.name}`).check();
  await dlg.getByRole('button', { name: 'Take off card' }).click();
  await page.getByText('Took 1 off this card').waitFor();
  assert.equal(x.card_id, x.id);
});

await flow('stock transfer writes both legs', async ({ page, writes, db }) => {
  const p = db.products[5]; p.qty_bv = 50; p.qty_is = 0;
  await page.goto(BASE + '/movements');
  await page.getByRole('button', { name: /Transfer/ }).first().click();
  const dlg = page.getByRole('dialog');
  await dlg.getByPlaceholder('Search by name or code…').fill(p.code);
  await dlg.getByRole('button', { name: new RegExp(p.code) }).click();
  await dlg.getByLabel('Quantity').fill('20');
  await dlg.getByRole('button', { name: 'Transfer' }).click();
  await page.getByText(`20 × ${p.name}`).waitFor();
  assert.equal(p.qty_bv, 30); assert.equal(p.qty_is, 20);
  const mv = w(writes, 'stock_movements', 'POST').map((x) => x.body);
  assert.deepEqual(mv.map((m) => [m.company, m.qty_change]), [['bv', -20], ['is', 20]]);
});

await flow('quotation editor totals and save', async ({ page, writes }) => {
  await page.goto(BASE + '/quotations');
  await page.getByRole('button', { name: 'New quotation' }).click();
  const dlg = page.getByRole('dialog');
  await dlg.getByPlaceholder('Company or person').fill('Test Client LLC');
  await dlg.getByPlaceholder('Search product or type a description').fill('Custom fabricated spool');
  await dlg.getByLabel('Qty').fill('4');
  await dlg.getByLabel('Unit price').fill('250');
  await dlg.getByText('SAR 1,150.00').first().waitFor(); // 1000 + 15% VAT
  await dlg.getByRole('button', { name: 'Save draft' }).click();
  await page.getByText(/Quotation .* created/).waitFor();
  const q = w(writes, 'quotations', 'POST')[0].body;
  assert.equal(q.subtotal, 1000); assert.equal(q.vat, 150); assert.equal(q.total, 1150); assert.equal(q.status, 'draft');
  assert.match(q.quot_no, /^QT-BV-\d{4}-\d{4}$/);
  const l = w(writes, 'quotation_lines', 'POST')[0].body[0];
  assert.equal(l.custom_desc, 'Custom fabricated spool'); assert.equal(l.total, 1000);
});

await flow('quotation edit: new lines saved before old ones go; a failed save keeps the old lines', async ({ page, writes, db }) => {
  const q = db.quotations.find((x) => x.status === 'draft' || x.status === 'sent');
  db.quotation_lines = q.quotation_lines.map((l) => ({ ...l }));
  const openEditor = async () => {
    await page.goto(BASE + '/quotations?open=' + q.id);
    await page.getByRole('dialog').getByRole('button', { name: 'Actions' }).click();
    await page.getByRole('menuitem', { name: 'Edit' }).click();
    await page.getByLabel('Qty').first().fill('9');
  };
  // 1) the connection drops while the new lines are sent: the old lines stay
  await page.route(/rest\/v1\/quotation_lines/, (route) => (route.request().method() === 'POST' ? route.fulfill({ status: 500, json: { message: 'network lost' } }) : route.fallback()));
  await openEditor();
  await page.getByRole('button', { name: /Save/ }).last().click();
  await page.getByText(/network lost/).waitFor();
  assert.equal(w(writes, 'quotation_lines', 'DELETE').length, 0, 'old lines not deleted');
  assert.equal(db.quotation_lines.length, 3);
  await page.unroute(/rest\/v1\/quotation_lines/);
  // 2) a normal save: new lines in, then only the old ones out
  await openEditor();
  await page.getByRole('button', { name: /Save/ }).last().click();
  await page.getByText('Quotation updated').waitFor();
  const kinds = writes.filter((x) => x.table === 'quotation_lines').map((x) => x.method);
  assert.deepEqual(kinds.slice(-2), ['POST', 'DELETE']);
  assert.match(w(writes, 'quotation_lines', 'DELETE')[0].query, /id=not\.in/);
  assert.equal(db.quotation_lines.length, 3, 'only the new lines remain');
  assert.equal(Number(db.quotation_lines[0].qty), 9);
});

await flow('PO receive adds stock and marks received', async ({ page, writes, db }) => {
  db.products[0].qty_bv = 7;
  await page.goto(BASE + '/purchase-orders');
  await page.getByRole('button', { name: 'Receive' }).first().click();
  await page.getByRole('dialog').getByRole('button', { name: 'Confirm receipt' }).click();
  await page.getByText(/fully received/).waitFor();
  const pu = w(writes, 'products', 'PATCH')[0]; assert.equal(pu.body.qty_bv, 27);
  const po = db.purchase_orders[0]; assert.equal(po.purchase_order_lines[0].qty_received, 20);
  const mv = w(writes, 'stock_movements', 'POST')[0].body; assert.equal(mv.reference, 'PO-BV-2026-0001'); assert.equal(mv.qty_change, 20);
  assert.equal(po.status, 'received');
});

await flow('PO page shows setup notice when table is missing', async ({ page }) => {
  await page.goto(BASE + '/purchase-orders');
  await page.getByText('Purchase orders needs a one-time database update').waitFor();
}, { mock: { missing: ['purchase_orders'] } });

await flow('supplier: add a product they sell', async ({ page, writes, db }) => {
  await page.goto(BASE + '/suppliers/s2');
  await page.getByRole('button', { name: 'Add product' }).first().click();
  const dlg = page.getByRole('dialog');
  await dlg.getByPlaceholder('Search by name or code…').fill(db.products[3].code);
  await dlg.getByRole('button', { name: new RegExp(db.products[3].code) }).click();
  await dlg.getByLabel('Price (SAR)').fill('99.5');
  await dlg.getByRole('button', { name: 'Save' }).click();
  await page.getByText('Saved').waitFor();
  const up = w(writes, 'supplier_products', 'POST')[0];
  assert.equal(up.body.supplier_id, 's2'); assert.equal(up.body.last_price, 99.5); assert.match(up.query, /on_conflict=supplier_id%2Cproduct_id/);
});

await flow('manager cannot open suppliers or settings', async ({ page, db }) => {
  db.profiles[0].role = 'manager';
  await page.goto(BASE + '/suppliers');
  await page.waitForURL(BASE + '/');
  assert.equal(await page.getByRole('link', { name: 'Suppliers' }).count(), 0);
  await page.goto(BASE + '/settings');
  await page.waitForURL(BASE + '/');
});

await flow('Arabic switches to right-to-left', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('bims_lang', 'ar'));
  await page.goto(BASE + '/');
  assert.equal(await page.evaluate(() => document.documentElement.dir), 'rtl');
  await page.getByRole('link', { name: 'المنتجات' }).first().waitFor();
});

await flow('phone: no horizontal overflow on key pages', async ({ page }) => {
  for (const r of ['/', '/products', '/quotations', '/purchase-orders', '/suppliers', '/reports', '/settings?tab=database']) {
    await page.goto(BASE + r, { waitUntil: 'networkidle' });
    const sw = await page.evaluate(() => document.documentElement.scrollWidth);
    assert.ok(sw <= 391, `${r} scrollWidth ${sw}`);
  }
}, { phone: true });

await flow('scan (manual entry) → stock out', async ({ page, writes, db }) => {
  const p = db.products[2]; p.qty_is = 9;
  await page.goto(BASE + '/');
  await page.getByRole('button', { name: 'Scan barcode' }).click();
  const dlg = page.getByRole('dialog');
  await dlg.getByPlaceholder('Or type / use a USB scanner…').fill(p.code.toLowerCase());
  await dlg.getByRole('button', { name: 'Find' }).click();
  await dlg.getByText(p.name).waitFor();
  await dlg.getByRole('button', { name: /Iron Spring/ }).click();
  await dlg.getByLabel('Quantity').fill('4');
  await dlg.getByRole('button', { name: 'Stock out' }).click();
  await page.getByText(`−4 ${p.name}`).waitFor();
  assert.equal(w(writes, 'products', 'PATCH')[0].body.qty_is, 5);
  const mv = w(writes, 'stock_movements', 'POST')[0].body; assert.equal(mv.type, 'out'); assert.equal(mv.qty_change, -4); assert.equal(mv.reference, 'Scan');
});

await flow('stock count applies only differences', async ({ page, writes, db }) => {
  const [a, b] = [db.products[1], db.products[4]]; a.qty_bv = 10; b.qty_bv = 3;
  await page.goto(BASE + '/stock-count');
  for (const p of [a, b]) {
    await page.getByPlaceholder('Search by name or code…').fill(p.code);
    await page.getByRole('button', { name: new RegExp(p.code) }).click();
  }
  const counted = page.getByLabel('Counted');
  await counted.nth(0).fill('3');   // b (most recent first): unchanged
  await counted.nth(1).fill('12');  // a: +2
  await page.getByRole('button', { name: /Apply 1 correction/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Apply corrections' }).click();
  await page.getByText(/Stock count applied/).waitFor();
  const ups = w(writes, 'products', 'PATCH'); assert.equal(ups.length, 1); assert.equal(ups[0].body.qty_bv, 12);
  const mv = w(writes, 'stock_movements', 'POST')[0].body; assert.equal(mv.type, 'adjustment'); assert.equal(mv.qty_change, 2);
});

await flow('stock take: admin saves the PDF, then sets all stock to 0', async ({ page, writes, db }) => {
  const held = db.products.filter((p) => (p.qty_bv || 0) + (p.qty_is || 0) + (p.qty_sw || 0) !== 0).length;
  assert.ok(held > 0);
  await page.goto(BASE + '/stock-count');
  const zero = page.getByRole('button', { name: /Set all stock to 0/ });
  assert.ok(await zero.isDisabled(), 'reset waits for the PDF');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /Download stock PDF/ }).click()]);
  assert.match(dl.suggestedFilename(), /^stock-before-count-\d{4}-\d{2}-\d{2}\.pdf$/);
  const pdf = await (await import('node:fs/promises')).readFile(await dl.path());
  assert.equal(pdf.subarray(0, 5).toString(), '%PDF-');
  await zero.click();
  const dlg = page.getByRole('dialog');
  await dlg.getByText(`${held} product(s) hold stock`).waitFor();
  const go = dlg.getByRole('button', { name: 'Set to 0' });
  assert.ok(await go.isDisabled());
  await dlg.getByLabel('Type ZERO to confirm').fill('zero');
  await go.click();
  await page.getByText(/All stock set to 0/).waitFor();
  assert.ok(db.products.every((p) => !p.qty_bv && !p.qty_is && !p.qty_sw));
  const mv = w(writes, 'stock_movements', 'POST').map((x) => x.body);
  assert.ok(mv.length >= held && mv.every((m) => m.type === 'adjustment' && m.reference.startsWith('Stock take ')));
});

await flow('stock take box is admin only', async ({ page, db }) => {
  db.profiles[0].role = 'manager';
  await page.goto(BASE + '/stock-count');
  await page.getByRole('heading', { name: 'Stock count' }).waitFor();
  assert.equal(await page.getByText('Stock take (admin)').count(), 0);
});

await flow('issue tax invoice from quotation with stock deduction', async ({ page, writes, db }) => {
  const q = db.quotations.find((x) => x.status === 'accepted');
  q.quotation_lines.forEach((l) => { db.products.find((p) => p.id === l.product_id)[`qty_${q.company}`] = 100; });
  await page.goto(BASE + '/quotations?open=' + q.id);
  await page.getByRole('dialog').getByRole('button', { name: 'Actions' }).click();
  await page.getByRole('menuitem', { name: 'Issue tax invoice' }).click();
  const dlg = page.getByRole('dialog', { name: 'Issue tax invoice' });
  await dlg.getByLabel('Customer VAT number').fill('300000000000003');
  await dlg.getByRole('button', { name: 'Issue invoice' }).click();
  await page.waitForURL(/\/invoices\/.+\/print/);
  await page.getByText('TAX INVOICE', { exact: true }).waitFor();
  await page.getByAltText('ZATCA QR').waitFor();
  const inv = w(writes, 'invoices', 'POST')[0].body;
  assert.match(inv.inv_no, /^INV-[A-Z]{2}-\d{4}-\d{4}$/); assert.equal(inv.lines.length, 3); assert.equal(inv.client_vat, '300000000000003');
  assert.equal(w(writes, 'stock_movements', 'POST').length, 3);
  assert.equal(inv.stock_deducted, true);
  assert.ok(w(writes, 'stock_movements', 'POST').every((m) => m.body.reference === inv.inv_no));
});

await flow('invoice: a line sold out meanwhile refuses the whole invoice, nothing is taken', async ({ page, writes, db }) => {
  const q = db.quotations.find((x) => x.status === 'accepted');
  const ps = q.quotation_lines.map((l) => db.products.find((p) => p.id === l.product_id));
  ps.forEach((p) => { p[`qty_${q.company}`] = 100; });
  await page.goto(BASE + '/quotations?open=' + q.id);
  await page.getByRole('dialog').getByRole('button', { name: 'Actions' }).click();
  await page.getByRole('menuitem', { name: 'Issue tax invoice' }).click();
  const dlg = page.getByRole('dialog', { name: 'Issue tax invoice' });
  await dlg.getByRole('button', { name: 'Issue invoice' }).waitFor();
  ps.at(-1)[`qty_${q.company}`] = 0; // someone else sold the last line's stock; the screen still shows 100
  await dlg.getByRole('button', { name: 'Issue invoice' }).click();
  await page.getByText('Could not issue invoice').waitFor();
  assert.equal(w(writes, 'invoices', 'POST').length, 0, 'no invoice saved');
  assert.equal(w(writes, 'stock_movements', 'POST').length, 0, 'no stock taken');
  assert.ok(ps.slice(0, -1).every((p) => p[`qty_${q.company}`] === 100), 'earlier lines untouched');
});

await flow('shared product sheet opens without signing in', async ({ page, db }) => {
  const p = db.products[0];
  p.id = '3f1c2a6e-8b1d-4c3a-9a51-2b7e0c9d4f10'; p.standard = 'API 600'; p.show_price = false; p.specs = { Seat: 'PTFE' };
  db.product_documents = [{ id: 'd1', product_id: p.id, name: 'Datasheet.pdf', type: 'datasheet', file_url: 'https://x/ds.pdf' }, { id: 'd2', product_id: p.id, name: 'Heat 77 MTC.pdf', type: 'mtc', file_url: 'https://x/mtc.pdf' }];
  await page.goto(BASE + `/sheet/${p.id}?co=is`);
  await page.getByRole('heading', { name: p.name }).waitFor();
  await page.getByText('API 600').waitFor(); await page.getByText('PTFE').waitFor();
  await page.getByText('Price on request').waitFor();
  await page.getByRole('link', { name: /Datasheet\.pdf/ }).waitFor();
  assert.equal(await page.getByText('Heat 77 MTC.pdf').count(), 0, 'mill certificate not shared');
  assert.equal(await page.getByLabel('Email').count(), 0, 'no sign-in screen');
  await page.goto(BASE + '/sheet/00000000-0000-0000-0000-000000000000');
  await page.getByText('This product link isn’t available').waitFor();
}, { mock: { loggedIn: false } });

await flow('record a part payment; overdue shows on invoices, customers and the statement', async ({ page, writes, db }) => {
  db.invoices = [
    { id: 'i1', inv_no: 'INV-BV-2026-0001', company: 'bv', client: 'Al Khobar MEP Co.', customer_id: 'c1', issued_at: '2026-01-05T08:00:00Z', due_date: '2026-02-04', total: 1150, vat: 150, subtotal: 1000, status: 'issued', lines: [], stock_deducted: false, created_at: '2026-01-05T08:00:00Z' },
  ];
  db.invoice_payments = [{ id: 'pay1', invoice_id: 'i1', amount: 150, paid_on: '2026-01-20', method: 'Cash', reference: null, created_at: '2026-01-20T00:00:00Z' }];
  await page.goto(BASE + '/invoices');
  await page.getByText(/Overdue · \d+d/).waitFor();
  await page.getByRole('button', { name: 'Payment', exact: true }).click();
  const dlg = page.getByRole('dialog');
  assert.equal(await dlg.getByLabel('Amount received (SAR)').inputValue(), '1000');
  await dlg.getByLabel('Amount received (SAR)').fill('400');
  await dlg.getByLabel('Reference').fill('TRX-77');
  await dlg.getByRole('button', { name: 'Record payment' }).click();
  await page.getByText('SAR 400.00 recorded').waitFor();
  const p = w(writes, 'invoice_payments', 'POST')[0].body;
  assert.equal(p.invoice_id, 'i1'); assert.equal(p.amount, 400); assert.equal(p.reference, 'TRX-77');
  await page.goto(BASE + '/customers');
  await page.getByText(/overdue$/).first().waitFor();
  await page.goto(BASE + '/customers/c1/statement');
  await page.getByText('STATEMENT OF ACCOUNT').waitFor();
  await page.getByText('Payment · Bank transfer · TRX-77').waitFor();
  await page.getByText('SAR 600.00').first().waitFor(); // 1,150 − 150 − 400
});

await flow('accepted quotations reserve stock', async ({ page, db }) => {
  const q = db.quotations.find((x) => x.status === 'accepted');
  const l = q.quotation_lines.find((x) => x.product_id);
  const p = db.products.find((x) => x.id === l.product_id);
  p[`qty_${q.company}`] = 50; l.qty = 8;
  await page.goto(BASE + '/products');
  await page.getByText(/of \d+ products/).waitFor();
  await page.keyboard.press('Control+k');
  await page.keyboard.type(p.code);
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter'); // first Enter shows similar products, the second the full details
  await page.getByRole('dialog').getByText(/\d+ reserved · \d+ available/).first().waitFor();
});

await flow('top search: stock per store, similar products in two groups, add to quote', async ({ page, db }) => {
  const [a, b, c, d] = db.products;
  [[a, 'CS ZETA VALVE 2" 150#', '2"', 'CS', 12], [b, 'SS ZETA VALVE 2" 150#', '2"', 'SS', 3], [c, 'CS ZETA VALVE 3" 150#', '3"', 'CS', 4], [d, 'CS ZETA PLUG 2"', '2"', 'CS', 5]].forEach(([p, name, size, material, qty_bv], i) =>
    Object.assign(p, { name, size, material, qty_bv, qty_is: 0, qty_sw: 7, sub_type: i < 3 ? 'Zeta Valve' : 'Zeta Plug', category: 'Valves', brand: null }));
  await page.goto(BASE + '/products');
  await page.getByText('60 of 60 products').waitFor();
  await page.keyboard.press('Control+k');
  await page.keyboard.type('valve zeta 2" cs'); // words in any order
  const dlg = page.getByRole('dialog'), row = dlg.getByRole('button', { name: /^CS ZETA VALVE 2"/ });
  assert.match((await row.innerText()).replace(/\s+/g, ' '), /Barakah 12 Iron 0 Stable 7/);
  await row.click();
  const same = dlg.getByRole('region', { name: 'Similar in the same size' }), other = dlg.getByRole('region', { name: 'Other sizes' });
  await same.getByText(b.name).waitFor(); await other.getByText(c.name).waitFor();
  assert.equal(await dlg.getByText(d.name).count(), 0, 'another product is not similar');
  await dlg.getByRole('button', { name: `Add ${a.name} to quote` }).click();
  await same.getByRole('button', { name: `Add ${b.name} to quote` }).click();
  await dlg.getByText('Added · 1').nth(1).waitFor();
  const lines = await page.evaluate(() => JSON.parse(localStorage.getItem('bims_quote_cart')));
  assert.deepEqual(lines, [{ product_id: a.id, qty: 1 }, { product_id: b.id, qty: 1 }]);
  if (process.env.SHOT) { await page.screenshot({ path: `${process.env.SHOT}/desk.png` }); await page.setViewportSize({ width: 390, height: 844 }); await page.screenshot({ path: `${process.env.SHOT}/phone.png` }); }
  await same.getByText(b.name).click();
  await page.getByRole('dialog', { name: b.name }).waitFor();
  await page.keyboard.press('Escape');
  await page.getByRole('dialog').waitFor({ state: 'detached' });
  await page.keyboard.press('Control+k');
  await dlg.getByRole('button', { name: 'Go to quote cart · 2' }).click();
  await page.waitForURL(/\/cart$/);
});

await flow('delete offers archive when a product has history', async ({ page, writes, db }) => {
  const p = db.products[3];
  db.stock_movements = [{ id: 'm1', product_id: p.id, type: 'out', company: 'bv', qty: 2, qty_change: -2, reference: 'Scan', created_at: new Date().toISOString() }];
  await page.goto(BASE + '/products');
  await page.getByText('60 of 60 products').waitFor();
  await page.keyboard.press('Control+k');
  await page.keyboard.type(p.code);
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter'); // first Enter shows similar products, the second the full details
  await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click();
  const c = page.getByRole('dialog', { name: 'Archive this product instead?' });
  await c.getByText('it has stock movements').waitFor();
  await c.getByRole('button', { name: 'Archive' }).click();
  await page.getByText('Product archived').waitFor();
  assert.ok(w(writes, 'products', 'PATCH')[0].body.archived_at, 'archived');
  assert.equal(w(writes, 'products', 'DELETE').length + w(writes, 'stock_movements', 'DELETE').length, 0, 'nothing deleted');
});

await flow('a stock correction saved by an older import is history: archive, not delete', async ({ page, writes, db }) => {
  const p = db.products[4];
  // before 'Excel update', a re-import's correction was saved as 'Excel import' with adjust_stock's note
  db.stock_movements = [{ id: 'm2', product_id: p.id, type: 'out', company: 'bv', qty: 6, qty_change: -6, reference: 'Excel import', notes: 'stock.xlsx · Set to 4 (was 10)', created_at: new Date().toISOString() }];
  await page.goto(BASE + '/products');
  await page.getByText('60 of 60 products').waitFor();
  await page.keyboard.press('Control+k');
  await page.keyboard.type(p.code);
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter'); // first Enter shows similar products, the second the full details
  await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click();
  await page.getByRole('dialog', { name: 'Archive this product instead?' }).getByText('it has stock movements').waitFor();
  assert.equal(w(writes, 'stock_movements', 'DELETE').length, 0, 'correction kept');
});

await flow('bulk edit opens with the selected products', async ({ page, db }) => {
  await page.goto(BASE + '/products');
  await page.getByRole('button', { name: 'Select' }).click();
  for (const p of db.products.slice(0, 2)) await page.getByText(p.name, { exact: true }).first().click();
  await page.getByRole('button', { name: 'Bulk edit' }).click();
  await page.waitForURL(/\/product-editor/);
  await page.getByText('2 selected').waitFor();
  // delete from the bulk edit page too: products with history are archived, the rest removed
  const [a, b] = db.products.slice(0, 2);
  db.stock_movements = db.stock_movements.filter((m) => m.product_id !== b.id || ['Opening stock', 'Excel import'].includes(m.reference));
  if (!db.stock_movements.some((m) => m.product_id === a.id && m.reference === 'Sale')) db.stock_movements.push({ id: 'mx', product_id: a.id, type: 'out', company: 'bv', qty: 1, qty_change: -1, reference: 'Sale', created_at: new Date().toISOString() });
  await page.getByRole('button', { name: 'Delete 2' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete 2' }).click();
  await page.getByText('Deleted 1, archived 1 with history').waitFor();
  assert.ok(!db.products.some((p) => p.id === b.id), 'no history: removed');
  assert.ok(db.products.find((p) => p.id === a.id)?.archived_at, 'with history: archived');
  await page.getByText(/products · tap to select/).waitFor();
});

await flow('brand: pick one with a click on the product page and in bulk edit', async ({ page, writes, db }) => {
  const [a, b, c] = db.products.filter((p) => p.material === db.products[0].material);
  a.brand = 'ZBRAND'; b.brand = null; c.brand = null;
  // product page: the brands already used on this material are buttons under the box
  await page.goto(BASE + `/products/${b.id}/edit`);
  await page.getByRole('group', { name: 'Brands' }).getByRole('button', { name: 'ZBRAND' }).click();
  assert.equal(await page.getByLabel('Brand', { exact: true }).inputValue(), 'ZBRAND');
  await page.getByRole('button', { name: 'Save changes' }).last().click();
  await page.getByText('Product saved').waitFor();
  assert.equal(w(writes, 'products', 'PATCH').at(-1).body.brand, 'ZBRAND');
  // bulk edit: the same buttons
  await page.goto(BASE + '/products');
  await page.getByRole('button', { name: 'Select' }).click();
  await page.getByText(c.name, { exact: true }).first().click();
  await page.getByRole('button', { name: 'Bulk edit' }).click();
  await page.waitForURL(/\/product-editor/);
  await page.getByRole('button', { name: /^Edit 1/ }).click();
  const dlg = page.getByRole('dialog', { name: 'Edit 1 product' });
  await dlg.getByRole('group', { name: 'Brands' }).getByRole('button', { name: 'ZBRAND' }).click();
  await dlg.getByRole('button', { name: 'Preview changes' }).click();
  await page.getByRole('button', { name: /^Save 1/ }).click();
  await page.getByText(/saved|updated/i).first().waitFor();
  assert.equal(db.products.find((p) => p.id === c.id).brand, 'ZBRAND');
});

await flow('PO receipt records heat number + MTC; delivery note prints it', async ({ page, writes, db }) => {
  const po = db.purchase_orders[0]; const pid = po.purchase_order_lines[0].product_id;
  await page.goto(BASE + '/purchase-orders');
  await page.getByRole('button', { name: 'Receive' }).first().click();
  const dlg = page.getByRole('dialog');
  await dlg.getByLabel('Heat no.').first().fill('H-4471');
  await dlg.getByLabel('MTC file').first().setInputFiles({ name: 'mtc.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4') });
  await dlg.getByRole('button', { name: 'Confirm receipt' }).click();
  await page.getByText(/fully received/).waitFor();
  const doc = w(writes, 'product_documents', 'POST')[0].body;
  assert.equal(doc.type, 'mtc'); assert.equal(doc.product_id, pid); assert.match(doc.name, /^MTC H-4471/);
  const mv = db.stock_movements.find((m) => m.heat_no === 'H-4471');
  assert.ok(mv, 'receipt has the heat number'); assert.equal(mv.product_id, pid); assert.ok(mv.mtc_doc_id, 'MTC linked');
  const q = db.quotations.find((x) => x.company === po.company);
  q.quotation_lines = [{ id: 'ql1', product_id: pid, qty: 2, unit: 'PCS', unit_price: 10, sort_order: 0 }];
  await page.goto(BASE + `/quotations/${q.id}/delivery-note`);
  await page.getByText('DELIVERY NOTE').waitFor();
  await page.waitForFunction(() => document.querySelector('[aria-label="Heat no."]')?.value === 'H-4471'); // newest heat preselected
  await page.getByText('Mill test certificates: heat H-4471 (attached).').waitFor();
});

await flow('labels and catalogue print pages render', async ({ page, db }) => {
  await page.goto(BASE + `/labels?ids=${db.products[0].id},${db.products[1].id}`);
  await page.getByText('2 labels').waitFor();
  await page.waitForFunction(() => document.querySelectorAll('img[src^="data:image/png"]').length >= 2);
  await page.goto(BASE + '/catalogue-print?material=CS');
  await page.getByRole('heading', { name: 'Product catalogue · CS' }).waitFor();
});

await flow('make-admin SQL contains the email and no password', async ({ page, db }) => {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto(BASE + '/settings?tab=database');
  await page.getByLabel('Admin email').fill('boss@barakahims.com');
  await page.getByText('Make an account admin').locator('..').locator('..').getByRole('button', { name: 'Copy SQL' }).click();
  const sql = await page.evaluate(() => navigator.clipboard.readText());
  assert.match(sql, /target_email TEXT := 'boss@barakahims\.com'/);
  assert.doesNotMatch(sql, /password\s*[:=]|encrypted_password|crypt\(/i);
  void db;
});

await flow('prints on the chosen company letterhead', async ({ page }) => {
  await page.goto(BASE + '/quotations/q0/print');
  assert.equal(await page.locator('img[data-letterhead]').getAttribute('src'), '/letterheads/bv.jpg');
  await page.getByLabel('Print as').selectOption('is');
  assert.equal(await page.locator('img[data-letterhead]').getAttribute('src'), '/letterheads/is.jpg');
  await page.getByLabel('Paper').selectOption('plain');
  assert.equal(await page.locator('img[data-letterhead]').count(), 0);
  await page.getByText('IRON SPRING TRADING EST.').first().waitFor();
  await page.getByLabel('Print as').selectOption('sw'); // "Issued by" carries the company's email, not the user's
  await page.getByText('Email : sales@stablewayksa.com').waitFor();
  assert.equal(await page.getByText('admin@example.com').count(), 0);
});

await flow('duplicates: same item under two codes is found and the extra copy deleted; import skips it too', async ({ page, db }) => {
  const [a, b] = db.products.filter((x) => x.unit === 'PCS');
  Object.assign(a, { name: 'CPVC COUPLING S/80 1/2"', code: 'CPCUS80-004', size: null });
  Object.assign(b, { name: 'CPVC COUPLING S/80 1/2"', code: 'CPCU80-004', size: '1/2"' });
  db.stock_movements = db.stock_movements.filter((m) => m.product_id !== b.id);
  await page.goto(BASE + '/products');
  await page.getByRole('button', { name: 'Duplicates' }).click();
  const dlg = page.getByRole('dialog', { name: 'Possible duplicates' });
  await dlg.getByText('CPCU80-004 · 1/2"').waitFor();
  await dlg.getByRole('button', { name: 'Delete CPCU80-004' }).click();
  await page.getByRole('dialog', { name: 'Delete 1 product?' }).getByRole('button', { name: 'Delete 1' }).click();
  await page.getByText('Deleted 1').waitFor();
  assert.ok(!db.products.some((p) => p.id === b.id) && db.products.some((p) => p.id === a.id), 'only the copy goes');
  // an import row for the same item under a new code is unticked
  const fs = await import('node:fs'); const csv = '/tmp/claude-0/s/032028405304/scratchpad/dup.csv';
  fs.writeFileSync(csv, 'Code,Name,Size,Qty\nNEW-1,CPVC COUPLING S/80 1/2",1/2",5\nNEW-2,Brand new thing,,1\n');
  await page.goto(BASE + '/products');
  await page.getByRole('button', { name: 'Import' }).click();
  await page.locator('input[type=file][accept=".xlsx,.xls,.csv"]').setInputFiles(csv);
  await page.getByText('1 duplicates skipped').waitFor();
  await page.getByText('1 new', { exact: true }).waitFor();
});

await flow('duplicates: select extra copies and delete them in one go', async ({ page, db }) => {
  const pcs = db.products.filter((x) => x.unit === 'PCS');
  const [a, b, c] = pcs;
  for (const [p, code] of [[a, 'SSF-001'], [b, 'SSF-002'], [c, 'SSF-003']]) Object.assign(p, { name: 'SS FLANGE TEST 2"', code, size: '2"' });
  db.stock_movements = db.stock_movements.filter((m) => m.product_id !== b.id && m.product_id !== c.id);
  await page.goto(BASE + '/products');
  await page.getByRole('button', { name: 'Duplicates' }).click();
  const dlg = page.getByRole('dialog', { name: 'Possible duplicates' });
  await dlg.getByText('SSF-003 · 2"').waitFor();
  await dlg.getByRole('button', { name: 'Select extra copies' }).click();
  assert.ok(!(await dlg.getByLabel('Select SSF-001').isChecked()) && await dlg.getByLabel('Select SSF-002').isChecked(), 'first kept, rest ticked');
  const n = Number((await dlg.getByRole('button', { name: /^Delete selected/ }).textContent()).match(/\d+/)[0]);
  await dlg.getByRole('button', { name: /^Delete selected/ }).click();
  await page.getByRole('dialog', { name: `Delete ${n} product${n === 1 ? '' : 's'}?` }).getByRole('button', { name: `Delete ${n}` }).click();
  await page.getByText(/^Deleted \d+/).waitFor();
  assert.ok(db.products.some((p) => p.id === a.id) && !db.products.some((p) => p.id === b.id || p.id === c.id), 'extra copies gone, first kept');
});

await flow('over 1000 products sharing one name all load once (no repeats, none missing)', async ({ page, db }) => {
  const base = db.products[0];
  db.products = Array.from({ length: 2500 }, (_, i) => ({ ...base, id: `tie${String(i).padStart(4, '0')}`, name: 'TIE ELBOW 2"', code: `TIE-${String(i).padStart(4, '0')}` }));
  db.stock_movements = []; db.quotations = [];
  await page.goto(BASE + '/products');
  await page.getByText('of 2,500 products').waitFor();
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export' }).click()]);
  const file = '/tmp/claude-0/s/032028405304/scratchpad/ties.xlsx'; await dl.saveAs(file);
  const { default: ExcelJS } = await import('exceljs');
  const wb = new ExcelJS.Workbook(); await wb.xlsx.readFile(file);
  const codes = []; wb.getWorksheet('All Products').eachRow((r, n) => { if (n > 1) codes.push(String(r.getCell(1).value)); });
  assert.equal(codes.length, 2500);
  assert.equal(new Set(codes).size, 2500, `every product once, got ${new Set(codes).size} different`);
});

await flow('opening stock that cannot be recorded is put back to 0 and reported; importing again adds it', async ({ page, db }) => {
  const failMoves = (route) => (route.request().method() === 'POST' ? route.fulfill({ status: 500, json: { message: 'connection lost' } }) : route.fallback());
  await page.route(/rest\/v1\/stock_movements/, failMoves);
  // Add products: the product is kept, its stock left at 0, and the user is told
  await page.goto(BASE + '/products/new');
  await page.getByLabel('Sub-category (family)').fill('Omega Valve');
  await page.getByLabel('Size, line 1').fill('2"');
  await page.getByLabel('Stock at Barakah Valves, line 1').fill('7');
  await page.getByRole('button', { name: /^Save 1 product$/ }).first().click();
  await page.getByText('1 product(s) added').waitFor();
  await page.getByText(/1 product\(s\) saved with something missing/).waitFor();
  const added = db.products.find((p) => p.sub_type === 'Omega Valve');
  assert.equal(added.qty_bv, 0, 'no stock without history');
  // Import: the batch stays, at 0 stock, and the import says so
  const fs = await import('node:fs'); const csv = '/tmp/claude-0/s/032028405304/scratchpad/opening.csv';
  fs.writeFileSync(csv, 'Code,Name,Size,Qty\nOPN-1,Opening test valve 1,1",5\nOPN-2,Opening test valve 2,2",8\n');
  const importFile = async () => {
    await page.goto(BASE + '/products');
    await page.getByRole('button', { name: 'Import' }).click();
    await page.locator('input[type=file][accept=".xlsx,.xls,.csv"]').setInputFiles(csv);
  };
  await importFile();
  await page.getByRole('button', { name: 'Import 2 products' }).click();
  await page.getByText('Import stopped after 2 products').waitFor();
  await page.getByText(/added with stock 0/).waitFor();
  const opn = () => db.products.filter((p) => p.code?.startsWith('OPN-'));
  assert.equal(opn().length, 2); assert.ok(opn().every((p) => p.qty_bv === 0), 'stock back to 0');
  // once the connection is back, importing the same file sets the stock, with history
  await page.unroute(/rest\/v1\/stock_movements/, failMoves);
  await importFile();
  await page.getByText('2 will update').waitFor();
  await page.getByRole('button', { name: 'Import 2 products' }).click();
  await page.getByText('Updated 2 products').waitFor();
  assert.deepEqual(opn().map((p) => p.qty_bv).sort(), [5, 8]);
  assert.equal(db.stock_movements.filter((m) => opn().some((p) => p.id === m.product_id)).length, 2, 'each stock change is in the history');
});

await flow('excel export then import round-trip (xlsx 0.20.3)', async ({ page, db }) => {
  await page.goto(BASE + '/products');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export' }).click()]);
  const file = '/tmp/claude-0/s/032028405304/scratchpad/roundtrip.xlsx';
  await dl.saveAs(file);
  const { default: ExcelJS } = await import('exceljs');
  const wb = new ExcelJS.Workbook(); await wb.xlsx.readFile(file);
  assert.deepEqual(wb.worksheets.map((w) => w.name), ['Summary', 'By material', 'All Products']);
  const byMat = wb.getWorksheet('By material');
  const banners = []; byMat.eachRow((r) => { const c = r.getCell(1); if (c.isMerged && c.fill?.fgColor?.argb && String(c.value).includes('products')) banners.push([String(c.value), c.fill.fgColor.argb]); });
  assert.ok(banners.some(([t, color]) => t.startsWith('CS — Carbon Steel') && color === 'FF1E3A8A'), 'a coloured banner per material: ' + JSON.stringify(banners.slice(0, 3)));
  assert.equal(wb.getWorksheet('All Products').rowCount, db.products.length + 1, 'one plain row per product');
  await page.getByRole('button', { name: 'Import' }).click();
  await page.locator('input[type=file][accept=".xlsx,.xls,.csv"]').setInputFiles(file);
  // Every exported code already exists and nothing was edited, so every row is unchanged
  await page.getByText(`${db.products.length} rows found`).waitFor();
  await page.getByText(`${db.products.length} unchanged`).waitFor();
  // edit one row's price and Barakah Valves stock in the file, import again: that product is updated, nothing is added
  const flatWs = wb.getWorksheet('All Products'); const head = flatWs.getRow(1).values;
  const row = flatWs.getRow(2); const code = String(row.getCell(head.indexOf('Code')).value);
  const prod = db.products.find((p) => p.code === code);
  row.getCell(head.indexOf('Unit Price (SAR)')).value = 123.5;
  row.getCell(head.indexOf('Barakah Valves')).value = (prod.qty_bv ?? 0) + 7;
  const edited = '/tmp/claude-0/s/032028405304/scratchpad/edited.xlsx'; await wb.xlsx.writeFile(edited);
  const before = db.products.length, bv = prod.qty_bv ?? 0;
  await page.goto(BASE + '/products');
  await page.getByRole('button', { name: 'Import' }).click();
  await page.locator('input[type=file][accept=".xlsx,.xls,.csv"]').setInputFiles(edited);
  await page.getByText('1 will update').waitFor();
  await page.getByText('update price, stock').waitFor();
  await page.getByRole('button', { name: 'Import 1 product', exact: true }).click();
  await page.getByText('Updated 1 products').waitFor();
  const after = db.products.find((p) => p.id === prod.id);
  assert.equal(Number(after.price), 123.5);
  assert.equal(after.qty_bv, bv + 7);
  assert.equal(db.products.length, before, 'nothing added');
  assert.ok(db.stock_movements.some((m) => m.product_id === prod.id && m.reference === 'Excel update'), 'stock change is in the history');
});

await flow('enquiry → RFQ → supplier price → markup → quotation (exact wording kept)', async ({ page, writes }) => {
  const fs = await import('node:fs');
  const csv = '/tmp/claude-0/enq-test.csv';
  fs.writeFileSync(csv, 'Sr,Description,Qty,Unit\n1,"2"" Ball Valve SS316 flanged, as per API 608",10,Nos\n2,Elbow 90 deg LR CS A234 WPB 4",25,Nos\n');
  await page.goto(BASE + '/enquiries');
  await page.getByRole('button', { name: 'New enquiry' }).first().click();
  const dlg = page.getByRole('dialog');
  await dlg.getByPlaceholder('Company or person').fill('Portland Contracting');
  await dlg.locator('input[type=file]').setInputFiles(csv);
  await page.getByText(/Match columns/).waitFor();
  await page.getByRole('button', { name: 'Use 2 items' }).click();
  await page.waitForFunction(() => document.querySelectorAll('[aria-label=Description]').length === 2);
  assert.match(await dlg.getByLabel('Description').first().inputValue(), /Ball Valve SS316 flanged, as per API 608/);
  await dlg.getByRole('button', { name: /Create enquiry/ }).click();
  await page.getByText('Supplier RFQs').waitFor();
  await page.getByRole('button', { name: 'Send RFQ to suppliers' }).click();
  const send = page.getByRole('dialog');
  await send.getByPlaceholder('Supplier name').fill('Test Supplier');
  await send.getByPlaceholder('WhatsApp / phone').fill('+966500000000');
  await send.getByRole('button', { name: 'Add', exact: true }).click();
  await send.getByRole('button', { name: /Create 1 RFQ/ }).click();
  await page.getByText(/RFQ created/).first().waitFor();
  await page.getByLabel('Test Supplier price').first().waitFor();
  assert.equal(w(writes, 'rfqs', 'POST').length, 1);
  await page.getByLabel('Test Supplier price').first().fill('100');
  await page.getByRole('button', { name: 'Use this supplier' }).first().click();
  await page.getByLabel('Markup on cost').first().selectOption('20');
  assert.equal(await page.getByLabel('Selling price').first().inputValue(), '120');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await page.getByText('Saved', { exact: true }).first().waitFor();
  await page.getByRole('button', { name: /^Create quotation|Continue/ }).first().click();
  const cont = page.getByRole('button', { name: 'Continue' });
  if (await cont.isVisible().catch(() => false)) await cont.click();
  const ed = page.getByRole('dialog');
  await ed.getByPlaceholder('Company or person').waitFor();
  assert.equal(await ed.getByPlaceholder('Company or person').inputValue(), 'Portland Contracting');
  assert.match(await ed.getByPlaceholder('Search product or type a description').first().inputValue(), /2" Ball Valve SS316 flanged/);
  assert.equal(await ed.getByLabel('Unit price').first().inputValue(), '120');
});

await flow('enquiry photo: AI reader fills lines + header, flags unsure', async ({ page }) => {
  let body;
  await page.route(/functions\/v1\/extract-enquiry/, async (route) => {
    body = JSON.parse(route.request().postData());
    await route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ items: [{ desc: 'Gate valve 4" 150# CS A216 WCB, flanged RF', qty: 6, unit: 'NOS', unsure: false }, { desc: 'Gasket spiral wound 4" 150#', qty: 12, unit: 'PCS', unsure: true }], client: 'Al Rashed Co.', reference: 'PR-5521', reply_by: '2026-12-20' }) });
  });
  await page.goto(BASE + '/enquiries');
  await page.getByRole('button', { name: 'New enquiry' }).first().click();
  const dlg = page.getByRole('dialog');
  await dlg.locator('input[type=file]').setInputFiles(await enquiryPhoto(page));
  await page.waitForFunction(() => document.querySelectorAll('[aria-label=Description]').length === 2);
  assert.equal(body.files[0].media_type, 'image/jpeg');
  assert.equal(await dlg.getByPlaceholder('Company or person').inputValue(), 'Al Rashed Co.');
  assert.equal(await dlg.getByPlaceholder('RFQ / PR no.').inputValue(), 'PR-5521');
  assert.equal(await dlg.getByLabel('Description').first().inputValue(), 'Gate valve 4" 150# CS A216 WCB, flanged RF');
  assert.equal(await dlg.getByLabel('Unit').first().inputValue(), 'NOS');
  assert.equal(await dlg.locator('[title^="Not sure"]').count(), 1);
});

await flow('enquiry photo: falls back to basic reader when AI is not set up', async ({ page }) => {
  await page.route(/functions\/v1\/extract-enquiry/, (route) => route.fulfill({ status: 404, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{"error":"NOT_FOUND"}' }));
  await page.goto(BASE + '/enquiries');
  await page.getByRole('button', { name: 'New enquiry' }).first().click();
  const dlg = page.getByRole('dialog');
  await dlg.locator('input[type=file]').setInputFiles(await enquiryPhoto(page));
  await page.getByText(/AI reader is not set up yet/).waitFor({ timeout: 60000 });
  assert.ok((await dlg.getByLabel('Description').count()) >= 2);
});

await flow('excel column mapping can be corrected', async ({ page }) => {
  const fs = await import('node:fs');
  const csv = '/tmp/claude-0/enq-odd.csv';
  fs.writeFileSync(csv, 'Customer enquiry,,,\nPlease quote,,,\nPos,Item details,Needed,Measure\n10,"Pipe seamless 6"" SCH40 A106-B",120,Mtr\n20,"Flange WN 6"" 150# RF A105",8,Nos\n');
  await page.goto(BASE + '/enquiries');
  await page.getByRole('button', { name: 'New enquiry' }).first().click();
  const dlg = page.getByRole('dialog');
  await dlg.locator('input[type=file]').setInputFiles(csv);
  const map = page.getByRole('dialog').filter({ hasText: 'Match columns' });
  await map.waitFor();
  await map.getByLabel('Column 3 meaning').selectOption('qty');
  await map.getByLabel('Column 4 meaning').selectOption('unit');
  await map.getByLabel('Column 2 meaning').selectOption('desc');
  await map.getByRole('button', { name: 'Use 2 items' }).click();
  await page.waitForFunction(() => document.querySelectorAll('[aria-label=Description]').length === 2);
  assert.equal(await page.getByLabel('Qty').first().inputValue(), '120');
  assert.equal(await page.getByLabel('Unit').first().inputValue(), 'MTR');
});

/** A stand-in for Supabase Realtime that passes broadcasts between pages, like the real one: only to those connected at that moment. */
function realtimeRelay() {
  const socks = new Set(), sent = [];
  const connect = (page) => page.routeWebSocket(/realtime\/v1\/websocket/, (ws) => {
    const me = { ws, topics: new Map() }; socks.add(me); ws.onClose(() => socks.delete(me));
    ws.onMessage((raw) => {
      let msg;
      if (typeof raw === 'string') msg = JSON.parse(raw);
      else { // realtime-js packs a broadcast: kind, 5 lengths, encoding, then join ref, ref, topic, event, metadata, JSON
        let at = 7; const cut = (n) => { const v = raw.subarray(at, at + n).toString(); at += n; return v; };
        const [j, r, t, e] = [raw[1], raw[2], raw[3], raw[4]].map(cut); cut(raw[5]);
        msg = [j, r, t, 'broadcast', { type: 'broadcast', event: e, payload: JSON.parse(raw.subarray(at).toString()) }];
      }
      const [join, ref, topic, event, payload] = msg;
      const reply = (response = {}) => ws.send(JSON.stringify([join, ref, topic, 'phx_reply', { status: 'ok', response }]));
      if (event === 'phx_join') { me.topics.set(topic, join); return reply({ postgres_changes: (payload.config?.postgres_changes || []).map((c, i) => ({ ...c, id: i + 1 })) }); }
      if (event === 'phx_leave') { me.topics.delete(topic); return reply(); }
      if (event === 'broadcast') { sent.push(payload.payload?.type); for (const s of socks) if (s !== me && s.topics.has(topic)) s.ws.send(JSON.stringify([s.topics.get(topic), null, topic, 'broadcast', payload])); return undefined; }
      return reply();
    });
  });
  return { connect, sent };
}

await flow('call: an app opened while it is ringing gets the call and can answer it; the phone alert repeats', async ({ page, db }) => {
  const dm = { id: 'r2', kind: 'dm', name: null, is_public: false, last_message_at: null, last_message_preview: null, created_at: '2026-01-02T00:00:00Z', chat_members: [{ user_id: 'u1', last_read_at: null, muted: false }, { user_id: 'u2', last_read_at: null, muted: false }] };
  db.chat_rooms.push(dm);
  const rt = realtimeRelay(); await rt.connect(page);
  const alerts = [];
  await page.route(/functions\/v1\/team-actions/, (route) => { if (route.request().method() === 'POST') alerts.push(JSON.parse(route.request().postData())); return route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, json: { sent: 0 } }); });
  await page.goto(BASE + '/chat?room=r2');
  await page.getByRole('button', { name: 'Voice call' }).click();
  await page.getByText('Calling…').waitFor();
  await page.getByText(/has not turned on call alerts/).waitFor(); // the caller is told why it may not ring
  while (alerts.length < 2) await page.waitForTimeout(300); // the alert came twice; the first invite is long gone when their app opens
  const ctx2 = await browser.newContext({ permissions: ['microphone'], viewport: { width: 390, height: 844 } });
  try {
    const p2 = await ctx2.newPage(); const db2 = fixtures(5); db2.profiles.reverse(); db2.chat_rooms.push(dm);
    await installMock(p2, db2, { user: 'u2' }); await rt.connect(p2);
    await p2.goto(BASE + '/');
    await p2.getByRole('button', { name: /^(Answer|Accept)/ }).first().click();
    await p2.getByRole('button', { name: /End call|Leave call/ }).waitFor();
    await page.getByText('Calling…').waitFor({ state: 'detached' });
    const invites = () => rt.sent.filter((t) => t === 'invite').length;
    const n = invites(); assert.ok(n >= 2, 'invite repeated'); await page.waitForTimeout(3500);
    assert.equal(invites(), n, 'and it stops once answered');
    assert.equal(alerts[0].callee_id, 'u2'); assert.equal(alerts[0].event, 'ring');
  } finally { await ctx2.close(); }
});

await flow('team chat: open channel and send a message', async ({ page, writes }) => {
  await page.goto(BASE + '/chat');
  await page.getByText('General').first().click();
  const box = page.getByPlaceholder(/Type a message/);
  await box.fill('Shipment arrived, please check the valves');
  await box.press('Enter');
  await page.getByText('Shipment arrived, please check the valves').first().waitFor();
  assert.ok(writes.some((w) => w.table === 'chat_messages' && w.method === 'POST' && w.body.body.includes('Shipment arrived')));
});

await flow('team chat: voice call shows calling screen and can be cancelled', async ({ page, db, writes }) => {
  db.chat_rooms.push({ id: 'r2', kind: 'dm', name: null, is_public: false, last_message_at: null, last_message_preview: null, created_at: '2026-01-02T00:00:00Z', chat_members: [{ user_id: 'u1', last_read_at: null, muted: false }, { user_id: 'u2', last_read_at: null, muted: false }] });
  await page.goto(BASE + '/chat?room=r2');
  await page.getByRole('button', { name: 'Voice call' }).click();
  const dlg = page.getByRole('dialog', { name: 'Voice call' });
  await dlg.getByText('Calling…').waitFor();
  assert.ok(await dlg.getByText('Sara Sales').count());
  await dlg.getByRole('button', { name: 'End call' }).click();
  await dlg.waitFor({ state: 'detached' });
  await page.waitForFunction(() => true);
  assert.ok(writes.some((x) => x.table === 'chat_messages' && x.body?.body?.includes('Missed voice call')));
});

await flow('weight calculator: pipe by size and schedule, then a beam', async ({ page }) => {
  await page.goto(BASE + '/weight-calculator');
  await page.getByLabel('Pipe size').selectOption('6"');
  await page.getByLabel('Schedule').selectOption('40');
  await page.getByLabel('Pieces').fill('10');
  await page.getByText('1,695.82').waitFor();
  await page.getByLabel('Wall thickness (mm)').fill('90');
  await page.getByText('These dimensions are not possible').waitFor();
  await page.getByRole('button', { name: 'Beams - IPE' }).click();
  await page.getByLabel(/^Size/).selectOption('200');
  await page.getByText('1,344 kg').waitFor();
});

await flow('phone: table rows are cards, nothing off-screen', async ({ page }) => {
  for (const [path, button] of [['/low-stock', 'Restock'], ['/customers', 'Statement']]) {
    await page.goto(BASE + path);
    const b = page.getByRole('button', { name: button }).first();
    await b.waitFor();
    const box = await b.boundingBox();
    assert.ok(box.x >= 0 && box.x + box.width <= 390, `${button} is on screen`);
  }
}, { phone: true });

await flow('side menu scrolls to the open page', async ({ page }) => {
  await page.goto(BASE + '/settings');
  const link = page.locator('aside').getByRole('link', { name: 'Settings' });
  await link.waitFor();
  await page.waitForTimeout(300);
  const [l, n] = [await link.boundingBox(), await page.locator('aside nav').locator('..').boundingBox()];
  assert.ok(l.y >= n.y && l.y + l.height <= n.y + n.height + 1, 'Settings is visible in the menu');
});

await flow('phone: Quotations tab in the bottom bar', async ({ page }) => {
  await page.goto(BASE + '/');
  await page.getByRole('link', { name: 'Quotations', exact: true }).last().click();
  await page.getByRole('heading', { name: 'Quotations' }).waitFor();
}, { phone: true });

await flow('phone: tapping a box never zooms the page in, and no page is wider than the screen', async ({ page }) => {
  const small = () => page.locator('input:not([type=file]):not([type=checkbox]):not([type=radio]):not([type=range]):not([type=color]), textarea, select').evaluateAll((els) => els.filter((e) => e.checkVisibility() && parseFloat(getComputedStyle(e).fontSize) < 16).map((e) => e.outerHTML.slice(0, 120)));
  for (const path of ['/', '/products', '/products/new', '/catalogue', '/shop', '/cart', '/quotations', '/invoices', '/customers', '/purchase-orders', '/suppliers', '/enquiries', '/movements', '/low-stock', '/stock-count', '/weight-calculator', '/pdf-tools', '/documents', '/reports', '/insights', '/activity', '/product-editor', '/chat', '/calls', '/settings', '/users', '/more']) {
    await page.goto(BASE + path); await page.locator('main').waitFor(); await page.waitForTimeout(600);
    assert.deepEqual(await small(), [], path);
    const wide = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth]);
    assert.ok(wide[0] <= 390 && wide[1] <= 390, `${path} is ${wide} wide`);
  }
  await page.goto(BASE + '/quotations?new=1');
  await page.getByRole('dialog').waitFor();
  assert.deepEqual(await small(), []);
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/quote.png` });
}, { phone: true, touch: true });

await flow('phone: two fingers do not zoom the app, but still zoom a printed document', async ({ page, db }) => {
  const cdp = await page.context().newCDPSession(page);
  const pinch = async () => { // two real touch points; Input.synthesizePinchGesture does nothing headless
    const at = (d) => [{ x: 195, y: 420 - d, id: 0 }, { x: 195, y: 420 + d, id: 1 }];
    const send = (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
    await send('touchStart', at(30)); for (let d = 40; d <= 120; d += 10) await send('touchMove', at(d)); await send('touchEnd', []);
    await page.waitForTimeout(300); return page.evaluate(() => visualViewport.scale);
  };
  for (const path of ['/', '/products', '/more']) {
    await page.goto(BASE + path); await page.locator('main').waitFor();
    assert.equal(await pinch(), 1, path);
    assert.equal(await page.evaluate(() => { const e = new Event('gesturestart', { bubbles: true, cancelable: true }); document.body.dispatchEvent(e); return e.defaultPrevented; }), true, 'iPhone pinch stopped');
  }
  await page.evaluate((u) => { history.pushState({ idx: 1 }, '', u); dispatchEvent(new PopStateEvent('popstate')); }, `/quotations/${db.quotations[0].id}/print`); // without a reload, as in the app
  await page.locator('.print-root').waitFor();
  assert.ok(await pinch() > 1.3, 'document zooms');
  await page.getByRole('button', { name: 'Back' }).click(); // back in the app, the zoom left over is gone
  await page.locator('main').waitFor(); await page.waitForTimeout(300);
  assert.equal(await page.evaluate(() => visualViewport.scale), 1);
}, { phone: true, touch: true });

await flow('phone sheet: short drag springs back, long drag down closes it', async ({ page }) => {
  await page.goto(BASE + '/customers');
  await page.getByRole('button', { name: 'Add customer' }).first().click();
  const dlg = page.getByRole('dialog');
  await dlg.waitFor();
  await page.waitForTimeout(700);
  const box = await dlg.boundingBox();
  const x = box.x + box.width / 2, y = box.y + 12;
  await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x, y + 40, { steps: 6 }); await page.mouse.up();
  await page.waitForTimeout(700);
  assert.ok(await dlg.isVisible(), 'sheet should spring back after a short drag');
  assert.ok(Math.abs((await dlg.boundingBox()).y - box.y) < 2, 'sheet returns to its place');
  await page.mouse.move(x, y); await page.mouse.down();
  await page.mouse.move(x, y + 120, { steps: 4 }); await page.mouse.move(x, y + 360, { steps: 4 }); await page.mouse.up();
  await dlg.waitFor({ state: 'detached', timeout: 3000 });
}, { phone: true });

await browser.close();
console.log(failures ? `\n${failures} flow(s) failed` : '\nall flows passed');
process.exit(failures ? 1 : 0);
