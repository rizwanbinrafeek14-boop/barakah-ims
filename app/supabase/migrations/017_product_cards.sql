-- 017: Product cards. Admins can put similar products (e.g. the BMI and GMI 45° elbow) on one card in the shop and
--      the products page: every product on a card points at the card's lead product. Products with no card are
--      grouped automatically as before. SAFE TO RE-RUN. Adds one column; existing products are left as they are.
ALTER TABLE products ADD COLUMN IF NOT EXISTS card_id UUID REFERENCES products(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS products_card ON products (card_id) WHERE card_id IS NOT NULL;
