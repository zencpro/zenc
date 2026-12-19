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
  -- Merged away while this one waited: what stands is the account's record there.
  if not found then return coalesce((select c.id from public.customers c where c.shop_id = shop and c.user_id = p_user), p_customer); end if;
  if rec.user_id is not null or not rec.active or rec.anonymized_at is not null then return p_customer; end if;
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
      p_customer := public.link_record(p_customer, account, how);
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

  -- "Encontramos agendamentos para você": once per sign-in or phone change, and only when there is something to see.
  if joined > 0 and (exists (select 1 from public.appointments a join public.customers c on c.id = a.customer_id
        where c.shop_id = shop and c.user_id = actor and not a.hidden_from_customer)
      or exists (select 1 from public.customer_packages p join public.customers c on c.id = p.customer_id
        where c.shop_id = shop and c.user_id = actor and not p.hidden_from_customer)) then
    insert into public.notifications (user_id, kind, params, event_key)
    values (actor, 'records_found', '{}'::jsonb, 'found:' || actor || ':' || txid_current())
    on conflict (event_key) do nothing;
  end if;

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
  -- A sale that just joined the record was already announced by its booking.
  if current_setting('zenc.linked', true) is distinct from target_customer_id::text then
  perform public.add_inbox_event(
    (select c.user_id from public.customers c where c.id = target_customer_id), pkg.shop_id, 'package_activated',
    jsonb_build_object('package_name', pkg.name, 'customer_package_id', sold_id), 'package:' || sold_id || ':activated', 'package.activated'
  );
  end if;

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
  first_appt public.appointments%rowtype;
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
  if current_setting('zenc.linked', true) = target_customer_id::text then
    select * into first_appt from public.appointments a where a.recurrence_series_id = created.id order by a.starts_at limit 1;
  end if;
  if first_appt.id is not null then
    perform public.add_inbox_notification(customer_user, 'appointment_booked_for_you', first_appt, '', 'appointment.booked_for_you');
  else
  perform public.add_inbox_event(customer_user, bs.shop_id, 'recurrence_accepted',
    jsonb_build_object('service_name', (select name from public.services where id = bs.service_id), 'interval_weeks', target_interval_weeks),
    format('recman:%s', created.id), 'recurrence.accepted');
  end if;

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

-- The record holds what the business typed until a join is confirmed: the account does not read it.
create function public.record_private(p_customer uuid) returns boolean
language sql stable security definer set search_path to '' as $$
  select exists (select 1 from public.customers c join public.customer_links l on l.customer_id = c.id and l.ended_at is null where c.id = p_customer and c.confirmed_at is null);
$$;
create function public.is_my_record(p_customer uuid, p_shop uuid) returns boolean
language sql stable security definer set search_path to '' as $$
  select exists (select 1 from public.customers c where c.id = p_customer and c.shop_id = p_shop and c.user_id = auth.uid());
$$;
create function public.account_name(p_user uuid) returns text
language sql stable security definer set search_path to '' as $$
  select coalesce(nullif(btrim(p.full_name), ''), split_part(u.email, '@', 1)) from public.profiles p join auth.users u on u.id = p.user_id where p.user_id = p_user;
$$;
revoke all on function public.record_private(uuid), public.is_my_record(uuid, uuid), public.account_name(uuid) from public, anon, authenticated;
grant execute on function public.record_private(uuid), public.is_my_record(uuid, uuid) to authenticated;

drop policy customers_select_self on public.customers;
create policy customers_select_self on public.customers for select to authenticated using ((select auth.uid()) = user_id and not public.record_private(id));
drop policy appointments_select_self on public.appointments;
create policy appointments_select_self on public.appointments for select to authenticated using (not hidden_from_customer and public.is_my_record(customer_id, shop_id));

CREATE OR REPLACE FUNCTION public.confirm_customer_from_appointment()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
begin
  if (tg_op = 'INSERT' and new.source = 'customer')
    or (new.status = 'completed' and new.starts_at <= clock_timestamp() and (tg_op = 'INSERT' or old.status is distinct from new.status)) then
    begin
      -- A join by number alone is confirmed only by a completed visit the account booked.
      if public.link_restricted(new.customer_id) and not (new.status = 'completed' and new.starts_at <= clock_timestamp() and public.booked_by_account(new.id)) then
        return null;
      end if;
      update public.customers set confirmed_at = clock_timestamp()
      where id in (select c.id from public.customers c where c.id = new.customer_id and c.user_id is not null and c.confirmed_at is null for no key update skip locked);
      update public.customer_links set confirmed_at = clock_timestamp()
      where customer_id = new.customer_id and ended_at is null and confirmed_at is null
        and exists (select 1 from public.customers c where c.id = new.customer_id and c.confirmed_at is not null);
    exception when others then
      raise warning 'customer confirmation skipped: %', sqlerrm;
    end;
  end if;

  return null;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.cancel_appointment(appointment_id uuid)
 RETURNS SETOF appointments
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
declare
  actor_id uuid := auth.uid();
  target record;
  owner_actor boolean;
  staff_actor boolean;
begin
  if actor_id is null then
    raise exception using errcode = 'P0010', message = 'APPOINTMENT_FORBIDDEN';
  end if;

  select appointments.*, customers.user_id as customer_user_id
  into target
  from public.appointments
  join public.customers
    on customers.id = appointments.customer_id
   and customers.shop_id = appointments.shop_id
  where appointments.id = $1
  for update of appointments;

  if not found or target.status not in ('scheduled', 'confirmed') then
    raise exception using errcode = 'P0012', message = 'APPOINTMENT_NOT_FOUND';
  end if;

  owner_actor := public.is_shop_owner(target.shop_id);
  -- The professional who owns the appointment manages it like the owner: no 90-minute lock, no daily limit.
  staff_actor := owner_actor or exists (
    select 1 from public.professionals b where b.id = target.professional_id and b.user_id = actor_id and b.active
  );
  if not staff_actor and target.customer_user_id is distinct from actor_id then
    raise exception using errcode = 'P0010', message = 'APPOINTMENT_FORBIDDEN';
  end if;

  -- A number-only join that nothing proved changes nothing the business booked.
  if not staff_actor and public.link_restricted(target.customer_id) and not public.booked_by_account(target.id) then
    raise exception using errcode = 'P0068', message = 'LINK_UNCONFIRMED';
  end if;

  if not staff_actor
    and target.starts_at - clock_timestamp() < interval '90 minutes'
  then
    raise exception using errcode = 'P0011', message = 'APPOINTMENT_LIFECYCLE_LOCKED';
  end if;

  return query
  update public.appointments
  set status = 'cancelled', updated_at = clock_timestamp()
  where id = target.id
  returning *;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.reschedule_appointment(appointment_id uuid, new_starts_at timestamp with time zone, target_override boolean DEFAULT false)
 RETURNS SETOF appointments
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
declare
  actor_id uuid := auth.uid();
  target record;
  owner_actor boolean;
  staff_actor boolean;
  target_local_day date;
  daily_lock_key bigint;
  blockers text[] := '{}';
  local_start timestamp;
