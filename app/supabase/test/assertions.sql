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
  PERFORM validity, delivery_time, payment_terms FROM quotations LIMIT 1; -- 011

  -- 012: photos became first gallery images, once (migrations ran twice), linked to the library where they came from
  PERFORM model_number, short_description, pressure_rating, connection_type, end_connection, standard, coating, origin, specs, show_price, archived_at FROM products LIMIT 1;
  SELECT count(*) INTO n FROM product_images; ASSERT n = 3, 'three product images, got ' || n;
  SELECT count(*) INTO n FROM product_images WHERE photo_id IS NOT NULL; ASSERT n = 1, 'one image linked to the library';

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

  -- 012: product images follow product rules
  r := pg_temp.as_user(viewer, $q$INSERT INTO product_images (product_id, file_url) SELECT id, 'x' FROM products LIMIT 1$q$); ASSERT r LIKE 'denied%', 'viewer cannot add images: ' || r;
  r := pg_temp.as_user(mgr, $q$INSERT INTO product_images (product_id, file_url, kind) SELECT id, 'x', 'drawing' FROM products LIMIT 1$q$); ASSERT r = 'ok', 'manager adds images: ' || r;
  r := pg_temp.as_user(mgr, $q$DELETE FROM product_images WHERE file_url = 'x'$q$); ASSERT r = 'ok', 'manager removes images: ' || r;
  SELECT count(*) INTO n FROM product_images WHERE file_url = 'x'; ASSERT n = 0, 'image removed';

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

DO $$
DECLARE admin text := '00000000-0000-0000-0000-00000000000a'; mgr text := '00000000-0000-0000-0000-00000000000b'; viewer text := '00000000-0000-0000-0000-00000000000c'; other text := '00000000-0000-0000-0000-00000000000d';
  r text; n int; room uuid; general uuid;
BEGIN
  INSERT INTO auth.users (id, email) VALUES (other::uuid, 'other@x.com');
  UPDATE profiles SET status = 'active' WHERE id = other::uuid; -- 022: a sign-up waits for an admin to enable it
  SELECT count(*) INTO n FROM chat_rooms WHERE kind = 'channel'; ASSERT n = 4, 'starter channels';
  -- viewer opens a DM with the manager and writes
  PERFORM set_config('request.jwt.claim.sub', viewer, true); SET LOCAL ROLE authenticated; room := public.chat_open_dm(mgr::uuid); RESET ROLE;
  PERFORM set_config('request.jwt.claim.sub', mgr, true); SET LOCAL ROLE authenticated; ASSERT public.chat_open_dm(viewer::uuid) = room, 'same DM from both sides'; RESET ROLE;
  r := pg_temp.as_user(viewer, format($q$INSERT INTO chat_messages (room_id, sender_id, body) VALUES (%L, %L, 'hello')$q$, room, viewer)); ASSERT r = 'ok', 'viewer chats: ' || r;
  r := pg_temp.as_user(viewer, format($q$INSERT INTO chat_messages (room_id, sender_id, body) VALUES (%L, %L, 'spoof')$q$, room, mgr)); ASSERT r LIKE 'denied%', 'cannot send as someone else';
  PERFORM set_config('request.jwt.claim.sub', mgr, true); SET LOCAL ROLE authenticated; SELECT count(*) INTO n FROM chat_messages WHERE room_id = room; RESET ROLE; ASSERT n = 1, 'recipient sees message';
  UPDATE chat_members SET last_read_at = now() - interval '1 hour' WHERE user_id = mgr::uuid AND room_id = room; -- (one transaction here, so now() never advances)
  PERFORM set_config('request.jwt.claim.sub', mgr, true); SET LOCAL ROLE authenticated; SELECT unread INTO n FROM public.chat_unread() WHERE chat_unread.room_id = room; RESET ROLE; ASSERT n = 1, 'unread counted, got ' || coalesce(n::text, 'null');
  PERFORM set_config('request.jwt.claim.sub', mgr, true); SET LOCAL ROLE authenticated; PERFORM public.chat_mark_read(room); UPDATE chat_members SET last_read_at = now() + interval '1 minute' WHERE user_id = mgr::uuid AND room_id = room; SELECT coalesce(sum(unread), 0) INTO n FROM public.chat_unread() WHERE chat_unread.room_id = room; RESET ROLE; ASSERT n = 0, 'mark read clears unread';
  -- an outsider cannot read or write the DM; the admin can read everything
  PERFORM set_config('request.jwt.claim.sub', other, true); SET LOCAL ROLE authenticated; SELECT count(*) INTO n FROM chat_messages WHERE room_id = room; RESET ROLE; ASSERT n = 0, 'outsider sees nothing';
  r := pg_temp.as_user(other, format($q$INSERT INTO chat_messages (room_id, sender_id, body) VALUES (%L, %L, 'sneak')$q$, room, other)); ASSERT r LIKE 'denied%', 'outsider cannot post';
  r := pg_temp.as_user(other, format($q$INSERT INTO chat_members (room_id, user_id) VALUES (%L, %L)$q$, room, other)); ASSERT r LIKE 'denied%', 'outsider cannot join a private chat';
  PERFORM set_config('request.jwt.claim.sub', admin, true); SET LOCAL ROLE authenticated; SELECT count(*) INTO n FROM chat_messages WHERE room_id = room; RESET ROLE; ASSERT n = 1, 'admin reads all chats';
  r := pg_temp.as_user(admin, format($q$INSERT INTO chat_messages (room_id, sender_id, body) VALUES (%L, %L, 'admin butts in')$q$, room, admin)); ASSERT r LIKE 'denied%', 'admin reads but does not post in others private chats';
  -- public channels: everyone can post, only admins create them
  SELECT id INTO general FROM chat_rooms WHERE name = 'General';
  r := pg_temp.as_user(other, format($q$INSERT INTO chat_messages (room_id, sender_id, body) VALUES (%L, %L, 'hi all')$q$, general, other)); ASSERT r = 'ok', 'anyone posts in General: ' || r;
  r := pg_temp.as_user(viewer, $q$SELECT public.chat_create_room('Ops', 'channel', true, NULL, '{}')$q$); ASSERT r LIKE 'denied%', 'viewer cannot create channels';
  r := pg_temp.as_user(viewer, $q$SELECT public.chat_create_room('My group', 'group', false, NULL, '{}')$q$); ASSERT r = 'ok', 'anyone can make a private group: ' || r;
  -- record threads are for managers and admins only
  r := pg_temp.as_user(viewer, $q$SELECT public.chat_thread('enquiry', 'e1', 'ENQ-1')$q$); ASSERT r LIKE 'denied%', 'viewer cannot open record threads';
  PERFORM set_config('request.jwt.claim.sub', mgr, true); SET LOCAL ROLE authenticated; room := public.chat_thread('enquiry', 'e1', 'ENQ-1'); ASSERT public.chat_thread('enquiry', 'e1', 'ENQ-1') = room, 'thread is reused'; RESET ROLE;
  PERFORM set_config('request.jwt.claim.sub', viewer, true); SET LOCAL ROLE authenticated; SELECT count(*) INTO n FROM chat_rooms WHERE id = room; RESET ROLE; ASSERT n = 0, 'viewer cannot see manager threads';
  -- files: only people who can see the room can fetch its files
  INSERT INTO storage.objects (bucket_id, name) VALUES ('chat-files', general::text || '/a.pdf');
  PERFORM set_config('request.jwt.claim.sub', other, true); SET LOCAL ROLE authenticated; SELECT count(*) INTO n FROM storage.objects WHERE bucket_id = 'chat-files'; RESET ROLE; ASSERT n = 1, 'file in a public channel is readable';
  INSERT INTO storage.objects (bucket_id, name) VALUES ('chat-files', room::text || '/secret.xlsx');
  PERFORM set_config('request.jwt.claim.sub', other, true); SET LOCAL ROLE authenticated; SELECT count(*) INTO n FROM storage.objects WHERE bucket_id = 'chat-files'; RESET ROLE; ASSERT n = 1, 'private files hidden from others, got ' || n;
  RAISE NOTICE 'chat checks passed';
