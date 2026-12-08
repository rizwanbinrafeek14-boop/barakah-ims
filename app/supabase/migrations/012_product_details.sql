-- 012: Product editor. Industrial specification fields, custom specs per category, archiving, and product images
--      that link to the Photo Library (one stored photo reused by any number of products).
--      SAFE TO RE-RUN. Only adds columns and a table; existing products, photos and documents are left as they are.
--      Supplier and purchase price live in supplier_products (002, admin only), not here, so staff can't read costs.
ALTER TABLE products ADD COLUMN IF NOT EXISTS model_number TEXT;
ALTER TABLE products ADD COLUMN IF NOT EXISTS short_description TEXT;
ALTER TABLE products ADD COLUMN IF NOT EXISTS pressure_rating TEXT;
ALTER TABLE products ADD COLUMN IF NOT EXISTS connection_type TEXT;
ALTER TABLE products ADD COLUMN IF NOT EXISTS end_connection TEXT;
ALTER TABLE products ADD COLUMN IF NOT EXISTS standard TEXT;
ALTER TABLE products ADD COLUMN IF NOT EXISTS coating TEXT;
ALTER TABLE products ADD COLUMN IF NOT EXISTS origin TEXT;
ALTER TABLE products ADD COLUMN IF NOT EXISTS specs JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE products ADD COLUMN IF NOT EXISTS show_price BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE products ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ;

-- Images of a product, in order. kind: gallery (the first is the main image), drawing, application.
-- photo_id points at the Photo Library row the file came from, so a photo is uploaded once and linked many times.
CREATE TABLE IF NOT EXISTS product_images (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  photo_id UUID REFERENCES photo_library(id) ON DELETE SET NULL,
  file_url TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'gallery' CHECK (kind IN ('gallery', 'drawing', 'application')),
  sort INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS product_images_product ON product_images (product_id, kind, sort);

-- Every product that already has a photo gets it as its first gallery image.
INSERT INTO product_images (product_id, photo_id, file_url, kind, sort)
SELECT p.id, (SELECT l.id FROM photo_library l WHERE l.file_url = p.photo_url ORDER BY l.created_at LIMIT 1), p.photo_url, 'gallery', 0
FROM products p
WHERE coalesce(p.photo_url, '') <> ''
  AND NOT EXISTS (SELECT 1 FROM product_images i WHERE i.product_id = p.id);

-- Same rules as products: everyone signed in reads, managers and admins write, admins delete
-- (managers may also remove an image from a product: that is editing the product, not deleting a photo).
ALTER TABLE product_images ENABLE ROW LEVEL SECURITY;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'product_images' AND policyname = 'bims_read') THEN
    CREATE POLICY bims_read ON product_images FOR SELECT TO authenticated USING (true);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'product_images' AND policyname = 'bims_write') THEN
    CREATE POLICY bims_write ON product_images FOR ALL TO authenticated
      USING (public.bims_role() IN ('admin', 'manager')) WITH CHECK (public.bims_role() IN ('admin', 'manager'));
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
