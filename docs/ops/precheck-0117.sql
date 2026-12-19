-- Read-only, before shipping 0117: how many records without account match an account by e-mail or by phone. Works on 0114 and later.
--   psql "$DB_URL" -f docs/ops/precheck-0117.sql
begin transaction read only;

with digits as (
  -- Area + number: the last 11 (mobile) or 10 (landline) digits, without the 55.
  select c.id, c.shop_id, c.user_id, lower(c.email) as email,
    nullif(regexp_replace(regexp_replace(coalesce(c.phone, ''), '\D', '', 'g'), '^(55|0)(?=\d{10,11}$)', ''), '') as phone
  from public.customers c where c.anonymized_at is null
),
account as (
  select u.id as user_id, lower(u.email) as email, u.email_confirmed_at is not null as confirmed,
    nullif(regexp_replace(regexp_replace(coalesce(to_jsonb(p) ->> 'phone', u.raw_user_meta_data ->> 'phone', ''), '\D', '', 'g'), '^(55|0)(?=\d{10,11}$)', ''), '') as phone
  from auth.users u join public.profiles p on p.user_id = u.id and p.role = 'customer'
),
-- Numbers known for an account: its own, its signup one and those on its records.
known as (
  select user_id, phone from account where phone is not null
  union
  select d.user_id, d.phone from digits d where d.user_id is not null and d.phone is not null
),
walkin as (select * from digits where user_id is null)
select
  (select count(*) from walkin) as records_without_account,
  count(*) filter (where by_email) as match_by_email,
  count(*) filter (where not by_email and by_phone) as match_by_phone_only,
  count(*) filter (where not by_email and by_phone and not confirmed_phone) as phone_match_but_email_unconfirmed,
  count(distinct shop_id) filter (where by_email or by_phone) as businesses_affected
from (
  select w.id, w.shop_id,
    exists (select 1 from account a where a.confirmed and a.email = w.email) as by_email,
    exists (select 1 from known k where k.phone = w.phone) as by_phone,
    exists (select 1 from known k join account a on a.user_id = k.user_id and a.confirmed where k.phone = w.phone) as confirmed_phone
  from walkin w
) m;

rollback;
