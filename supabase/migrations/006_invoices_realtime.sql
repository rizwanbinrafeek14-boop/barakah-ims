-- 006: Tax invoices + live sync. SAFE TO RE-RUN; only adds things.
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

CREATE TABLE IF NOT EXISTS invoices (id UUID PRIMARY KEY DEFAULT uuid_generate_v4());
ALTER TABLE invoices
  ADD COLUMN IF NOT EXISTS inv_no TEXT,
  ADD COLUMN IF NOT EXISTS quotation_id UUID REFERENCES quotations(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS company TEXT,
  ADD COLUMN IF NOT EXISTS client TEXT,
  ADD COLUMN IF NOT EXISTS client_vat TEXT,
  ADD COLUMN IF NOT EXISTS client_address TEXT,
  ADD COLUMN IF NOT EXISTS customer_id UUID,
  ADD COLUMN IF NOT EXISTS issued_at TIMESTAMPTZ DEFAULT NOW(),
  ADD COLUMN IF NOT EXISTS lines JSONB DEFAULT '[]'::jsonb,        -- snapshot: [{desc, code, qty, unit, unit_price, total}]
  ADD COLUMN IF NOT EXISTS subtotal NUMERIC(14,2),
  ADD COLUMN IF NOT EXISTS vat NUMERIC(14,2),
  ADD COLUMN IF NOT EXISTS total NUMERIC(14,2),
  ADD COLUMN IF NOT EXISTS vat_rate NUMERIC(5,2) DEFAULT 15,
  ADD COLUMN IF NOT EXISTS status TEXT DEFAULT 'issued',           -- issued | paid | void
  ADD COLUMN IF NOT EXISTS stock_deducted BOOLEAN DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS notes TEXT,
  ADD COLUMN IF NOT EXISTS created_by UUID,
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT NOW();
CREATE UNIQUE INDEX IF NOT EXISTS invoices_inv_no_unique ON invoices (inv_no);

ALTER TABLE invoices ENABLE ROW LEVEL SECURITY;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'invoices' AND policyname = 'bims_auth_all') THEN
    CREATE POLICY bims_auth_all ON invoices FOR ALL TO authenticated USING (true) WITH CHECK (true);
  END IF;
  -- Same role rules as 005 when the role function exists: managers issue, only admins delete
  IF to_regprocedure('public.bims_role()') IS NOT NULL THEN
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'invoices' AND policyname = 'bims_role_insert') THEN
      CREATE POLICY bims_role_insert ON invoices AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (public.bims_role() IN ('admin','manager'));
      CREATE POLICY bims_role_update ON invoices AS RESTRICTIVE FOR UPDATE TO authenticated USING (public.bims_role() IN ('admin','manager')) WITH CHECK (public.bims_role() IN ('admin','manager'));
      CREATE POLICY bims_role_delete ON invoices AS RESTRICTIVE FOR DELETE TO authenticated USING (public.bims_role() = 'admin');
    END IF;
  END IF;
END $$;

-- Invoice numbers (INV-BV-2026-0001) through the same counter as quotations/POs.
CREATE TABLE IF NOT EXISTS doc_counters (prefix TEXT PRIMARY KEY, last_value INTEGER NOT NULL DEFAULT 0);
ALTER TABLE doc_counters ENABLE ROW LEVEL SECURITY;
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

-- Live sync: broadcast changes on the main tables to every open screen.
DO $$
DECLARE t TEXT;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    FOREACH t IN ARRAY ARRAY['products','stock_movements','quotations','purchase_orders','invoices','activity_log'] LOOP
      IF to_regclass('public.' || t) IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = t) THEN
        EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', t);
      END IF;
    END LOOP;
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