END $$;

DO $$
DECLARE mgr text := '00000000-0000-0000-0000-00000000000b'; viewer text := '00000000-0000-0000-0000-00000000000c'; other text := '00000000-0000-0000-0000-00000000000d';
  r text; n int; c1 uuid := uuid_generate_v4(); c2 uuid := uuid_generate_v4(); c3 uuid := uuid_generate_v4();
BEGIN
  -- 009: the caller writes the call; only the two people on it can see it
  r := pg_temp.as_user(viewer, format($q$INSERT INTO call_logs (call_id, caller_id, callee_id, status) VALUES (%L, %L, %L, 'missed')$q$, c1, viewer, mgr)); ASSERT r = 'ok', 'caller logs a call: ' || r;
  r := pg_temp.as_user(viewer, format($q$INSERT INTO call_logs (call_id, caller_id, callee_id) VALUES (%L, %L, %L)$q$, c2, mgr, viewer)); ASSERT r LIKE 'denied%', 'cannot log a call as someone else';
  r := pg_temp.as_user(viewer, format($q$INSERT INTO call_logs (call_id, caller_id, callee_id, status) VALUES (%L, %L, %L, 'answered')$q$, c3, viewer, mgr)); ASSERT r = 'ok', 'second call: ' || r;
  INSERT INTO call_logs (call_id, caller_id, callee_id, status, started_at) VALUES (c2, viewer::uuid, mgr::uuid, 'ringing', now() - interval '5 minutes'); -- caller's app died mid-ring
  PERFORM set_config('request.jwt.claim.sub', other, true); SET LOCAL ROLE authenticated; SELECT count(*) INTO n FROM call_logs; RESET ROLE; ASSERT n = 0, 'outsider sees no calls';
  PERFORM set_config('request.jwt.claim.sub', mgr, true); SET LOCAL ROLE authenticated; SELECT count(*) INTO n FROM call_logs; RESET ROLE; ASSERT n = 3, 'callee sees their calls, got ' || n;
  -- the person rung cannot rewrite the outcome, only mark missed calls seen
  r := pg_temp.as_user(mgr, format($q$UPDATE call_logs SET status = 'answered' WHERE call_id = %L$q$, c1)); ASSERT r = 'ok', 'update runs: ' || r;
  SELECT count(*) INTO n FROM call_logs WHERE call_id = c1 AND status = 'missed'; ASSERT n = 1, 'callee cannot change a call';
  PERFORM set_config('request.jwt.claim.sub', mgr, true); SET LOCAL ROLE authenticated; n := public.call_missed_count(); RESET ROLE; ASSERT n = 2, 'missed + stale ringing count, got ' || n;
  PERFORM set_config('request.jwt.claim.sub', viewer, true); SET LOCAL ROLE authenticated; n := public.call_missed_count(); RESET ROLE; ASSERT n = 0, 'caller has no missed calls';
  PERFORM set_config('request.jwt.claim.sub', mgr, true); SET LOCAL ROLE authenticated; PERFORM public.call_mark_seen(); n := public.call_missed_count(); RESET ROLE; ASSERT n = 0, 'mark seen clears the badge';
  r := pg_temp.as_user(viewer, format($q$UPDATE call_logs SET status = 'answered', duration_s = 12 WHERE call_id = %L$q$, c3)); ASSERT r = 'ok', 'caller updates the call: ' || r;
  SELECT duration_s INTO n FROM call_logs WHERE call_id = c3; ASSERT n = 12, 'caller update saved';
  RAISE NOTICE 'call history checks passed';
END $$;

DO $$
DECLARE admin text := '00000000-0000-0000-0000-00000000000a'; mgr text := '00000000-0000-0000-0000-00000000000b'; viewer text := '00000000-0000-0000-0000-00000000000c';
  r text; n int; v text; req uuid;
