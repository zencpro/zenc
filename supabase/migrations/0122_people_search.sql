-- One rule to find people by name (0122): accents and case ignored, words in any order, every typed word must be in the name.
-- E-mail is matched whole; the phone only when the term has no letter or '@'. src/features/customers/match-customer.ts mirrors it.
-- Rollback: run again list_my_customers from 0037 and search_shop_customers from 0118, then drop the two helpers below.

create or replace function public.normalize_search_text(p text)
returns text
language sql
stable
set search_path to ''
as $$
  select btrim(regexp_replace(lower(extensions.unaccent(coalesce(p, ''))), '[^a-z0-9]+', ' ', 'g'));
$$;
revoke all on function public.normalize_search_text(text) from public, anon, authenticated;

-- The typed words as LIKE patterns for ' ' || normalize_search_text(name): built once per search, one check per customer.
-- Only a-z, 0-9 reach a pattern, so typed wildcards are never special. A one-letter word must start a word of the name.
-- Null when nothing but punctuation was typed: no name matches it.
create or replace function public.people_search_patterns(p_term text)
returns text[]
language sql
stable
set search_path to ''
as $$
  select array_agg(case when length(w) = 1 then '% ' else '%' end || w || '%')
  from regexp_split_to_table(public.normalize_search_text(p_term), ' ') w
  where w <> '';
$$;
revoke all on function public.people_search_patterns(text) from public, anon, authenticated;

-- Copied from 0118_staff_field.sql; only name, e-mail and phone matching conditions changed.
create or replace function public.search_shop_customers(p_shop uuid default null, p_term text default null)
returns table (id uuid, full_name text, email text, phone text, has_account boolean)
language plpgsql stable security definer set search_path to '' as $$
declare
  me record;
  raw_term text := btrim(coalesce(p_term, ''));
  needle_raw text := lower(raw_term);
  patterns text[] := public.people_search_patterns(raw_term);
  digits text := case when coalesce(p_term, '') ~ '[[:alpha:]@]' then '' else regexp_replace(coalesce(p_term, ''), '\D', '', 'g') end;
  whole text := public.normalize_br_phone(digits);
begin
  select * into me from public.staff_scope(p_shop);

  return query
  select c.id, c.full_name, c.email, c.phone, c.user_id is not null
  from public.customers c
  left join lateral (select max(a.starts_at) as last_at from public.appointments a
    where a.customer_id = c.id and (me.professional is null or a.professional_id = me.professional)) seen on true
  where c.shop_id = me.shop and c.active and c.anonymized_at is null
    and (me.professional is null or seen.last_at is not null or c.created_by_professional_id = me.professional)
    and (raw_term = ''
      or ' ' || public.normalize_search_text(c.full_name) like all (patterns)
      or position(needle_raw in lower(coalesce(c.email, ''))) > 0
      or (length(digits) >= 3 and (position(digits in coalesce(c.phone, '')) > 0 or (whole is not null and public.normalize_br_phone(c.phone) = whole))))
  order by coalesce(seen.last_at, c.created_at) desc, c.full_name
  limit 20;
end;
$$;
revoke all on function public.search_shop_customers(uuid, text) from public, anon;
grant execute on function public.search_shop_customers(uuid, text) to authenticated;

-- Copied from 0037_professional_clients.sql; only name, e-mail and phone matching conditions changed.
create or replace function public.list_my_customers(
  search text default null,
  only_lapsed boolean default false,
  lapsed_days integer default 45,
  page_limit integer default 50,
  page_offset integer default 0
)
returns table (
  customer_id uuid,
  full_name text,
  phone text,
  email text,
  has_account boolean,
  visits integer,
  last_visit_at timestamptz,
  next_visit_at timestamptz,
  is_lapsed boolean
)
language plpgsql
stable
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  me public.professionals%rowtype;
  raw_term text := btrim(coalesce(search, ''));
  needle_raw text := lower(raw_term);
  patterns text[] := public.people_search_patterns(raw_term);
  digits text := case when coalesce(search, '') ~ '[[:alpha:]@]' then '' else regexp_replace(coalesce(search, ''), '\D', '', 'g') end;
  whole text := public.normalize_br_phone(digits);
begin
  select * into me from public.professionals where user_id = auth.uid() and active;
  if not found then
    raise exception using errcode = 'P0019', message = 'PROFESSIONAL_NOT_LINKED';
  end if;
  if page_limit < 1 or page_limit > 100 or page_offset < 0 or lapsed_days < 1 then
    raise exception using errcode = 'P0014', message = 'AGENDA_INVALID_RANGE';
  end if;

  return query
  select
    s.id, s.full_name, s.phone, s.email, s.has_account, s.visits, s.last_visit_at, s.next_visit_at,
    (s.last_visit_at is not null and s.last_visit_at < now() - make_interval(days => lapsed_days) and s.next_visit_at is null)
  from (
    select
      c.id,
      c.full_name,
      c.phone,
      c.email,
      (c.user_id is not null) as has_account,
      (count(a.id) filter (where a.status = 'completed'))::int as visits,
      max(a.starts_at) filter (where a.status = 'completed') as last_visit_at,
      min(a.starts_at) filter (where a.status in ('scheduled', 'confirmed') and a.starts_at > now()) as next_visit_at
    from public.customers c
    left join public.appointments a on a.customer_id = c.id and a.professional_id = me.id
    where c.shop_id = me.shop_id
      and c.active
      and c.anonymized_at is null
      and (
        c.created_by_professional_id = me.id
        or exists (select 1 from public.appointments x where x.professional_id = me.id and x.customer_id = c.id)
      )
      and (
        raw_term = ''
        or ' ' || public.normalize_search_text(c.full_name) like all (patterns)
        or position(needle_raw in lower(coalesce(c.email, ''))) > 0
        or (length(digits) >= 3 and (position(digits in coalesce(c.phone, '')) > 0 or (whole is not null and public.normalize_br_phone(c.phone) = whole)))
      )
    group by c.id
  ) s
  where not only_lapsed
    or (s.last_visit_at is not null and s.last_visit_at < now() - make_interval(days => lapsed_days) and s.next_visit_at is null)
  order by s.last_visit_at desc nulls last, s.full_name
  limit page_limit offset page_offset;
end;
$$;
revoke all on function public.list_my_customers(text, boolean, integer, integer, integer) from public, anon;
grant execute on function public.list_my_customers(text, boolean, integer, integer, integer) to authenticated;