begin
  if actor_id is null then
    raise exception using errcode = 'P0010', message = 'APPOINTMENT_FORBIDDEN';
  end if;

  select appointments.*, customers.user_id as customer_user_id, shops.timezone, cp.expires_on as package_expires_on
  into target
  from public.appointments
  join public.customers
    on customers.id = appointments.customer_id
   and customers.shop_id = appointments.shop_id
  join public.shops on shops.id = appointments.shop_id
  left join public.customer_package_items cpi on cpi.id = appointments.customer_package_item_id
  left join public.customer_packages cp on cp.id = cpi.customer_package_id
  where appointments.id = $1
  for update of appointments;

  if not found or target.status not in ('scheduled', 'confirmed') then
    raise exception using errcode = 'P0012', message = 'APPOINTMENT_NOT_FOUND';
  end if;

  owner_actor := public.is_shop_owner(target.shop_id);
  -- The professional who owns the appointment manages it like the owner: no 90-minute lock, no daily limit.
  staff_actor := owner_actor or exists (
    select 1 from public.professionals b where b.id = target.professional_id and b.user_id = actor_id and b.active
  );
  if not staff_actor and target.customer_user_id is distinct from actor_id then
    raise exception using errcode = 'P0010', message = 'APPOINTMENT_FORBIDDEN';
  end if;

  -- A number-only join that nothing proved changes nothing the business booked.
  if not staff_actor and public.link_restricted(target.customer_id) and not public.booked_by_account(target.id) then
    raise exception using errcode = 'P0068', message = 'LINK_UNCONFIRMED';
  end if;

  if not staff_actor
    and target.starts_at - clock_timestamp() < interval '90 minutes'
  then
    raise exception using errcode = 'P0011', message = 'APPOINTMENT_LIFECYCLE_LOCKED';
  end if;

  if $2 <= clock_timestamp() then
    raise exception using errcode = 'P0009', message = 'INVALID_BOOKING_START';
  end if;

  target_local_day := ($2 at time zone target.timezone)::date;

  -- A customer must keep a package appointment within the package's validity; the business may move it past the last day (the "kept after
  -- expiry" case).
  if not staff_actor and target.package_expires_on is not null and target_local_day > target.package_expires_on then
    raise exception using errcode = 'P0050', message = 'PACKAGE_EXPIRED';
  end if;
  daily_lock_key := hashtextextended(
    format('%s:%s:%s', target.shop_id, target.customer_id, target_local_day),
    0
  );
  perform pg_advisory_xact_lock(daily_lock_key);

  if not staff_actor and exists (
    select 1
    from public.appointments
    where shop_id = target.shop_id
      and customer_id = target.customer_id
      and id <> target.id
      and status <> 'cancelled'
      and (starts_at at time zone target.timezone)::date = target_local_day
  ) then
    raise exception using errcode = 'P0002', message = 'DAILY_BOOKING_LIMIT';
  end if;

  -- The cancellation below is only a way to free the slot while it is checked: the package trigger must not treat it as a real one.
  perform set_config('zenc.rescheduling', 'on', true);
  update public.appointments
  set status = 'cancelled', updated_at = clock_timestamp()
  where id = target.id;
  perform set_config('zenc.rescheduling', 'off', true);

  if target_override and not staff_actor then
    raise exception using errcode = 'P0008', message = 'BOOKING_FORBIDDEN';
  end if;

  if staff_actor then
    -- Staff: a start on a 5-minute mark; the reasons say why the time is not free (this appointment is cancelled above, so it does not count).
    local_start := $2 at time zone target.timezone;
    if extract(second from local_start) <> 0 or mod(extract(minute from local_start)::integer, 5) <> 0 then
      raise exception using errcode = 'P0009', message = 'INVALID_BOOKING_START';
    end if;
    blockers := public.booking_blockers(
      target.professional_id, $2, $2 + target.service_duration_minutes_snapshot * interval '1 minute',
      $2 + (target.service_duration_minutes_snapshot + target.professional_buffer_minutes_snapshot) * interval '1 minute', target.id
    );
    if cardinality(blockers) > 0 and not target_override then
      raise exception using errcode = 'P0065', message = 'BOOKING_NEEDS_CONFIRMATION', detail = array_to_string(blockers, ',');
    end if;
  elsif not exists (
    select 1
    from public.get_available_slots(
      target.professional_id,
      target_local_day,
      target.professional_service_id
    ) slot
    where slot.starts_at = $2
  ) then
    raise exception using errcode = 'P0001', message = 'SLOT_UNAVAILABLE';
  end if;

  begin
    return query
    update public.appointments
    set
      starts_at = $2,
      ends_at = $2 + target.service_duration_minutes_snapshot * interval '1 minute',
      occupied_until = $2 + (
        target.service_duration_minutes_snapshot + target.professional_buffer_minutes_snapshot
      ) * interval '1 minute',
      status = target.status,
      overlap_allowed = target_override and 'occupied' = any(blockers),
      updated_at = clock_timestamp()
    where id = target.id
    returning *;
  exception
    when exclusion_violation then
      raise exception using errcode = 'P0001', message = 'SLOT_UNAVAILABLE';
  end;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.book_package_item(target_customer_package_id uuid, target_professional_service_id uuid, target_starts_at timestamp with time zone, target_notes text DEFAULT NULL::text, target_override boolean DEFAULT false)
 RETURNS SETOF appointments
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
declare
  actor_id uuid := auth.uid();
  pkg record;
  service_row record;
  item public.customer_package_items%rowtype;
  booking_source public.appointment_source;
  local_day date;
begin
  if actor_id is null then
    raise exception using errcode = 'P0008', message = 'BOOKING_FORBIDDEN';
  end if;

  -- The package row lock serializes the bookings of one package, so the remaining count below cannot be raced.
  select cp.*, c.user_id as customer_user_id, sh.timezone, sh.setup_completed_at
  into pkg
  from public.customer_packages cp
  join public.customers c on c.id = cp.customer_id and c.shop_id = cp.shop_id
  join public.shops sh on sh.id = cp.shop_id
  where cp.id = target_customer_package_id
  for update of cp;

  if not found then
    raise exception using errcode = 'P0048', message = 'PACKAGE_NOT_AVAILABLE';
  end if;

  select ps.id, ps.professional_id, ps.service_id, ps.shop_id
  into service_row
  from public.professional_services ps
  where ps.id = target_professional_service_id;

  if not found then
    raise exception using errcode = 'P0004', message = 'SERVICE_UNAVAILABLE';
  end if;

  if pkg.customer_user_id = actor_id then
    booking_source := 'customer';
  elsif public.is_shop_owner(pkg.shop_id) then
    booking_source := 'owner';
  elsif public.is_own_professional(service_row.professional_id) and service_row.shop_id = pkg.shop_id then
    booking_source := 'professional';
  else
    raise exception using errcode = 'P0008', message = 'BOOKING_FORBIDDEN';
  end if;

  if booking_source = 'customer' and pkg.sold_by_user_id is distinct from actor_id and public.link_restricted(pkg.customer_id) then
    raise exception using errcode = 'P0068', message = 'LINK_UNCONFIRMED';
  end if;
  if pkg.setup_completed_at is null then
    raise exception using errcode = 'P0044', message = 'SHOP_NOT_READY';
  end if;
  if pkg.status <> 'active' or service_row.shop_id <> pkg.shop_id then
    raise exception using errcode = 'P0048', message = 'PACKAGE_NOT_AVAILABLE';
  end if;

  select * into item from public.customer_package_items i where i.customer_package_id = pkg.id and i.service_id = service_row.service_id;
  if not found then
    raise exception using errcode = 'P0048', message = 'PACKAGE_NOT_AVAILABLE';
  end if;

  local_day := (target_starts_at at time zone pkg.timezone)::date;
  if pkg.expires_on is not null and local_day > pkg.expires_on then
    raise exception using errcode = 'P0050', message = 'PACKAGE_EXPIRED';
  end if;

  return query
  select * from public.book_appointment_internal(
    target_professional_service_id, pkg.customer_id, target_starts_at, booking_source, target_notes,
    null, null, null, item.id, public.package_item_price(item.id), null, null, target_override
  );
