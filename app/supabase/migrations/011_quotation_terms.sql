-- 011: Quotation terms as their own fields: validity, delivery time and payment terms.
--      SAFE TO RE-RUN. Only adds columns; existing quotations and their notes are left as they are
--      (the app still reads "Validity: …" style lines from the notes of older quotations).
ALTER TABLE quotations ADD COLUMN IF NOT EXISTS validity TEXT;
ALTER TABLE quotations ADD COLUMN IF NOT EXISTS delivery_time TEXT;
ALTER TABLE quotations ADD COLUMN IF NOT EXISTS payment_terms TEXT;
