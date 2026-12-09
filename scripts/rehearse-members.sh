#!/bin/bash
# Rehearses the shop-members migrations on a copy of production, inside the local Supabase Postgres container.
#
#   scripts/rehearse-members.sh <decrypted backup folder> <last migration in production, e.g. 0100>
#
# The folder is what docs/restore-runbook.md section 2 produces (data.sql, counts.csv). The production version is the answer of
# `select max(version) from supabase_migrations.schema_migrations;` in the production SQL editor.
#
# It builds a throw-away database the way a real restore does (schema from the migrations, data from the dump), applies the newer
# migrations and checks that nobody lost access and no report total moved. Only counts are printed: no name, e-mail or amount leaves the
# database, and the database is dropped at the end. The local development database is not touched.
set -euo pipefail

dump=${1:?usage: rehearse-members.sh <backup folder> <production migration version>}
from=${2:?usage: rehearse-members.sh <backup folder> <production migration version>}
db=zenc_rehearsal
container=${SUPABASE_DB_CONTAINER:-supabase_db_zenc}
root=$(cd "$(dirname "$0")/.." && pwd)
[ -s "$dump/data.sql" ] && [ -s "$dump/counts.csv" ] || { echo "No data.sql / counts.csv in $dump" >&2; exit 1; }
[[ "$from" =~ ^[0-9]{4}$ ]] || { echo "The version is four digits, e.g. 0100" >&2; exit 1; }

sql() { docker exec -i "$container" psql -U postgres -X -q -At "$@"; }
log=$(mktemp)
cleanup() { sql -d postgres -c "drop database if exists $db with (force)" >/dev/null 2>&1 || true; rm -f "$log"; }
trap cleanup EXIT

# pg_cron only lives in the main database: the jobs are not what is being rehearsed, so they become no-ops here.
migrate() {
  sed "s/'create extension if not exists pg_cron with schema extensions'/'select 1'/" "$1" | sql -d "$db" -v ON_ERROR_STOP=1 -1 >"$log" 2>&1 ||
    { echo "FAILED: $(basename "$1")" >&2; grep ERROR "$log" | head -5 >&2; exit 1; }
}

echo "1/5 empty database with Supabase's own schemas"
sql -d postgres -c "set client_min_messages = warning" -c "drop database if exists $db with (force)" -c "create database $db"
# Policies and triggers that point at public.* fail here on purpose: the migrations create them.
docker exec "$container" pg_dump -U postgres -d postgres --schema-only --no-owner -n auth -n storage -n extensions -n vault -n net | sql -d "$db" >"$log" 2>&1 || true
sql -d "$db" -v ON_ERROR_STOP=1 >/dev/null <<'SQL'
do $$ declare r record; begin
  for r in select schemaname, tablename, policyname from pg_policies where schemaname = 'storage' loop
    execute format('drop policy %I on %I.%I', r.policyname, r.schemaname, r.tablename);
  end loop;
end $$;
create schema if not exists cron;
create table cron.job (jobid bigserial, jobname text, schedule text, command text, active boolean default true);
create function cron.schedule(text, text, text) returns bigint language sql as 'select 1::bigint';
create function cron.unschedule(text) returns boolean language sql as 'select true';
SQL

echo "2/5 schema as production has it (migrations up to $from)"
for file in "$root"/supabase/migrations/*.sql; do
  version=$(basename "$file" | cut -c1-4)
  [[ "$version" > "$from" ]] || migrate "$file"
done

echo "3/5 production data"
# Replica mode, as in the runbook, so triggers do not fire again. Rows that fail show up in the count check below.
{ echo "set session_replication_role = replica;"; cat "$dump/data.sql"; } | sql -d "$db" >"$log" 2>&1 || true
mismatches=0
while IFS=, read -r table expected; do
  case $table in public.* | auth.users) ;; *) continue ;; esac
  actual=$(sql -d "$db" -c "select count(*) from $table" 2>/dev/null || echo missing)
  # Migrations seed a few rows of their own, so more is fine; fewer means data did not come back.
  { [ "$actual" != missing ] && [ "$actual" -ge "$expected" ]; } || { echo "   $table: expected $expected, got $actual"; mismatches=$((mismatches + 1)); }
done <"$dump/counts.csv"
[ "$mismatches" = 0 ] || { echo "FAILED: the dump did not restore completely" >&2; grep ERROR "$log" | head -5 >&2; exit 1; }

# What each owner sees over the last 90 days, asked as that owner.
take() {
  sql -d "$db" -v ON_ERROR_STOP=1 >/dev/null <<SQL
set client_min_messages = warning;
create schema if not exists rehearsal;
create table rehearsal.$1 (shop_id uuid primary key, owns boolean, completed bigint, gross bigint, share bigint, rent bigint, packages bigint);
do \$\$
declare sh record; report jsonb;
begin
  for sh in select id, owner_user_id from public.shops loop
    perform set_config('request.jwt.claim.sub', sh.owner_user_id::text, true), set_config('request.jwt.claim.role', 'authenticated', true);
    -- An owner who lost access is refused here: that is a finding to count, not a crash.
    begin
      report := public.get_shop_report(current_date - 89, current_date);
    exception when others then
      insert into rehearsal.$1 (shop_id, owns) values (sh.id, false);
      continue;
    end;
    insert into rehearsal.$1 values (sh.id, public.is_shop_owner(sh.id),
      (select coalesce(sum((d ->> 'completed')::bigint), 0) from jsonb_array_elements(report -> 'days') d),
      (select coalesce(sum((d ->> 'gross_cents')::bigint), 0) from jsonb_array_elements(report -> 'days') d),
      (select coalesce(sum((p ->> 'professional_share_cents')::bigint), 0) from jsonb_array_elements(report -> 'professionals') p),
      (select coalesce(sum((p ->> 'rent_paid_cents')::bigint), 0) from jsonb_array_elements(report -> 'professionals') p),
      coalesce((report -> 'packages' ->> 'paid_cents')::bigint, 0));
  end loop;
end \$\$;
SQL
}

echo "4/5 before and after the newer migrations"
take before
pending=0
for file in "$root"/supabase/migrations/*.sql; do
  version=$(basename "$file" | cut -c1-4)
  if [[ "$version" > "$from" ]]; then migrate "$file"; pending=$((pending + 1)); fi
done
take after

echo "5/5 checks"
result=$(sql -d "$db" -v ON_ERROR_STOP=1 -F' ' <<'SQL'
select
  (select count(*) from public.shops),
  (select count(*) from rehearsal.before where completed > 0),
  (select count(*) from public.shops s where not exists (select 1 from public.shop_members m where m.shop_id = s.id and m.user_id = s.owner_user_id)),
  (select count(*) from public.shop_members) - (select count(*) from public.shops),
  (select count(*) from rehearsal.after where not owns),
  (select count(*) from rehearsal.before b full join rehearsal.after a using (shop_id)
    where (b.owns, b.completed, b.gross, b.share, b.rent, b.packages) is distinct from (a.owns, a.completed, a.gross, a.share, a.rent, a.packages));
SQL
)
read -r shops active missing extra locked changed <<<"$result"
echo "   migrations applied on top: $pending"
echo "   businesses: $shops ($active with completed visits in the last 90 days)"
echo "   owners without a membership: $missing"
echo "   memberships beyond one per business: $extra"
echo "   owners who lost access: $locked"
echo "   businesses whose report changed: $changed"
if [ "$missing$extra$locked$changed" = 0000 ]; then echo "REHEARSAL PASSED"; else echo "REHEARSAL FAILED"; exit 1; fi