end;
$function$
;

CREATE OR REPLACE FUNCTION public.request_series_cancellation(target_series_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
declare
  series_row public.recurrence_series%rowtype;
  cust public.customers%rowtype;
  bs public.professional_services%rowtype;
  owner_user uuid;
  professional_user uuid;
  params jsonb;
begin
  select * into series_row from public.recurrence_series where id = target_series_id for update;
  select * into cust from public.customers where id = series_row.customer_id and user_id = auth.uid();
  if series_row.id is null or cust.id is null or not series_row.active or series_row.cancel_requested_at is not null then
    raise exception using errcode = 'P0037', message = 'RECURRENCE_CANCEL_NOT_ALLOWED';
  end if;

  if public.link_restricted(cust.id) and not exists (select 1 from public.recurrence_requests r where r.series_id = series_row.id) then
    raise exception using errcode = 'P0068', message = 'LINK_UNCONFIRMED';
  end if;

  update public.recurrence_series set cancel_requested_at = clock_timestamp(), updated_at = clock_timestamp() where id = series_row.id;

  select * into bs from public.professional_services where id = series_row.professional_service_id;
  select user_id into professional_user from public.professionals where id = bs.professional_id;
  params := jsonb_build_object('customer_name', cust.full_name, 'interval_weeks', series_row.interval_weeks,
    'service_name', (select name from public.services where id = bs.service_id));
  perform public.add_inbox_event(professional_user, series_row.shop_id, 'recurrence_cancel_requested', params, format('reccancelreq:%s:%s', series_row.id, professional_user), 'recurrence.cancel_requested');
  for owner_user in select public.shop_partner_ids(series_row.shop_id) loop
    if owner_user is distinct from professional_user then
      perform public.add_inbox_event(owner_user, series_row.shop_id, 'recurrence_cancel_requested', params, format('reccancelreq:%s:%s', series_row.id, owner_user), 'recurrence.cancel_requested');
    end if;
  end loop;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.request_recurrence(target_professional_service_id uuid, target_interval_weeks integer, target_start_date date, target_start_time time without time zone, target_replaces_series_id uuid DEFAULT NULL::uuid, target_replaces_request_id uuid DEFAULT NULL::uuid)
 RETURNS SETOF recurrence_requests
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
declare
  bs public.professional_services%rowtype;
  cust public.customers%rowtype;
  tz text;
  local_today date;
  created public.recurrence_requests%rowtype;
  owner_user uuid;
  professional_user uuid;
  params jsonb;
begin
  select * into bs from public.professional_services where id = target_professional_service_id and active;
  select * into cust from public.customers where user_id = auth.uid() and shop_id = bs.shop_id and active;
  if bs.id is null or cust.id is null then
    raise exception using errcode = 'P0007', message = 'CUSTOMER_UNAVAILABLE';
  end if;
  if target_replaces_series_id is not null and not exists (
    select 1 from public.recurrence_series s where s.id = target_replaces_series_id and s.customer_id = cust.id and s.active
  ) then
    raise exception using errcode = 'P0015', message = 'RECURRENCE_INVALID';
  end if;
  if target_replaces_series_id is not null and public.link_restricted(cust.id) and not exists (select 1 from public.recurrence_requests r where r.series_id = target_replaces_series_id) then
    raise exception using errcode = 'P0068', message = 'LINK_UNCONFIRMED';
  end if;
  if target_replaces_request_id is not null then
    update public.recurrence_requests set status = 'cancelled', decided_at = clock_timestamp()
    where id = target_replaces_request_id and customer_id = cust.id and status = 'pending';
    if not found then
      raise exception using errcode = 'P0015', message = 'RECURRENCE_INVALID';
    end if;
  end if;
  select timezone into tz from public.shops where id = bs.shop_id;
  local_today := (clock_timestamp() at time zone tz)::date;
  if not exists (select 1 from public.recurrence_plans pl where pl.service_id = bs.service_id and pl.interval_weeks = target_interval_weeks and pl.active)
     or target_start_date < local_today or target_start_date > local_today + 90 then
    raise exception using errcode = 'P0015', message = 'RECURRENCE_INVALID';
  end if;
  if not exists (
    select 1 from public.get_available_slots(bs.professional_id, target_start_date, bs.id) slot where slot.local_time = target_start_time
  ) then
    raise exception using errcode = 'P0001', message = 'SLOT_UNAVAILABLE';
  end if;

  insert into public.recurrence_requests (shop_id, customer_id, professional_id, professional_service_id, interval_weeks, local_start_date, local_start_time, replaces_series_id)
  values (bs.shop_id, cust.id, bs.professional_id, bs.id, target_interval_weeks, target_start_date, target_start_time, target_replaces_series_id)
  returning * into created;

  select user_id into professional_user from public.professionals where id = bs.professional_id;
  params := jsonb_build_object('customer_name', cust.full_name, 'interval_weeks', target_interval_weeks,
    'service_name', (select name from public.services where id = bs.service_id));
  perform public.add_inbox_event(professional_user, bs.shop_id, 'recurrence_requested', params, format('recreq:%s:%s', created.id, professional_user), 'recurrence.requested');
  for owner_user in select public.shop_partner_ids(bs.shop_id) loop
    if owner_user is distinct from professional_user then
      perform public.add_inbox_event(owner_user, bs.shop_id, 'recurrence_requested', params, format('recreq:%s:%s', created.id, owner_user), 'recurrence.requested');
    end if;
  end loop;

  return next created;
end;
$function$
;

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
  if actor is null
    or coalesce((select role::text from public.profiles where user_id = actor), '') <> 'customer'
  then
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
$function$
;

CREATE OR REPLACE FUNCTION public.list_customer_packages(p_shop_id uuid DEFAULT NULL::uuid, p_status package_status DEFAULT NULL::package_status, p_customer_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(id uuid, customer_id uuid, customer_name text, package_id uuid, name text, price_cents integer, status package_status, paid_at timestamp with time zone, activated_at timestamp with time zone, expires_on date, no_show_count integer, remaining_total integer, total_units integer, items jsonb, shop_id uuid, shop_name text, shop_slug text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
declare
  staff boolean := p_shop_id is not null and (public.is_shop_owner(p_shop_id) or public.is_shop_professional(p_shop_id));
begin
  if auth.uid() is null then
    return;
  end if;

  return query
  select cp.id, cp.customer_id, case when not staff and public.record_private(c.id) then public.account_name(c.user_id) else c.full_name end, cp.package_id, cp.name, cp.price_cents, cp.status,
    -- Payment is the business's information: a customer's own list never carries it.
    case when staff then cp.paid_at end,
    cp.activated_at, cp.expires_on,
    (select count(*)::integer from public.appointments a join public.customer_package_items i on i.id = a.customer_package_item_id
      where i.customer_package_id = cp.id and a.status = 'no_show'),
    (select coalesce(sum(i.quantity), 0)::integer from public.customer_package_items i where i.customer_package_id = cp.id)
      - (select count(*)::integer from public.appointments a join public.customer_package_items i on i.id = a.customer_package_item_id
         where i.customer_package_id = cp.id and a.status in ('scheduled', 'confirmed', 'completed')),
    (select coalesce(sum(i.quantity), 0)::integer from public.customer_package_items i where i.customer_package_id = cp.id),
    public.package_items_progress(cp.id),
    sh.id, sh.name, sh.slug
  from public.customer_packages cp
  join public.customers c on c.id = cp.customer_id and c.shop_id = cp.shop_id
  join public.shops sh on sh.id = cp.shop_id
  -- No business: the caller's own packages, everywhere (never a staff listing). One business: as before.
  where (case when p_shop_id is null then c.user_id = auth.uid() else cp.shop_id = p_shop_id and public.can_view_customer_package(cp.shop_id, cp.customer_id) end)
    and (staff or not cp.hidden_from_customer)
    and (p_status is null or cp.status = p_status)
    and (p_customer_id is null or cp.customer_id = p_customer_id)
  order by cp.created_at desc, cp.id;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.get_customer_package(target_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
declare
  cp public.customer_packages%rowtype;
  staff boolean;
begin
  select * into cp from public.customer_packages where id = target_id;
  if not found or not public.can_view_customer_package(cp.shop_id, cp.customer_id) then
    raise exception using errcode = 'P0048', message = 'PACKAGE_NOT_AVAILABLE';
  end if;
  staff := public.is_shop_owner(cp.shop_id) or public.is_shop_professional(cp.shop_id);
  if not staff and cp.hidden_from_customer then
    raise exception using errcode = 'P0048', message = 'PACKAGE_NOT_AVAILABLE';
  end if;

  return jsonb_build_object(
    'id', cp.id, 'customer_id', cp.customer_id,
    'shop_id', cp.shop_id,
    -- On a number-only join nothing confirmed, what the business sold is read, not used.
    'locked', not staff and public.link_restricted(cp.customer_id) and cp.sold_by_user_id is distinct from auth.uid(),
    'refusable', not staff and cp.sold_by_user_id is distinct from auth.uid()
      and exists (select 1 from public.customer_links l where l.customer_id = cp.customer_id and l.user_id = auth.uid() and l.ended_at is null),
    'shop_contact', (select jsonb_build_object('phone', s.phone, 'whatsapp', s.whatsapp, 'address_cep', s.address_cep, 'address_street', s.address_street,
      'address_number', s.address_number, 'address_complement', s.address_complement, 'address_district', s.address_district, 'address_city', s.address_city,
      'address_state', s.address_state, 'address_city_ibge', s.address_city_ibge) from public.shops s where s.id = cp.shop_id),
    'shop_timezone', (select s.timezone from public.shops s where s.id = cp.shop_id),
    'shop_name', (select s.name from public.shops s where s.id = cp.shop_id),
    'shop_slug', (select s.slug from public.shops s where s.id = cp.shop_id),
    'customer_name', (select case when not staff and public.record_private(c.id) then public.account_name(c.user_id) else c.full_name end from public.customers c where c.id = cp.customer_id and c.shop_id = cp.shop_id),
    'package_id', cp.package_id, 'name', cp.name, 'price_cents', cp.price_cents, 'status', cp.status,
    'paid_at', case when staff then cp.paid_at end,
    'activated_at', cp.activated_at, 'expires_on', cp.expires_on, 'validity_days', cp.validity_days,
    'items', public.package_items_progress(cp.id),
    'appointments', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', a.id, 'starts_at', a.starts_at, 'status', a.status, 'service_id', a.service_id, 'service_name', a.service_name_snapshot,
        'professional_id', a.professional_id, 'professional_name', pr.name, 'price_cents', a.service_price_cents_snapshot
      ) order by a.starts_at, a.id)
      from public.appointments a
      join public.customer_package_items i on i.id = a.customer_package_item_id
      join public.professionals pr on pr.id = a.professional_id and pr.shop_id = a.shop_id
      where i.customer_package_id = cp.id and (staff or not a.hidden_from_customer)
    ), '[]'::jsonb)
  );
