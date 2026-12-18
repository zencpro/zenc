-- Undo of migration 0115. NOT a migration: run it by hand (SQL editor) only if 0115 has to be taken back; in the repository a rollback that
-- should stay is a new migration. Keeps the new columns and the history table (the old app ignores them; dropping them would throw data away).
--
-- Undone: the triggers, the changed functions (back to their 0114 bodies), and the names and phones the migration or a confirmation replaced.
-- NOT undone: records merged at a sign-in (the duplicate row was deleted; its values are in customer_phone_history with reason 'merge', the
-- moved bookings stay on the surviving record), and whatever people typed after the migration.
begin;

drop trigger appointments_confirm_customer on public.appointments;
drop trigger profiles_sync_customers on public.profiles;
drop trigger customers_a_guard_account_fields on public.customers;
drop trigger customers_b_copy_account on public.customers;
drop index public.profiles_phone_key;

-- The oldest value kept for each record is the one it had before 0115.
update public.customers c set phone = h.old_value
from (select distinct on (customer_id) customer_id, old_value from public.customer_phone_history where field = 'phone' and reason in ('migration', 'confirmed') order by customer_id, id) h
where h.customer_id = c.id;
update public.customers c set full_name = h.old_value
from (select distinct on (customer_id) customer_id, old_value from public.customer_phone_history where field = 'full_name' and reason in ('migration', 'confirmed') order by customer_id, id) h
where h.customer_id = c.id;

CREATE OR REPLACE FUNCTION public.ensure_my_customer(p_shop_id uuid)
 RETURNS customers
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
declare
  actor uuid := auth.uid();
  shop uuid;
  account_email text;
  account_confirmed boolean;
  meta jsonb;
  consent_version text;
  privacy_version text;
  result public.customers;
  mine public.customers;
  stale public.customers;
begin
  if actor is null
    or coalesce((select role::text from public.profiles where user_id = actor), '') <> 'customer'
  then
    raise exception using errcode = '42501', message = 'FORBIDDEN';
  end if;

  select id into shop from public.shops where id = p_shop_id;
  if shop is null then
    raise exception using errcode = 'P0007', message = 'CUSTOMER_UNAVAILABLE';
  end if;

  select email, email_confirmed_at is not null, coalesce(raw_user_meta_data, '{}'::jsonb)
  into account_email, account_confirmed, meta
  from auth.users where id = actor;

  if account_confirmed and (select email_claim_enabled from public.app_settings) then
    update public.customers c
    set user_id = actor
    where c.shop_id = shop
      and c.user_id is null
      and c.active
      and lower(c.email) = lower(account_email)
      and not exists (select 1 from public.customers x where x.shop_id = shop and x.user_id = actor);

    select * into mine from public.customers where shop_id = shop and user_id = actor;
    if found then
      select * into stale from public.customers
      where shop_id = shop and user_id is null and active and lower(email) = lower(account_email) and id <> mine.id;
      if found then
        update public.appointments set customer_id = mine.id where customer_id = stale.id;
        update public.recurrence_series set customer_id = mine.id where customer_id = stale.id;
        insert into public.professional_customer_notes (professional_id, customer_id, note, updated_at)
        select professional_id, mine.id, note, updated_at from public.professional_customer_notes where customer_id = stale.id
        on conflict do nothing;
        delete from public.customers where id = stale.id;
        update public.customers set email = coalesce(email, stale.email), phone = coalesce(phone, stale.phone) where id = mine.id;
      end if;
    end if;
  end if;

  insert into public.customers (shop_id, user_id, full_name, email, phone)
  values (
    shop,
    actor,
    coalesce((select full_name from public.profiles where user_id = actor), split_part(account_email, '@', 1)),
    case when exists (
      select 1 from public.customers x where x.shop_id = shop and lower(x.email) = lower(account_email)
    ) then null else account_email end,
    nullif(btrim(meta ->> 'phone'), '')
  )
  on conflict (shop_id, user_id) where user_id is not null do nothing;

  select * into result from public.customers where shop_id = shop and user_id = actor;

  consent_version := nullif(btrim(meta ->> 'accepted_terms_version'), '');
  privacy_version := coalesce(nullif(btrim(meta ->> 'accepted_privacy_version'), ''), consent_version);
  if consent_version is not null then
    insert into public.consents (user_id, kind, version) values (actor, 'terms', consent_version) on conflict do nothing;
  end if;
  if privacy_version is not null then
    insert into public.consents (user_id, kind, version) values (actor, 'privacy', privacy_version) on conflict do nothing;
  end if;

  return result;
end;
$function$;

