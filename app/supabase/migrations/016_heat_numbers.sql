-- 016: Heat (batch) number and mill test certificate (MTC) per receipt. When goods come in, the heat number and
--      the MTC file are recorded on that stock movement, so delivery notes and quotations can name them later.
--      SAFE TO RE-RUN. Adds two columns and one function; existing movements are left as they are.
ALTER TABLE stock_movements ADD COLUMN IF NOT EXISTS heat_no TEXT;
ALTER TABLE stock_movements ADD COLUMN IF NOT EXISTS mtc_doc_id UUID REFERENCES product_documents(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS stock_movements_heat ON stock_movements (product_id) WHERE heat_no IS NOT NULL;

-- Adds stock in one step (the row is changed in a single UPDATE, so changes made at the same moment all count)
-- and records the receipt with its heat number and MTC. Returns the movement id. Runs with the caller's rights.
CREATE OR REPLACE FUNCTION public.receive_stock(
  p_product UUID, p_company TEXT, p_qty INT, p_reference TEXT DEFAULT NULL, p_notes TEXT DEFAULT NULL,
  p_heat_no TEXT DEFAULT NULL, p_mtc_doc UUID DEFAULT NULL
) RETURNS UUID LANGUAGE plpgsql SET search_path = public AS $$
DECLARE col TEXT; rc INT; mid UUID;
BEGIN
  IF p_company NOT IN ('bv', 'is', 'sw') THEN RAISE EXCEPTION 'Unknown company %', p_company; END IF;
  IF p_qty IS NULL OR p_qty <= 0 THEN RAISE EXCEPTION 'Quantity must be more than 0'; END IF;
  col := 'qty_' || p_company;
  EXECUTE format('UPDATE products SET %I = coalesce(%I, 0) + $1, updated_at = now() WHERE id = $2', col, col) USING p_qty, p_product;
  GET DIAGNOSTICS rc = ROW_COUNT;
  IF rc = 0 THEN RAISE EXCEPTION 'Product not found'; END IF;
  INSERT INTO stock_movements (product_id, type, company, qty, qty_change, reference, notes, heat_no, mtc_doc_id, created_by)
  VALUES (p_product, 'in', p_company, p_qty, p_qty, nullif(p_reference, ''), nullif(p_notes, ''), nullif(trim(p_heat_no), ''), p_mtc_doc, auth.uid())
  RETURNING id INTO mid;
  RETURN mid;
END $$;
GRANT EXECUTE ON FUNCTION public.receive_stock(UUID, TEXT, INT, TEXT, TEXT, TEXT, UUID) TO authenticated;
