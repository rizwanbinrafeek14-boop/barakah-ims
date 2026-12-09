-- 014: Customer payments. Each payment against a tax invoice is recorded; an invoice becomes "paid" when its
--      payments reach the total, and goes back to unpaid if a payment is removed. Invoices get a due date.
--      SAFE TO RE-RUN. Adds a table, a column and checks; existing invoices keep their status.
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS due_date DATE;

CREATE TABLE IF NOT EXISTS invoice_payments (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  invoice_id UUID NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
  amount NUMERIC(14,2) NOT NULL CHECK (amount > 0),
  paid_on DATE NOT NULL DEFAULT CURRENT_DATE,
  method TEXT,
  reference TEXT,
  notes TEXT,
  created_by UUID DEFAULT auth.uid(),
  created_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS invoice_payments_invoice ON invoice_payments (invoice_id);

-- Everyone signed in reads; managers record payments; only admins remove one.
ALTER TABLE invoice_payments ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS bims_read ON invoice_payments;
CREATE POLICY bims_read ON invoice_payments FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS bims_insert ON invoice_payments;
CREATE POLICY bims_insert ON invoice_payments FOR INSERT TO authenticated WITH CHECK (public.bims_role() IN ('admin', 'manager'));
DROP POLICY IF EXISTS bims_delete ON invoice_payments;
CREATE POLICY bims_delete ON invoice_payments FOR DELETE TO authenticated USING (public.bims_role() = 'admin');
GRANT SELECT, INSERT, DELETE ON invoice_payments TO authenticated;

-- No payment on a void invoice, and never more than what is still owed.
CREATE OR REPLACE FUNCTION public.bims_payment_check() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE inv RECORD; paid NUMERIC;
BEGIN
  SELECT status, total INTO inv FROM invoices WHERE id = NEW.invoice_id FOR UPDATE;
  IF inv.status = 'void' THEN RAISE EXCEPTION 'This invoice is void'; END IF;
  SELECT coalesce(sum(amount), 0) INTO paid FROM invoice_payments WHERE invoice_id = NEW.invoice_id;
  IF paid + NEW.amount > coalesce(inv.total, 0) + 0.005 THEN
    RAISE EXCEPTION 'Only % is still owed on this invoice', round(coalesce(inv.total, 0) - paid, 2);
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS bims_payment_check ON invoice_payments;
CREATE TRIGGER bims_payment_check BEFORE INSERT ON invoice_payments FOR EACH ROW EXECUTE FUNCTION public.bims_payment_check();

-- Paid when payments cover the total; back to unpaid when they no longer do. Void stays void.
CREATE OR REPLACE FUNCTION public.bims_payment_status() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE inv_id UUID; paid NUMERIC;
BEGIN
  inv_id := CASE WHEN TG_OP = 'DELETE' THEN OLD.invoice_id ELSE NEW.invoice_id END;
  SELECT coalesce(sum(amount), 0) INTO paid FROM invoice_payments WHERE invoice_id = inv_id;
  UPDATE invoices SET status = CASE WHEN paid >= coalesce(total, 0) - 0.005 THEN 'paid' ELSE 'issued' END
  WHERE invoices.id = inv_id AND status <> 'void';
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS bims_payment_status ON invoice_payments;
CREATE TRIGGER bims_payment_status AFTER INSERT OR DELETE ON invoice_payments FOR EACH ROW EXECUTE FUNCTION public.bims_payment_status();