CREATE OR REPLACE FUNCTION public.update_my_profile(p_full_name text, p_phone text, p_nickname text DEFAULT NULL::text)
 RETURNS void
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
  if btrim(coalesce(p_full_name, '')) = ''
    or (nullif(btrim(p_phone), '') is not null and btrim(p_phone) !~ '^[0-9+()\s-]{8,20}$')
    or char_length(btrim(coalesce(p_nickname, ''))) > 30
  then
    raise exception using errcode = 'P0017', message = 'PROFILE_INVALID';
  end if;

  update public.profiles
  set full_name = btrim(p_full_name), nickname = nullif(btrim(p_nickname), ''), updated_at = clock_timestamp()
  where user_id = actor;

  update public.customers
  set full_name = btrim(p_full_name), phone = nullif(btrim(p_phone), ''), updated_at = clock_timestamp()
  where user_id = actor;

  if not found then
    raise exception using errcode = 'P0007', message = 'CUSTOMER_UNAVAILABLE';
  end if;
end;
$function$;

CREATE OR REPLACE FUNCTION public.handle_new_auth_user()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth', 'pg_temp'
AS $function$
begin
  insert into public.profiles (user_id, full_name, nickname)
  values (
    new.id,
    nullif(btrim(new.raw_user_meta_data ->> 'full_name'), ''),
    left(nullif(btrim(new.raw_user_meta_data ->> 'nickname'), ''), 30)
  )
  on conflict (user_id) do nothing;

  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.sync_customer_email()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
begin
  update public.customers
  set email = new.email, updated_at = clock_timestamp()
  where user_id = new.id;

  return new;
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
  clean_phone text := nullif(regexp_replace(coalesce(target_phone, ''), '\D', '', 'g'), '');
  account_id uuid;
  found_row public.customers;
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
    join public.profiles p on p.user_id = u.id and p.role = 'customer'
    where lower(u.email) = clean_email and u.email_confirmed_at is not null;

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

  begin
    insert into public.customers (shop_id, user_id, full_name, email, phone, created_by_professional_id)
    values (target_shop, account_id, clean_name, clean_email, clean_phone, by_professional)
    returning * into found_row;
  exception when unique_violation then
    -- A concurrent request created the same email first.
    select * into found_row from public.customers c where c.shop_id = target_shop and lower(c.email) = clean_email;
    if not found then
      raise;
    end if;
  end;

  return query select found_row.id, found_row.full_name, found_row.user_id is not null;
end;
$function$;

CREATE OR REPLACE FUNCTION public.prepare_account_deletion()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
declare
  actor uuid := auth.uid();
  actor_role text;
  my_professional uuid;
begin
  select role::text into actor_role from public.profiles where user_id = actor;
  if actor is null or coalesce(actor_role, '') not in ('customer', 'professional') then
    raise exception using errcode = '42501', message = 'FORBIDDEN';
  end if;

  select id into my_professional from public.professionals where user_id = actor;

  -- Everything is checked before anything is touched.
  if exists (
    select 1 from public.appointments a
    join public.customers c on c.id = a.customer_id and c.shop_id = a.shop_id
    where c.user_id = actor and a.status in ('scheduled', 'confirmed') and a.starts_at > clock_timestamp()
  ) or exists (
    select 1 from public.recurrence_series s
    join public.customers c on c.id = s.customer_id and c.shop_id = s.shop_id
    where c.user_id = actor and s.active
  ) or exists (
    select 1 from public.appointments a
    where a.professional_id = my_professional and a.status in ('scheduled', 'confirmed') and a.starts_at > clock_timestamp()
  ) or exists (
    select 1 from public.recurrence_series s
    join public.professional_services bs on bs.id = s.professional_service_id
    where bs.professional_id = my_professional and s.active
  ) then
    raise exception using errcode = 'P0018', message = 'ACCOUNT_DELETION_BLOCKED';
  end if;

  update public.customers
  set full_name = 'Cliente removido', email = null, phone = null, user_id = null,
      anonymized_at = clock_timestamp(), active = false,
      archived_at = coalesce(archived_at, clock_timestamp()), updated_at = clock_timestamp()
  where user_id = actor;

  update public.professionals
  set name = 'Barbeiro removido', user_id = null, active = false, bio = null, avatar_url = null,
      archived_at = coalesce(archived_at, clock_timestamp()), updated_at = clock_timestamp()
  where id = my_professional;
end;
$function$;

drop function public.claim_my_records(), public.claim_shop_records(uuid, uuid, text), public.merge_customers(uuid, uuid), public.record_signup_consents(uuid),
  public.confirm_customer_from_appointment(), public.sync_account_to_customers(), public.copy_account_to_confirmed_customer(), public.guard_customer_account_fields();

commit;
