#!/bin/sh
# Concurrent sessions against 0117. usage: concurrency.sh <scratch db that has 0117>   (never a database you care about: it commits fixtures)
cd "$(dirname "$0")" || exit 1
db=$1
[ -n "$db" ] && [ "$db" != postgres ] || { echo "give a scratch database"; exit 1; }
run() { docker exec -i supabase_db_zenc psql -U postgres -d "$db" -At -v ON_ERROR_STOP=1 -q -f - 2>&1; }
run < setup.sql > /dev/null || { echo "setup failed"; exit 1; }
as() { echo "begin; select t117.as_user(t117.u($1));"; }
book() { echo "select t117.book(1, t117.id(3, $1), $2);"; }
check() { r=$(echo "$2" | run | tail -1); echo "$r  $1"; }

# 1. Two staff book the same new walk-in at once.
{ as 1; book 1 2; echo "select pg_sleep(2); commit;"; } | run > a.out & sleep 0.7
{ as 1; book 1 3; echo "commit;"; } | run > b.out; wait
check "both booked, one record, one link" "select (select count(*) from public.appointments where customer_id = t117.id(3,1)) = 2 and (select count(*) from public.customer_links where customer_id = t117.id(3,1)) = 1"
# 2. The account signs in while the business books its walk-in.
{ as 1; book 2 4; echo "select pg_sleep(2); commit;"; } | run > a.out & sleep 0.7
{ as 11; echo "select public.claim_my_records(); commit;"; } | run > b.out; wait
check "booked, joined once" "select (select count(*) from public.appointments where customer_id = t117.id(3,2)) = 1 and (select user_id from public.customers where id = t117.id(3,2)) = t117.u(11) and (select count(*) from public.customer_links where customer_id = t117.id(3,2)) = 1"
# 3. The business books the walk-in while the sign-in merges it into the account's record.
{ as 12; echo "select public.claim_my_records(); select pg_sleep(2); commit;"; } | run > a.out & sleep 0.7
{ as 1; book 3 5; echo "commit;"; } | run > b.out; wait
check "the booking lands on the merged record" "select (select count(*) from public.appointments where customer_id = t117.id(3,30)) = 2 and not exists (select 1 from public.customers where id = t117.id(3,3))"
grep -h ERROR b.out | head -2
# 4. Two phone changes at once, after the first (free) number: one passes.
{ as 13; echo "select public.update_my_profile('A', '81922220001'); commit;"; } | run > /dev/null
{ as 13; echo "select public.update_my_profile('A', '81922220002'); select pg_sleep(2); commit;"; } | run > a.out & sleep 0.7
{ as 13; echo "select public.update_my_profile('A', '81922220003'); commit;"; } | run > b.out; wait
check "one change counted, the other refused" "select (select count(*) from public.phone_attempts where user_id = t117.u(13) and kind = 'changed') = 1 and (select phone from public.profiles where user_id = t117.u(13)) = '81922220002'"
grep -q PHONE_CHANGE_LIMIT b.out && echo "t  the second is told the limit" || echo "f  the second is told the limit"
# 5. Refused numbers sent at the same time: the fourth and beyond are turned away, none slips past the count.
{ as 10; echo "select public.update_my_profile('Ten', '81922220002'); commit;"; } | run > /dev/null
docker exec supabase_db_zenc psql -U postgres -d "$db" -qc "delete from public.phone_attempts; update public.profiles set phone = null where user_id = t117.u(10)"
for i in 1 2 3 4 5 6; do { as 10; echo "select public.update_my_profile('Ten', '81922220002') ->> 'code'; select pg_sleep(0.3); commit;"; } | run > r$i.out & done; wait
check "three refused attempts recorded, no more" "select count(*) = 3 from public.phone_attempts where user_id = t117.u(10) and kind = 'refused'"
[ "$(grep -l PHONE_CHANGE_LIMIT r*.out | wc -l)" = 3 ] && echo "t  the other three are told the limit" || echo "f  the other three are told the limit"
# 6. Signup phone checks at the same moment from one address: exactly the limit is answered.
docker exec supabase_db_zenc psql -U postgres -d "$db" -qc "delete from public.signup_phone_checks"
for i in $(seq 30); do echo "set request.headers = '{\"x-forwarded-for\":\"10.5.5.5\"}'; set role anon; select public.signup_phone_available('81922220002');" | run > s$i.out & done; wait
check "twenty answered, ten let through unchecked" "select coalesce(sum(checks), 0) = 20 and coalesce(sum(limited), 0) = 10 from public.signup_phone_checks"
rm -f a.out b.out r*.out s*.out
# 7. (with 0118) Forty different numbers looked up at the same moment: thirty are answered.
if [ "$(docker exec supabase_db_zenc psql -U postgres -d "$db" -Atc "select to_regprocedure('public.lookup_contact(uuid, text)') is not null")" = t ]; then
  for i in $(seq 40); do { as 1; echo "select public.lookup_contact(t117.id(1, 1), '819177700$(printf %02d $i)') ->> 'status'; commit;"; } | run > z$i.out & done; wait
  check "thirty answered, ten refused" "select count(*) = 30 from public.zenc_lookups where shop_id = t117.id(1, 1)"
  [ "$(grep -l limited z*.out | wc -l)" = 10 ] && echo "t  ten are told the limit" || echo "f  ten are told the limit"
  rm -f z*.out
fi
