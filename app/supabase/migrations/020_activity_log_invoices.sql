-- 020: Two safety fixes. SAFE TO RE-RUN. No data changes.
-- 1) The activity log had no row rules, so anyone with the website's public key could read it, or add and delete
--    entries, without signing in. Now: signed-in people read it; each person logs only as themselves; only admins
--    delete; nobody edits an entry.
-- 2) Issuing an invoice saved it, then took the stock out one line at a time. If a line failed (sold by someone else
--    a moment before), the invoice stayed with only part of its stock taken, and trying again took those lines twice.
--    issue_invoice() does the number, the invoice and every stock change together, or nothing at all.

ALTER TABLE activity_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON activity_log FROM anon;
DROP POLICY IF EXISTS bims_activity_read ON activity_log;
CREATE POLICY bims_activity_read ON activity_log FOR SELECT TO authenticated USING (public.bims_role() IS NOT NULL);
DROP POLICY IF EXISTS bims_activity_insert ON activity_log;
CREATE POLICY bims_activity_insert ON activity_log FOR INSERT TO authenticated
  WITH CHECK (public.bims_role() IS NOT NULL AND (user_id IS NULL OR user_id = auth.uid()));
DROP POLICY IF EXISTS bims_activity_delete ON activity_log;
CREATE POLICY bims_activity_delete ON activity_log FOR DELETE TO authenticated USING (public.bims_role() = 'admin');

-- p_invoice: the invoice's columns (no inv_no: it is numbered here). p_deduct: the company to take stock from, or null.
-- Runs with the caller's own rights, so the invoice and stock rules (managers and admins) still apply.
CREATE OR REPLACE FUNCTION public.issue_invoice(p_invoice JSONB, p_deduct TEXT DEFAULT NULL) RETURNS invoices
LANGUAGE plpgsql SET search_path = public AS $$
DECLARE inv invoices; l JSONB; q INT;
BEGIN
  IF p_deduct IS NOT NULL AND p_deduct NOT IN ('bv', 'is', 'sw') THEN RAISE EXCEPTION 'Unknown company %', p_deduct; END IF;
  inv := jsonb_populate_record(NULL::invoices, p_invoice);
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
REVOKE ALL ON FUNCTION public.issue_invoice(JSONB, TEXT) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.issue_invoice(JSONB, TEXT) TO authenticated;

NOTIFY pgrst, 'reload schema';
