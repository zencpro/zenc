-- Read-only, before shipping 0119 (one phone, one customer). Works on 0118. Returns counts only: no names, numbers, or IDs.
--   psql "$DB_URL" -f docs/ops/precheck-0119.sql
begin transaction read only;

with dupes as (
  select c.shop_id, public.normalize_br_phone(c.phone) as norm_phone
  from public.customers c
  where c.active and c.anonymized_at is null and public.normalize_br_phone(c.phone) is not null
  group by c.shop_id, public.normalize_br_phone(c.phone)
  having count(*) > 1
),
undo_candidates as (
  select c.id
  from public.customers c
  where c.user_id is not null and public.link_restricted(c.id) and c.confirmed_at is null and exists (
    select 1
    from public.customer_links l
    join public.profiles p on p.user_id = l.user_id
    where l.customer_id = c.id
      and l.ended_at is null
      and l.matched_by = 'phone'
      and not l.checked
      and not exists (
        select 1
        from (select (public.name_words(l.typed_name))[1] as t) ft
        join (
          select (public.name_words(p.full_name))[1] as a
          union all
          select unnest(public.name_words(p.nickname)) as a
        ) af on af.a is not null and ft.t is not null
        where ft.t = af.a
          or (length(ft.t) >= 3 and starts_with(af.a, ft.t))
          or (length(af.a) >= 3 and starts_with(ft.t, af.a))
      )
  )
),
unlinked_holding_account_phone as (
  select c.id
  from public.customers c
  where c.user_id is null
    and c.active
    and c.anonymized_at is null
    and public.normalize_br_phone(c.phone) is not null
    and exists (
      select 1
      from public.profiles p
      join auth.users u on u.id = p.user_id and u.email_confirmed_at is not null
      where p.role = 'customer'
        and p.phone = public.normalize_br_phone(c.phone)
    )
)
select
  (select count(distinct shop_id)::int from dupes) as duplicate_businesses,
  (select count(*)::int from dupes) as duplicate_numbers,
  (select count(*)::int from undo_candidates) as joins_to_undo,
  (select count(*)::int from unlinked_holding_account_phone) as unlinked_with_account_phone_info;

rollback;
