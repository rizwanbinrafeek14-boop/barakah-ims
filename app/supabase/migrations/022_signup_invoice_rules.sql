-- 022: Four fixes from the code audit. SAFE TO RE-RUN. Adds rules and functions only; no data changes.
-- 1) Anyone with the website's address could sign themselves up and read every product, price, quotation, invoice
--    and customer. Now a new sign-up starts Disabled until an admin enables it (Users → Enable), and an account that
--    is disabled or has no profile reads nothing but its own profile. Users added from Users → Add user are enabled
--    as before.
-- 2) A quotation could be invoiced twice, taking its stock twice. Now it has at most one invoice that isn't void.
-- 3) Voiding an invoice left its deducted stock out. void_invoice() voids it and puts that stock back, in one step.
--    Only admins can void, also outside the app.
-- 4) A discussion thread on an enquiry was visible to managers limited to another company. Now it follows the
--    enquiry's company like the enquiry itself.
-- Run 005, 006, 008, 013, 020 and 021 first.

-- 1) New sign-ups start disabled. Inserts by anyone but an admin are disabled too (the app's own fallback included).
CREATE OR REPLACE FUNCTION public.bims_handle_new_user() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  INSERT INTO profiles (id, email, username, full_name, role, company_access, status, created_at)
  VALUES (NEW.id, NEW.email, split_part(NEW.email, '@', 1),
          coalesce(NEW.raw_user_meta_data->>'full_name', split_part(NEW.email, '@', 1)),
          'viewer', 'all', 'inactive', NOW())
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION public.bims_guard_profile() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL THEN RETURN NEW; END IF; -- SQL editor / service role
  IF TG_OP = 'INSERT' THEN
    IF coalesce(public.bims_role(), '') <> 'admin' THEN
      NEW.role := 'viewer';
      NEW.status := 'inactive';
    END IF;
    RETURN NEW;
  END IF;
  IF (NEW.role IS DISTINCT FROM OLD.role OR NEW.company_access IS DISTINCT FROM OLD.company_access OR NEW.status IS DISTINCT FROM OLD.status)
     AND coalesce(public.bims_role(), '') <> 'admin' THEN
    RAISE EXCEPTION 'Only an admin can change roles, company access or status';
  END IF;
  RETURN NEW;
END $$;

-- bims_role() is empty for a disabled account or one with no profile: such an account reads nothing.
DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['products', 'stock_movements', 'quotations', 'quotation_lines', 'purchase_orders',
    'purchase_order_lines', 'customers', 'suppliers', 'supplier_products', 'product_documents', 'photo_library',
    'product_images', 'invoices', 'invoice_payments', 'settings', 'doc_counters'] LOOP
    CONTINUE WHEN to_regclass('public.' || t) IS NULL;
    IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid = ('public.' || t)::regclass) THEN
      RAISE EXCEPTION 'Row security is off on %: run 005 first', t;
    END IF;
    EXECUTE format('DROP POLICY IF EXISTS bims_active_read ON %I', t);
    EXECUTE format('CREATE POLICY bims_active_read ON %I AS RESTRICTIVE FOR SELECT TO authenticated USING (public.bims_role() IS NOT NULL)', t);
  END LOOP;
END $$;
DROP POLICY IF EXISTS bims_active_read ON profiles;
CREATE POLICY bims_active_read ON profiles AS RESTRICTIVE FOR SELECT TO authenticated
  USING (id = auth.uid() OR public.bims_role() IS NOT NULL);

