-- Owners cannot edit their own customer record as if it were a client's (0.9).
drop policy customers_update_owner on public.customers;
create policy customers_update_owner
on public.customers
for update
to authenticated
using (public.is_shop_owner(shop_id) and user_id is distinct from (select auth.uid()))
with check (public.is_shop_owner(shop_id) and user_id is distinct from (select auth.uid()));

CREATE OR REPLACE FUNCTION public.get_owner_customer(target_customer_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
declare
  cust public.customers%rowtype;
begin
  select * into cust from public.customers where id = target_customer_id;
  -- Owners cannot view their own customer record in the panel (0.9).
  if not found or auth.uid() is null or not coalesce(public.is_shop_owner(cust.shop_id), false) or cust.user_id is not distinct from auth.uid() then
    raise exception using errcode = 'P0007', message = 'CUSTOMER_UNAVAILABLE';
  end if;

  return jsonb_build_object(
    'customer', jsonb_build_object(
      'id', cust.id,
      'full_name', cust.full_name,
      'phone', cust.phone,
      'email', cust.email,
      'has_account', cust.user_id is not null,
      'avatar_path', cust.avatar_path,
      'active', cust.active,
      'archived_at', cust.archived_at,
      'confirmed_at', cust.confirmed_at,
      'anonymized_at', cust.anonymized_at
    ),
    'stats', (
      select jsonb_build_object(
        'visits', count(*) filter (where a.status = 'completed'),
        'cancelled', count(*) filter (where a.status = 'cancelled'),
        'no_show', count(*) filter (where a.status = 'no_show'),
        'last_visit_at', max(a.starts_at) filter (where a.status = 'completed'),
        'next_visit_at', min(a.starts_at) filter (where a.status in ('scheduled', 'confirmed') and a.starts_at > now()),
        'favorite_service', (
          select f.service_name_snapshot
          from public.appointments f
          where f.shop_id = cust.shop_id and f.customer_id = cust.id and f.status = 'completed'
          group by f.service_name_snapshot
          order by count(*) desc, f.service_name_snapshot
          limit 1
        )
      )
      from public.appointments a
      where a.shop_id = cust.shop_id and a.customer_id = cust.id
    ),
    'history', coalesce((
      select jsonb_agg(to_jsonb(h) order by h.starts_at desc, h.id desc)
      from (
        select a.id, a.starts_at, a.service_name_snapshot as service_name, a.status, pr.name as professional_name
        from public.appointments a
        join public.professionals pr on pr.id = a.professional_id and pr.shop_id = a.shop_id
        where a.shop_id = cust.shop_id and a.customer_id = cust.id
        order by a.starts_at desc, a.id desc
        limit 20
      ) h
    ), '[]'::jsonb)
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.get_my_customer(target_customer_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
declare
  me public.professionals%rowtype;
  cust public.customers%rowtype;
begin
  select * into me from public.professionals where user_id = auth.uid() and active;
  if not found then
    raise exception using errcode = 'P0019', message = 'PROFESSIONAL_NOT_LINKED';
  end if;
  if not public.is_my_client(target_customer_id) then
    raise exception using errcode = 'P0007', message = 'CUSTOMER_UNAVAILABLE';
  end if;

  select * into cust from public.customers where id = target_customer_id;
  -- Staff cannot view their own customer record or notes about themselves (0.9).
  if cust.user_id is not distinct from auth.uid() then
    raise exception using errcode = 'P0007', message = 'CUSTOMER_UNAVAILABLE';
  end if;

  return jsonb_build_object(
    'customer', jsonb_build_object(
      'id', cust.id, 'full_name', cust.full_name, 'phone', cust.phone, 'email', cust.email, 'has_account', cust.user_id is not null, 'avatar_path', cust.avatar_path
    ),
    'stats', (
      select jsonb_build_object(
        'visits', count(*) filter (where a.status = 'completed'),
        'cancelled', count(*) filter (where a.status = 'cancelled'),
        'no_show', count(*) filter (where a.status = 'no_show'),
        'last_visit_at', max(a.starts_at) filter (where a.status = 'completed'),
        'next_visit_at', min(a.starts_at) filter (where a.status in ('scheduled', 'confirmed') and a.starts_at > now()),
        'favorite_service', (
          select f.service_name_snapshot
          from public.appointments f
          where f.professional_id = me.id and f.customer_id = cust.id and f.status = 'completed'
          group by f.service_name_snapshot
          order by count(*) desc, f.service_name_snapshot
          limit 1
        )
      )
      from public.appointments a
      where a.professional_id = me.id and a.customer_id = cust.id
    ),
    'note', (select n.note from public.professional_customer_notes n where n.professional_id = me.id and n.customer_id = cust.id),
    'history', coalesce((
      select jsonb_agg(to_jsonb(h) order by h.starts_at desc)
      from (
        select a.id, a.starts_at, a.service_name_snapshot as service_name, a.status
        from public.appointments a
        where a.professional_id = me.id and a.customer_id = cust.id
        order by a.starts_at desc
        limit 20
      ) h
    ), '[]'::jsonb)
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.set_my_customer_note(target_customer_id uuid, new_note text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
declare
  me public.professionals%rowtype;
  clean text := nullif(btrim(coalesce(new_note, '')), '');
begin
  select * into me from public.professionals where user_id = auth.uid() and active;
  if not found then
    raise exception using errcode = 'P0019', message = 'PROFESSIONAL_NOT_LINKED';
  end if;
  -- Staff cannot write notes about themselves (0.9).
  if not public.is_my_client(target_customer_id) or exists (select 1 from public.customers c where c.id = target_customer_id and c.user_id = auth.uid()) then
    raise exception using errcode = 'P0007', message = 'CUSTOMER_UNAVAILABLE';
  end if;
  if clean is not null and char_length(clean) > 500 then
    raise exception using errcode = 'P0028', message = 'CUSTOMER_NOTE_INVALID';
  end if;

  if clean is null then
    delete from public.professional_customer_notes where professional_id = me.id and customer_id = target_customer_id;
  else
    insert into public.professional_customer_notes (professional_id, customer_id, note)
    values (me.id, target_customer_id, clean)
    on conflict (professional_id, customer_id) do update set note = excluded.note, updated_at = now();
  end if;
end;
$function$;

CREATE OR REPLACE FUNCTION public.export_my_data()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
declare
  actor uuid := auth.uid();
begin
  if actor is null then
    raise exception using errcode = '42501', message = 'FORBIDDEN';
  end if;

  return jsonb_build_object(
    'exported_at', clock_timestamp(),
    'account_email', (select email from auth.users where id = actor),
    'profile', (select to_jsonb(p) from public.profiles p where p.user_id = actor),
    'customers', coalesce((select jsonb_agg(to_jsonb(c) - case when public.record_private(c.id) then array['full_name', 'email', 'phone'] else array[]::text[] end) from public.customers c where c.user_id = actor), '[]'::jsonb),
    'professionals', coalesce((select jsonb_agg(to_jsonb(b)) from public.professionals b where b.user_id = actor), '[]'::jsonb),
    'appointments', coalesce((
      -- Omit staff-written notes from customer exports (0.9, D5).
      select jsonb_agg(case when a.source = 'customer' then to_jsonb(a) else to_jsonb(a) - 'notes' end order by a.starts_at)
      from public.appointments a
      join public.customers c on c.id = a.customer_id and c.shop_id = a.shop_id
      where c.user_id = actor and not a.hidden_from_customer
    ), '[]'::jsonb),
    'recurrence_series', coalesce((
      select jsonb_agg(to_jsonb(s))
      from public.recurrence_series s
      join public.customers c on c.id = s.customer_id and c.shop_id = s.shop_id
      where c.user_id = actor
    ), '[]'::jsonb),
    'consents', coalesce((select jsonb_agg(to_jsonb(k) order by k.accepted_at) from public.consents k where k.user_id = actor), '[]'::jsonb),
    'notification_tokens', coalesce((
      select jsonb_agg(jsonb_build_object(
        'platform', t.platform, 'active', t.active,
        'token_suffix', right(t.expo_push_token, 6), 'web_origin', t.web_origin, 'created_at', t.created_at))
      from public.notification_tokens t where t.user_id = actor
    ), '[]'::jsonb)
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.list_my_customers(search text DEFAULT NULL::text, only_lapsed boolean DEFAULT false, lapsed_days integer DEFAULT 45, page_limit integer DEFAULT 50, page_offset integer DEFAULT 0)
 RETURNS TABLE(customer_id uuid, full_name text, phone text, email text, has_account boolean, visits integer, last_visit_at timestamp with time zone, next_visit_at timestamp with time zone, is_lapsed boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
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
      -- Hide the caller's own customer record from their client list (0.9).
      and c.user_id is distinct from auth.uid()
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
$function$;

CREATE OR REPLACE FUNCTION public.search_shop_customers(p_shop uuid DEFAULT NULL::uuid, p_term text DEFAULT NULL::text)
 RETURNS TABLE(id uuid, full_name text, email text, phone text, has_account boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
    -- Hide the caller's own customer record from staff search (0.9).
    and c.user_id is distinct from auth.uid()
    and (me.professional is null or seen.last_at is not null or c.created_by_professional_id = me.professional)
    and (raw_term = ''
      or ' ' || public.normalize_search_text(c.full_name) like all (patterns)
      or position(needle_raw in lower(coalesce(c.email, ''))) > 0
      or (length(digits) >= 3 and (position(digits in coalesce(c.phone, '')) > 0 or (whole is not null and public.normalize_br_phone(c.phone) = whole))))
  order by coalesce(seen.last_at, c.created_at) desc, c.full_name
  limit 20;
end;
$function$;

CREATE OR REPLACE FUNCTION public.find_customers_by_name(target_name text)
 RETURNS TABLE(id uuid, full_name text, phone text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
declare
  caller_shop uuid;
  me uuid;
  needle text := lower(extensions.unaccent(regexp_replace(btrim(coalesce(target_name, '')), '\s+', ' ', 'g')));
begin
  select s.id into caller_shop from public.shops s where s.owner_user_id = public.my_primary_user_id() order by s.created_at, s.id limit 1;
  if caller_shop is null then
    select p.shop_id, p.id into caller_shop, me from public.professionals p where p.user_id = auth.uid() and p.active;
  end if;
  if caller_shop is null then
    raise exception using errcode = 'P0008', message = 'BOOKING_FORBIDDEN';
  end if;
  if needle = '' then
    return;
  end if;

  return query
  select c.id, c.full_name,
    case
      when c.phone is null or me is null or c.created_by_professional_id = me
        or exists (select 1 from public.appointments a where a.customer_id = c.id and a.professional_id = me) then c.phone
      else '•••• ' || right(c.phone, 4)
    end
  from public.customers c
  where c.shop_id = caller_shop
    and c.active
    and c.anonymized_at is null
    -- Hide the caller's own customer record from staff search (0.9).
    and c.user_id is distinct from auth.uid()
    and lower(extensions.unaccent(regexp_replace(btrim(c.full_name), '\s+', ' ', 'g'))) = needle
  order by c.created_at desc, c.id
  limit 5;
end;
$function$;

CREATE OR REPLACE FUNCTION public.professional_search_customers(term text DEFAULT NULL::text)
 RETURNS TABLE(id uuid, full_name text, email text, phone text, has_account boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
declare
  me public.professionals%rowtype;
  needle text := lower(btrim(coalesce(term, '')));
  digits text := regexp_replace(coalesce(term, ''), '\D', '', 'g');
begin
  select * into me from public.professionals where user_id = auth.uid() and active;
  if not found then
    raise exception using errcode = 'P0008', message = 'BOOKING_FORBIDDEN';
  end if;

  return query
  select c.id, c.full_name, c.email, c.phone, c.user_id is not null
  from public.customers c
  left join lateral (
    select max(a.starts_at) as last_at
    from public.appointments a
    where a.customer_id = c.id and a.professional_id = me.id
  ) seen on true
  where c.shop_id = me.shop_id
    and c.active
    -- Hide the caller's own customer record from staff search (0.9).
    and c.user_id is distinct from auth.uid()
    and (seen.last_at is not null or c.created_by_professional_id = me.id)
    and (
      needle = ''
      or position(needle in lower(c.full_name)) > 0
      or position(needle in lower(coalesce(c.email, ''))) > 0
      or (digits <> '' and position(digits in coalesce(c.phone, '')) > 0)
    )
  order by coalesce(seen.last_at, c.created_at) desc
  limit 8;
end;
$function$;
