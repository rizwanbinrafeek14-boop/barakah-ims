-- 018: Stock take reset. An admin can set every product's stock at all three companies to 0 before a full count.
--      Each non-zero quantity is recorded as an adjustment movement ("was N"), so the figures before stay in the
--      history and reports. Only admins: anyone else is refused by the function itself, not just by the app.
--      SAFE TO RE-RUN. Adds one function; nothing changes until an admin runs the reset in the app.
CREATE OR REPLACE FUNCTION public.zero_all_stock(p_reference TEXT DEFAULT 'Stock take', p_check BOOLEAN DEFAULT false)
RETURNS INT LANGUAGE plpgsql SET search_path = public AS $$
DECLARE n INT;
BEGIN
  IF p_check THEN -- how many products would change; changes nothing
    SELECT count(*) INTO n FROM products WHERE coalesce(qty_bv, 0) <> 0 OR coalesce(qty_is, 0) <> 0 OR coalesce(qty_sw, 0) <> 0;
    RETURN n;
  END IF;
  IF coalesce(public.bims_role(), '') <> 'admin' THEN RAISE EXCEPTION 'Only an admin can reset all stock'; END IF;
  -- lock the rows first, so a sale or receipt at the same moment waits and nothing is lost between log and reset
  PERFORM 1 FROM products WHERE coalesce(qty_bv, 0) <> 0 OR coalesce(qty_is, 0) <> 0 OR coalesce(qty_sw, 0) <> 0 FOR UPDATE;
  INSERT INTO stock_movements (product_id, type, company, qty, qty_change, reference, notes, created_by)
  SELECT p.id, 'adjustment', c.co, abs(c.q), -c.q, nullif(p_reference, ''), 'Reset to 0 for stock take (was ' || c.q || ')', auth.uid()
  FROM products p CROSS JOIN LATERAL (VALUES ('bv', coalesce(p.qty_bv, 0)), ('is', coalesce(p.qty_is, 0)), ('sw', coalesce(p.qty_sw, 0))) AS c(co, q)
  WHERE c.q <> 0;
  UPDATE products SET qty_bv = 0, qty_is = 0, qty_sw = 0, updated_at = now()
  WHERE coalesce(qty_bv, 0) <> 0 OR coalesce(qty_is, 0) <> 0 OR coalesce(qty_sw, 0) <> 0;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $$;
REVOKE ALL ON FUNCTION public.zero_all_stock(TEXT, BOOLEAN) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.zero_all_stock(TEXT, BOOLEAN) TO authenticated;
