CREATE OR REPLACE FUNCTION public.account_by_contact(p_phone text, p_email text)
 RETURNS uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select p.user_id from public.profiles p join auth.users u on u.id = p.user_id and u.email_confirmed_at is not null
  -- Staff accounts match by confirmed email or phone too (0.6, 0.12).
  where (lower(u.email) = p_email or (p_email is null and p.phone = p_phone))
  limit 1;
$function$;

CREATE OR REPLACE FUNCTION public.claim_my_records()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
declare actor uuid := auth.uid(); account_email text; account_confirmed boolean; shop record; joined integer := 0;
begin
  -- Staff can claim their own walk-in customer records too (0.6).
  if actor is null then
    raise exception using errcode = '42501', message = 'FORBIDDEN';
  end if;

  perform public.record_signup_consents(actor);
  select email, email_confirmed_at is not null into account_email, account_confirmed from auth.users where id = actor;
  if account_confirmed and (select email_claim_enabled from public.app_settings) then
    for shop in select distinct c.shop_id from public.customers c where c.user_id is null and c.active and (lower(c.email) = lower(account_email)
        or public.normalize_br_phone(c.phone) = (select p.phone from public.profiles p where p.user_id = actor)) loop
      joined := joined + public.claim_shop_records(actor, shop.shop_id, account_email);
    end loop;
  end if;

  return joined;
end;
$function$;

CREATE OR REPLACE FUNCTION public.ensure_my_customer(p_shop_id uuid)
 RETURNS customers
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
declare
  actor uuid := auth.uid();
  account_email text;
  account_confirmed boolean;
  meta jsonb;
  result public.customers;
begin
  -- Staff need a customer row to book anywhere, including their own shop (0.1, 0.6).
  if actor is null then
    raise exception using errcode = '42501', message = 'FORBIDDEN';
  end if;

  if not exists (select 1 from public.shops where id = p_shop_id) then
    raise exception using errcode = 'P0007', message = 'CUSTOMER_UNAVAILABLE';
  end if;

  select email, email_confirmed_at is not null, coalesce(raw_user_meta_data, '{}'::jsonb)
  into account_email, account_confirmed, meta
  from auth.users where id = actor;

  if account_confirmed and (select email_claim_enabled from public.app_settings) then
    perform public.claim_shop_records(actor, p_shop_id, account_email);
  end if;

  -- A record the customer creates is theirs from the start. Inserted only when missing: the copy trigger must not run on every visit.
  if not exists (select 1 from public.customers where shop_id = p_shop_id and user_id = actor) then
    insert into public.customers (shop_id, user_id, full_name, email, phone, confirmed_at)
    values (
      p_shop_id,
      actor,
      coalesce((select full_name from public.profiles where user_id = actor), split_part(account_email, '@', 1)),
      case when exists (
        select 1 from public.customers x where x.shop_id = p_shop_id and lower(x.email) = lower(account_email)
      ) then null else account_email end,
      coalesce((select phone from public.profiles where user_id = actor), nullif(btrim(meta ->> 'phone'), '')),
      clock_timestamp()
    )
    on conflict (shop_id, user_id) where user_id is not null do nothing;
  end if;

  select * into result from public.customers where shop_id = p_shop_id and user_id = actor;
  perform public.record_signup_consents(actor);

  -- A record joined and not yet confirmed holds what the business typed: the account gets its own data.
  if public.record_private(result.id) then
    result.full_name := public.account_name(actor);
    result.phone := (select p.phone from public.profiles p where p.user_id = actor);
    result.email := account_email;
  end if;

  return result;
end;
$function$;

CREATE OR REPLACE FUNCTION public.find_or_create_customer_internal(target_shop uuid, target_name text, target_email text, target_phone text, by_professional uuid)
 RETURNS TABLE(id uuid, full_name text, has_account boolean)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
declare
  clean_name text := nullif(btrim(target_name), '');
  clean_email text := lower(nullif(btrim(target_email), ''));
  norm_phone text := public.normalize_br_phone(target_phone);
  clean_phone text := coalesce(norm_phone, nullif(regexp_replace(coalesce(target_phone, ''), '\D', '', 'g'), ''));
  account_id uuid;
  found_row public.customers;
  err_constraint text;
  winner_name text;
