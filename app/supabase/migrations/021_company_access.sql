-- 021: Company access in the database. A user limited to one company (Users → Company access) was kept out of the
--      other companies by the app's screens only: with their own sign-in they could still read the other companies'
--      quotations and invoices and change their stock. These rules apply to every request.
--      - Quotations, invoices, purchase orders, enquiries, RFQs and stock movements (and their lines and payments) of
--        another company are hidden and can't be added or changed. Documents with no company stay visible.
--      - Another company's stock quantity on a product can't be changed. Transfers out of their own company still
--        reach the other company.
--      Admins and users with "All companies" are not affected.
--      SAFE TO RE-RUN. Adds rules only; no data changes. Run 005, 006, 007, 013 and 014 first.

-- May the signed-in user work with this company? Only a non-admin profile limited to another company says no.
CREATE OR REPLACE FUNCTION public.bims_can_company(p_company TEXT) RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT NOT EXISTS (
    SELECT 1 FROM profiles WHERE id = auth.uid() AND role IS DISTINCT FROM 'admin'
      AND coalesce(company_access, 'all') NOT IN ('all', '') AND company_access <> p_company)
$$;
GRANT EXECUTE ON FUNCTION public.bims_can_company(TEXT) TO authenticated;

-- Documents and movements: one restrictive rule each, on top of the role rules of 005.
DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['quotations', 'invoices', 'purchase_orders', 'enquiries', 'rfqs', 'stock_movements'] LOOP
    CONTINUE WHEN to_regclass('public.' || t) IS NULL;
    IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid = ('public.' || t)::regclass) THEN
      RAISE EXCEPTION 'Row security is off on %: run 005 first', t;
    END IF;
    EXECUTE format('DROP POLICY IF EXISTS bims_company ON %I', t);
    EXECUTE format('CREATE POLICY bims_company ON %I AS RESTRICTIVE FOR ALL TO authenticated '
      'USING (public.bims_can_company(company)) WITH CHECK (public.bims_can_company(company))', t);
  END LOOP;
END $$;

-- Lines and payments follow their document: the document must be one the user can see.
DO $$
DECLARE r RECORD;
BEGIN
  FOR r IN SELECT * FROM (VALUES
    ('quotation_lines', 'quotation_id', 'quotations'),
    ('purchase_order_lines', 'po_id', 'purchase_orders'),
    ('invoice_payments', 'invoice_id', 'invoices')
  ) AS x(tbl, fk, parent) LOOP
    CONTINUE WHEN to_regclass('public.' || r.tbl) IS NULL;
    IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid = ('public.' || r.tbl)::regclass) THEN
      RAISE EXCEPTION 'Row security is off on %: run 005 first', r.tbl;
    END IF;
    EXECUTE format('DROP POLICY IF EXISTS bims_company ON %I', r.tbl);
    EXECUTE format('CREATE POLICY bims_company ON %I AS RESTRICTIVE FOR ALL TO authenticated '
      'USING (%2$I IS NULL OR EXISTS (SELECT 1 FROM %3$I d WHERE d.id = %2$I)) '
      'WITH CHECK (%2$I IS NULL OR EXISTS (SELECT 1 FROM %3$I d WHERE d.id = %2$I))', r.tbl, r.fk, r.parent);
  END LOOP;
END $$;

-- One product row holds all three companies' stock, so a row rule can't split it: this trigger refuses a change to
-- another company's quantity. It checks requests made as the signed-in user only (not the SQL editor, and not
-- transfer_stock, which checks the company it takes stock from itself).
CREATE OR REPLACE FUNCTION public.bims_guard_company_stock() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
DECLARE co TEXT; was NUMERIC; now_q NUMERIC;
BEGIN
  IF current_user <> 'authenticated' THEN RETURN NEW; END IF;
  FOREACH co IN ARRAY ARRAY['bv', 'is', 'sw'] LOOP
    now_q := coalesce((to_jsonb(NEW) ->> ('qty_' || co))::NUMERIC, 0);
    was := CASE WHEN TG_OP = 'UPDATE' THEN coalesce((to_jsonb(OLD) ->> ('qty_' || co))::NUMERIC, 0) ELSE 0 END;
    IF now_q <> was AND NOT public.bims_can_company(co) THEN
      RAISE EXCEPTION 'Your account can''t change % stock', CASE co WHEN 'bv' THEN 'Barakah Valves' WHEN 'is' THEN 'Iron Spring' ELSE 'Stable Way' END;
    END IF;
  END LOOP;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS bims_guard_company_stock ON products;
CREATE TRIGGER bims_guard_company_stock BEFORE INSERT OR UPDATE OF qty_bv, qty_is, qty_sw ON products
FOR EACH ROW EXECUTE FUNCTION public.bims_guard_company_stock();

-- Transfers: the user needs access to the company the stock leaves; the receiving company may be any.
-- Runs with the owner's rights so the receiving side passes the rules above, so it checks the role itself.
CREATE OR REPLACE FUNCTION public.transfer_stock(
  p_product UUID, p_from TEXT, p_to TEXT, p_qty INT, p_reference TEXT DEFAULT NULL, p_notes TEXT DEFAULT NULL
) RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND coalesce(public.bims_role(), '') NOT IN ('admin', 'manager') THEN
    RAISE EXCEPTION 'Only a manager or admin can move stock';
  END IF;
  IF NOT public.bims_can_company(p_from) THEN RAISE EXCEPTION 'Your account can''t move stock out of this company'; END IF;
  IF p_from = p_to THEN RAISE EXCEPTION 'Choose two different companies'; END IF;
  IF p_qty IS NULL OR p_qty <= 0 THEN RAISE EXCEPTION 'Quantity must be more than 0'; END IF;
  PERFORM public.adjust_stock(p_product, p_from, -p_qty, NULL, 'transfer', p_reference, p_notes);
  PERFORM public.adjust_stock(p_product, p_to, p_qty, NULL, 'transfer', p_reference, p_notes);
END $$;
REVOKE ALL ON FUNCTION public.transfer_stock(UUID, TEXT, TEXT, INT, TEXT, TEXT) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.transfer_stock(UUID, TEXT, TEXT, INT, TEXT, TEXT) TO authenticated;

NOTIFY pgrst, 'reload schema';
