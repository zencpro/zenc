-- Rollback of 0117 (links). Code first, then this, with psql -v ON_ERROR_STOP=1.
-- Joins nobody confirmed are undone (the old rules would show the account what the business typed and lift the restrictions). Confirmed ones stay.
-- Loses: the link records (and with them the blocks of "Não reconheço"), the marks, the hidden-history flags and the phone attempt log.
begin;

drop trigger customers_end_link_on_correction on public.customers;
update public.customers c set user_id = null
where c.user_id is not null and c.confirmed_at is null
  and exists (select 1 from public.customer_links l where l.customer_id = c.id and l.ended_at is null);

drop policy customers_select_self on public.customers;
create policy customers_select_self on public.customers for select to authenticated using ((select auth.uid()) = user_id);
drop policy appointments_select_self on public.appointments;
create policy appointments_select_self on public.appointments for select to authenticated using (
  exists (select 1 from public.customers where customers.id = appointments.customer_id and customers.shop_id = appointments.shop_id and customers.user_id = auth.uid()));

drop function public.update_my_profile(text, text, text);
CREATE OR REPLACE FUNCTION public.claim_shop_records(actor uuid, shop uuid, account_email text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
declare walk_in record; mine uuid; joined integer := 0;
begin
  for walk_in in
    select c.id from public.customers c where c.shop_id = shop and c.user_id is null and c.active and lower(c.email) = lower(account_email) order by c.created_at, c.id for update
  loop
    select c.id into mine from public.customers c where c.shop_id = shop and c.user_id = actor;
    if mine is null then
      update public.customers set user_id = actor where id = walk_in.id;
    else
      perform public.merge_customers(mine, walk_in.id);
    end if;
    joined := joined + 1;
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
    for shop in select distinct c.shop_id from public.customers c where c.user_id is null and c.active and lower(c.email) = lower(account_email) loop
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
      update public.customers set confirmed_at = clock_timestamp()
      where id in (select c.id from public.customers c where c.id = new.customer_id and c.user_id is not null and c.confirmed_at is null for no key update skip locked);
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
  select cp.id, cp.customer_id, c.full_name, cp.package_id, cp.name, cp.price_cents, cp.status,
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

  return jsonb_build_object(
    'id', cp.id, 'customer_id', cp.customer_id,
    'shop_id', cp.shop_id,
    'shop_timezone', (select s.timezone from public.shops s where s.id = cp.shop_id),
    'shop_name', (select s.name from public.shops s where s.id = cp.shop_id),
    'shop_slug', (select s.slug from public.shops s where s.id = cp.shop_id),
    'customer_name', (select c.full_name from public.customers c where c.id = cp.customer_id and c.shop_id = cp.shop_id),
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
      where i.customer_package_id = cp.id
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
    'customer_name', c.full_name,
    'professional_name', b.name
  ) || case when appt.price_on_request then jsonb_build_object('price_on_request', true) else '{}'::jsonb end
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
    'customers', coalesce((select jsonb_agg(to_jsonb(c)) from public.customers c where c.user_id = actor), '[]'::jsonb),
    'professionals', coalesce((select jsonb_agg(to_jsonb(b)) from public.professionals b where b.user_id = actor), '[]'::jsonb),
    'appointments', coalesce((
      select jsonb_agg(to_jsonb(a) order by a.starts_at)
      from public.appointments a
      join public.customers c on c.id = a.customer_id and c.shop_id = a.shop_id
      where c.user_id = actor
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

CREATE OR REPLACE FUNCTION public.update_my_profile(p_full_name text, p_phone text, p_nickname text DEFAULT NULL::text)
 RETURNS void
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

  select phone into current_phone from public.profiles where user_id = actor;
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

  begin
    update public.profiles
    set full_name = btrim(p_full_name), nickname = nullif(btrim(p_nickname), ''), phone = next_phone, phone_taken = phone_taken and next_phone is null, updated_at = clock_timestamp()
    where user_id = actor;
  exception when unique_violation then
    raise exception using errcode = 'P0066', message = 'PHONE_TAKEN';
  end;
end;
$function$
;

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

  -- Customer cancelled/rescheduled pushes already come from enqueue_appointment_notification, and an INSERT already
  -- pushes "booked" to the customer; only the scheduled -> confirmed UPDATE is new.
  if customer_kind is not null then
    perform public.add_inbox_notification(
      customer_user, customer_kind, new, suffix,
      case when tg_op = 'UPDATE' and customer_kind = 'appointment_confirmed' then 'appointment.confirmed' end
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

  if tg_op = 'INSERT' and final_row.status in ('scheduled', 'confirmed') then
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

revoke all on function public.update_my_profile(text, text, text) from public, anon;
grant execute on function public.update_my_profile(text, text, text) to authenticated;

drop function public.link_restricted(uuid);
drop function public.booked_by_account(uuid);
drop function public.link_record(uuid,uuid,text);
drop function public.link_for_staff(uuid);
drop function public.record_private(uuid);
drop function public.is_my_record(uuid,uuid);
drop function public.account_name(uuid);
drop function public.lift_phone_limit(uuid);
drop function public.release_phone(text);
drop function public.partial_name(uuid);
drop function public.has_own_activity(uuid,uuid);
drop function public.move_own_items(uuid,uuid,uuid);
drop function public.drop_notices(uuid,uuid[],uuid[]);
drop function public.refuse_item(uuid,uuid);
drop function public.end_link_on_corrected_contact();
drop function public.locked_for_account(appointments);
drop function public.refusable_by_account(appointments);
drop function public.staff_link_marks();
drop function public.signup_phone_available(text);

delete from public.notifications where kind in ('appointment_booked_for_you', 'records_found');
delete from public.notification_outbox where event_type = 'appointment.booked_for_you';
alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind in ('appointment_awaiting_confirmation', 'appointment_booked', 'appointment_confirmed', 'appointment_cancelled', 'appointment_rescheduled', 'recurrence_requested', 'recurrence_accepted', 'recurrence_rejected', 'recurrence_cancel_requested', 'recurrence_cancel_accepted', 'recurrence_cancel_declined', 'payout_due', 'payout_paid', 'package_activated', 'package_ended', 'team_invite_accepted', 'team_invite_declined'));
alter table public.notification_outbox drop constraint notification_outbox_event_type_check;
alter table public.notification_outbox add constraint notification_outbox_event_type_check CHECK ((event_type = ANY (ARRAY['appointment.booked'::text, 'appointment.cancelled'::text, 'appointment.rescheduled'::text, 'appointment.reminder'::text, 'recurrence.conflict'::text, 'appointment.confirmed'::text, 'staff.awaiting_confirmation'::text, 'staff.booked'::text, 'staff.cancelled'::text, 'staff.rescheduled'::text, 'recurrence.requested'::text, 'recurrence.accepted'::text, 'recurrence.rejected'::text, 'recurrence.cancel_requested'::text, 'recurrence.cancel_accepted'::text, 'recurrence.cancel_declined'::text, 'payout.due'::text, 'payout.paid'::text, 'appointment.reminder_email'::text, 'package.activated'::text, 'package.ended'::text, 'team.invite_email'::text, 'team.invite_accepted'::text, 'team.invite_declined'::text])));

drop table public.customer_links;
drop table public.phone_attempts;
drop table public.signup_phone_checks;
drop table public.phone_check_key;
alter table public.appointments drop column hidden_from_customer, drop column refused_at;
alter table public.customer_packages drop column hidden_from_customer;
update public.customer_phone_history set reason = 'sync' where reason = 'release';
alter table public.customer_phone_history drop constraint customer_phone_history_reason_check;
alter table public.customer_phone_history add constraint customer_phone_history_reason_check
  check (reason in ('migration', 'confirmed', 'shared_number', 'merge', 'sync'));
delete from supabase_migrations.schema_migrations where version = '0117';

commit;
