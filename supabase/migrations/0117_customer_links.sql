-- Cliente Zenc 2b-1: shop records join Zenc accounts, in the database. A join by phone alone, that nobody checked, is restricted until a visit
-- the account booked is completed. The migration itself joins nothing: joins happen at a staff booking, sale or plan, at sign-in and after a
-- phone change.

create table public.customer_links (
  id bigint generated always as identity primary key,
  shop_id uuid not null references public.shops(id) on delete cascade,
  -- Both may go (a merge deletes a record, an account deletion removes the user): the row stays, it is what blocks a refused join.
  customer_id uuid references public.customers(id) on delete set null,
  user_id uuid references auth.users(id) on delete set null,
  matched_by text not null check (matched_by in ('email', 'phone')),
  checked boolean not null default false,
  linked_at timestamptz not null default clock_timestamp(),
  confirmed_at timestamptz,
  typed_name text,
  typed_phone text,
  typed_email text,
  ended_at timestamptz,
  ended_reason text check (ended_reason in ('refused', 'contact_corrected', 'account_deleted'))
);
create index customer_links_customer_idx on public.customer_links (customer_id) where ended_at is null;
create index customer_links_refused_idx on public.customer_links (shop_id) where ended_reason = 'refused';
alter table public.customer_links enable row level security;
revoke all on table public.customer_links from public, anon, authenticated;

alter table public.appointments add column hidden_from_customer boolean not null default false, add column refused_at timestamptz;
alter table public.customer_packages add column hidden_from_customer boolean not null default false;

-- An unconfirmed join by phone alone that no staff member checked.
create function public.link_restricted(p_customer uuid) returns boolean
language sql stable security definer set search_path to '' as $$
  select exists (select 1 from public.customer_links l where l.customer_id = p_customer and l.ended_at is null and l.confirmed_at is null and l.matched_by = 'phone' and not l.checked);
$$;

-- What the account booked itself: its own booking (package sessions included) or an occurrence of a plan it asked for.
create function public.booked_by_account(p_appointment uuid) returns boolean
language sql stable security definer set search_path to '' as $$
  select exists (select 1 from public.appointments a where a.id = p_appointment and (a.source = 'customer'
    or (a.source = 'recurrence' and exists (select 1 from public.recurrence_requests r where r.series_id = a.recurrence_series_id))));
$$;

