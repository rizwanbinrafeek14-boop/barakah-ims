-- 023: Fixes from the line-by-line code audit. SAFE TO RE-RUN. Adds rules and functions only; no data changes.
-- 1) A signed-in person could move their own chat membership to any private chat and read it.
-- 2) Document numbers could be taken by anyone with the website's address, leaving gaps in tax invoice numbers.
-- 3) Any signed-in person could delete a user's profile. Now only admins can.
-- 4) A manager could change the amounts, lines or number of an invoice already issued (outside the app).
-- 5) Disabled accounts could open enquiry threads, add chat members and upload pictures.
-- 6) receive_po_line() receives a purchase order line in one step: never more than ordered, and two people
--    receiving the same order at once can't add the stock twice.
-- 7) The website's public key alone (nobody signed in) can no longer call the app's functions or reach its tables.
--    The shared product sheet still works without signing in.
-- 8) Invoice numbers use the Saudi year (they used UTC, so the first three hours of 1 January were last year).
-- 9) Changing the supplier's name on a purchase order links it to that supplier.
-- Run every earlier update first. If you ever run 004, 006, 007, 008, 010, 020 or 022 again, run this one again after it.

-- 1) Chat: a changed row must stay in a chat the person could already use before the change.
DROP POLICY IF EXISTS chat_members_own_update ON chat_members;
CREATE POLICY chat_members_own_update ON chat_members FOR UPDATE TO authenticated
  USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid() AND public.chat_can_post(room_id));
DROP POLICY IF EXISTS chat_messages_edit_own ON chat_messages;
CREATE POLICY chat_messages_edit_own ON chat_messages FOR UPDATE TO authenticated
  USING (sender_id = auth.uid() AND public.chat_can_post(room_id)) WITH CHECK (sender_id = auth.uid() AND public.chat_can_post(room_id));

-- 2) Only managers and admins take a number (the SQL editor, with nobody signed in, still can).
CREATE OR REPLACE FUNCTION public.next_doc_no(p_prefix TEXT) RETURNS TEXT
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE n INTEGER;
BEGIN
  IF p_prefix IS NULL OR p_prefix !~ '^(QT|PO|DN|INV|ENQ|RFQ)-[A-Z]{2}-[0-9]{4}$' THEN
    RAISE EXCEPTION 'Invalid prefix %', p_prefix;
  END IF;
  IF auth.uid() IS NOT NULL AND coalesce(public.bims_role(), '') NOT IN ('manager', 'admin') THEN
    RAISE EXCEPTION 'Only a manager or an admin can create documents';
  END IF;
  INSERT INTO doc_counters (prefix, last_value) VALUES (p_prefix, 1)
  ON CONFLICT (prefix) DO UPDATE SET last_value = doc_counters.last_value + 1
  RETURNING last_value INTO n;
  RETURN p_prefix || '-' || lpad(n::text, 4, '0');
END $$;

-- 3) Profiles: added by an admin or by the person themselves (then disabled, see 022); deleted by admins only.
DROP POLICY IF EXISTS bims_role_insert ON profiles;
CREATE POLICY bims_role_insert ON profiles AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (id = auth.uid() OR public.bims_is_admin());
DROP POLICY IF EXISTS bims_role_delete ON profiles;
CREATE POLICY bims_role_delete ON profiles AS RESTRICTIVE FOR DELETE TO authenticated USING (public.bims_is_admin());

-- 4) An issued invoice keeps its number, customer, lines and amounts. Only its status, due date, notes and link to a
--    customer record may still change. Payments and voiding work as before.
CREATE OR REPLACE FUNCTION public.bims_guard_invoice_fields() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
DECLARE open_cols TEXT[] := ARRAY['status', 'due_date', 'notes', 'customer_id'];
BEGIN
  IF current_user = 'authenticated' AND NOT public.bims_is_admin() AND (to_jsonb(NEW) - open_cols) IS DISTINCT FROM (to_jsonb(OLD) - open_cols) THEN
    RAISE EXCEPTION 'An issued invoice can''t be changed. Ask an admin to void it, then issue a new one.';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS bims_guard_invoice_fields ON invoices;
