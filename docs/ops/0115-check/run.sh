#!/bin/sh
# Migration 0115 on data shaped like production, in a scratch database built from the local schema (0115 is taken off the copy first).
# usage (from the repository root): sh docs/ops/0115-check/run.sh
C=supabase_db_zenc
docker exec $C psql -U postgres -d postgres -qc "drop database if exists m115 (force)" -c "create database m115" >/dev/null 2>&1
docker exec $C bash -c "pg_dump -U postgres -s postgres | psql -U postgres -d m115 -q" >/dev/null 2>&1
# A local database that already has 0115: undo it on the copy (rollback, then drop what the rollback keeps).
if [ "$(docker exec $C psql -U postgres -d m115 -Atc "select count(*) from information_schema.columns where table_name='customers' and column_name='confirmed_at'")" = 1 ]; then
  ( sed 's/^commit;$//' docs/ops/rollback-0115.sql
    echo "alter table public.profiles drop column phone; alter table public.customers drop column confirmed_at; drop table public.customer_phone_history; drop function public.same_phone(text,text), public.normalize_br_phone(text); commit;" ) |
    docker exec -i $C psql -U postgres -d m115 -q -v ON_ERROR_STOP=1 -f - 2>&1 | grep ERROR
fi
for f in docs/ops/0115-check/before.sql supabase/migrations/0115_zenc_account.sql; do
  docker exec -i $C psql -U postgres -d m115 -q -v ON_ERROR_STOP=1 -f - < "$f" 2>&1 | grep -v NOTICE || true
done
docker exec -i $C psql -U postgres -d m115 -At -f - < docs/ops/0115-check/after.sql
