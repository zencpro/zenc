#!/bin/sh
# Migration 0115 on data shaped like production, in a scratch database built from the schema of a database still at 0114.
# usage (from the repository root): sh docs/ops/0115-check/run.sh
C=supabase_db_zenc
docker exec $C psql -U postgres -d postgres -qc "drop database if exists m115 (force)" -c "create database m115" >/dev/null 2>&1
docker exec $C bash -c "pg_dump -U postgres -s postgres | psql -U postgres -d m115 -q" >/dev/null 2>&1
for f in docs/ops/0115-check/before.sql supabase/migrations/0115_zenc_account.sql; do
  docker exec -i $C psql -U postgres -d m115 -q -v ON_ERROR_STOP=1 -f - < "$f" 2>&1 | grep -v NOTICE || true
done
docker exec -i $C psql -U postgres -d m115 -At -f - < docs/ops/0115-check/after.sql
