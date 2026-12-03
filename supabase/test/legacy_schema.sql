-- Reconstruction of the LIVE schema as the v1 app uses it (from the code audit), including a
-- purchase_orders table in a DIFFERENT shape to reproduce the "expected_date not found" bug.
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE TABLE profiles (id uuid PRIMARY KEY, username text, full_name text, email text, role text DEFAULT 'viewer', company_access text DEFAULT 'all', status text DEFAULT 'active', last_login timestamptz, created_at timestamptz DEFAULT now());
CREATE TABLE products (id uuid PRIMARY KEY DEFAULT uuid_generate_v4(), name text NOT NULL, code text, material text, category text, sub_type text, unit text, size text, brand text, description text, price numeric, qty_bv int DEFAULT 0, qty_is int DEFAULT 0, qty_sw int DEFAULT 0, min_qty int, photo_url text, created_by uuid REFERENCES profiles(id), created_at timestamptz DEFAULT now(), updated_at timestamptz);
CREATE TABLE stock_movements (id uuid PRIMARY KEY DEFAULT uuid_generate_v4(), product_id uuid REFERENCES products(id), type text, qty int, qty_change int, company text, reference text, notes text, created_by uuid REFERENCES profiles(id), created_at timestamptz DEFAULT now());
CREATE TABLE quotations (id uuid PRIMARY KEY DEFAULT uuid_generate_v4(), quot_no text, company text, client text, status text, contact text, client_ref text, delivery text, notes text, subtotal numeric, vat numeric, total numeric, quot_date date, created_by uuid, created_at timestamptz DEFAULT now());
CREATE TABLE quotation_lines (id uuid PRIMARY KEY DEFAULT uuid_generate_v4(), quotation_id uuid REFERENCES quotations(id), product_id uuid REFERENCES products(id), custom_desc text, qty numeric, unit text, unit_price numeric, total numeric, sort_order int);
CREATE TABLE settings (key text PRIMARY KEY, value text, updated_at timestamptz);
CREATE TABLE product_documents (id uuid PRIMARY KEY DEFAULT uuid_generate_v4(), product_id uuid REFERENCES products(id), name text, type text, file_url text, file_size int, uploaded_by uuid, created_at timestamptz DEFAULT now());
CREATE TABLE photo_library (id uuid PRIMARY KEY DEFAULT uuid_generate_v4(), name text, category text, file_url text, file_path text, uploaded_by uuid, created_at timestamptz DEFAULT now());
CREATE TABLE activity_log (id uuid PRIMARY KEY DEFAULT uuid_generate_v4(), user_id uuid, user_name text, user_role text, type text, details text, company text, product_id uuid, ref_id text, created_at timestamptz DEFAULT now());
-- The pre-existing, differently shaped PO table ("it's not empty")
CREATE TABLE purchase_orders (id uuid PRIMARY KEY DEFAULT uuid_generate_v4(), po_no text, supplier text, company text, status text DEFAULT 'pending', po_date date, total numeric, created_at timestamptz DEFAULT now());

-- v1 had RLS on with allow-all policies on most tables; settings and activity_log had RLS off.
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['profiles','products','stock_movements','quotations','quotation_lines','product_documents','photo_library','purchase_orders'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY "Allow all for authenticated" ON %I FOR ALL TO authenticated USING (true) WITH CHECK (true)', t);
  END LOOP;
END $$;
GRANT ALL ON ALL TABLES IN SCHEMA public TO anon, authenticated;
