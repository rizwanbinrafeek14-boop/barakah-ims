-- Make an existing sign-in account the ADMIN of Barakah IMS. Safe to run more than once.
-- 1) First create the account: Supabase → Authentication → Users → Add user → Create new user
--    (type the email + password there and tick "Auto confirm user"). Passwords never go in SQL.
-- 2) Change the email below if needed, paste this into the SQL editor and click Run.
DO $$
DECLARE
  target_email TEXT := 'admin@barakahgroup.com';
  uid UUID;
BEGIN
  SELECT id INTO uid FROM auth.users WHERE lower(email) = lower(target_email) LIMIT 1;
  IF uid IS NULL THEN
    RAISE NOTICE 'No sign-in account for % yet. Create it under Authentication → Users → Add user, then run this again.', target_email;
    RETURN;
  END IF;
  INSERT INTO public.profiles (id, email, username, full_name, role, company_access, status, created_at)
  VALUES (uid, target_email, split_part(target_email, '@', 1), 'Administrator', 'admin', 'all', 'active', NOW())
  ON CONFLICT (id) DO UPDATE SET
    role = 'admin',
    company_access = 'all',
    status = 'active',
    email = EXCLUDED.email,
    username = coalesce(nullif(public.profiles.username, ''), EXCLUDED.username),
    full_name = coalesce(nullif(public.profiles.full_name, ''), EXCLUDED.full_name);
  RAISE NOTICE '% is now an admin with access to all companies.', target_email;
END $$;

SELECT email, full_name, role, company_access, status FROM public.profiles WHERE lower(email) = lower('admin@barakahgroup.com');
