-- 003: Make old desktop and mobile stock movements readable by both apps.
-- Desktop wrote `qty` (positive), mobile wrote `qty_change` (signed). This only FILLS EMPTY cells;
-- no existing value is changed or removed. SAFE TO RE-RUN.
ALTER TABLE stock_movements ADD COLUMN IF NOT EXISTS qty INTEGER;
ALTER TABLE stock_movements ADD COLUMN IF NOT EXISTS qty_change INTEGER;

UPDATE stock_movements SET qty = abs(qty_change)
WHERE qty IS NULL AND qty_change IS NOT NULL;

-- Direction is only certain for in / out / transfer rows. Desktop "adjustment" rows stored the
-- new absolute quantity in qty, so their qty_change is left empty on purpose.
UPDATE stock_movements
SET qty_change = CASE type WHEN 'in' THEN abs(qty) WHEN 'out' THEN -abs(qty) WHEN 'transfer' THEN -abs(qty) END
WHERE qty_change IS NULL AND qty IS NOT NULL AND type IN ('in', 'out', 'transfer');

NOTIFY pgrst, 'reload schema';
