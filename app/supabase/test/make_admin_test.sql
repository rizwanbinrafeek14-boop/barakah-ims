\set ON_ERROR_STOP 1
-- The snippet run for a missing account changes nothing
CREATE TEMP TABLE before_counts AS SELECT (SELECT count(*) FROM profiles) AS profiles, (SELECT count(*) FROM products) AS products;
\ir ../snippets/make_admin.sql
DO $$ BEGIN ASSERT (SELECT count(*) FROM profiles) = (SELECT profiles FROM before_counts), 'no profile created for missing account'; END $$;
-- Account exists (auth trigger from 005 creates a viewer profile) → snippet promotes it, twice is fine
INSERT INTO auth.users (id, email) VALUES ('00000000-0000-0000-0000-0000000000ee', 'Admin@BarakahGroup.com');
DO $$ BEGIN ASSERT (SELECT role FROM profiles WHERE id = '00000000-0000-0000-0000-0000000000ee') = 'viewer', 'starts as viewer'; END $$;
\ir ../snippets/make_admin.sql
\ir ../snippets/make_admin.sql
DO $$
DECLARE r RECORD;
BEGIN
  SELECT role, company_access, status INTO r FROM profiles WHERE id = '00000000-0000-0000-0000-0000000000ee';
  ASSERT r.role = 'admin' AND r.company_access = 'all' AND r.status = 'active', 'promoted to admin';
  ASSERT (SELECT count(*) FROM profiles) = (SELECT profiles FROM before_counts) + 1, 'exactly one new profile';
  ASSERT (SELECT count(*) FROM products) = (SELECT products FROM before_counts), 'products untouched';
  RAISE NOTICE 'make_admin checks passed';
END $$;