CREATE TRIGGER bims_guard_invoice_fields BEFORE UPDATE ON invoices FOR EACH ROW EXECUTE FUNCTION public.bims_guard_invoice_fields();

-- 5) A disabled account has no role (NULL), which slipped past "NOT IN".
CREATE OR REPLACE FUNCTION public.chat_add_members(p_room UUID, p_users UUID[]) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF public.bims_role() IS NULL THEN RAISE EXCEPTION 'Not allowed'; END IF;
  IF NOT (public.bims_is_admin() OR EXISTS (SELECT 1 FROM chat_rooms WHERE id = p_room AND created_by = auth.uid() AND kind = 'group')) THEN RAISE EXCEPTION 'Only the creator or an admin can add people'; END IF;
  INSERT INTO chat_members (room_id, user_id) SELECT p_room, u FROM unnest(p_users) AS u WHERE EXISTS (SELECT 1 FROM profiles WHERE id = u AND coalesce(status, 'active') <> 'inactive') ON CONFLICT DO NOTHING;
END $$;

CREATE OR REPLACE FUNCTION public.chat_thread(p_ref_type TEXT, p_ref_id TEXT, p_name TEXT) RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE rid UUID;
BEGIN
  IF coalesce(public.bims_role(), '') NOT IN ('manager', 'admin') THEN RAISE EXCEPTION 'Not allowed'; END IF;
  IF p_ref_type = 'enquiry' AND EXISTS (SELECT 1 FROM enquiries e WHERE e.id::text = p_ref_id AND NOT public.bims_can_company(e.company)) THEN RAISE EXCEPTION 'Not allowed'; END IF;
  SELECT id INTO rid FROM chat_rooms WHERE ref_type = p_ref_type AND ref_id = p_ref_id;
  IF rid IS NULL THEN
    INSERT INTO chat_rooms (kind, name, is_public, min_role, ref_type, ref_id, created_by) VALUES ('thread', left(p_name, 120), true, 'manager', p_ref_type, p_ref_id, auth.uid())
    ON CONFLICT (ref_type, ref_id) WHERE ref_type IS NOT NULL DO NOTHING RETURNING id INTO rid;
    IF rid IS NULL THEN SELECT id INTO rid FROM chat_rooms WHERE ref_type = p_ref_type AND ref_id = p_ref_id; END IF;
  END IF;
  INSERT INTO chat_members (room_id, user_id) VALUES (rid, auth.uid()) ON CONFLICT DO NOTHING;
  RETURN rid;
END $$;

-- Where the storage rules can't be changed from here, the old ones stay and the rest of this update still applies.
DO $$ BEGIN
  DROP POLICY IF EXISTS avatars_insert_own ON storage.objects;
  CREATE POLICY avatars_insert_own ON storage.objects FOR INSERT TO authenticated
    WITH CHECK (bucket_id = 'avatars' AND split_part(name, '/', 1) = auth.uid()::text AND public.bims_role() IS NOT NULL);
  DROP POLICY IF EXISTS avatars_update_own ON storage.objects;
  CREATE POLICY avatars_update_own ON storage.objects FOR UPDATE TO authenticated
    USING (bucket_id = 'avatars' AND split_part(name, '/', 1) = auth.uid()::text AND public.bims_role() IS NOT NULL)
    WITH CHECK (bucket_id = 'avatars' AND split_part(name, '/', 1) = auth.uid()::text AND public.bims_role() IS NOT NULL);
EXCEPTION WHEN insufficient_privilege THEN RAISE NOTICE 'Picture upload rule not changed: %', SQLERRM;
END $$;

