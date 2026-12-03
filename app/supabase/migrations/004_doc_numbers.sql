-- 004: Collision-free running numbers for quotations and POs, e.g. QT-BV-2026-0001.
-- Existing numbers are untouched. SAFE TO RE-RUN.
CREATE TABLE IF NOT EXISTS doc_counters (
  prefix TEXT PRIMARY KEY,
  last_value INTEGER NOT NULL DEFAULT 0
);
ALTER TABLE doc_counters ENABLE ROW LEVEL SECURITY; -- only reachable through the function below

CREATE OR REPLACE FUNCTION public.next_doc_no(p_prefix TEXT) RETURNS TEXT
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE n INTEGER;
BEGIN
  IF p_prefix !~ '^(QT|PO|DN|INV)-[A-Z]{2}-[0-9]{4}$' THEN
    RAISE EXCEPTION 'Invalid prefix %', p_prefix;
  END IF;
  INSERT INTO doc_counters (prefix, last_value) VALUES (p_prefix, 1)
  ON CONFLICT (prefix) DO UPDATE SET last_value = doc_counters.last_value + 1
  RETURNING last_value INTO n;
  RETURN p_prefix || '-' || lpad(n::text, 4, '0');
END $$;
REVOKE ALL ON FUNCTION public.next_doc_no(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.next_doc_no(TEXT) TO authenticated;

NOTIFY pgrst, 'reload schema';