end;
$function$
;

CREATE OR REPLACE FUNCTION public.add_inbox_notification(target_user uuid, target_kind text, appt appointments, key_suffix text DEFAULT ''::text, push_event text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
declare
  event_params jsonb;
  inbox_key text := format('%s:%s:%s%s', appt.id, target_kind, target_user, key_suffix);
begin
  if target_user is null or target_user is not distinct from auth.uid() then
    return;
  end if;

  select jsonb_build_object(
    'service_name', appt.service_name_snapshot,
    'starts_at', appt.starts_at,
    'customer_name', case when c.user_id = target_user and public.record_private(c.id) then public.account_name(target_user) else c.full_name end,
    'professional_name', b.name
  )
  -- Somebody whose join nothing confirmed booked for themselves: the business keeps the name it typed, and is told who it is in part.
  || case when c.user_id is distinct from target_user and public.record_private(c.id) and public.booked_by_account(appt.id)
    then jsonb_build_object('booked_by_account', public.partial_name(c.user_id)) else '{}'::jsonb end
  || case when appt.price_on_request then jsonb_build_object('price_on_request', true) else '{}'::jsonb end
  || case when appt.customer_package_item_id is null then '{}'::jsonb else coalesce((
    select jsonb_build_object('package_name', cp.name)
    from public.customer_package_items i join public.customer_packages cp on cp.id = i.customer_package_id
    where i.id = appt.customer_package_item_id
  ), '{}'::jsonb) end
  into event_params
  from public.customers c, public.professionals b
  where c.id = appt.customer_id and c.shop_id = appt.shop_id
    and b.id = appt.professional_id and b.shop_id = appt.shop_id;

  if event_params is null then
    return;
  end if;

  insert into public.notifications (user_id, kind, appointment_id, params, event_key)
  values (target_user, target_kind, appt.id, event_params, inbox_key)
  on conflict (event_key) do nothing;

  if found and push_event is not null then
    insert into public.notification_outbox (event_key, event_type, recipient_user_id, appointment_id, payload)
    values (
      'push:' || inbox_key, push_event, target_user, appt.id,
      event_params || jsonb_build_object('appointment_id', appt.id, 'shop_id', appt.shop_id, 'status', appt.status)
    )
    on conflict (event_key) do nothing;
  end if;
end;
$function$
;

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
      select jsonb_agg(to_jsonb(a) order by a.starts_at)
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
$function$
;

-- Phone changes reveal bookings: one a day and three in thirty days, the first free. Refused numbers: three a day.
create table public.phone_attempts (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('first', 'changed', 'refused')),
  at timestamptz not null default clock_timestamp()
);
create index phone_attempts_user_idx on public.phone_attempts (user_id, at);
alter table public.phone_attempts enable row level security;
revoke all on table public.phone_attempts from public, anon, authenticated;
grant select, delete on table public.phone_attempts to service_role;