-- 6) One purchase order line: locked, checked against what is still to come, stock added, line and order updated.
--    Runs with the caller's own rights, so the role and company rules apply. Returns the order's new status.
CREATE OR REPLACE FUNCTION public.receive_po_line(p_line UUID, p_qty INT, p_heat_no TEXT DEFAULT NULL, p_mtc_doc UUID DEFAULT NULL) RETURNS TEXT
LANGUAGE plpgsql SET search_path = public AS $$
DECLARE l purchase_order_lines; po purchase_orders; remaining INT; st TEXT;
BEGIN
  IF p_qty IS NULL OR p_qty <= 0 THEN RAISE EXCEPTION 'Quantity must be more than 0'; END IF;
  -- The order is locked first, so two people receiving different lines agree on whether it is complete.
  SELECT * INTO po FROM purchase_orders WHERE id = (SELECT po_id FROM purchase_order_lines WHERE id = p_line) FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Purchase order line not found'; END IF;
  IF po.status = 'cancelled' THEN RAISE EXCEPTION '% is cancelled', po.po_no; END IF;
  SELECT * INTO l FROM purchase_order_lines WHERE id = p_line FOR UPDATE;
  IF l.product_id IS NULL THEN RAISE EXCEPTION 'This line has no product, so its stock can''t be added'; END IF;
  remaining := coalesce(l.qty_ordered, 0) - coalesce(l.qty_received, 0);
  IF p_qty > remaining THEN RAISE EXCEPTION 'Only % still to receive for %', greatest(remaining, 0), coalesce(l.product_name, 'this product'); END IF;
  PERFORM public.receive_stock(l.product_id, po.company, p_qty, po.po_no, trim('PO receipt · ' || coalesce(po.supplier, '')), p_heat_no, p_mtc_doc);
  UPDATE purchase_order_lines SET qty_received = coalesce(qty_received, 0) + p_qty WHERE id = p_line;
  SELECT CASE WHEN bool_and(coalesce(qty_received, 0) >= coalesce(qty_ordered, 0)) FILTER (WHERE product_id IS NOT NULL) THEN 'received' ELSE 'partial' END INTO st FROM purchase_order_lines WHERE po_id = po.id;
  UPDATE purchase_orders SET status = st, updated_at = now() WHERE id = po.id;
  RETURN st;
END $$;

-- 8) now() inside issue_invoice is read as Saudi time for the year in the number.
ALTER FUNCTION public.issue_invoice(JSONB, TEXT) SET timezone = 'Asia/Riyadh';

-- 9) A new supplier name is looked up again, unless the link was changed with it.
CREATE OR REPLACE FUNCTION public.bims_po_link_supplier() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND lower(trim(NEW.supplier)) IS DISTINCT FROM lower(trim(OLD.supplier)) AND NEW.supplier_id IS NOT DISTINCT FROM OLD.supplier_id THEN
    NEW.supplier_id := NULL;
  END IF;
  IF NEW.supplier_id IS NULL AND coalesce(trim(NEW.supplier), '') <> '' THEN
    SELECT id INTO NEW.supplier_id FROM suppliers WHERE lower(trim(name)) = lower(trim(NEW.supplier)) LIMIT 1;
  END IF;
  RETURN NEW;
END $$;

-- 7) Last, so it covers the functions above. Supabase lets the public key call every new function unless told not to.
DO $$
DECLARE f RECORD; t TEXT;
BEGIN
  FOR f IN SELECT p.oid::regprocedure AS sig, p.prorettype = 'trigger'::regtype AS is_trigger FROM pg_proc p
           WHERE p.pronamespace = 'public'::regnamespace
             AND (p.proname ~ '^(bims|chat|call|push)_' OR p.proname IN ('next_doc_no', 'adjust_stock', 'transfer_stock', 'receive_stock',
                  'receive_po_line', 'zero_all_stock', 'issue_invoice', 'void_invoice', 'account_request_cancel')) LOOP
    IF NOT f.is_trigger THEN EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', f.sig); END IF;
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon', f.sig);
  END LOOP;
  FOREACH t IN ARRAY ARRAY['profiles', 'products', 'stock_movements', 'quotations', 'quotation_lines', 'purchase_orders', 'purchase_order_lines',
    'customers', 'suppliers', 'supplier_products', 'product_documents', 'photo_library', 'product_images', 'invoices', 'invoice_payments',
    'settings', 'doc_counters', 'enquiries', 'rfqs', 'activity_log', 'chat_rooms', 'chat_members', 'chat_messages', 'call_logs',
    'account_requests', 'push_subscriptions', 'push_config'] LOOP
    IF to_regclass('public.' || t) IS NOT NULL THEN EXECUTE format('REVOKE ALL ON %I FROM anon', t); END IF;
  END LOOP;
END $$;

NOTIFY pgrst, 'reload schema';
