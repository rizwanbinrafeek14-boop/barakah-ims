\set ON_ERROR_STOP 1
DO $$
DECLARE n int; v text; ok boolean;
BEGIN
  -- 001: old PO table now has every column the app writes, old data intact
  PERFORM expected_date, reference, notes, created_by, updated_at FROM purchase_orders LIMIT 1;
  SELECT total::text INTO v FROM purchase_orders WHERE po_no = 'PO-OLD-1';
  ASSERT v = '500', 'old PO total kept';
  PERFORM po_id, product_id, qty_ordered, qty_received, unit_price FROM purchase_order_lines LIMIT 1;
  PERFORM name, vat_number, cr_number FROM customers LIMIT 1;
  PERFORM customer_id FROM quotations LIMIT 1;

  -- 002: suppliers backfilled from PO names (case/space-insensitive), POs linked
  SELECT count(*) INTO n FROM suppliers; ASSERT n = 2, 'two distinct suppliers, got ' || n;
  SELECT count(*) INTO n FROM purchase_orders WHERE supplier_id IS NULL; ASSERT n = 0, 'all POs linked';

  -- 003: movements readable both ways, nothing overwritten, adjustment left alone
  SELECT count(*) INTO n FROM stock_movements WHERE qty IS NULL; ASSERT n = 0, 'qty filled';
  SELECT qty_change INTO n FROM stock_movements WHERE type='out' AND qty=2; ASSERT n = -2, 'desktop out → -2';
  SELECT qty INTO n FROM stock_movements WHERE qty_change = -3; ASSERT n = 3, 'mobile out → qty 3';
  SELECT count(*) INTO n FROM stock_movements WHERE type='adjustment' AND qty_change IS NULL AND qty = 40; ASSERT n = 1, 'adjustment untouched';
  SELECT qty_change INTO n FROM stock_movements WHERE type='transfer'; ASSERT n = -4, 'existing qty_change kept';

  -- 004: running numbers
  ASSERT public.next_doc_no('QT-BV-2026') = 'QT-BV-2026-0001';
  ASSERT public.next_doc_no('QT-BV-2026') = 'QT-BV-2026-0002';
  ASSERT public.next_doc_no('PO-IS-2026') = 'PO-IS-2026-0001';
  BEGIN PERFORM public.next_doc_no('x; drop table products'); ok := false; EXCEPTION WHEN others THEN ok := true; END;
  ASSERT ok, 'bad prefix rejected';

  -- 005: new auth user gets a viewer profile
  INSERT INTO auth.users (id, email) VALUES ('00000000-0000-0000-0000-0000000000dd', 'new@x.com');
  SELECT role INTO v FROM profiles WHERE id = '00000000-0000-0000-0000-0000000000dd'; ASSERT v = 'viewer', 'new user is viewer';
END $$;

-- Role checks run as the API role with a JWT subject, like Supabase does.
CREATE OR REPLACE FUNCTION pg_temp.as_user(uid text, q text) RETURNS text LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claim.sub', uid, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  BEGIN EXECUTE q; EXCEPTION WHEN others THEN RESET ROLE; RETURN 'denied: ' || SQLERRM; END;
  RESET ROLE; RETURN 'ok';
END $$;

