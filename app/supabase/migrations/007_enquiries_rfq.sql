-- 007: Customer enquiries and supplier RFQs. SAFE TO RE-RUN; only adds things.
-- Enquiry lines keep the customer's exact wording. Supplier prices and your selling price live
-- here, never on the customer-facing quotation. Managers and admins only.
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- Allow ENQ- and RFQ- running numbers (e.g. ENQ-BV-2026-0001) next to QT/PO/DN/INV.
CREATE OR REPLACE FUNCTION public.next_doc_no(p_prefix TEXT) RETURNS TEXT
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE n INTEGER;
BEGIN
  IF p_prefix !~ '^(QT|PO|DN|INV|ENQ|RFQ)-[A-Z]{2}-[0-9]{4}$' THEN
    RAISE EXCEPTION 'Invalid prefix %', p_prefix;
  END IF;
  INSERT INTO doc_counters (prefix, last_value) VALUES (p_prefix, 1)
  ON CONFLICT (prefix) DO UPDATE SET last_value = doc_counters.last_value + 1
  RETURNING last_value INTO n;
  RETURN p_prefix || '-' || lpad(n::text, 4, '0');
END $$;

CREATE TABLE IF NOT EXISTS enquiries (id UUID PRIMARY KEY DEFAULT uuid_generate_v4());
ALTER TABLE enquiries
  ADD COLUMN IF NOT EXISTS enq_no TEXT,
  ADD COLUMN IF NOT EXISTS company TEXT,
  ADD COLUMN IF NOT EXISTS customer_id UUID,
  ADD COLUMN IF NOT EXISTS client TEXT,
  ADD COLUMN IF NOT EXISTS contact TEXT,
  ADD COLUMN IF NOT EXISTS client_ref TEXT,
  ADD COLUMN IF NOT EXISTS received_date DATE DEFAULT CURRENT_DATE,
  ADD COLUMN IF NOT EXISTS due_date DATE,
  ADD COLUMN IF NOT EXISTS status TEXT DEFAULT 'new',          -- new | sourcing | quoted | won | lost
  ADD COLUMN IF NOT EXISTS lines JSONB DEFAULT '[]'::jsonb,     -- [{id, desc, qty, unit, sell, pick}]
  ADD COLUMN IF NOT EXISTS notes TEXT,
  ADD COLUMN IF NOT EXISTS quotation_id UUID REFERENCES quotations(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS created_by UUID,
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT NOW(),
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();
CREATE UNIQUE INDEX IF NOT EXISTS enquiries_enq_no_unique ON enquiries (enq_no);

CREATE TABLE IF NOT EXISTS rfqs (id UUID PRIMARY KEY DEFAULT uuid_generate_v4());
ALTER TABLE rfqs
  ADD COLUMN IF NOT EXISTS rfq_no TEXT,
  ADD COLUMN IF NOT EXISTS enquiry_id UUID REFERENCES enquiries(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS company TEXT,
  ADD COLUMN IF NOT EXISTS supplier_id UUID,
  ADD COLUMN IF NOT EXISTS supplier_name TEXT,
  ADD COLUMN IF NOT EXISTS supplier_phone TEXT,
  ADD COLUMN IF NOT EXISTS supplier_email TEXT,
  ADD COLUMN IF NOT EXISTS status TEXT DEFAULT 'draft',         -- draft | sent | replied | declined
  ADD COLUMN IF NOT EXISTS lines JSONB DEFAULT '[]'::jsonb,     -- [{line_id, desc, qty, unit, price}]
  ADD COLUMN IF NOT EXISTS reply_notes TEXT,                    -- lead time, validity, payment terms…
  ADD COLUMN IF NOT EXISTS sent_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS created_by UUID,
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT NOW(),
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();
CREATE UNIQUE INDEX IF NOT EXISTS rfqs_rfq_no_unique ON rfqs (rfq_no);
CREATE INDEX IF NOT EXISTS rfqs_enquiry_idx ON rfqs (enquiry_id);

ALTER TABLE enquiries ENABLE ROW LEVEL SECURITY;
ALTER TABLE rfqs ENABLE ROW LEVEL SECURITY;
DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['enquiries','rfqs'] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = t AND policyname = 'bims_auth_all') THEN
      EXECUTE format('CREATE POLICY bims_auth_all ON %I FOR ALL TO authenticated USING (true) WITH CHECK (true)', t);
    END IF;
    -- Costs are sensitive: viewers can neither read nor write; only admins delete.
    IF to_regprocedure('public.bims_role()') IS NOT NULL AND NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = t AND policyname = 'bims_role_select') THEN
      EXECUTE format('CREATE POLICY bims_role_select ON %I AS RESTRICTIVE FOR SELECT TO authenticated USING (public.bims_role() IN (''admin'',''manager''))', t);
      EXECUTE format('CREATE POLICY bims_role_insert ON %I AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (public.bims_role() IN (''admin'',''manager''))', t);
      EXECUTE format('CREATE POLICY bims_role_update ON %I AS RESTRICTIVE FOR UPDATE TO authenticated USING (public.bims_role() IN (''admin'',''manager'')) WITH CHECK (public.bims_role() IN (''admin'',''manager''))', t);
      EXECUTE format('CREATE POLICY bims_role_delete ON %I AS RESTRICTIVE FOR DELETE TO authenticated USING (public.bims_role() = ''admin'')', t);
    END IF;
  END LOOP;
END $$;

NOTIFY pgrst, 'reload schema';