BEGIN
  -- 010: people edit their own display name and picture, nothing else, and nobody else's
  r := pg_temp.as_user(viewer, format($q$UPDATE profiles SET full_name = '  New Name  ', avatar_url = 'https://x/a.jpg' WHERE id = %L$q$, viewer)); ASSERT r = 'ok', 'own name + picture: ' || r;
  SELECT full_name INTO v FROM profiles WHERE id = viewer::uuid; ASSERT v = 'New Name', 'name trimmed, got ' || coalesce(v, 'null');
  r := pg_temp.as_user(viewer, format($q$UPDATE profiles SET full_name = 'Hacked' WHERE id = %L$q$, mgr)); ASSERT r LIKE 'denied%%', 'cannot rename someone else: ' || r;
  r := pg_temp.as_user(viewer, format($q$UPDATE profiles SET email = 'me@evil.com' WHERE id = %L$q$, viewer)); ASSERT r LIKE 'denied%%', 'cannot change own email directly: ' || r;
  r := pg_temp.as_user(viewer, format($q$UPDATE profiles SET username = 'boss' WHERE id = %L$q$, viewer)); ASSERT r LIKE 'denied%%', 'cannot change username: ' || r;
  PERFORM set_config('request.jwt.claims', '{"email":"synced@x.com"}', true);
  r := pg_temp.as_user(viewer, format($q$UPDATE profiles SET email = 'synced@x.com', last_login = now() WHERE id = %L$q$, viewer)); ASSERT r = 'ok', 'email copy may follow the sign-in email: ' || r;
  PERFORM set_config('request.jwt.claims', '', true);
  r := pg_temp.as_user(admin, format($q$UPDATE profiles SET full_name = 'Fixed by admin' WHERE id = %L$q$, viewer)); ASSERT r = 'ok', 'admin edits anyone: ' || r;
  -- avatars: only inside your own folder
  r := pg_temp.as_user(viewer, format($q$INSERT INTO storage.objects (bucket_id, name) VALUES ('avatars', %L)$q$, viewer || '/me.jpg')); ASSERT r = 'ok', 'upload own picture: ' || r;
  r := pg_temp.as_user(viewer, format($q$INSERT INTO storage.objects (bucket_id, name) VALUES ('avatars', %L)$q$, mgr || '/me.jpg')); ASSERT r LIKE 'denied%%', 'cannot upload into someone else''s folder';

  -- requests: ask, one open at a time, no self-approval, cancel
  r := pg_temp.as_user(viewer, $q$INSERT INTO account_requests (kind, new_email) VALUES ('email', 'new@barakah.com')$q$); ASSERT r = 'ok', 'ask for email change: ' || r;
  r := pg_temp.as_user(viewer, $q$INSERT INTO account_requests (kind, new_email) VALUES ('email', 'other@barakah.com')$q$); ASSERT r LIKE 'denied%%', 'only one open email request';
  r := pg_temp.as_user(viewer, $q$INSERT INTO account_requests (kind, new_email) VALUES ('email', 'not-an-email')$q$); ASSERT r LIKE 'denied%%', 'email must look valid';
  r := pg_temp.as_user(viewer, $q$INSERT INTO account_requests (kind, status) VALUES ('password', 'approved')$q$); ASSERT r LIKE 'denied%%', 'cannot file an already-approved request';
  r := pg_temp.as_user(viewer, $q$INSERT INTO account_requests (kind) VALUES ('password')$q$); ASSERT r = 'ok', 'ask for password change: ' || r;
  SELECT id INTO req FROM account_requests WHERE kind = 'password' AND user_id = viewer::uuid;
  r := pg_temp.as_user(viewer, format($q$UPDATE account_requests SET status = 'approved' WHERE id = %L$q$, req)); ASSERT r = 'ok', 'update runs: ' || r;
  SELECT status INTO v FROM account_requests WHERE id = req; ASSERT v = 'pending', 'cannot approve own request, got ' || v;
  PERFORM set_config('request.jwt.claim.sub', mgr, true); SET LOCAL ROLE authenticated; SELECT count(*) INTO n FROM account_requests; RESET ROLE; ASSERT n = 0, 'others cannot see your requests';
  PERFORM set_config('request.jwt.claim.sub', admin, true); SET LOCAL ROLE authenticated; SELECT count(*) INTO n FROM account_requests WHERE status = 'pending'; RESET ROLE; ASSERT n = 2, 'admin sees requests';
  PERFORM set_config('request.jwt.claim.sub', viewer, true); SET LOCAL ROLE authenticated; PERFORM public.account_request_cancel(req); RESET ROLE;
  SELECT status INTO v FROM account_requests WHERE id = req; ASSERT v = 'cancelled', 'cancel own request';

  -- notifications: keys are secret, admin sets them, people subscribe their own device
  r := pg_temp.as_user(viewer, $q$SELECT * FROM push_config$q$); ASSERT r LIKE 'denied%%', 'nobody reads the private key: ' || r;
  r := pg_temp.as_user(viewer, format($q$SELECT public.push_set_keys(%L, %L)$q$, repeat('P', 87), repeat('k', 43))); ASSERT r LIKE 'denied%%', 'only admin sets keys';
  r := pg_temp.as_user(admin, format($q$SELECT public.push_set_keys(%L, %L)$q$, repeat('P', 87), repeat('k', 43))); ASSERT r = 'ok', 'admin sets keys: ' || r;
  PERFORM set_config('request.jwt.claim.sub', viewer, true); SET LOCAL ROLE authenticated; v := public.push_public_key(); RESET ROLE; ASSERT v = repeat('P', 87), 'public key handed out';
  r := pg_temp.as_user(viewer, $q$SELECT public.push_subscribe('https://push.example/abc', 'p', 'a', 'Chrome')$q$); ASSERT r = 'ok', 'subscribe: ' || r;
  r := pg_temp.as_user(mgr, $q$SELECT public.push_subscribe('https://push.example/abc', 'p2', 'a2', 'Chrome')$q$); ASSERT r = 'ok', 'shared device re-subscribes: ' || r;
  SELECT user_id::text INTO v FROM push_subscriptions WHERE endpoint = 'https://push.example/abc'; ASSERT v = mgr, 'device follows the last person signed in';
  PERFORM set_config('request.jwt.claim.sub', viewer, true); SET LOCAL ROLE authenticated; SELECT count(*) INTO n FROM push_subscriptions; RESET ROLE; ASSERT n = 0, 'cannot see other people''s devices';
  r := pg_temp.as_user(viewer, $q$SELECT public.push_subscribe('http://insecure/x', 'p', 'a', 'x')$q$); ASSERT r LIKE 'denied%%', 'https endpoints only';
  RAISE NOTICE 'profile, request and notification checks passed';
END $$;

-- 013: stock changes add to what is stored (not what the app last saw), log the movement, and never half-happen
DO $$
DECLARE mgr text := '00000000-0000-0000-0000-00000000000b'; viewer text := '00000000-0000-0000-0000-00000000000c';
  pid text := '10000000-0000-0000-0000-000000000020'; r text; n int; v text; moves int;
BEGIN
  SELECT count(*) INTO moves FROM stock_movements WHERE product_id = pid::uuid;
  r := pg_temp.as_user(mgr, format($q$SELECT public.adjust_stock(%L, 'bv', -5)$q$, pid)); ASSERT r = 'ok', 'manager takes 5 out: ' || r;
  r := pg_temp.as_user(mgr, format($q$SELECT public.adjust_stock(%L, 'bv', -3)$q$, pid)); ASSERT r = 'ok', 'second change: ' || r;
  SELECT qty_bv INTO n FROM products WHERE id = pid::uuid; ASSERT n = 12, '20 - 5 - 3 = 12, got ' || n;
  r := pg_temp.as_user(mgr, format($q$SELECT public.adjust_stock(%L, 'bv', NULL, 9, 'adjustment', 'Stock count', 'Counted')$q$, pid)); ASSERT r = 'ok', 'set count: ' || r;
  SELECT notes INTO v FROM stock_movements WHERE product_id = pid::uuid AND type = 'adjustment'; ASSERT v = 'Counted · Set to 9 (was 12)', 'adjustment note, got ' || coalesce(v, 'null');
  SELECT qty_change INTO n FROM stock_movements WHERE product_id = pid::uuid AND type = 'adjustment'; ASSERT n = -3, 'adjustment logs the real change, got ' || n;
  r := pg_temp.as_user(mgr, format($q$SELECT public.adjust_stock(%L, 'bv', -10)$q$, pid)); ASSERT r LIKE 'denied%%Only 9 in stock%%', 'cannot go below zero: ' || r;
  r := pg_temp.as_user(viewer, format($q$SELECT public.adjust_stock(%L, 'bv', 1)$q$, pid)); ASSERT r LIKE 'denied%%', 'viewer cannot change stock: ' || r;
  r := pg_temp.as_user(mgr, format($q$SELECT public.transfer_stock(%L, 'is', 'sw', 50)$q$, pid)); ASSERT r LIKE 'denied%%', 'transfer more than stock: ' || r;
  SELECT qty_is || '/' || qty_sw INTO v FROM products WHERE id = pid::uuid; ASSERT v = '40/0', 'failed transfer changed nothing, got ' || v;
  r := pg_temp.as_user(mgr, format($q$SELECT public.transfer_stock(%L, 'is', 'sw', 10, 'T-1')$q$, pid)); ASSERT r = 'ok', 'transfer: ' || r;
  SELECT qty_is || '/' || qty_sw INTO v FROM products WHERE id = pid::uuid; ASSERT v = '30/10', 'transfer moved 10, got ' || v;
  SELECT count(*) - moves INTO n FROM stock_movements WHERE product_id = pid::uuid; ASSERT n = 5, 'one movement per change, got ' || n;
  SELECT count(*) INTO n FROM stock_movements WHERE product_id = pid::uuid AND created_by = mgr::uuid; ASSERT n = 5, 'movements record who, got ' || n;
  RAISE NOTICE 'atomic stock checks passed';