alter table public.customer_phone_history drop constraint customer_phone_history_reason_check;
alter table public.customer_phone_history add constraint customer_phone_history_reason_check
  check (reason in ('migration', 'confirmed', 'shared_number', 'merge', 'sync', 'release'));

create function public.lift_phone_limit(p_user uuid) returns void
language sql security definer set search_path to '' as $$
  delete from public.phone_attempts where user_id = p_user and kind <> 'first';
$$;
-- Support frees a number somebody else holds.
create function public.release_phone(p_phone text) returns void
language plpgsql security definer set search_path to '' as $$
begin
  insert into public.customer_phone_history (user_id, field, old_value, reason)
  select p.user_id, 'phone', p.phone, 'release' from public.profiles p where p.phone = public.normalize_br_phone(p_phone);
  update public.profiles set phone = null where phone = public.normalize_br_phone(p_phone);
end;
$$;
revoke all on function public.lift_phone_limit(uuid), public.release_phone(text) from public, anon, authenticated;
grant execute on function public.lift_phone_limit(uuid), public.release_phone(text) to service_role;

drop function public.update_my_profile(text, text, text);
CREATE OR REPLACE FUNCTION public.update_my_profile(p_full_name text, p_phone text, p_nickname text DEFAULT NULL::text)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
declare
  actor uuid := auth.uid();
  typed text := nullif(btrim(p_phone), '');
  next_phone text;
  current_phone text;
begin
  if actor is null then
    raise exception using errcode = '42501', message = 'FORBIDDEN';
  end if;
  if btrim(coalesce(p_full_name, '')) = '' or char_length(btrim(coalesce(p_nickname, ''))) > 30 then
    raise exception using errcode = 'P0017', message = 'PROFILE_INVALID';
  end if;

  select phone into current_phone from public.profiles where user_id = actor for update;
  if typed is not null then
    next_phone := public.normalize_br_phone(typed);
    if next_phone is null then
      -- A number stored before this rule, sent back unchanged, does not stop the rest of the save.
      if regexp_replace(typed, '\D', '', 'g') = '' or not exists (select 1 from public.customers c where c.user_id = actor and c.phone is not null and public.same_phone(c.phone, typed)) then
        raise exception using errcode = 'P0017', message = 'PROFILE_INVALID';
      end if;
      next_phone := current_phone;
    end if;
  end if;

  -- Three refused numbers a day (a taken one says it has an account); accepted changes one a day and three in thirty days.
  if next_phone is not null and next_phone is distinct from current_phone and (
      (select count(*) from public.phone_attempts t where t.user_id = actor and t.kind = 'refused' and t.at > clock_timestamp() - interval '1 day') >= 3
      or (select count(*) from public.phone_attempts t where t.user_id = actor and t.kind = 'changed' and t.at > clock_timestamp() - interval '1 day') >= 1
      or (select count(*) from public.phone_attempts t where t.user_id = actor and t.kind = 'changed' and t.at > clock_timestamp() - interval '30 days') >= 3) then
    raise exception using errcode = 'P0069', message = 'PHONE_CHANGE_LIMIT';
  end if;

  begin
    update public.profiles
    set full_name = btrim(p_full_name), nickname = nullif(btrim(p_nickname), ''), phone = next_phone, phone_taken = phone_taken and next_phone is null, updated_at = clock_timestamp()
    where user_id = actor;
  exception when unique_violation then
    -- Answered as an error without raising: raising would undo the record of the attempt.
    insert into public.phone_attempts (user_id, kind) values (actor, 'refused');
    perform set_config('response.status', '400', true);

    return json_build_object('code', 'P0066', 'message', 'PHONE_TAKEN', 'details', null, 'hint', null);
  end;

  if next_phone is distinct from current_phone then
    if current_phone is null and not exists (select 1 from public.phone_attempts t where t.user_id = actor and t.kind = 'first') then
      insert into public.phone_attempts (user_id, kind) values (actor, 'first');
    elsif next_phone is not null then
      insert into public.phone_attempts (user_id, kind) values (actor, 'changed');
    elsif not exists (select 1 from public.phone_attempts t where t.user_id = actor and t.kind = 'first') then
      -- Cleared: the next number is a change, not a first one.
      insert into public.phone_attempts (user_id, kind) values (actor, 'first');
    end if;
    if next_phone is not null then
      -- A new number brings the records under it.
      begin
        perform public.claim_my_records();
      exception when others then
        raise warning 'claim after phone change skipped: %', sqlerrm;
      end;
    end if;
  end if;

  return null;
end;
$function$
;
revoke all on function public.update_my_profile(text, text, text) from public, anon;
grant execute on function public.update_my_profile(text, text, text) to authenticated;

-- "Marina A.": what a business may see of an account it has no confirmed tie with.
create function public.partial_name(p_user uuid) returns text
language sql stable security definer set search_path to '' as $$
  select w[1] || case when cardinality(w) > 1 then ' ' || upper(left(w[cardinality(w)], 1)) || '.' else '' end
  from (select regexp_split_to_array(btrim(public.account_name(p_user)), '\s+') as w) x;
$$;

create function public.has_own_activity(p_customer uuid, p_user uuid) returns boolean
language sql stable security definer set search_path to '' as $$
  select exists (select 1 from public.appointments a where a.customer_id = p_customer and public.booked_by_account(a.id))
    or exists (select 1 from public.customer_packages p where p.customer_id = p_customer and p.sold_by_user_id = p_user)
    or exists (select 1 from public.recurrence_requests r where r.customer_id = p_customer);
$$;

-- What the account booked or asked for, moved to another record of the same business.
create function public.move_own_items(p_from uuid, p_to uuid, p_user uuid) returns void
language plpgsql security definer set search_path to '' as $$
begin
  update public.recurrence_series s set customer_id = p_to
  where s.customer_id = p_from and exists (select 1 from public.recurrence_requests r where r.series_id = s.id);
  update public.appointments a set customer_id = p_to where a.customer_id = p_from and public.booked_by_account(a.id);
  update public.recurrence_requests set customer_id = p_to where customer_id = p_from;
  update public.customer_packages set customer_id = p_to where customer_id = p_from and sold_by_user_id = p_user;
end;
$$;