-- Every join goes through here. Answers the record that stands after it (the account's own one when the two merge), or the record given.
create function public.link_record(p_customer uuid, p_user uuid, p_by text) returns uuid
language plpgsql security definer set search_path to '' as $$
declare rec public.customers%rowtype; mine public.customers%rowtype; shop uuid; proven boolean := false;
begin
  select shop_id into shop from public.customers where id = p_customer;
  if shop is null then return p_customer; end if;
  perform pg_advisory_xact_lock(hashtextextended('link:' || shop || ':' || p_user, 0));
  select * into rec from public.customers where id = p_customer for update;
  if not found or rec.user_id is not null or not rec.active or rec.anonymized_at is not null then return p_customer; end if;
  -- Refused once: that business and account never join by themselves again, nor that record by that number.
  if exists (select 1 from public.customer_links l where l.shop_id = shop and l.ended_reason = 'refused'
      and (l.user_id = p_user or (p_by = 'phone' and l.customer_id = rec.id and public.same_phone(l.typed_phone, rec.phone)))) then
    return p_customer;
  end if;

  select * into mine from public.customers where shop_id = shop and user_id = p_user for update;
  if mine.id is not null then
    proven := exists (select 1 from public.appointments a where a.customer_id = mine.id and a.status = 'completed' and public.booked_by_account(a.id));
    -- Merging a number-only match into a record that proved nothing would lift its restrictions: it waits.
    if p_by = 'phone' and not proven and not public.link_restricted(mine.id) then return p_customer; end if;
  end if;

  if p_by = 'phone' then
    -- Only what is ahead or still active follows a number; the older history stays with the business.
    update public.appointments set hidden_from_customer = true
    where customer_id = rec.id and (status in ('cancelled', 'completed', 'no_show') or ends_at < clock_timestamp());
    update public.customer_packages p set hidden_from_customer = true
    where p.customer_id = rec.id and (p.status in ('completed', 'ended', 'expired') or (p.status = 'active'
      and (select coalesce(sum(i.quantity), 0) from public.customer_package_items i where i.customer_package_id = p.id)
        <= (select count(*) from public.appointments a join public.customer_package_items i on i.id = a.customer_package_item_id
            where i.customer_package_id = p.id and a.status in ('scheduled', 'confirmed', 'completed'))));
  end if;

  insert into public.customer_links (shop_id, customer_id, user_id, matched_by, typed_name, typed_phone, typed_email, confirmed_at)
  values (shop, coalesce(mine.id, rec.id), p_user, p_by, rec.full_name, rec.phone, rec.email, case when proven then clock_timestamp() end);

  if mine.id is null then
    update public.customers set user_id = p_user, updated_at = clock_timestamp() where id = rec.id;

    return rec.id;
  end if;
  perform public.merge_customers(mine.id, rec.id);

  return mine.id;
end;
$$;

-- At a booking, sale or plan the business makes on a record without account. The verified e-mail wins over the number. Never fails the action.
create function public.link_for_staff(p_customer uuid) returns uuid
language plpgsql security definer set search_path to '' as $$
declare rec public.customers%rowtype; account uuid; how text;
begin
  select * into rec from public.customers where id = p_customer;
  if not found or rec.user_id is not null or not (public.is_shop_owner(rec.shop_id) or public.is_shop_professional(rec.shop_id)) then
    return p_customer;
  end if;
  begin
    select u.id, 'email' into account, how from auth.users u join public.profiles p on p.user_id = u.id and p.role = 'customer'
    where lower(u.email) = lower(rec.email) and u.email_confirmed_at is not null;
    if account is null and (select email_claim_enabled from public.app_settings) then
      select u.id, 'phone' into account, how from public.profiles p join auth.users u on u.id = p.user_id
      where p.role = 'customer' and p.phone = public.normalize_br_phone(rec.phone) and u.email_confirmed_at is not null;
    end if;
    if account is not null then
      return public.link_record(p_customer, account, how);
    end if;
  exception when others then
    raise warning 'customer link skipped: %', sqlerrm;
  end;

  return p_customer;
end;
$$;

revoke all on function public.link_restricted(uuid), public.booked_by_account(uuid), public.link_record(uuid, uuid, text), public.link_for_staff(uuid) from public, anon, authenticated;

-- The records of this business under the account's confirmed e-mail or its phone join it.
CREATE OR REPLACE FUNCTION public.claim_shop_records(actor uuid, shop uuid, account_email text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
declare walk_in record; my_phone text; joined integer := 0;
begin
  select p.phone into my_phone from public.profiles p where p.user_id = actor;
  for walk_in in
    select c.id, coalesce(lower(c.email) = lower(account_email), false) as by_email from public.customers c
    where c.shop_id = shop and c.user_id is null and c.active and (
      lower(c.email) = lower(account_email)
      -- By number, unless the record's e-mail is another account's: the verified e-mail wins.
      or (public.normalize_br_phone(c.phone) = my_phone and not exists (
        select 1 from auth.users u where u.id <> actor and u.email_confirmed_at is not null and lower(u.email) = lower(c.email))))
    order by by_email desc, c.created_at, c.id
  loop
    begin
      perform public.link_record(walk_in.id, actor, case when walk_in.by_email then 'email' else 'phone' end);
      if not exists (select 1 from public.customers c where c.id = walk_in.id and c.user_id is null) then
        joined := joined + 1;
      end if;
    exception when others then
      raise warning 'customer link skipped: %', sqlerrm;
    end;
  end loop;

  return joined;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.claim_my_records()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
declare actor uuid := auth.uid(); account_email text; account_confirmed boolean; shop record; joined integer := 0;
begin
  if actor is null or coalesce((select role::text from public.profiles where user_id = actor), '') <> 'customer' then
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
$function$
;

CREATE OR REPLACE FUNCTION public.merge_customers(keep uuid, stale uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
declare kept public.customers%rowtype; gone public.customers%rowtype;
begin
  select * into kept from public.customers where id = keep for update;
  select * into gone from public.customers where id = stale for update;

  insert into public.customer_phone_history (customer_id, user_id, field, old_value, reason)
  select keep, kept.user_id, v.field, v.old_value, 'merge'
  from (values ('full_name', gone.full_name, kept.full_name), ('phone', gone.phone, kept.phone), ('email', gone.email, kept.email)) as v(field, old_value, other)
  where v.old_value is not null and v.old_value is distinct from v.other;

  -- Both records may hold a pending request for the same thing (one pending is allowed): the older record's copy is withdrawn, not deleted.
  update public.recurrence_requests r set status = 'cancelled'
  where r.customer_id = stale and r.status = 'pending'
    and exists (select 1 from public.recurrence_requests k where k.customer_id = keep and k.status = 'pending' and k.professional_service_id = r.professional_service_id);
  update public.customer_packages p set package_id = null
  where p.customer_id = stale and p.status = 'pending'
    and exists (select 1 from public.customer_packages k where k.customer_id = keep and k.status = 'pending' and k.package_id = p.package_id);

  update public.appointments set customer_id = keep where customer_id = stale;
  update public.recurrence_series set customer_id = keep where customer_id = stale;
  update public.recurrence_requests set customer_id = keep where customer_id = stale;
  update public.customer_packages set customer_id = keep where customer_id = stale;

  insert into public.customer_phone_history (customer_id, user_id, field, old_value, reason)
  select keep, kept.user_id, 'note', n.note, 'merge' from public.professional_customer_notes n
  where n.customer_id = stale and exists (select 1 from public.professional_customer_notes k where k.customer_id = keep and k.professional_id = n.professional_id);
  insert into public.professional_customer_notes (professional_id, customer_id, note, updated_at)
  select professional_id, keep, note, updated_at from public.professional_customer_notes where customer_id = stale
  on conflict do nothing;

  update public.customer_links set customer_id = keep where customer_id = stale;

  delete from public.customers where id = stale;
  update public.customers set email = coalesce(email, gone.email), phone = coalesce(phone, gone.phone) where id = keep;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.find_or_create_customer_internal(target_shop uuid, target_name text, target_email text, target_phone text, by_professional uuid)
 RETURNS TABLE(id uuid, full_name text, has_account boolean)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
declare
  clean_name text := nullif(btrim(target_name), '');
  clean_email text := lower(nullif(btrim(target_email), ''));
  clean_phone text := coalesce(public.normalize_br_phone(target_phone), nullif(regexp_replace(coalesce(target_phone, ''), '\D', '', 'g'), ''));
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
    values (target_shop, null, clean_name, clean_email, clean_phone, by_professional)
    returning * into found_row;
  exception when unique_violation then
    -- A concurrent request created the same email first.
    select * into found_row from public.customers c where c.shop_id = target_shop and lower(c.email) = clean_email;
    if not found then
      raise;
    end if;
  end;

  -- An account's e-mail joins at once, through the same function as every join.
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
$function$
;

CREATE OR REPLACE FUNCTION public.book_appointment(professional_service_id uuid, customer_id uuid, starts_at timestamp with time zone, source appointment_source, notes text DEFAULT NULL::text, target_price_cents integer DEFAULT NULL::integer, target_duration_minutes integer DEFAULT NULL::integer, target_override boolean DEFAULT false)
 RETURNS SETOF appointments
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
begin
  if source = 'recurrence' then
    raise exception using errcode = 'P0008', message = 'BOOKING_FORBIDDEN';
  end if;

  if exists (
    select 1
    from public.professional_services ps
    join public.shops s on s.id = ps.shop_id
    where ps.id = professional_service_id and s.setup_completed_at is null
  ) then
    raise exception using errcode = 'P0044', message = 'SHOP_NOT_READY';
  end if;

  if source in ('owner', 'professional') then
    customer_id := public.link_for_staff(customer_id);
  end if;

  return query
  select * from public.book_appointment_internal(
    professional_service_id, customer_id, starts_at, source, notes, null, null, null, null, null, target_price_cents, target_duration_minutes, target_override
  );
end;
$function$
;

CREATE OR REPLACE FUNCTION public.sell_package(target_customer_id uuid, target_package_id uuid, target_professional_service_id uuid, target_starts_at timestamp with time zone, target_notes text DEFAULT NULL::text, target_override boolean DEFAULT false)
 RETURNS SETOF customer_packages
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
declare
  actor_id uuid := auth.uid();
  customer_row record;
  pkg public.packages%rowtype;
  service_row record;
  sold_id uuid;
  first_item uuid;
  booking_source public.appointment_source;
begin
  if actor_id is null then
    raise exception using errcode = 'P0008', message = 'BOOKING_FORBIDDEN';
  end if;

  select c.shop_id, c.active, sh.timezone, sh.setup_completed_at
  into customer_row
  from public.customers c
  join public.shops sh on sh.id = c.shop_id
  where c.id = target_customer_id;

  if not found or not customer_row.active then
    raise exception using errcode = 'P0007', message = 'CUSTOMER_UNAVAILABLE';
  end if;

  if public.is_shop_owner(customer_row.shop_id) then
    booking_source := 'owner';
  elsif public.is_shop_professional(customer_row.shop_id) then
    booking_source := 'professional';
  else
    raise exception using errcode = 'P0051', message = 'PACKAGE_FORBIDDEN';
  end if;

  if customer_row.setup_completed_at is null then
    raise exception using errcode = 'P0044', message = 'SHOP_NOT_READY';
  end if;

  target_customer_id := public.link_for_staff(target_customer_id);

  select * into pkg from public.packages where id = target_package_id and shop_id = customer_row.shop_id and active;
  if not found then
    raise exception using errcode = 'P0048', message = 'PACKAGE_NOT_AVAILABLE';
  end if;

  select ps.service_id, ps.shop_id into service_row from public.professional_services ps where ps.id = target_professional_service_id;
  if not found or service_row.shop_id <> pkg.shop_id
    or not exists (select 1 from public.package_items i where i.package_id = pkg.id and i.service_id = service_row.service_id)
  then
    raise exception using errcode = 'P0048', message = 'PACKAGE_NOT_AVAILABLE';
  end if;

  insert into public.customer_packages (shop_id, customer_id, package_id, name, price_cents, validity_days, status, activated_at, expires_on, sold_by_user_id)
  values (
    pkg.shop_id, target_customer_id, pkg.id, pkg.name, pkg.price_cents, pkg.validity_days, 'active', clock_timestamp(),
    case when pkg.validity_days is null then null else (clock_timestamp() at time zone customer_row.timezone)::date + pkg.validity_days end,
    actor_id
  )
  returning id into sold_id;

  insert into public.customer_package_items (customer_package_id, shop_id, service_id, quantity, item_total_cents, unit_share_cents)
  select sold_id, pkg.shop_id, t.service_id, t.quantity, t.item_total_cents, t.unit_share_cents
  from public.package_item_totals(
    pkg.price_cents,
    (select jsonb_agg(jsonb_build_object('service_id', s.id, 'name', s.name, 'price_cents', s.price_cents, 'quantity', i.quantity))
     from public.package_items i join public.services s on s.id = i.service_id and s.shop_id = i.shop_id where i.package_id = pkg.id)
  ) t;

  select i.id into first_item from public.customer_package_items i where i.customer_package_id = sold_id and i.service_id = service_row.service_id;

  perform public.book_appointment_internal(
    target_professional_service_id, target_customer_id, target_starts_at, booking_source, target_notes,
    null, null, null, first_item, public.package_item_price(first_item), null, null, target_override
  );

  -- The customer (when they have an account) is told the package is active; the seller is never notified of their own sale.
  perform public.add_inbox_event(
    (select c.user_id from public.customers c where c.id = target_customer_id), pkg.shop_id, 'package_activated',
    jsonb_build_object('package_name', pkg.name, 'customer_package_id', sold_id), 'package:' || sold_id || ':activated', 'package.activated'
  );

  return query select * from public.customer_packages where id = sold_id;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.create_recurrence_for_customer(target_customer_id uuid, target_professional_service_id uuid, target_interval_weeks integer, target_start_date date, target_start_time time without time zone, target_override boolean DEFAULT false)
 RETURNS SETOF recurrence_series
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
declare
  bs public.professional_services%rowtype;
  tz text;
  local_today date;
  price integer;
  created public.recurrence_series%rowtype;
  customer_user uuid;
begin
  select * into bs from public.professional_services where id = target_professional_service_id and active;
  if bs.id is null or not exists (
    select 1 from public.customers c where c.id = target_customer_id and c.shop_id = bs.shop_id and c.active
  ) then
    raise exception using errcode = 'P0007', message = 'CUSTOMER_UNAVAILABLE';
  end if;
  if not (public.is_shop_owner(bs.shop_id) or public.is_own_professional(bs.professional_id)) then
    raise exception using errcode = 'P0010', message = 'APPOINTMENT_FORBIDDEN';
  end if;
  target_customer_id := public.link_for_staff(target_customer_id);
  select timezone into tz from public.shops where id = bs.shop_id;
  local_today := (clock_timestamp() at time zone tz)::date;
  if not exists (select 1 from public.recurrence_plans pl where pl.service_id = bs.service_id and pl.interval_weeks = target_interval_weeks and pl.active)
     or target_start_date < local_today or target_start_date > local_today + 90 then
    raise exception using errcode = 'P0015', message = 'RECURRENCE_INVALID';
  end if;

  select p.price_cents into price from public.service_recurrence_prices p
  where p.service_id = bs.service_id and p.interval_weeks = target_interval_weeks;
  insert into public.recurrence_series (shop_id, customer_id, professional_service_id, local_start_date, local_start_time, interval_weeks, special_price_cents, allow_overrides)
  values (bs.shop_id, target_customer_id, bs.id, target_start_date, target_start_time, target_interval_weeks, price, coalesce(target_override, false))
  returning * into created;
  perform public.materialize_shop_as_owner(bs.shop_id);

  select user_id into customer_user from public.customers where id = target_customer_id;
  perform public.add_inbox_event(customer_user, bs.shop_id, 'recurrence_accepted',
    jsonb_build_object('service_name', (select name from public.services where id = bs.service_id), 'interval_weeks', target_interval_weeks),
    format('recman:%s', created.id), 'recurrence.accepted');

  return next created;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.create_recurrence_series(target_customer_id uuid, target_professional_service_id uuid, target_local_start_date date, target_local_start_time time without time zone, target_interval_weeks integer, target_special_price_cents integer DEFAULT NULL::integer)
 RETURNS SETOF recurrence_series
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
declare
  target_shop_id uuid;
begin
  select professional_services.shop_id into target_shop_id
  from public.professional_services
  join public.customers
    on customers.id = target_customer_id
   and customers.shop_id = professional_services.shop_id
  where professional_services.id = target_professional_service_id;

  if target_shop_id is null or not public.is_shop_owner(target_shop_id) then
    raise exception using errcode = 'P0010', message = 'APPOINTMENT_FORBIDDEN';
  end if;
  if target_interval_weeks <= 0 or target_special_price_cents < 0 then
    raise exception using errcode = 'P0015', message = 'RECURRENCE_INVALID';
  end if;

  target_customer_id := public.link_for_staff(target_customer_id);

  return query
  insert into public.recurrence_series (
    shop_id, customer_id, professional_service_id, local_start_date, local_start_time,
    interval_weeks, special_price_cents
  ) values (
    target_shop_id, target_customer_id, target_professional_service_id, target_local_start_date,
    target_local_start_time, target_interval_weeks, target_special_price_cents
  ) returning *;
end;
$function$
;