END $$;

-- 014: payments fill an invoice up to its total; paid when covered, unpaid again if a payment is removed
DO $$
DECLARE admin text := '00000000-0000-0000-0000-00000000000a'; mgr text := '00000000-0000-0000-0000-00000000000b'; viewer text := '00000000-0000-0000-0000-00000000000c';
  inv uuid; v text; r text; pay uuid;
BEGIN
  INSERT INTO invoices (inv_no, company, client, total, status) VALUES ('INV-T-PAY', 'bv', 'Client A', 1000, 'issued') RETURNING id INTO inv;
  r := pg_temp.as_user(viewer, format($q$INSERT INTO invoice_payments (invoice_id, amount) VALUES (%L, 10)$q$, inv)); ASSERT r LIKE 'denied%%', 'viewer cannot record a payment: ' || r;
  r := pg_temp.as_user(mgr, format($q$INSERT INTO invoice_payments (invoice_id, amount, method) VALUES (%L, 400, 'Bank transfer')$q$, inv)); ASSERT r = 'ok', 'part payment: ' || r;
  SELECT status INTO v FROM invoices WHERE id = inv; ASSERT v = 'issued', 'part paid stays unpaid, got ' || v;
  r := pg_temp.as_user(mgr, format($q$INSERT INTO invoice_payments (invoice_id, amount) VALUES (%L, 700)$q$, inv)); ASSERT r LIKE 'denied%%Only 600.00 is still owed%%', 'cannot overpay: ' || r;
  r := pg_temp.as_user(mgr, format($q$INSERT INTO invoice_payments (invoice_id, amount) VALUES (%L, 600)$q$, inv)); ASSERT r = 'ok', 'rest paid: ' || r;
  SELECT status INTO v FROM invoices WHERE id = inv; ASSERT v = 'paid', 'fully paid, got ' || v;
  SELECT created_by::text INTO v FROM invoice_payments WHERE invoice_id = inv AND amount = 600; ASSERT v = mgr, 'records who';
  SELECT id INTO pay FROM invoice_payments WHERE invoice_id = inv AND amount = 600;
  r := pg_temp.as_user(mgr, format($q$DELETE FROM invoice_payments WHERE id = %L$q$, pay));
  SELECT status INTO v FROM invoices WHERE id = inv; ASSERT v = 'paid', 'manager delete has no effect';
  r := pg_temp.as_user(admin, format($q$DELETE FROM invoice_payments WHERE id = %L$q$, pay)); ASSERT r = 'ok', 'admin removes payment: ' || r;
  SELECT status INTO v FROM invoices WHERE id = inv; ASSERT v = 'issued', 'unpaid again, got ' || v;
  UPDATE invoices SET status = 'void' WHERE id = inv;
  r := pg_temp.as_user(mgr, format($q$INSERT INTO invoice_payments (invoice_id, amount) VALUES (%L, 1)$q$, inv)); ASSERT r LIKE 'denied%%void%%', 'no payment on a void invoice: ' || r;
  DELETE FROM invoices WHERE id = inv;
  RAISE NOTICE 'payment checks passed';
END $$;

-- 015: the public product sheet shows one product's catalogue facts and nothing private
DO $$
DECLARE pid uuid := '10000000-0000-0000-0000-000000000007'; j jsonb; n int;
BEGIN
  INSERT INTO product_documents (product_id, name, type, file_url) VALUES (pid, 'DS.pdf', 'datasheet', 'https://x/ds.pdf'), (pid, 'Heat 123 MTC.pdf', 'mtc', 'https://x/mtc.pdf');
  SET LOCAL ROLE anon;
  j := public.product_sheet(pid);
  BEGIN PERFORM 1 FROM products LIMIT 1; GET DIAGNOSTICS n = ROW_COUNT; EXCEPTION WHEN others THEN n := -1; END;
  RESET ROLE;
  ASSERT j->>'name' = 'Product 7', 'anon sees the name, got ' || coalesce(j->>'name', 'null');
  ASSERT (j->>'in_stock')::boolean, 'shows availability';
  ASSERT NOT (j ? 'qty_bv') AND NOT (j ? 'min_qty') AND NOT (j ? 'created_by'), 'no stock numbers or staff ids: ' || j::text;
  ASSERT jsonb_array_length(j->'documents') = 1 AND j->'documents'->0->>'type' = 'datasheet', 'datasheet only, no MTC: ' || (j->'documents')::text;
  ASSERT (j->>'price')::numeric = 70, 'price shown when show_price is on';
  ASSERT n <= 0, 'anon still cannot read the products table directly';
  UPDATE products SET show_price = false WHERE id = pid;
  ASSERT public.product_sheet(pid)->'price' = 'null'::jsonb, 'price hidden when show_price is off';
  UPDATE products SET archived_at = now() WHERE id = pid;
  ASSERT public.product_sheet(pid) IS NULL, 'archived product has no sheet';
  UPDATE products SET archived_at = NULL, show_price = true WHERE id = pid;
  DELETE FROM product_documents WHERE product_id = pid;
  RAISE NOTICE 'product sheet checks passed';
END $$;

-- 016: a receipt adds stock and keeps its heat number and MTC
DO $$
DECLARE mgr text := '00000000-0000-0000-0000-00000000000b'; viewer text := '00000000-0000-0000-0000-00000000000c';
  pid text := '10000000-0000-0000-0000-000000000030'; doc uuid; r text; n int; v text;
BEGIN
  INSERT INTO product_documents (product_id, name, type, file_url) VALUES (pid::uuid, 'MTC H-4471', 'mtc', 'https://x/m.pdf') RETURNING id INTO doc;
  r := pg_temp.as_user(mgr, format($q$SELECT public.receive_stock(%L, 'bv', 12, 'PO-1', 'PO receipt', ' H-4471 ', %L)$q$, pid, doc)); ASSERT r = 'ok', 'receive: ' || r;
  SELECT qty_bv INTO n FROM products WHERE id = pid::uuid; ASSERT n = 42, '30 + 12 = 42, got ' || n;
  SELECT heat_no || '|' || mtc_doc_id::text || '|' || qty_change INTO v FROM stock_movements WHERE product_id = pid::uuid AND reference = 'PO-1';
  ASSERT v = 'H-4471|' || doc || '|12', 'heat number, MTC and quantity kept, got ' || coalesce(v, 'null');
  r := pg_temp.as_user(viewer, format($q$SELECT public.receive_stock(%L, 'bv', 1)$q$, pid)); ASSERT r LIKE 'denied%%', 'viewer cannot receive: ' || r;
  r := pg_temp.as_user(mgr, format($q$SELECT public.receive_stock(%L, 'bv', 0)$q$, pid)); ASSERT r LIKE 'denied%%more than 0%%', 'zero refused: ' || r;
  DELETE FROM product_documents WHERE id = doc;
  SELECT count(*) INTO n FROM stock_movements WHERE product_id = pid::uuid AND reference = 'PO-1' AND mtc_doc_id IS NULL; ASSERT n = 1, 'deleting the MTC keeps the receipt';
  RAISE NOTICE 'heat number checks passed';