create function public.drop_notices(p_user uuid, p_appointments uuid[], p_packages uuid[]) returns void
language sql security definer set search_path to '' as $$
  delete from public.notifications n where n.user_id = p_user and (n.appointment_id = any(p_appointments) or n.params ->> 'customer_package_id' = any(p_packages::text[]));
  delete from public.notification_outbox o where o.recipient_user_id = p_user and o.sent_at is null and o.appointment_id = any(p_appointments);
$$;

-- "Não reconheço": the account refuses something the business booked. The business is not told.
create function public.refuse_item(p_appointment_id uuid default null, p_package_id uuid default null) returns void
language plpgsql security definer set search_path to '' as $$
declare
  actor uuid := auth.uid();
  rec public.customers%rowtype;
  link public.customer_links%rowtype;
  appt public.appointments%rowtype;
  pkg public.customer_packages%rowtype;
  series uuid;
  disputed uuid := p_package_id;
  appointment_ids uuid[];
  other uuid;
begin
  if p_appointment_id is not null then
    select a.* into appt from public.appointments a join public.customers c on c.id = a.customer_id and c.user_id = actor
    where a.id = p_appointment_id and not a.hidden_from_customer;
    if appt.id is null or public.booked_by_account(appt.id) then
      raise exception using errcode = 'P0010', message = 'APPOINTMENT_FORBIDDEN';
    end if;
    select i.customer_package_id into disputed from public.customer_package_items i where i.id = appt.customer_package_item_id;
    series := appt.recurrence_series_id;
  end if;
  if disputed is not null then
    select p.* into pkg from public.customer_packages p join public.customers c on c.id = p.customer_id and c.user_id = actor
    where p.id = disputed and not p.hidden_from_customer;
    if pkg.id is null or pkg.sold_by_user_id = actor then
      raise exception using errcode = 'P0010', message = 'APPOINTMENT_FORBIDDEN';
    end if;
  end if;

  select c.* into rec from public.customers c where c.id = coalesce(appt.customer_id, pkg.customer_id) and c.user_id = actor;
  if rec.id is null then
    raise exception using errcode = 'P0010', message = 'APPOINTMENT_FORBIDDEN';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('link:' || rec.shop_id || ':' || actor, 0));
  select * into rec from public.customers where id = rec.id for update;
  select * into link from public.customer_links l where l.customer_id = rec.id and l.user_id = actor and l.ended_at is null order by l.id limit 1;
  if link.id is null then
    raise exception using errcode = 'P0010', message = 'APPOINTMENT_FORBIDDEN';
  end if;

  select coalesce(array_agg(a.id), array[]::uuid[]) into appointment_ids from public.appointments a
  where a.customer_id = rec.id and (a.id = p_appointment_id
    or (disputed is not null and a.customer_package_item_id in (select i.id from public.customer_package_items i where i.customer_package_id = disputed))
    or (series is not null and a.recurrence_series_id = series));

  if not public.has_own_activity(rec.id, actor) then
    -- The whole record goes back to being only the business's, as it typed it.
    select coalesce(array_agg(a.id), array[]::uuid[]) into appointment_ids from public.appointments a where a.customer_id = rec.id;
    perform public.drop_notices(actor, appointment_ids, array(select p.id from public.customer_packages p where p.customer_id = rec.id));
    update public.customers set user_id = null, full_name = link.typed_name, phone = link.typed_phone,
      email = case when exists (select 1 from public.customers x where x.shop_id = rec.shop_id and x.id <> rec.id and lower(x.email) = lower(link.typed_email)) then null else link.typed_email end,
      updated_at = clock_timestamp()
    where id = rec.id;
    update public.customer_links set ended_at = clock_timestamp(), ended_reason = 'refused' where customer_id = rec.id and ended_at is null;
    update public.appointments set hidden_from_customer = false where customer_id = rec.id;
    update public.customer_packages set hidden_from_customer = false where customer_id = rec.id;
  else
    perform public.drop_notices(actor, appointment_ids, array[disputed]);
    insert into public.customers (shop_id, full_name, phone) values (rec.shop_id, link.typed_name, link.typed_phone) returning id into other;
    update public.recurrence_series set customer_id = other where id = series and customer_id = rec.id;
    update public.customer_packages set customer_id = other where id = disputed;
    update public.appointments set customer_id = other where id = any(appointment_ids);
    insert into public.customer_links (shop_id, customer_id, user_id, matched_by, typed_name, typed_phone, typed_email, ended_at, ended_reason)
    values (rec.shop_id, other, actor, link.matched_by, link.typed_name, link.typed_phone, link.typed_email, clock_timestamp(), 'refused');
  end if;

  update public.appointments set refused_at = clock_timestamp() where id = p_appointment_id or (p_appointment_id is null and id = any(appointment_ids));
end;
$$;

-- The business corrects the number or e-mail that matched a join nobody confirmed: the join ends, nothing is blocked.
create function public.end_link_on_corrected_contact() returns trigger
language plpgsql security definer set search_path to '' as $$
declare account uuid := old.user_id; own uuid;
begin
  if not public.is_shop_owner(new.shop_id) or not exists (
    select 1 from public.customer_links l where l.customer_id = new.id and l.ended_at is null and (
      (l.matched_by = 'phone' and old.phone is not null and not public.same_phone(old.phone, new.phone))
      or (l.matched_by = 'email' and old.email is not null and lower(old.email) is distinct from lower(new.email)))) then
    return null;
  end if;

  update public.customer_links set ended_at = clock_timestamp(), ended_reason = 'contact_corrected' where customer_id = new.id and ended_at is null;
  update public.customers set user_id = null where id = new.id;
  update public.appointments set hidden_from_customer = false where customer_id = new.id;
  update public.customer_packages set hidden_from_customer = false where customer_id = new.id;
  if public.has_own_activity(new.id, account) then
    insert into public.customers (shop_id, user_id, full_name) values (new.shop_id, account, public.partial_name(account)) returning id into own;
    perform public.move_own_items(new.id, own, account);
  end if;
  perform public.drop_notices(account, array(select a.id from public.appointments a where a.customer_id = new.id), array(select p.id from public.customer_packages p where p.customer_id = new.id));

  return null;
end;
$$;
create trigger customers_end_link_on_correction after update of phone, email on public.customers
for each row when (old.user_id is not null and old.confirmed_at is null) execute function public.end_link_on_corrected_contact();

revoke all on function public.partial_name(uuid), public.has_own_activity(uuid, uuid), public.move_own_items(uuid, uuid, uuid),
  public.drop_notices(uuid, uuid[], uuid[]), public.end_link_on_corrected_contact() from public, anon, authenticated;