-- 2) One live invoice per quotation. The quotation row is locked so two clicks at once can't both pass.
CREATE OR REPLACE FUNCTION public.issue_invoice(p_invoice JSONB, p_deduct TEXT DEFAULT NULL) RETURNS invoices
LANGUAGE plpgsql SET search_path = public AS $$
DECLARE inv invoices; l JSONB; q INT; prev TEXT;
BEGIN
  IF p_deduct IS NOT NULL AND p_deduct NOT IN ('bv', 'is', 'sw') THEN RAISE EXCEPTION 'Unknown company %', p_deduct; END IF;
  inv := jsonb_populate_record(NULL::invoices, p_invoice);
  IF inv.quotation_id IS NOT NULL THEN
    PERFORM 1 FROM quotations WHERE id = inv.quotation_id FOR UPDATE;
    SELECT inv_no INTO prev FROM invoices WHERE quotation_id = inv.quotation_id AND status IS DISTINCT FROM 'void' LIMIT 1;
    IF prev IS NOT NULL THEN RAISE EXCEPTION 'This quotation already has invoice %. Void it first to issue a new one.', prev; END IF;
  END IF;
  inv.id := uuid_generate_v4();
  inv.inv_no := public.next_doc_no('INV-' || upper(inv.company) || '-' || to_char(now(), 'YYYY'));
  inv.issued_at := coalesce(inv.issued_at, now());
  inv.created_at := now();
  inv.status := 'issued';
  inv.stock_deducted := p_deduct IS NOT NULL;
  inv.lines := coalesce(inv.lines, '[]'::jsonb);
  INSERT INTO invoices SELECT inv.*;
  IF p_deduct IS NOT NULL THEN
    FOR l IN SELECT * FROM jsonb_array_elements(inv.lines) LOOP
      q := round(coalesce((l->>'qty')::numeric, 0));
      CONTINUE WHEN l->>'product_id' IS NULL OR q <= 0;
      PERFORM public.adjust_stock((l->>'product_id')::uuid, p_deduct, -q, NULL, 'out', inv.inv_no, 'Invoice to ' || coalesce(inv.client, ''));
    END LOOP;
  END IF;
  UPDATE quotations SET status = 'accepted' WHERE id = inv.quotation_id AND status IS DISTINCT FROM 'accepted';
  RETURN inv;
END $$;

-- 3) Only admins void (also by a direct update). Payments marking an invoice paid are unaffected.
CREATE OR REPLACE FUNCTION public.bims_guard_invoice_void() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF current_user = 'authenticated' AND (NEW.status = 'void') <> (OLD.status = 'void') AND coalesce(public.bims_role(), '') <> 'admin' THEN
    RAISE EXCEPTION 'Only an admin can void an invoice';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS bims_guard_invoice_void ON invoices;
CREATE TRIGGER bims_guard_invoice_void BEFORE UPDATE OF status ON invoices
FOR EACH ROW EXECUTE FUNCTION public.bims_guard_invoice_void();

-- Voids an invoice and returns the stock its number took out (the "out" movements with its number), per company.
-- Runs with the caller's own rights, so the company rules still apply. Returns how many pieces went back.
CREATE OR REPLACE FUNCTION public.void_invoice(p_id UUID) RETURNS INT
LANGUAGE plpgsql SET search_path = public AS $$
DECLARE inv invoices; m RECORD; back INT := 0;
BEGIN
  IF coalesce(public.bims_role(), '') <> 'admin' THEN RAISE EXCEPTION 'Only an admin can void an invoice'; END IF;
  SELECT * INTO inv FROM invoices WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Invoice not found'; END IF;
  IF inv.status = 'void' THEN RAISE EXCEPTION 'Invoice % is already void', inv.inv_no; END IF;
  UPDATE invoices SET status = 'void' WHERE id = p_id;
  IF inv.stock_deducted THEN
    FOR m IN SELECT product_id, company, -sum(qty_change)::INT AS n FROM stock_movements
             WHERE reference = inv.inv_no AND type = 'out' AND product_id IS NOT NULL AND company IN ('bv', 'is', 'sw')
             GROUP BY product_id, company HAVING sum(qty_change) < 0 LOOP
      PERFORM public.adjust_stock(m.product_id, m.company, m.n, NULL, 'in', inv.inv_no, 'Invoice ' || inv.inv_no || ' voided');
      back := back + m.n;
    END LOOP;
  END IF;
  RETURN back;
END $$;
REVOKE ALL ON FUNCTION public.void_invoice(UUID) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.void_invoice(UUID) TO authenticated;

-- 4) Threads on an enquiry of a company the user can't work with are hidden (admins see all through chat_can_see).
CREATE OR REPLACE FUNCTION public.chat_can_post(r UUID) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.bims_role() IS NOT NULL AND (
    public.chat_is_member(r) OR EXISTS (SELECT 1 FROM chat_rooms x WHERE x.id = r AND x.is_public AND (x.min_role IS NULL OR public.bims_role() IN ('manager','admin'))))
    AND NOT EXISTS (SELECT 1 FROM chat_rooms x JOIN enquiries e ON x.ref_type = 'enquiry' AND e.id::text = x.ref_id
                    WHERE x.id = r AND NOT public.bims_can_company(e.company))
$$;

NOTIFY pgrst, 'reload schema';
