-- 005: Role-based protection in the database (recommended, run after 001–004).
-- - New sign-ups get a VIEWER profile automatically (the old app made them admin).
-- - Nobody can change their own role / company access / status except an admin.
-- - Viewers are read-only; managers write stock, quotations and POs; admins delete and manage settings.
-- It ADDS "restrictive" rules on top of your existing ones and never deletes data or existing policies.
-- SAFE TO RE-RUN.

CREATE OR REPLACE FUNCTION public.bims_role() RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT role FROM profiles WHERE id = auth.uid() AND coalesce(status, 'active') <> 'inactive'
$$;
GRANT EXECUTE ON FUNCTION public.bims_role() TO authenticated;

-- 1) Profile for every new auth user, always as viewer.
CREATE OR REPLACE FUNCTION public.bims_handle_new_user() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  INSERT INTO profiles (id, email, username, full_name, role, company_access, status, created_at)
  VALUES (NEW.id, NEW.email, split_part(NEW.email, '@', 1),
          coalesce(NEW.raw_user_meta_data->>'full_name', split_part(NEW.email, '@', 1)),
          'viewer', 'all', 'active', NOW())
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS bims_on_auth_user_created ON auth.users;
CREATE TRIGGER bims_on_auth_user_created AFTER INSERT ON auth.users
FOR EACH ROW EXECUTE FUNCTION public.bims_handle_new_user();

-- 2) Only admins may change role, company_access or status (blocks self-promotion).
CREATE OR REPLACE FUNCTION public.bims_guard_profile() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL THEN RETURN NEW; END IF; -- SQL editor / service role
  IF TG_OP = 'INSERT' THEN
    IF coalesce(public.bims_role(), '') <> 'admin' THEN
      NEW.role := 'viewer';
    END IF;
    RETURN NEW;
  END IF;
  IF (NEW.role IS DISTINCT FROM OLD.role OR NEW.company_access IS DISTINCT FROM OLD.company_access OR NEW.status IS DISTINCT FROM OLD.status)
     AND coalesce(public.bims_role(), '') <> 'admin' THEN
    RAISE EXCEPTION 'Only an admin can change roles, company access or status';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS bims_guard_profile ON profiles;
CREATE TRIGGER bims_guard_profile BEFORE INSERT OR UPDATE ON profiles
FOR EACH ROW EXECUTE FUNCTION public.bims_guard_profile();

-- 3) Restrictive write rules. Before enabling RLS on a table that had it OFF, add an
--    allow-all-signed-in policy so reads keep working exactly as before.
DO $$
DECLARE
  rule RECORD;
  w TEXT;
  d TEXT;
BEGIN
  FOR rule IN SELECT * FROM (VALUES
    -- table,                 insert/update by, delete by
    ('products',              'manager',        'admin'),
    ('stock_movements',       'manager',        'admin'),
    ('quotations',            'manager',        'admin'),
    ('quotation_lines',       'manager',        'manager'),
    ('purchase_orders',       'manager',        'admin'),
    ('purchase_order_lines',  'manager',        'manager'),
    ('customers',             'manager',        'admin'),
    ('product_documents',     'manager',        'admin'),
    ('photo_library',         'manager',        'admin'),
    ('settings',              'admin',          'admin')
  ) AS r(tbl, writer, deleter)
  LOOP
    CONTINUE WHEN to_regclass('public.' || rule.tbl) IS NULL;

    IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid = ('public.' || rule.tbl)::regclass) THEN
      IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = rule.tbl AND permissive = 'PERMISSIVE') THEN
        EXECUTE format('CREATE POLICY bims_auth_all ON %I FOR ALL TO authenticated USING (true) WITH CHECK (true)', rule.tbl);
      END IF;
      EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', rule.tbl);
    END IF;

    w := CASE rule.writer WHEN 'admin' THEN '''admin''' ELSE '''admin'',''manager''' END;
    d := CASE rule.deleter WHEN 'admin' THEN '''admin''' ELSE '''admin'',''manager''' END;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = rule.tbl AND policyname = 'bims_role_insert') THEN
      EXECUTE format('CREATE POLICY bims_role_insert ON %I AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (public.bims_role() IN (%s))', rule.tbl, w);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = rule.tbl AND policyname = 'bims_role_update') THEN
      EXECUTE format('CREATE POLICY bims_role_update ON %I AS RESTRICTIVE FOR UPDATE TO authenticated USING (public.bims_role() IN (%s)) WITH CHECK (public.bims_role() IN (%s))', rule.tbl, w, w);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = rule.tbl AND policyname = 'bims_role_delete') THEN
      EXECUTE format('CREATE POLICY bims_role_delete ON %I AS RESTRICTIVE FOR DELETE TO authenticated USING (public.bims_role() IN (%s))', rule.tbl, d);
    END IF;
  END LOOP;
END $$;

NOTIFY pgrst, 'reload schema';
