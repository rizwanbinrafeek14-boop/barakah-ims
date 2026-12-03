#!/usr/bin/env bash
# Usage: bash app/supabase/test/run.sh   — builds a throwaway Postgres DB that mimics the live schema,
# runs every migration twice, and checks data is untouched and the security rules behave.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"; MIG="$HERE/../migrations"
DB=bims_migration_test
PSQL="psql -X -q -v ON_ERROR_STOP=1 -d $DB"
dropdb --if-exists $DB >/dev/null 2>&1 || true
createdb $DB
$PSQL -f "$HERE/supabase_shim.sql" -f "$HERE/legacy_schema.sql" -f "$HERE/seed.sql"
snapshot() { $PSQL -At -c "SELECT string_agg(t || '=' || n, ' ' ORDER BY t) FROM (
  SELECT 'products' t, count(*) n FROM products UNION ALL SELECT 'movements', count(*) FROM stock_movements UNION ALL
  SELECT 'quotations', count(*) FROM quotations UNION ALL SELECT 'qlines', count(*) FROM quotation_lines UNION ALL
  SELECT 'pos', count(*) FROM purchase_orders UNION ALL SELECT 'profiles', count(*) FROM profiles UNION ALL
  SELECT 'qty_sum', sum(qty_bv+qty_is+qty_sw) FROM products UNION ALL SELECT 'settings', count(*) FROM settings) x"; }
BEFORE=$(snapshot); echo "before: $BEFORE"
for pass in 1 2; do
  for f in "$MIG"/0*.sql; do $PSQL -f "$f" >/dev/null; done
  echo "pass $pass: all migrations applied"
done
AFTER=$(snapshot); echo "after:  $AFTER"
[ "$BEFORE" = "$AFTER" ] || { echo "FAIL: row counts / quantities changed"; exit 1; }
$PSQL -f "$HERE/assertions.sql"
$PSQL -f "$HERE/make_admin_test.sql"
echo "ALL MIGRATION CHECKS PASSED"
dropdb $DB