revoke all on function public.refuse_item(uuid, uuid) from public, anon;
grant execute on function public.refuse_item(uuid, uuid) to authenticated;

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
  rec public.customers%rowtype;
  anonymous uuid;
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
      -- What the business booked on a number-only join nobody proved cannot be cancelled by the account: it does not block.
      and (public.booked_by_account(a.id) or not public.link_restricted(c.id))
  ) or exists (
    select 1 from public.recurrence_series s
    join public.customers c on c.id = s.customer_id and c.shop_id = s.shop_id
    where c.user_id = actor and s.active
      and (exists (select 1 from public.recurrence_requests r where r.series_id = s.id) or not public.link_restricted(c.id))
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

  -- A join never confirmed: the business keeps its own record as it typed it; what the account booked goes anonymous.
  for rec in select c.* from public.customers c where c.user_id = actor and public.record_private(c.id) for update loop
    if public.has_own_activity(rec.id, actor) then
      update public.customers set user_id = null where id = rec.id;
      insert into public.customers (shop_id, full_name, active, anonymized_at, archived_at)
      values (rec.shop_id, 'Cliente removido', false, clock_timestamp(), clock_timestamp()) returning id into anonymous;
      perform public.move_own_items(rec.id, anonymous, actor);
    else
      update public.customers set user_id = null where id = rec.id;
    end if;
    update public.customer_links set ended_at = clock_timestamp(), ended_reason = 'account_deleted' where customer_id = rec.id and ended_at is null;
    update public.appointments set hidden_from_customer = false where customer_id = rec.id;
    update public.customer_packages set hidden_from_customer = false where customer_id = rec.id;
  end loop;
  -- What a business typed about this person goes with a confirmed record too (a refusal keeps only the number, which blocks).
  update public.customer_links set typed_name = null, typed_email = null, typed_phone = case when ended_reason = 'refused' then typed_phone end
  where customer_id in (select c.id from public.customers c where c.user_id = actor);

  -- The history of those records holds their old names and phones: it goes with them.
  delete from public.customer_phone_history h
  where h.user_id = actor or h.customer_id in (select c.id from public.customers c where c.user_id = actor);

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
$function$
;

CREATE OR REPLACE FUNCTION public.appointments_inbox_events()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
declare
  customer_user uuid;
  professional_user uuid;
  owner_user uuid;
  staff_kind text;
  customer_kind text;
  push_event text;
  suffix text := '';
begin
  -- The recurrence engine inserts up to 90 days at once; that must not flood professionals and owners.
  if new.source = 'recurrence' then
    return new;
  end if;

  select user_id into customer_user from public.customers where id = new.customer_id and shop_id = new.shop_id;
  select user_id into professional_user from public.professionals where id = new.professional_id and shop_id = new.shop_id;

  if tg_op = 'INSERT' then
    staff_kind := case new.status
      when 'scheduled' then 'appointment_awaiting_confirmation'
      when 'confirmed' then 'appointment_booked'
    end;
    customer_kind := case new.status when 'confirmed' then 'appointment_confirmed' end;
  elsif new.status = 'cancelled' and old.status <> 'cancelled' then
    staff_kind := 'appointment_cancelled';
    customer_kind := 'appointment_cancelled';
  elsif new.status = 'confirmed' and old.status = 'scheduled' then
    customer_kind := 'appointment_confirmed';
  elsif new.starts_at is distinct from old.starts_at and new.status in ('scheduled', 'confirmed') then
    staff_kind := 'appointment_rescheduled';
    customer_kind := 'appointment_rescheduled';
    suffix := ':' || new.starts_at::text;
  end if;

  -- The booking that joined the record to the account: "<business> booked a time for you", instead of the ordinary notices.
  if tg_op = 'INSERT' and new.status in ('scheduled', 'confirmed') and current_setting('zenc.linked', true) = new.customer_id::text then
    customer_kind := 'appointment_booked_for_you';
  end if;

  -- Customer cancelled/rescheduled pushes already come from enqueue_appointment_notification, and an INSERT already
  -- pushes "booked" to the customer; only the scheduled -> confirmed UPDATE is new.
  if customer_kind is not null then
    perform public.add_inbox_notification(
      customer_user, customer_kind, new, suffix,
      case when customer_kind = 'appointment_booked_for_you' then 'appointment.booked_for_you'
        when tg_op = 'UPDATE' and customer_kind = 'appointment_confirmed' then 'appointment.confirmed' end
    );
  end if;

  if staff_kind is not null then
    push_event := 'staff.' || replace(staff_kind, 'appointment_', '');
    perform public.add_inbox_notification(professional_user, staff_kind, new, suffix, push_event);
    for owner_user in select public.shop_partner_ids(new.shop_id) loop
      if owner_user is distinct from professional_user then
        perform public.add_inbox_notification(owner_user, staff_kind, new, suffix, push_event);
      end if;
    end loop;
  end if;

  return new;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.enqueue_appointment_notification()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
declare
  final_row public.appointments%rowtype;
  recipient_id uuid;
  v_event_key text;
  v_event_type text;
begin
  select * into final_row
  from public.appointments
  where id = coalesce(new.id, old.id);

  if not found then
    return coalesce(new, old);
  end if;

  if tg_op = 'INSERT' and current_setting('zenc.linked', true) = final_row.customer_id::text then
    -- Announced by the inbox event, once for every date of a plan.
    return coalesce(new, old);
  elsif tg_op = 'INSERT' and final_row.status in ('scheduled', 'confirmed') then
    v_event_key := format('appointment:%s:booked', final_row.id);
    v_event_type := 'appointment.booked';
  elsif tg_op = 'UPDATE' and new.starts_at is distinct from old.starts_at
    and final_row.status in ('scheduled', 'confirmed') then
    v_event_key := format('appointment:%s:rescheduled:%s', final_row.id, final_row.updated_at);
    v_event_type := 'appointment.rescheduled';
  elsif tg_op = 'UPDATE' and old.status in ('scheduled', 'confirmed')
    and new.status = 'cancelled' and final_row.status = 'cancelled' then
    v_event_key := format('appointment:%s:cancelled', final_row.id);
    v_event_type := 'appointment.cancelled';
  else
    return coalesce(new, old);
  end if;

  select user_id into recipient_id
  from public.customers
  where id = final_row.customer_id
    and shop_id = final_row.shop_id;

  if recipient_id is not null then
    insert into public.notification_outbox (
      event_key, event_type, recipient_user_id, appointment_id, payload
    ) values (
      v_event_key,
      v_event_type,
      recipient_id,
      final_row.id,
      jsonb_build_object(
        'appointment_id', final_row.id,
        'shop_id', final_row.shop_id,
        'starts_at', final_row.starts_at,
        'ends_at', final_row.ends_at,
        'service_name', final_row.service_name_snapshot,
        'status', final_row.status
      )
    ) on conflict (event_key) do nothing;
  end if;

  return coalesce(new, old);
end;
$function$
;

alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind in ('appointment_awaiting_confirmation', 'appointment_booked', 'appointment_confirmed', 'appointment_cancelled', 'appointment_rescheduled', 'recurrence_requested', 'recurrence_accepted', 'recurrence_rejected', 'recurrence_cancel_requested', 'recurrence_cancel_accepted', 'recurrence_cancel_declined', 'payout_due', 'payout_paid', 'package_activated', 'package_ended', 'team_invite_accepted', 'team_invite_declined', 'appointment_booked_for_you', 'records_found'));

