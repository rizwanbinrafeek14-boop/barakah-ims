-- 002: Suppliers (admin only) — who sells what, at what price.
-- SAFE TO RE-RUN. Only adds tables, columns, functions and triggers.
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- Is the signed-in user an admin? (SECURITY DEFINER so it can read profiles under RLS)
CREATE OR REPLACE FUNCTION public.bims_role() RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT role FROM profiles WHERE id = auth.uid() AND coalesce(status, 'active') <> 'inactive'
$$;
CREATE OR REPLACE FUNCTION public.bims_is_admin() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce(public.bims_role() = 'admin', false)
$$;
GRANT EXECUTE ON FUNCTION public.bims_role(), public.bims_is_admin() TO authenticated;

CREATE TABLE IF NOT EXISTS suppliers (id UUID PRIMARY KEY DEFAULT uuid_generate_v4());
ALTER TABLE suppliers
  ADD COLUMN IF NOT EXISTS name TEXT,
  ADD COLUMN IF NOT EXISTS contact_person TEXT,
  ADD COLUMN IF NOT EXISTS phone TEXT,
  ADD COLUMN IF NOT EXISTS email TEXT,
  ADD COLUMN IF NOT EXISTS vat_number TEXT,
  ADD COLUMN IF NOT EXISTS cr_number TEXT,
  ADD COLUMN IF NOT EXISTS address TEXT,
  ADD COLUMN IF NOT EXISTS payment_terms TEXT,
  ADD COLUMN IF NOT EXISTS notes TEXT,
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT NOW(),
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();
CREATE UNIQUE INDEX IF NOT EXISTS suppliers_name_unique ON suppliers (lower(trim(name)));

CREATE TABLE IF NOT EXISTS supplier_products (id UUID PRIMARY KEY DEFAULT uuid_generate_v4());
ALTER TABLE supplier_products
  ADD COLUMN IF NOT EXISTS supplier_id UUID REFERENCES suppliers(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS product_id UUID REFERENCES products(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS supplier_code TEXT,
  ADD COLUMN IF NOT EXISTS last_price NUMERIC(12,2),
  ADD COLUMN IF NOT EXISTS lead_time_days INTEGER,
  ADD COLUMN IF NOT EXISTS notes TEXT,
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();
CREATE UNIQUE INDEX IF NOT EXISTS supplier_products_pair ON supplier_products (supplier_id, product_id);

ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS supplier_id UUID REFERENCES suppliers(id) ON DELETE SET NULL;

-- Backfill: one supplier per distinct name already used on purchase orders, then link them.
INSERT INTO suppliers (name)
SELECT DISTINCT ON (lower(trim(supplier))) trim(supplier)
FROM purchase_orders
WHERE coalesce(trim(supplier), '') <> ''
  AND NOT EXISTS (SELECT 1 FROM suppliers s WHERE lower(trim(s.name)) = lower(trim(purchase_orders.supplier)));

UPDATE purchase_orders po SET supplier_id = s.id
FROM suppliers s
WHERE po.supplier_id IS NULL AND lower(trim(po.supplier)) = lower(trim(s.name));

-- Backfill prices from lines already received (latest PO wins).
INSERT INTO supplier_products (supplier_id, product_id, last_price, updated_at)
SELECT DISTINCT ON (po.supplier_id, l.product_id) po.supplier_id, l.product_id, l.unit_price, coalesce(po.updated_at, po.created_at)
FROM purchase_order_lines l JOIN purchase_orders po ON po.id = l.po_id
WHERE po.supplier_id IS NOT NULL AND l.product_id IS NOT NULL AND coalesce(l.qty_received, 0) > 0
  AND EXISTS (SELECT 1 FROM products p WHERE p.id = l.product_id)
ORDER BY po.supplier_id, l.product_id, po.created_at DESC
ON CONFLICT (supplier_id, product_id) DO NOTHING;

-- Keep supplier_id in sync with the typed supplier name.
CREATE OR REPLACE FUNCTION public.bims_po_link_supplier() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.supplier_id IS NULL AND coalesce(trim(NEW.supplier), '') <> '' THEN
    SELECT id INTO NEW.supplier_id FROM suppliers WHERE lower(trim(name)) = lower(trim(NEW.supplier)) LIMIT 1;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS bims_po_link_supplier ON purchase_orders;
CREATE TRIGGER bims_po_link_supplier BEFORE INSERT OR UPDATE OF supplier, supplier_id ON purchase_orders
FOR EACH ROW EXECUTE FUNCTION public.bims_po_link_supplier();

-- When stock is received on a PO line, remember the supplier's price for that product.
-- Runs as definer so managers' receipts update the admin-only price list.
CREATE OR REPLACE FUNCTION public.bims_po_line_received() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE sid UUID;
BEGIN
  IF coalesce(NEW.qty_received, 0) > coalesce(OLD.qty_received, 0) AND NEW.product_id IS NOT NULL THEN
    SELECT supplier_id INTO sid FROM purchase_orders WHERE id = NEW.po_id;
    IF sid IS NOT NULL THEN
      INSERT INTO supplier_products (supplier_id, product_id, last_price, updated_at)
      VALUES (sid, NEW.product_id, NEW.unit_price, NOW())
      ON CONFLICT (supplier_id, product_id) DO UPDATE SET last_price = EXCLUDED.last_price, updated_at = NOW();
    END IF;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS bims_po_line_received ON purchase_order_lines;
CREATE TRIGGER bims_po_line_received AFTER UPDATE OF qty_received ON purchase_order_lines
FOR EACH ROW EXECUTE FUNCTION public.bims_po_line_received();

-- Admin-only access, enforced by the database.
ALTER TABLE suppliers ENABLE ROW LEVEL SECURITY;
ALTER TABLE supplier_products ENABLE ROW LEVEL SECURITY;
DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['suppliers','supplier_products'] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = t AND policyname = 'bims_admin_only') THEN
      EXECUTE format('CREATE POLICY bims_admin_only ON %I FOR ALL TO authenticated USING (public.bims_is_admin()) WITH CHECK (public.bims_is_admin())', t);
    END IF;
  END LOOP;
END $$;

NOTIFY pgrst, 'reload schema';
