INSERT INTO auth.users (id, email) VALUES ('00000000-0000-0000-0000-00000000000a','admin@x.com'),('00000000-0000-0000-0000-00000000000b','mgr@x.com'),('00000000-0000-0000-0000-00000000000c','view@x.com');
INSERT INTO profiles (id, email, full_name, role) VALUES ('00000000-0000-0000-0000-00000000000a','admin@x.com','Admin','admin'),('00000000-0000-0000-0000-00000000000b','mgr@x.com','Manager','manager'),('00000000-0000-0000-0000-00000000000c','view@x.com','Viewer','viewer');
INSERT INTO products (id, name, code, material, category, qty_bv, qty_is, qty_sw, price)
SELECT ('10000000-0000-0000-0000-' || lpad(g::text, 12, '0'))::uuid, 'Product ' || g, 'CSGV-' || lpad(g::text,3,'0'), 'CS', 'Valves', g, g*2, 0, 10*g FROM generate_series(1, 50) g;
INSERT INTO stock_movements (product_id, type, qty, qty_change, company) VALUES
 ('10000000-0000-0000-0000-000000000001','in',  5, NULL,'bv'),   -- desktop style
 ('10000000-0000-0000-0000-000000000001','out', 2, NULL,'bv'),
 ('10000000-0000-0000-0000-000000000002','in',  NULL, 7,'is'),   -- mobile style
 ('10000000-0000-0000-0000-000000000002','out', NULL,-3,'is'),
 ('10000000-0000-0000-0000-000000000003','adjustment', 40, NULL,'sw'), -- desktop adjustment: absolute qty
 ('10000000-0000-0000-0000-000000000003','transfer', 4, -4,'bv');
INSERT INTO quotations (id, quot_no, company, client, status, total) VALUES ('20000000-0000-0000-0000-000000000001','QT-BV-123456','bv','Client A','approved',100);
INSERT INTO quotation_lines (quotation_id, product_id, qty, unit_price) VALUES ('20000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001',1,100);
INSERT INTO settings (key, value) VALUES ('vatRate','15'),('lowStockThreshold','10');
INSERT INTO purchase_orders (id, po_no, supplier, company, po_date, total) VALUES
 ('30000000-0000-0000-0000-000000000001','PO-OLD-1','Gulf Valve Supply','bv','2026-01-01',500),
 ('30000000-0000-0000-0000-000000000002','PO-OLD-2',' gulf valve supply ','is','2026-02-01',300),
 ('30000000-0000-0000-0000-000000000003','PO-OLD-3','Eastern Pipes','sw','2026-03-01',200);
-- 012: three products with photos, one of them from the Photo Library
UPDATE products SET photo_url = 'https://x/p' || substr(id::text, 34) || '.jpg' WHERE name IN ('Product 1', 'Product 2', 'Product 3');
INSERT INTO photo_library (name, file_url) SELECT 'P1', photo_url FROM products WHERE name = 'Product 1';
