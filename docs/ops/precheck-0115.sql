-- READ ONLY, counts only (no names, phones or e-mails). Run in the SQL editor BEFORE deploying migration 0115 to see which cases exist.
with digits as (
  select c.user_id, c.shop_id, c.phone, c.updated_at, c.active,
    -- the same normalisation as normalize_br_phone, inlined because the function does not exist yet
    (select case when d ~ '^[1-9][1-9]9[0-9]{8}$' or d ~ '^[1-9][1-9][2-5][0-9]{7}$' then d end
     from (select case when length(z) = 10 and substr(z, 3, 1) ~ '[6-9]' then substr(z, 1, 2) || '9' || substr(z, 3) else z end as d
           from (select case when y like '0%' then case when length(substr(y, 2)) in (12, 13) then substr(y, 4) else substr(y, 2) end else y end as z
                 from (select case when length(x) > 11 and x like '55%' then substr(x, 3) else x end as y
                       from (select regexp_replace(coalesce(c.phone, ''), '\D', '', 'g') as x) a) b) c2) d2) as normal,
    exists (select 1 from public.appointments a where a.customer_id = c.id and (a.source = 'customer' or a.status = 'completed')) as confirmed
  from public.customers c
),
per_account as (
  select user_id, count(distinct normal) as numbers from digits where user_id is not null group by user_id
),
signup as (
  -- the phone given at signup, normalised the same way
  select u.id as user_id,
    (select case when d ~ '^[1-9][1-9]9[0-9]{8}$' or d ~ '^[1-9][1-9][2-5][0-9]{7}$' then d end
     from (select case when length(z) = 10 and substr(z, 3, 1) ~ '[6-9]' then substr(z, 1, 2) || '9' || substr(z, 3) else z end as d
           from (select case when y like '0%' then case when length(substr(y, 2)) in (12, 13) then substr(y, 4) else substr(y, 2) end else y end as z
                 from (select case when length(x) > 11 and x like '55%' then substr(x, 3) else x end as y
                       from (select regexp_replace(coalesce(u.raw_user_meta_data ->> 'phone', ''), '\D', '', 'g') as x) a) b) c2) d2) as normal
  from auth.users u
),
-- the account's number: a confirmed record first, else the signup phone; never an unconfirmed record
chosen as (
  select distinct on (user_id) user_id, normal, confirmed
  from (
    select user_id, normal, true as confirmed, updated_at from digits where user_id is not null and confirmed and normal is not null
    union all
    select user_id, normal, false, null from signup where normal is not null
  ) s
  order by user_id, confirmed desc, updated_at desc
)
select 'records' as what, count(*) from digits
union all select 'records with an account', count(*) from digits where user_id is not null
union all select 'of those, confirmed (will take the account name and phone)', count(*) from digits where user_id is not null and confirmed
union all select 'of those, not confirmed (stay exactly as they are)', count(*) from digits where user_id is not null and not confirmed
union all select 'accounts with two or more different numbers', count(*) from per_account where numbers > 1
union all select 'confirmed records whose number will change', count(*) from digits d join chosen ch using (user_id) where d.confirmed and d.phone is not null and d.normal is distinct from ch.normal
union all select 'numbers shared by two or more accounts (neither gets it)', count(*) from (select normal from chosen group by normal having count(*) > 1) s
union all select 'phones that are not a valid Brazilian number', count(*) from digits where coalesce(phone, '') <> '' and normal is null
union all select 'accounts whose only valid number is on an unconfirmed record (they stay without one)', count(*) from (select user_id from digits where user_id is not null and normal is not null except select user_id from chosen) o
union all select 'records without account with an e-mail (can join at sign-in)', (select count(*) from public.customers where user_id is null and active and email is not null)
union all select 'largest number of records of one account', (select coalesce(max(n), 0) from (select count(*) as n from digits where user_id is not null group by user_id) x);