begin
  if clean_name is null then
    raise exception using errcode = 'P0024', message = 'CUSTOMER_NAME_REQUIRED';
  end if;
  if clean_email is not null and clean_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
    raise exception using errcode = 'P0025', message = 'CUSTOMER_EMAIL_INVALID';
  end if;

  if clean_email is not null then
    select * into found_row from public.customers c where c.shop_id = target_shop and lower(c.email) = clean_email;
    if found then
      if not found_row.active then
        raise exception using errcode = 'P0007', message = 'CUSTOMER_UNAVAILABLE';
      end if;
      return query select found_row.id, found_row.full_name, found_row.user_id is not null;
      return;
    end if;

    select u.id into account_id
    from auth.users u
    -- Match confirmed accounts regardless of work role (0.6).
    join public.profiles p on p.user_id = u.id
    where lower(u.email) = clean_email and u.email_confirmed_at is not null;

    if not public.count_lookup(target_shop, clean_email, account_id is not null) then
      account_id := null;
    end if;

    if account_id is not null then
      select * into found_row from public.customers c where c.shop_id = target_shop and c.user_id = account_id;
      if found then
        if not found_row.active then
          raise exception using errcode = 'P0007', message = 'CUSTOMER_UNAVAILABLE';
        end if;
        return query select found_row.id, found_row.full_name, found_row.user_id is not null;
        return;
      end if;
    end if;
  end if;

  if account_id is not null and norm_phone is not null and public.account_by_contact(norm_phone, null) = account_id then
    perform set_config('zenc.pick', norm_phone, true);
  end if;

  begin
    insert into public.customers (shop_id, user_id, full_name, email, phone, created_by_professional_id)
    values (target_shop, null, clean_name, clean_email, clean_phone, by_professional)
    returning * into found_row;
    perform set_config('zenc.pick', '', true);
  exception when unique_violation then
    perform set_config('zenc.pick', '', true);
    get stacked diagnostics err_constraint = constraint_name;
    if err_constraint = 'customers_shop_phone_key' then
      select c.full_name into winner_name
      from public.customers c
      where c.shop_id = target_shop and c.active and c.anonymized_at is null
        and public.normalize_br_phone(c.phone) = norm_phone
      limit 1;
      raise exception using errcode = 'P0071', message = 'CUSTOMER_PHONE_IN_USE', detail = winner_name;
    end if;
    select * into found_row from public.customers c where c.shop_id = target_shop and lower(c.email) = clean_email;
    if not found then
      raise;
    end if;
  end;

  if account_id is not null and found_row.user_id is null then
    begin
      perform public.link_record(found_row.id, account_id, 'email');
      select * into found_row from public.customers c where c.id = found_row.id;
    exception when others then
      raise warning 'customer link skipped: %', sqlerrm;
    end;
  end if;

  return query select found_row.id, found_row.full_name, found_row.user_id is not null;
end;
$function$;

CREATE OR REPLACE FUNCTION public.link_for_staff(p_customer uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare rec public.customers%rowtype; account uuid; how text;
begin
  select * into rec from public.customers where id = p_customer;
  if not found or rec.user_id is not null or not (public.is_shop_owner(rec.shop_id) or public.is_shop_professional(rec.shop_id)) then
    return p_customer;
  end if;
  begin
    -- Link walk-in records even when the account works at another shop (0.6).
    select u.id, 'email' into account, how from auth.users u join public.profiles p on p.user_id = u.id
    where lower(u.email) = lower(rec.email) and u.email_confirmed_at is not null;
    if account is null and (select email_claim_enabled from public.app_settings) then
      select u.id, 'phone' into account, how from public.profiles p join auth.users u on u.id = p.user_id
      where p.phone = public.normalize_br_phone(rec.phone) and u.email_confirmed_at is not null;
    end if;
    if account is not null then
      p_customer := public.link_record(p_customer, account, how, public.was_shown(p_customer, account));
      if exists (select 1 from public.customers c where c.id = p_customer and c.user_id = account) then
        -- The notices of this very action say the business booked for the person, once.
        perform set_config('zenc.linked', p_customer::text, true);
      end if;
    end if;
  exception when others then
    raise warning 'customer link skipped: %', sqlerrm;
  end;

  return p_customer;
end;
$function$;

-- Returns the caller's work place without exposing professionals.user_id (0.2, 0.4, 0.7, 0.10).
CREATE FUNCTION public.get_my_work_place()
 RETURNS TABLE(shop_id uuid, slug text, shop_name text, role text, professional_id uuid)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
  select
    x.shop_id,
    x.slug,
    x.shop_name,
    x.role,
    (
      select pr.id
      from public.professionals pr
      where pr.shop_id = x.shop_id
        and pr.user_id = auth.uid()
        and pr.active
        and pr.archived_at is null
      limit 1
    ) as professional_id
  from (
    select
      s.id as shop_id,
      s.slug,
      s.name as shop_name,
      case when s.owner_user_id = m.user_id then 'owner' else 'partner' end as role,
      1 as rank,
      s.created_at
    from public.shop_members m
    join public.shops s on s.id = m.shop_id
    where m.user_id = auth.uid()
    union all
    select
      s.id as shop_id,
      s.slug,
      s.name as shop_name,
      'professional'::text as role,
      2 as rank,
      s.created_at
    from public.professionals p
    join public.shops s on s.id = p.shop_id
    where p.user_id = auth.uid()
      and p.active
      and p.archived_at is null
  ) x
  order by x.rank, x.created_at, x.shop_id
  limit 1;
$function$;

revoke all on function public.get_my_work_place() from public, anon;
grant execute on function public.get_my_work_place() to authenticated;

