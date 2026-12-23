#!/bin/sh
# A throwaway copy of the local dev database, so a new migration can be applied, changed and applied again without
# `supabase db reset` (never run it: it wipes the dev data). The copy lives in the same container as `zenc_scratch`.
#   scratch-db.sh reset    copy the dev database as it is now (before the new migration) into zenc_scratch
#   scratch-db.sh up       apply the worktree's migrations that zenc_scratch does not have yet
#   scratch-db.sh test <file.sql>...   run pgTAP files on zenc_scratch
#   scratch-db.sh sql "<query>"        run one query on zenc_scratch (to look at the catalog or data while debugging)
#   scratch-db.sh file <path.sql>      run a whole SQL file on zenc_scratch, stopping at the first error (rollbacks, prechecks)
# The dump of the dev database is taken once per day and kept in the system temp folder; `fresh` takes it again.
set -eu
db=supabase_db_zenc
url="postgresql://postgres:postgres@127.0.0.1:55422/zenc_scratch"
dump="${TMPDIR:-/tmp}/zenc-dev-$(date +%F).dump"

case "${1:-}" in
  fresh) rm -f "$dump"; exec "$0" reset ;;
  reset)
    [ -s "$dump" ] || docker exec "$db" pg_dump -U postgres -Fc postgres > "$dump"
    docker exec "$db" psql -U postgres -q -c "drop database if exists zenc_scratch with (force)" -c "create database zenc_scratch"
    # Roles, extensions owned by Supabase and the like already exist in the cluster: their errors are expected noise.
    docker exec -i "$db" pg_restore -U postgres -d zenc_scratch --no-owner < "$dump" 2>/dev/null || true
    docker exec "$db" psql -U postgres -d zenc_scratch -At -c "select 'zenc_scratch at migration ' || max(version) from supabase_migrations.schema_migrations"
    ;;
  up) npx supabase migration up --db-url "$url" ;;
  test) shift; npx supabase test db --db-url "$url" "$@" ;;
  sql) shift; docker exec "$db" psql -U postgres -d zenc_scratch -v ON_ERROR_STOP=1 -c "$1" ;;
  file) shift; docker exec -i "$db" psql -U postgres -d zenc_scratch -v ON_ERROR_STOP=1 < "$1" ;;
  *) sed -n 2,9p "$0"; exit 2 ;;
esac