DO $$
DECLARE admin text := '00000000-0000-0000-0000-00000000000a'; mgr text := '00000000-0000-0000-0000-00000000000b'; viewer text := '00000000-0000-0000-0000-00000000000c'; r text; n int;
BEGIN
  r := pg_temp.as_user(viewer, $q$INSERT INTO products (name) VALUES ('viewer try')$q$); ASSERT r LIKE 'denied%', 'viewer cannot insert: ' || r;
  r := pg_temp.as_user(viewer, $q$UPDATE profiles SET role='admin' WHERE id='00000000-0000-0000-0000-00000000000c'$q$); ASSERT r LIKE 'denied%', 'viewer cannot self-promote: ' || r;
  r := pg_temp.as_user(viewer, $q$UPDATE profiles SET last_login=now() WHERE id='00000000-0000-0000-0000-00000000000c'$q$); ASSERT r = 'ok', 'viewer can update own last_login: ' || r;
  r := pg_temp.as_user(mgr, $q$INSERT INTO products (name) VALUES ('mgr product')$q$); ASSERT r = 'ok', 'manager inserts: ' || r;
  r := pg_temp.as_user(mgr, $q$UPDATE products SET qty_bv = qty_bv + 1 WHERE code='CSGV-001'$q$); ASSERT r = 'ok', 'manager updates: ' || r;
  r := pg_temp.as_user(mgr, $q$DELETE FROM products WHERE name='mgr product'$q$);
  SELECT count(*) INTO n FROM products WHERE name = 'mgr product'; ASSERT n = 1, 'manager delete had no effect (RLS filtered it)';
  r := pg_temp.as_user(mgr, $q$INSERT INTO settings (key, value) VALUES ('x','y')$q$); ASSERT r LIKE 'denied%', 'manager cannot change settings: ' || r;
  r := pg_temp.as_user(viewer, $q$INSERT INTO activity_log (type, details) VALUES ('login','x')$q$); ASSERT r = 'ok', 'anyone can log activity: ' || r;
  r := pg_temp.as_user(admin, $q$DELETE FROM products WHERE name='mgr product'$q$); ASSERT r = 'ok', 'admin deletes: ' || r;

  -- Suppliers: admin only, even for reads
  PERFORM set_config('request.jwt.claim.sub', mgr, true); SET LOCAL ROLE authenticated;
  SELECT count(*) INTO n FROM suppliers; RESET ROLE; ASSERT n = 0, 'manager sees no suppliers';
  PERFORM set_config('request.jwt.claim.sub', admin, true); SET LOCAL ROLE authenticated;
  SELECT count(*) INTO n FROM suppliers; RESET ROLE; ASSERT n = 2, 'admin sees suppliers';

  -- Receiving a PO line as a MANAGER records the supplier price (trigger runs as definer)
  INSERT INTO purchase_order_lines (id, po_id, product_id, product_name, qty_ordered, qty_received, unit_price)
  VALUES ('40000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000005', 'Product 5', 10, 0, 42.50);
  r := pg_temp.as_user(mgr, $q$UPDATE purchase_order_lines SET qty_received = 10 WHERE id='40000000-0000-0000-0000-000000000001'$q$); ASSERT r = 'ok', 'manager receives: ' || r;
  SELECT count(*) INTO n FROM supplier_products sp JOIN suppliers s ON s.id = sp.supplier_id WHERE s.name = 'Gulf Valve Supply' AND sp.last_price = 42.50; ASSERT n = 1, 'supplier price recorded';

  -- A PO typed with an existing supplier name is linked automatically
  INSERT INTO purchase_orders (po_no, supplier, company) VALUES ('PO-NEW-1', 'EASTERN PIPES', 'bv');
  SELECT count(*) INTO n FROM purchase_orders WHERE po_no='PO-NEW-1' AND supplier_id IS NOT NULL; ASSERT n = 1, 'new PO auto-linked';
  RAISE NOTICE 'role & trigger checks passed';
END $$;

DO $$
DECLARE n int;
BEGIN
  ASSERT public.next_doc_no('INV-BV-2026') = 'INV-BV-2026-0001', 'invoice numbers';
  PERFORM inv_no, lines, client_vat, stock_deducted FROM invoices LIMIT 1;
  SELECT count(*) INTO n FROM pg_publication_tables WHERE pubname='supabase_realtime' AND tablename IN ('products','stock_movements','invoices');
  ASSERT n = 3, 'realtime tables published, got ' || n;
  RAISE NOTICE 'invoice & realtime checks passed';
END $$;

DO $$
DECLARE n int; r text; admin text := '00000000-0000-0000-0000-00000000000a'; mgr text := '00000000-0000-0000-0000-00000000000b'; viewer text := '00000000-0000-0000-0000-00000000000c';
BEGIN
  ASSERT public.next_doc_no('ENQ-BV-2026') = 'ENQ-BV-2026-0001', 'enquiry numbers';
  ASSERT public.next_doc_no('RFQ-BV-2026') = 'RFQ-BV-2026-0001', 'rfq numbers';
  r := pg_temp.as_user(mgr, $q$INSERT INTO enquiries (enq_no, company, client, lines) VALUES ('ENQ-T-1', 'bv', 'Test', '[{"id":"a","desc":"x","qty":1,"unit":"PCS"}]')$q$); ASSERT r = 'ok', 'manager creates enquiry: ' || r;
  r := pg_temp.as_user(mgr, $q$INSERT INTO rfqs (rfq_no, enquiry_id, supplier_name, lines) SELECT 'RFQ-T-1', id, 'Sup', '[]' FROM enquiries WHERE enq_no='ENQ-T-1'$q$); ASSERT r = 'ok', 'manager creates rfq: ' || r;
  r := pg_temp.as_user(viewer, $q$INSERT INTO enquiries (enq_no, client) VALUES ('ENQ-T-2', 'x')$q$); ASSERT r LIKE 'denied%', 'viewer cannot create enquiry: ' || r;
  r := pg_temp.as_user(mgr, $q$DELETE FROM rfqs WHERE rfq_no='RFQ-T-1'$q$); ASSERT r = 'ok', 'delete runs: ' || r;
  SELECT count(*) INTO n FROM rfqs WHERE rfq_no='RFQ-T-1'; ASSERT n = 1, 'manager cannot delete rfq';
  PERFORM set_config('request.jwt.claim.sub', viewer, true); SET LOCAL ROLE authenticated;
  SELECT count(*) INTO n FROM enquiries; RESET ROLE; ASSERT n = 0, 'viewer sees no enquiries';
  RAISE NOTICE 'enquiry & rfq checks passed';
END $$;