END $$;

-- 017: products share a card through the lead's id; removing the lead frees the others
DO $$
DECLARE mgr text := '00000000-0000-0000-0000-00000000000b'; viewer text := '00000000-0000-0000-0000-00000000000c';
  lead uuid; a uuid := '10000000-0000-0000-0000-000000000021'; r text; n int;
BEGIN
  INSERT INTO products (name) VALUES ('Card lead') RETURNING id INTO lead;
  r := pg_temp.as_user(mgr, format($q$UPDATE products SET card_id = %L WHERE id IN (%L, %L)$q$, lead, lead, a)); ASSERT r = 'ok', 'manager links: ' || r;
  SELECT count(*) INTO n FROM products WHERE card_id = lead; ASSERT n = 2, 'two products on the card, got ' || n;
  r := pg_temp.as_user(viewer, format($q$UPDATE products SET card_id = NULL WHERE id = %L$q$, a));
  SELECT count(*) INTO n FROM products WHERE card_id = lead; ASSERT n = 2, 'viewer cannot unlink';
  DELETE FROM products WHERE id = lead;
  SELECT count(*) INTO n FROM products WHERE id = a AND card_id IS NULL; ASSERT n = 1, 'deleting the lead frees the card';
  RAISE NOTICE 'product card checks passed';
END $$;