alter table public.notification_outbox drop constraint notification_outbox_event_type_check;
alter table public.notification_outbox add constraint notification_outbox_event_type_check CHECK ((event_type = ANY (ARRAY['appointment.booked'::text, 'appointment.booked_for_you'::text, 'appointment.cancelled'::text, 'appointment.rescheduled'::text, 'appointment.reminder'::text, 'recurrence.conflict'::text, 'appointment.confirmed'::text, 'staff.awaiting_confirmation'::text, 'staff.booked'::text, 'staff.cancelled'::text, 'staff.rescheduled'::text, 'recurrence.requested'::text, 'recurrence.accepted'::text, 'recurrence.rejected'::text, 'recurrence.cancel_requested'::text, 'recurrence.cancel_accepted'::text, 'recurrence.cancel_declined'::text, 'payout.due'::text, 'payout.paid'::text, 'appointment.reminder_email'::text, 'package.activated'::text, 'package.ended'::text, 'team.invite_email'::text, 'team.invite_accepted'::text, 'team.invite_declined'::text])));

-- Asked by the app for each of the customer's own appointments (PostgREST computed fields): what the screens must not offer.
create function public.locked_for_account(a public.appointments) returns boolean
language sql stable security definer set search_path to '' as $$
  select public.is_my_record(a.customer_id, a.shop_id) and public.link_restricted(a.customer_id) and not public.booked_by_account(a.id);
$$;
create function public.refusable_by_account(a public.appointments) returns boolean
language sql stable security definer set search_path to '' as $$
  select public.is_my_record(a.customer_id, a.shop_id) and not a.hidden_from_customer and not public.booked_by_account(a.id)
    and exists (select 1 from public.customer_links l where l.customer_id = a.customer_id and l.user_id = auth.uid() and l.ended_at is null)
    and not exists (select 1 from public.customer_package_items i join public.customer_packages p on p.id = i.customer_package_id
      where i.id = a.customer_package_item_id and p.sold_by_user_id = auth.uid());
$$;

-- What the business is told about links: the partial name while unconfirmed, and what the account did not recognise. The owner sees the
-- business, a professional their own appointments and clients.
create function public.staff_link_marks() returns table (customer_id uuid, appointment_id uuid, account_name text, refused_by text)
language sql stable security definer set search_path to '' as $$
  with mine as (
    select s.id as shop_id, true as owner from public.shops s where public.is_shop_owner(s.id)
    union all
    select p.shop_id, false from public.professionals p where p.user_id = auth.uid() and p.active and not public.is_shop_owner(p.shop_id)
  ),
  linked as (
    select l.customer_id, l.ended_at, l.ended_reason, l.matched_by, c.user_id, l.confirmed_at, m.owner
    from public.customer_links l
    join public.customers c on c.id = l.customer_id
    join mine m on m.shop_id = c.shop_id
  )
  select distinct k.customer_id, null::uuid,
    case when k.ended_at is null and k.confirmed_at is null and public.record_private(k.customer_id) then public.partial_name(k.user_id) end,
    case when k.ended_reason = 'refused' then k.matched_by end
  from linked k
  where (k.owner or public.is_my_client(k.customer_id))
    and ((k.ended_at is null and public.record_private(k.customer_id)) or k.ended_reason = 'refused')
  union all
  select a.customer_id, a.id,
    case when public.record_private(a.customer_id) and public.booked_by_account(a.id) then public.partial_name(c.user_id) end,
    case when a.refused_at is not null then coalesce((select l.matched_by from public.customer_links l where l.customer_id = a.customer_id and l.ended_reason = 'refused' limit 1), 'phone') end
  from public.appointments a
  join public.customers c on c.id = a.customer_id
  join mine m on m.shop_id = a.shop_id
  where (m.owner or public.is_own_professional(a.professional_id))
    and (a.refused_at is not null or (a.customer_id in (select k.customer_id from linked k where k.ended_at is null) and public.record_private(a.customer_id) and public.booked_by_account(a.id)));
$$;
revoke all on function public.locked_for_account(public.appointments), public.refusable_by_account(public.appointments), public.staff_link_marks() from public, anon;
grant execute on function public.locked_for_account(public.appointments), public.refusable_by_account(public.appointments), public.staff_link_marks() to authenticated;

-- Signup form: "that phone is on another account" before anything is created. A visitor can learn that a number has an account, within these
-- limits: 20 answers an hour per address and 100 in all. Past them the answer is "available" and the signup goes on (the unique index, the
-- signup trigger and phone_taken still hold). The address comes from a header a caller may forge, so the total is the real protection.
create table public.phone_check_key (single boolean primary key default true check (single), key bytea not null);
insert into public.phone_check_key (key) values (extensions.gen_random_bytes(32));
-- Counts per clock hour and keyed hash of the address (no address, no number), kept a week so abuse can be seen.
create table public.signup_phone_checks (
  window_start timestamptz not null,
  source bytea not null,
  checks integer not null default 0,
  taken integer not null default 0,
  limited integer not null default 0,
  primary key (window_start, source)
);
alter table public.phone_check_key enable row level security;
alter table public.signup_phone_checks enable row level security;
revoke all on table public.phone_check_key, public.signup_phone_checks from public, anon, authenticated;
grant select on table public.signup_phone_checks to service_role;

create function public.signup_phone_available(p_phone text) returns boolean
language plpgsql volatile security definer set search_path to '' as $$
declare
  wanted text := public.normalize_br_phone(p_phone);
  this_hour timestamptz := date_trunc('hour', clock_timestamp());
  headers json;
  who bytea;
  mine integer;
  total integer;
  free boolean;
begin
  if wanted is null then return true; end if;
  headers := nullif(current_setting('request.headers', true), '')::json;
  select extensions.hmac(convert_to(coalesce(headers ->> 'cf-connecting-ip', split_part(headers ->> 'x-forwarded-for', ',', 1), ''), 'UTF8'), k.key, 'sha256')
  into who from public.phone_check_key k;

  -- One at a time within the hour, so that calls sent together cannot pass the limits.
  perform pg_advisory_xact_lock(hashtextextended('signup_phone:' || this_hour::text, 0));
  delete from public.signup_phone_checks c where c.window_start < this_hour - interval '7 days';
  select coalesce(sum(c.checks), 0), coalesce(sum(c.checks) filter (where c.source = who), 0) into total, mine
  from public.signup_phone_checks c where c.window_start = this_hour;

  if total >= 100 or mine >= 20 then
    -- Past the total, one row takes the rest: made-up addresses add nothing.
    insert into public.signup_phone_checks (window_start, source, limited) values (this_hour, case when total >= 100 then ''::bytea else who end, 1)
    on conflict (window_start, source) do update set limited = signup_phone_checks.limited + 1;

    return true;
  end if;

  free := not exists (select 1 from public.profiles p where p.phone = wanted);
  insert into public.signup_phone_checks (window_start, source, checks, taken) values (this_hour, who, 1, (not free)::integer)
  on conflict (window_start, source) do update set checks = signup_phone_checks.checks + 1, taken = signup_phone_checks.taken + excluded.taken;

  return free;
exception when others then
  -- The signup never fails because of this check.
  raise warning 'signup phone check skipped: %', sqlerrm;

  return true;
end;
$$;
revoke all on function public.signup_phone_available(text) from public;
grant execute on function public.signup_phone_available(text) to anon, authenticated;
