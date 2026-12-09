-- 013: Stock changes in one safe step. Before this, the app read a quantity, added to it and wrote the total back,
--      so two people changing the same item at once could lose one change (20 − 5 − 3 ended as 17, not 12).
--      These functions lock the row, change it and record the movement together, or do nothing.
--      SAFE TO RE-RUN. Adds functions only; no data changes. They run with the caller's own rights (RLS applies).

-- Adds p_delta to one company's quantity, or with p_set sets it to that number. Returns the new quantity.
CREATE OR REPLACE FUNCTION public.adjust_stock(
  p_product UUID, p_company TEXT, p_delta INT DEFAULT NULL, p_set INT DEFAULT NULL,
  p_type TEXT DEFAULT NULL, p_reference TEXT DEFAULT NULL, p_notes TEXT DEFAULT NULL
) RETURNS INT LANGUAGE plpgsql SET search_path = public AS $$
DECLARE col TEXT; old_qty INT; new_qty INT; d INT; rc INT;
BEGIN
  IF p_company NOT IN ('bv', 'is', 'sw') THEN RAISE EXCEPTION 'Unknown company %', p_company; END IF;
  IF (p_delta IS NULL) = (p_set IS NULL) THEN RAISE EXCEPTION 'Give a change or a new quantity'; END IF;
  col := 'qty_' || p_company;
  EXECUTE format('SELECT coalesce(%I, 0) FROM products WHERE id = $1 FOR UPDATE', col) INTO old_qty USING p_product;
  GET DIAGNOSTICS rc = ROW_COUNT; -- EXECUTE does not set FOUND
  IF rc = 0 THEN RAISE EXCEPTION 'Product not found'; END IF;
  new_qty := coalesce(p_set, old_qty + p_delta);
  IF new_qty < 0 THEN RAISE EXCEPTION 'Only % in stock', old_qty; END IF;
  d := new_qty - old_qty;
  IF d = 0 THEN RETURN new_qty; END IF;
  EXECUTE format('UPDATE products SET %I = $1, updated_at = now() WHERE id = $2', col) USING new_qty, p_product;
  INSERT INTO stock_movements (product_id, type, company, qty, qty_change, reference, notes, created_by)
  VALUES (p_product, coalesce(p_type, CASE WHEN d > 0 THEN 'in' ELSE 'out' END), p_company, abs(d), d, nullif(p_reference, ''),
    CASE WHEN p_set IS NULL THEN nullif(p_notes, '') ELSE concat_ws(' · ', nullif(p_notes, ''), format('Set to %s (was %s)', p_set, old_qty)) END,
    auth.uid());
  RETURN new_qty;
END $$;

-- Moves stock between two companies: both sides change, or neither.
CREATE OR REPLACE FUNCTION public.transfer_stock(
  p_product UUID, p_from TEXT, p_to TEXT, p_qty INT, p_reference TEXT DEFAULT NULL, p_notes TEXT DEFAULT NULL
) RETURNS VOID LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF p_from = p_to THEN RAISE EXCEPTION 'Choose two different companies'; END IF;
  IF p_qty IS NULL OR p_qty <= 0 THEN RAISE EXCEPTION 'Quantity must be more than 0'; END IF;
  PERFORM public.adjust_stock(p_product, p_from, -p_qty, NULL, 'transfer', p_reference, p_notes);
  PERFORM public.adjust_stock(p_product, p_to, p_qty, NULL, 'transfer', p_reference, p_notes);
END $$;

GRANT EXECUTE ON FUNCTION public.adjust_stock(UUID, TEXT, INT, INT, TEXT, TEXT, TEXT), public.transfer_stock(UUID, TEXT, TEXT, INT, TEXT, TEXT) TO authenticated;
