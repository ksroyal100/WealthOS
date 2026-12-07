#!/usr/bin/env bash
# Strict database check: applies every migration to a fresh database and requires each test suite to print its explicit pass line.
# A connection failure or any error counts as a failure. Usage: PSQL_EXTRA='-h host -U user' [DB=name] scripts/db-test.sh
set -u
PSQL="psql -v ON_ERROR_STOP=1 -q -X ${PSQL_EXTRA:-}"
fail=0
run() { $PSQL -d "${DB:-wos}" -f "$1" 2>&1; }
for f in supabase/tests/stub.sql supabase/migrations/*.sql; do
  printf "%-52s" "$(basename "$f")"
  out=$(run "$f"); rc=$?
  if [ $rc -ne 0 ] || echo "$out" | grep -qiE "error|failed|refused"; then echo "FAIL"; echo "$out" | head -5; fail=1; else echo ok; fi
done
for t in authz corporate governance workflow ratelimit; do
  printf "%-52s" "$t.sql"
  out=$(run "supabase/tests/$t.sql")
  if echo "$out" | grep -q "$t tests passed"; then echo "passed"; else echo "FAIL"; echo "$out" | tail -4; fail=1; fi
done
exit $fail