-- 020: the activity log is closed to visitors who are not signed in; people log only as themselves
CREATE OR REPLACE FUNCTION pg_temp.as_anon(q text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE n int;
BEGIN
  EXECUTE 'SET LOCAL ROLE anon';
  BEGIN EXECUTE q INTO n; EXCEPTION WHEN others THEN RESET ROLE; RETURN 'denied: ' || SQLERRM; END;
  RESET ROLE; RETURN 'ok ' || coalesce(n::text, '');
END $$;

DO $$
DECLARE admin text := '00000000-0000-0000-0000-00000000000a'; mgr text := '00000000-0000-0000-0000-00000000000b'; viewer text := '00000000-0000-0000-0000-00000000000c';
  r text; n int; pid uuid; counter int; inv_count int;
BEGIN
  r := pg_temp.as_anon($q$SELECT count(*) FROM activity_log$q$); ASSERT r LIKE 'denied%', 'visitor cannot read the log: ' || r;
  r := pg_temp.as_anon($q$INSERT INTO activity_log (type, details) VALUES ('x','forged')$q$); ASSERT r LIKE 'denied%', 'visitor cannot write the log: ' || r;
  r := pg_temp.as_user(viewer, $q$INSERT INTO activity_log (type, details, user_id) VALUES ('x','as someone else','00000000-0000-0000-0000-00000000000a')$q$); ASSERT r LIKE 'denied%', 'no logging as someone else: ' || r;
  r := pg_temp.as_user(viewer, $q$INSERT INTO activity_log (type, details, user_id) VALUES ('x','as me','00000000-0000-0000-0000-00000000000c')$q$); ASSERT r = 'ok', 'logs as self: ' || r;
  r := pg_temp.as_user(viewer, $q$DELETE FROM activity_log$q$);
  SELECT count(*) INTO n FROM activity_log; ASSERT n > 0, 'viewer delete removed nothing';
  r := pg_temp.as_user(mgr, $q$UPDATE activity_log SET details = 'changed'$q$);
  SELECT count(*) INTO n FROM activity_log WHERE details = 'changed'; ASSERT n = 0, 'nobody edits an entry';

  -- 020: an invoice and its stock change together, or not at all
  UPDATE products SET qty_bv = 10 WHERE code = 'CSGV-001' RETURNING id INTO pid;
  SELECT count(*) INTO inv_count FROM invoices;
  SELECT coalesce(max(last_value), 0) INTO counter FROM doc_counters WHERE prefix = 'INV-BV-' || to_char(now(), 'YYYY');
  r := pg_temp.as_user(mgr, format($q$SELECT public.issue_invoice('{"company":"bv","client":"A","total":10,"lines":[{"product_id":"%s","qty":3},{"product_id":"%s","qty":50}]}', 'bv')$q$, pid, pid));
  ASSERT r LIKE 'denied%Only 7 in stock%', 'short line refuses the whole invoice: ' || r;
  SELECT qty_bv INTO n FROM products WHERE id = pid; ASSERT n = 10, 'first line not taken, stock ' || n;
  SELECT count(*) INTO n FROM invoices; ASSERT n = inv_count, 'no invoice saved';
  SELECT coalesce(max(last_value), 0) INTO n FROM doc_counters WHERE prefix = 'INV-BV-' || to_char(now(), 'YYYY'); ASSERT n = counter, 'invoice number not used up';
  r := pg_temp.as_user(viewer, format($q$SELECT public.issue_invoice('{"company":"bv","client":"A","lines":[]}', NULL)$q$)); ASSERT r LIKE 'denied%', 'viewer cannot invoice: ' || r;
  r := pg_temp.as_user(mgr, format($q$SELECT public.issue_invoice('{"company":"bv","client":"A","total":10,"lines":[{"product_id":"%s","qty":3},{"desc":"labour","qty":1}]}', 'bv')$q$, pid));
  ASSERT r = 'ok', 'manager invoices: ' || r;
  SELECT qty_bv INTO n FROM products WHERE id = pid; ASSERT n = 7, 'stock taken once, left ' || n;
  SELECT count(*) INTO n FROM invoices i JOIN stock_movements m ON m.reference = i.inv_no WHERE i.stock_deducted AND i.status = 'issued' AND m.qty_change = -3; ASSERT n = 1, 'invoice marked deducted, movement under its number';
  RAISE NOTICE 'activity log and invoice checks passed';
END $$;

-- 018: only an admin resets all stock; every non-zero quantity is logged first
DO $$
DECLARE admin text := '00000000-0000-0000-0000-00000000000a'; mgr text := '00000000-0000-0000-0000-00000000000b';
  r text; n int; before_moves int; nonzero int;
BEGIN
  SELECT count(*) INTO nonzero FROM products WHERE qty_bv <> 0 OR qty_is <> 0 OR qty_sw <> 0;
  ASSERT public.zero_all_stock('x', true) = nonzero, 'check mode counts';
  r := pg_temp.as_user(mgr, $q$SELECT public.zero_all_stock('Stock take test')$q$); ASSERT r LIKE 'denied%%Only an admin%%', 'manager refused: ' || r;
  SELECT count(*) INTO n FROM products WHERE qty_bv <> 0 OR qty_is <> 0 OR qty_sw <> 0; ASSERT n = nonzero, 'nothing changed by the refused call';
  SELECT count(*) INTO before_moves FROM stock_movements;
  r := pg_temp.as_user(admin, $q$SELECT public.zero_all_stock('Stock take test')$q$); ASSERT r = 'ok', 'admin resets: ' || r;
  SELECT count(*) INTO n FROM products WHERE qty_bv <> 0 OR qty_is <> 0 OR qty_sw <> 0; ASSERT n = 0, 'all zero, left ' || n;
  SELECT count(*) INTO n FROM stock_movements WHERE reference = 'Stock take test'; ASSERT n > 0 AND n = (SELECT count(*) FROM stock_movements) - before_moves, 'one movement per non-zero quantity';
  RAISE NOTICE 'stock take reset checks passed';

END $$;

-- 021: a user limited to one company is held to it by the database, not just the screens
DO $$
DECLARE lim text := '00000000-0000-0000-0000-00000000000e'; mgr text := '00000000-0000-0000-0000-00000000000b';
  viewer text := '00000000-0000-0000-0000-00000000000c'; admin text := '00000000-0000-0000-0000-00000000000a';
  r text; n int; pid uuid;
BEGIN
  INSERT INTO profiles (id, email, full_name, role, company_access) VALUES (lim::uuid, 'is@x.com', 'Iron Spring only', 'manager', 'is') ON CONFLICT (id) DO NOTHING;
  SELECT id INTO pid FROM products WHERE code = 'CSGV-001';
  UPDATE products SET qty_bv = 10, qty_is = 10, qty_sw = 0 WHERE id = pid;
  INSERT INTO quotations (id, quot_no, company, client, status) VALUES
    ('21000000-0000-0000-0000-000000000001', 'QT-BV-021', 'bv', 'BV client', 'draft'), ('21000000-0000-0000-0000-000000000002', 'QT-IS-021', 'is', 'IS client', 'draft');
  INSERT INTO quotation_lines (quotation_id, product_id, qty) VALUES ('21000000-0000-0000-0000-000000000001', pid, 1), ('21000000-0000-0000-0000-000000000002', pid, 1);

  PERFORM set_config('request.jwt.claim.sub', lim, true); SET LOCAL ROLE authenticated;
  SELECT count(*) INTO n FROM quotations WHERE company IS DISTINCT FROM 'is'; ASSERT n = 0, 'limited user sees no other company''s quotations: ' || n;
  SELECT count(*) INTO n FROM quotations WHERE quot_no = 'QT-IS-021'; ASSERT n = 1, 'limited user sees their own company';
  SELECT count(*) INTO n FROM quotation_lines WHERE quotation_id = '21000000-0000-0000-0000-000000000001'; ASSERT n = 0, 'nor its lines';
  SELECT count(*) INTO n FROM stock_movements WHERE company IS DISTINCT FROM 'is' AND company IS NOT NULL; ASSERT n = 0, 'nor its stock movements';
  SELECT count(*) INTO n FROM products; ASSERT n > 0, 'products stay visible';
  RESET ROLE;
  PERFORM set_config('request.jwt.claim.sub', mgr, true); SET LOCAL ROLE authenticated;
  SELECT count(*) INTO n FROM quotations WHERE quot_no LIKE 'QT-%-021'; RESET ROLE; ASSERT n = 2, 'all-companies user sees both';

  r := pg_temp.as_user(lim, $q$INSERT INTO quotations (quot_no, company, client) VALUES ('QT-BV-X', 'bv', 'x')$q$); ASSERT r LIKE 'denied%', 'limited user cannot add a BV quotation: ' || r;
  r := pg_temp.as_user(lim, $q$UPDATE quotations SET company = 'bv' WHERE quot_no = 'QT-IS-021'$q$); ASSERT r LIKE 'denied%', 'nor move one to BV: ' || r;
  r := pg_temp.as_user(lim, $q$INSERT INTO quotation_lines (quotation_id, qty) VALUES ('21000000-0000-0000-0000-000000000001', 1)$q$); ASSERT r LIKE 'denied%', 'nor add lines to a BV quotation: ' || r;
  r := pg_temp.as_user(lim, $q$INSERT INTO quotations (quot_no, company, client) VALUES ('QT-IS-X', 'is', 'x')$q$); ASSERT r = 'ok', 'limited user adds their own: ' || r;
  r := pg_temp.as_user(lim, $q$UPDATE products SET qty_bv = 99 WHERE code = 'CSGV-001'$q$); ASSERT r LIKE 'denied%can''t change Barakah Valves stock%', 'limited user cannot set BV stock: ' || r;
  r := pg_temp.as_user(lim, $q$SELECT public.adjust_stock((SELECT id FROM products WHERE code = 'CSGV-001'), 'bv', -1)$q$); ASSERT r LIKE 'denied%', 'nor through adjust_stock: ' || r;
  r := pg_temp.as_user(lim, $q$SELECT public.adjust_stock((SELECT id FROM products WHERE code = 'CSGV-001'), 'is', -1)$q$); ASSERT r = 'ok', 'own company stock changes: ' || r;
  r := pg_temp.as_user(lim, $q$UPDATE products SET name = name WHERE code = 'CSGV-001'$q$); ASSERT r = 'ok', 'other product fields still edit: ' || r;
  r := pg_temp.as_user(lim, $q$SELECT public.transfer_stock((SELECT id FROM products WHERE code = 'CSGV-001'), 'bv', 'is', 2)$q$); ASSERT r LIKE 'denied%', 'cannot pull stock out of BV: ' || r;
  r := pg_temp.as_user(lim, $q$SELECT public.transfer_stock((SELECT id FROM products WHERE code = 'CSGV-001'), 'is', 'bv', 2)$q$); ASSERT r = 'ok', 'can send own stock to BV: ' || r;
  ASSERT (SELECT qty_bv = 12 AND qty_is = 7 FROM products WHERE id = pid), 'transfer moved both sides';
  r := pg_temp.as_user(viewer, $q$SELECT public.transfer_stock((SELECT id FROM products WHERE code = 'CSGV-001'), 'is', 'bv', 1)$q$); ASSERT r LIKE 'denied%Only a manager%', 'viewer cannot transfer: ' || r;
  r := pg_temp.as_user(mgr, $q$SELECT public.adjust_stock((SELECT id FROM products WHERE code = 'CSGV-001'), 'bv', -1)$q$); ASSERT r = 'ok', 'all-companies manager unaffected: ' || r;
  PERFORM set_config('request.jwt.claim.sub', '', true);
  UPDATE profiles SET company_access = 'sw' WHERE id = admin::uuid;
  r := pg_temp.as_user(admin, $q$SELECT public.adjust_stock((SELECT id FROM products WHERE code = 'CSGV-001'), 'bv', -1)$q$); ASSERT r = 'ok', 'admins are never limited: ' || r;
  PERFORM set_config('request.jwt.claim.sub', '', true);
  UPDATE profiles SET company_access = 'all' WHERE id = admin::uuid;
  DELETE FROM quotation_lines WHERE quotation_id IN (SELECT id FROM quotations WHERE quot_no LIKE 'QT-%-021' OR quot_no = 'QT-IS-X');
  DELETE FROM quotations WHERE quot_no LIKE 'QT-%-021' OR quot_no = 'QT-IS-X';
  RAISE NOTICE 'company access checks passed';
END $$;

-- 022: self sign-ups see nothing until enabled; one live invoice per quotation; voiding returns stock; enquiry threads follow the company
DO $$
DECLARE admin text := '00000000-0000-0000-0000-00000000000a'; mgr text := '00000000-0000-0000-0000-00000000000b';
  lim text := '00000000-0000-0000-0000-00000000000e'; newu text := '00000000-0000-0000-0000-0000000000dd';
  pid uuid; qid uuid := '22000000-0000-0000-0000-000000000001'; inv uuid; enq uuid; room uuid; r text; n int; v text; ok boolean;
BEGIN
  SELECT status INTO v FROM profiles WHERE id = newu::uuid; ASSERT v = 'inactive', 'self sign-up starts disabled, got ' || v;
  PERFORM set_config('request.jwt.claim.sub', newu, true); SET LOCAL ROLE authenticated;
  SELECT (SELECT count(*) FROM products) + (SELECT count(*) FROM quotations) + (SELECT count(*) FROM invoices) + (SELECT count(*) FROM settings) INTO n;
  RESET ROLE; ASSERT n = 0, 'disabled account reads nothing, saw ' || n;
  PERFORM set_config('request.jwt.claim.sub', newu, true); SET LOCAL ROLE authenticated;
  SELECT count(*) INTO n FROM profiles; RESET ROLE; ASSERT n = 1, 'disabled account sees only its own profile, saw ' || n;
  r := pg_temp.as_user(newu, $q$UPDATE profiles SET status = 'active' WHERE id = '00000000-0000-0000-0000-0000000000dd'$q$); ASSERT r LIKE 'denied%', 'cannot enable itself: ' || r;
  PERFORM set_config('request.jwt.claim.sub', mgr, true); SET LOCAL ROLE authenticated;
  SELECT count(*) INTO n FROM products; RESET ROLE; ASSERT n > 0, 'enabled accounts still read products';

  UPDATE products SET qty_bv = 10 WHERE code = 'CSGV-001' RETURNING id INTO pid;
  INSERT INTO quotations (id, quot_no, company, client, status) VALUES (qid, 'QT-BV-022', 'bv', 'Twice', 'accepted');
  INSERT INTO quotation_lines (quotation_id, product_id, qty) VALUES (qid, pid, 2);
  r := pg_temp.as_user(mgr, format($q$SELECT public.issue_invoice('{"quotation_id":"%s","company":"bv","client":"Twice","lines":[{"product_id":"%s","qty":2}]}', 'bv')$q$, qid, pid));
  ASSERT r = 'ok', 'first invoice: ' || r;
  r := pg_temp.as_user(mgr, format($q$SELECT public.issue_invoice('{"quotation_id":"%s","company":"bv","client":"Twice","lines":[{"product_id":"%s","qty":2}]}', 'bv')$q$, qid, pid));
  ASSERT r LIKE 'denied%already has invoice%', 'second invoice refused: ' || r;
  SELECT qty_bv INTO n FROM products WHERE id = pid; ASSERT n = 8, 'stock taken once, left ' || n;

  SELECT id INTO inv FROM invoices WHERE quotation_id = qid;
  r := pg_temp.as_user(mgr, format($q$SELECT public.void_invoice('%s')$q$, inv)); ASSERT r LIKE 'denied%Only an admin%', 'manager cannot void: ' || r;
  r := pg_temp.as_user(mgr, format($q$UPDATE invoices SET status = 'void' WHERE id = '%s'$q$, inv)); ASSERT r LIKE 'denied%Only an admin%', 'nor by an update: ' || r;
  r := pg_temp.as_user(mgr, format($q$UPDATE invoices SET status = 'paid' WHERE id = '%s'$q$, inv)); ASSERT r = 'ok', 'manager still marks paid: ' || r;
  r := pg_temp.as_user(admin, format($q$SELECT public.void_invoice('%s')$q$, inv)); ASSERT r = 'ok', 'admin voids: ' || r;
  SELECT qty_bv INTO n FROM products WHERE id = pid; ASSERT n = 10, 'void put the stock back, now ' || n;
  r := pg_temp.as_user(admin, format($q$SELECT public.void_invoice('%s')$q$, inv)); ASSERT r LIKE 'denied%already void%', 'void twice refused: ' || r;
  SELECT qty_bv INTO n FROM products WHERE id = pid; ASSERT n = 10, 'second void returned nothing, now ' || n;
  r := pg_temp.as_user(mgr, format($q$SELECT public.issue_invoice('{"quotation_id":"%s","company":"bv","client":"Twice","lines":[{"product_id":"%s","qty":2}]}', NULL)$q$, qid, pid));
  ASSERT r = 'ok', 'after a void the quotation can be invoiced again: ' || r;

  INSERT INTO enquiries (enq_no, company, client, lines) VALUES ('ENQ-BV-022', 'bv', 'Thread', '[]') RETURNING id INTO enq;
  PERFORM set_config('request.jwt.claim.sub', mgr, true); SET LOCAL ROLE authenticated;
  room := public.chat_thread('enquiry', enq::text, 'ENQ-BV-022'); ok := public.chat_can_see(room); RESET ROLE;
  ASSERT ok, 'all-companies manager sees the thread';
  PERFORM set_config('request.jwt.claim.sub', lim, true); SET LOCAL ROLE authenticated;
  ok := public.chat_can_see(room); SELECT count(*) INTO n FROM chat_rooms WHERE id = room; RESET ROLE;
  ASSERT NOT ok AND n = 0, 'Iron Spring manager cannot see a BV enquiry thread';
  PERFORM set_config('request.jwt.claim.sub', '', true);
  RAISE NOTICE '022 checks passed';
END $$;

-- 023: chat memberships can't be moved, numbers and invoices are protected, orders are received once, anon reaches nothing
DO $$
DECLARE admin text := '00000000-0000-0000-0000-00000000000a'; mgr text := '00000000-0000-0000-0000-00000000000b';
  viewer text := '00000000-0000-0000-0000-00000000000c'; newu text := '00000000-0000-0000-0000-0000000000dd';
  priv uuid; own uuid; r text; n int; v text; pid uuid; po uuid; l1 uuid; l2 uuid; inv uuid; sup uuid;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', '', true);
  INSERT INTO chat_rooms (kind, name) VALUES ('group', 'Private 023') RETURNING id INTO priv;
  INSERT INTO chat_members (room_id, user_id) VALUES (priv, admin::uuid);
  INSERT INTO chat_rooms (kind, name) VALUES ('group', 'Mine 023') RETURNING id INTO own;
  INSERT INTO chat_members (room_id, user_id) VALUES (own, viewer::uuid);
  INSERT INTO chat_messages (room_id, sender_id, body) VALUES (own, viewer::uuid, 'hello 023');
  r := pg_temp.as_user(viewer, format($q$UPDATE chat_members SET room_id = '%s' WHERE room_id = '%s' AND user_id = '%s'$q$, priv, own, viewer)); ASSERT r LIKE 'denied%', 'membership moved into a private chat: ' || r;
  r := pg_temp.as_user(viewer, format($q$UPDATE chat_members SET muted = true WHERE room_id = '%s' AND user_id = '%s'$q$, own, viewer)); ASSERT r = 'ok', 'muting still works: ' || r;
  r := pg_temp.as_user(viewer, format($q$UPDATE chat_messages SET room_id = '%s' WHERE body = 'hello 023'$q$, priv)); ASSERT r LIKE 'denied%', 'message moved into a private chat: ' || r;
  r := pg_temp.as_user(viewer, $q$UPDATE chat_messages SET body = 'edited 023' WHERE body = 'hello 023'$q$); ASSERT r = 'ok', 'own message still edits: ' || r;
  DELETE FROM chat_rooms WHERE id IN (priv, own);

  r := pg_temp.as_user(viewer, $q$SELECT public.next_doc_no('INV-BV-2030')$q$); ASSERT r LIKE 'denied%Only a manager%', 'viewer took a number: ' || r;
  r := pg_temp.as_user(viewer, $q$SELECT public.next_doc_no('invalid')$q$); ASSERT r LIKE 'denied%Invalid prefix%', 'the Settings check still reads: ' || r;
  r := pg_temp.as_user(mgr, $q$SELECT public.next_doc_no('INV-BV-2030')$q$); ASSERT r = 'ok', 'manager takes a number: ' || r;
  r := pg_temp.as_user(newu, $q$SELECT public.chat_thread('enquiry', 'x', 'x')$q$); ASSERT r LIKE 'denied%Not allowed%', 'disabled account opened a thread: ' || r;
  r := pg_temp.as_user(newu, $q$SELECT public.chat_add_members('00000000-0000-0000-0000-000000000000', '{}')$q$); ASSERT r LIKE 'denied%Not allowed%', 'disabled account added chat members: ' || r;

  PERFORM pg_temp.as_user(mgr, format($q$DELETE FROM profiles WHERE id = '%s'$q$, newu));
  ASSERT EXISTS (SELECT 1 FROM profiles WHERE id = newu::uuid), 'a manager deleted a profile';
  r := pg_temp.as_user(mgr, $q$INSERT INTO profiles (id, email) VALUES ('00000000-0000-0000-0000-0000000000ee', 'x@x.com')$q$); ASSERT r LIKE 'denied%', 'a manager added a profile: ' || r;

  INSERT INTO invoices (inv_no, company, client, lines, subtotal, vat, total, status) VALUES ('INV-023', 'bv', 'Fixed', '[]', 100, 15, 115, 'issued') RETURNING id INTO inv;
  r := pg_temp.as_user(mgr, format($q$UPDATE invoices SET total = 1 WHERE id = '%s'$q$, inv)); ASSERT r LIKE 'denied%can''t be changed%', 'manager changed an invoice total: ' || r;
  r := pg_temp.as_user(mgr, format($q$INSERT INTO invoice_payments (invoice_id, amount) VALUES ('%s', 115)$q$, inv)); ASSERT r = 'ok', 'payment still recorded: ' || r;
  SELECT status INTO v FROM invoices WHERE id = inv; ASSERT v = 'paid', 'payment marks it paid, got ' || v;
  DELETE FROM invoices WHERE id = inv;

  SELECT id INTO pid FROM products WHERE code = 'CSGV-001'; UPDATE products SET qty_bv = 10 WHERE id = pid;
  INSERT INTO purchase_orders (po_no, company, supplier, status) VALUES ('PO-023', 'bv', 'Somebody', 'pending') RETURNING id INTO po;
  INSERT INTO purchase_order_lines (po_id, product_id, qty_ordered, qty_received) VALUES (po, pid, 5, 0) RETURNING id INTO l1;
  INSERT INTO purchase_order_lines (po_id, product_id, qty_ordered, qty_received) VALUES (po, pid, 1, 0) RETURNING id INTO l2;
  r := pg_temp.as_user(viewer, format($q$SELECT public.receive_po_line('%s', 1)$q$, l1)); ASSERT r LIKE 'denied%', 'viewer received goods: ' || r;
  r := pg_temp.as_user(mgr, format($q$SELECT public.receive_po_line('%s', 6)$q$, l1)); ASSERT r LIKE 'denied%Only 5 still to receive%', 'received more than ordered: ' || r;
  r := pg_temp.as_user(mgr, format($q$SELECT public.receive_po_line('%s', 5, 'H-1')$q$, l1)); ASSERT r = 'ok', 'line received: ' || r;
  r := pg_temp.as_user(mgr, format($q$SELECT public.receive_po_line('%s', 5)$q$, l1)); ASSERT r LIKE 'denied%Only 0%', 'line received twice: ' || r;
  SELECT qty_bv INTO n FROM products WHERE id = pid; ASSERT n = 15, 'stock added once, now ' || n;
  SELECT status INTO v FROM purchase_orders WHERE id = po; ASSERT v = 'partial', 'order part received, got ' || v;
  r := pg_temp.as_user(mgr, format($q$SELECT public.receive_po_line('%s', 1)$q$, l2)); ASSERT r = 'ok', 'last line: ' || r;
  SELECT status INTO v FROM purchase_orders WHERE id = po; ASSERT v = 'received', 'order received, got ' || v;
  INSERT INTO suppliers (name) VALUES ('Supplier A 023'); INSERT INTO suppliers (name) VALUES ('Supplier B 023') RETURNING id INTO sup;
  UPDATE purchase_orders SET supplier = 'Supplier A 023' WHERE id = po; UPDATE purchase_orders SET supplier = 'Supplier B 023' WHERE id = po;
  ASSERT (SELECT supplier_id FROM purchase_orders WHERE id = po) = sup, 'renamed supplier is linked again';
  DELETE FROM stock_movements WHERE reference = 'PO-023'; DELETE FROM purchase_orders WHERE id = po; DELETE FROM suppliers WHERE name LIKE '% 023';

  SELECT string_agg(p.proname, ', ') INTO v FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname !~ '^uuid_' AND p.proname <> 'product_sheet'
    AND has_function_privilege('anon', p.oid, 'EXECUTE'); ASSERT v IS NULL, 'callable without signing in: ' || v;
  ASSERT has_function_privilege('anon', 'public.product_sheet(uuid)', 'EXECUTE'), 'the shared product sheet still opens';
  SELECT string_agg(c.relname, ', ') INTO v FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r'
    AND has_table_privilege('anon', c.oid, 'SELECT, INSERT, UPDATE, DELETE'); ASSERT v IS NULL, 'tables reachable without signing in: ' || v;
  RAISE NOTICE '023 checks passed';
END $$;

DO $$
DECLARE v text;
BEGIN
  -- Supabase refuses an UPDATE or DELETE with no WHERE (safeupdate), so no function of ours may have one
  SELECT string_agg(DISTINCT proname, ', ') INTO v
  FROM pg_proc, regexp_split_to_table(regexp_replace(prosrc, '--[^\n]*', '', 'g'), ';') AS stmt
  WHERE pronamespace = 'public'::regnamespace
    AND stmt ~* '\m(delete\s+from|update\s+[a-z_.]+\s+([a-z_]+\s+)?set)\M' AND stmt !~* '\mwhere\M';
  ASSERT v IS NULL, 'UPDATE/DELETE without WHERE in: ' || v;
  RAISE NOTICE 'no UPDATE/DELETE without WHERE';
END $$;
