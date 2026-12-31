CREATE OR REPLACE FUNCTION public.book_appointment_internal(target_professional_service_id uuid, target_customer_id uuid, target_starts_at timestamp with time zone, target_source appointment_source, target_notes text, target_special_price_cents integer DEFAULT NULL::integer, target_recurrence_series_id uuid DEFAULT NULL::uuid, target_recurrence_occurrence_date date DEFAULT NULL::date, target_package_item_id uuid DEFAULT NULL::uuid, target_package_price_cents integer DEFAULT NULL::integer, target_agreed_price_cents integer DEFAULT NULL::integer, target_duration_minutes integer DEFAULT NULL::integer, target_override boolean DEFAULT false)
 RETURNS SETOF appointments
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
declare
  actor_id uuid := auth.uid();
  target record;
  local_day date;
  owner_actor boolean;
  professional_actor boolean;
  daily_lock_key bigint;
  appointment_price integer;
  appointment_duration integer;
  blockers text[] := '{}';
  local_start timestamp;
begin
  if actor_id is null then
    raise exception using errcode = 'P0003', message = 'BOOKING_FORBIDDEN';
  end if;

  if (target_source = 'recurrence') <> (
    target_recurrence_series_id is not null and target_recurrence_occurrence_date is not null
  ) then
    raise exception using errcode = 'P0015', message = 'RECURRENCE_INVALID';
  end if;

  if target_source <> 'recurrence' and target_special_price_cents is not null then
    raise exception using errcode = 'P0015', message = 'RECURRENCE_INVALID';
  end if;

  -- A package booking carries its item and the exact share to charge; never together with a recurrence.
  if (target_package_item_id is null) <> (target_package_price_cents is null)
    or (target_package_item_id is not null and (target_source = 'recurrence' or target_special_price_cents is not null))
  then
    raise exception using errcode = 'P0015', message = 'RECURRENCE_INVALID';
  end if;

  select
    bs.id,
    bs.shop_id,
    bs.professional_id,
    bs.service_id,
    b.active as professional_active,
    b.buffer_minutes,
    s.name as service_name,
    s.duration_minutes,
    s.price_cents,
    s.price_on_request,
    s.active as service_active,
    bs.duration_override_minutes,
    bs.price_override_cents,
    bs.active as professional_service_active,
    sh.timezone,
    c.active as customer_active,
    c.user_id as customer_user_id
  into target
  from public.professional_services bs
  join public.professionals b on b.id = bs.professional_id and b.shop_id = bs.shop_id
  join public.services s on s.id = bs.service_id and s.shop_id = bs.shop_id
  join public.shops sh on sh.id = bs.shop_id
  join public.customers c on c.id = target_customer_id and c.shop_id = bs.shop_id
  where bs.id = target_professional_service_id;

  if not found then
    raise exception using errcode = 'P0004', message = 'SERVICE_UNAVAILABLE';
  end if;
  if not target.professional_active then
    raise exception using errcode = 'P0005', message = 'PROFESSIONAL_UNAVAILABLE';
  end if;
  if not target.service_active or not target.professional_service_active then
    raise exception using errcode = 'P0004', message = 'SERVICE_UNAVAILABLE';
  end if;
  if not target.customer_active then
    raise exception using errcode = 'P0007', message = 'CUSTOMER_UNAVAILABLE';
  end if;

  owner_actor := public.is_shop_owner(target.shop_id);
  professional_actor := public.is_own_professional(target.professional_id);
  if target_source = 'customer' and target.customer_user_id is distinct from actor_id then
    raise exception using errcode = 'P0008', message = 'BOOKING_FORBIDDEN';
  end if;
  if target_source in ('owner', 'recurrence') and not owner_actor then
    raise exception using errcode = 'P0008', message = 'BOOKING_FORBIDDEN';
  end if;
  if target_source = 'professional' and not professional_actor then
    raise exception using errcode = 'P0008', message = 'BOOKING_FORBIDDEN';
  end if;
  -- Nobody books with themself as a customer (0.7).
  if target_source = 'customer' and exists (
    select 1 from public.professionals b
    where b.id = target.professional_id and b.user_id = target.customer_user_id
  ) then
    raise exception using errcode = 'P0073', message = 'SELF_BOOKING_NOT_ALLOWED';
  end if;

  -- Price on request: a customer books it without a price (the business agrees it at confirmation); the business gives the price right away,
  -- and may give another duration. Any other service takes neither.
  if target.price_on_request then
    if target_source = 'recurrence' or target_package_item_id is not null then
      raise exception using errcode = 'P0056', message = 'SERVICE_PRICE_LOCKED';
    end if;
    if target_source = 'customer' then
      if target_agreed_price_cents is not null or target_duration_minutes is not null then
        raise exception using errcode = 'P0008', message = 'BOOKING_FORBIDDEN';
      end if;
    elsif target_agreed_price_cents is null or target_agreed_price_cents < 0 then
      raise exception using errcode = 'P0054', message = 'APPOINTMENT_PRICE_REQUIRED';
    end if;
    if target_duration_minutes is not null and target_duration_minutes not between 5 and 720 then
      raise exception using errcode = 'P0055', message = 'APPOINTMENT_DURATION_UNAVAILABLE';
    end if;
    appointment_price := target_agreed_price_cents;
  else
    if target_agreed_price_cents is not null or target_duration_minutes is not null then
      raise exception using errcode = 'P0015', message = 'RECURRENCE_INVALID';
    end if;
    appointment_price := coalesce(target_package_price_cents, target_special_price_cents, target.price_override_cents, target.price_cents);
  end if;
  appointment_duration := coalesce(target_duration_minutes, target.duration_override_minutes, target.duration_minutes);

  local_day := (target_starts_at at time zone target.timezone)::date;

  daily_lock_key := hashtextextended(format('%s:%s:%s', target.shop_id, target_customer_id, local_day), 0);
  perform pg_advisory_xact_lock(daily_lock_key);

  -- Customer bookings enforce the daily limit even for owners (0.8).
  if target_source = 'customer' and exists (
    select 1 from public.appointments a
    where a.shop_id = target.shop_id
      and a.customer_id = target_customer_id
      and a.status <> 'cancelled'
      and (a.starts_at at time zone target.timezone)::date = local_day
  ) then
    raise exception using errcode = 'P0002', message = 'DAILY_BOOKING_LIMIT';
  end if;

  if target_starts_at <= clock_timestamp() then
    raise exception using errcode = 'P0009', message = 'INVALID_BOOKING_START';
  end if;

  if target_override and not (target_source in ('owner', 'professional') or (target_source = 'recurrence' and owner_actor)) then
    raise exception using errcode = 'P0008', message = 'BOOKING_FORBIDDEN';
  end if;

  if target_override or target_source in ('owner', 'professional') then
    -- Staff: any start on a 5-minute mark of the shop's clock; the reasons say why the time is not free.
    local_start := target_starts_at at time zone target.timezone;
    if extract(second from local_start) <> 0 or mod(extract(minute from local_start)::integer, 5) <> 0 then
      raise exception using errcode = 'P0009', message = 'INVALID_BOOKING_START';
    end if;
    blockers := public.booking_blockers(
      target.professional_id, target_starts_at, target_starts_at + appointment_duration * interval '1 minute',
      target_starts_at + (appointment_duration + target.buffer_minutes) * interval '1 minute'
    );
    if cardinality(blockers) > 0 and not target_override then
      raise exception using errcode = 'P0065', message = 'BOOKING_NEEDS_CONFIRMATION', detail = array_to_string(blockers, ',');
    end if;
  elsif not exists (
    select 1 from public.get_available_slots(target.professional_id, local_day, target_professional_service_id, target_duration_minutes) slot
    where slot.starts_at = target_starts_at
  ) then
    raise exception using errcode = case when target_duration_minutes is null then 'P0001' else 'P0055' end,
      message = case when target_duration_minutes is null then 'SLOT_UNAVAILABLE' else 'APPOINTMENT_DURATION_UNAVAILABLE' end;
  end if;

  begin
    return query
    insert into public.appointments (
      shop_id, professional_id, customer_id, professional_service_id, service_id,
      starts_at, ends_at, occupied_until, status, source, notes,
      service_name_snapshot, service_duration_minutes_snapshot,
      service_price_cents_snapshot, professional_buffer_minutes_snapshot,
      recurrence_series_id, recurrence_occurrence_date, customer_package_item_id, price_on_request, overlap_allowed
    ) values (
      target.shop_id, target.professional_id, target_customer_id, target_professional_service_id, target.service_id,
      target_starts_at,
      target_starts_at + appointment_duration * interval '1 minute',
      target_starts_at + (appointment_duration + target.buffer_minutes) * interval '1 minute',
      'scheduled', target_source, nullif(btrim(target_notes), ''),
      target.service_name, appointment_duration,
      appointment_price, target.buffer_minutes,
      target_recurrence_series_id, target_recurrence_occurrence_date, target_package_item_id, target.price_on_request, target_override and 'occupied' = any(blockers)
    ) returning *;
  exception when exclusion_violation then
    raise exception using errcode = 'P0001', message = 'SLOT_UNAVAILABLE';
  end;
end;
$function$;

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
  -- Nobody requests a recurring plan with themself (0.7).
  if exists (
    select 1 from public.professionals b
    where b.id = bs.professional_id and b.user_id = auth.uid()
  ) then
    raise exception using errcode = 'P0073', message = 'SELF_BOOKING_NOT_ALLOWED';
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
$function$;

CREATE OR REPLACE FUNCTION public.enforce_self_booking()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
begin
  if tg_table_name = 'appointments' then
    if tg_op = 'INSERT' then
      if new.source <> 'customer' then
        return new;
      end if;
    -- Acting as a customer bypasses the staff exemption on UPDATE (0.8).
    elsif new.starts_at = old.starts_at
      or not exists (select 1 from public.customers c where c.id = new.customer_id and c.user_id = auth.uid())
      or (coalesce(current_setting('zenc.acting_as', true), '') <> 'customer'
        and (public.is_shop_owner(new.shop_id) or public.is_own_professional(new.professional_id)))
    then
      return new;
    end if;
  end if;

  if exists (select 1 from public.shops s where s.id = new.shop_id and not s.self_booking_enabled) then
    raise exception using errcode = 'P0057', message = 'SELF_BOOKING_OFF';
  end if;

  return new;
end;
$function$;

-- Add p_as_customer so staff cancelling from customer screens follow customer rules (0.8, Q2).
drop function public.cancel_appointment(uuid);
CREATE FUNCTION public.cancel_appointment(appointment_id uuid, p_as_customer boolean DEFAULT false)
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
  -- p_as_customer forces customer rules even for staff (0.8).
  staff_actor := not coalesce(p_as_customer, false) and (owner_actor or exists (
    select 1 from public.professionals b where b.id = target.professional_id and b.user_id = actor_id and b.active
  ));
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
$function$;

revoke all on function public.cancel_appointment(uuid, boolean) from public, anon;
grant execute on function public.cancel_appointment(uuid, boolean) to authenticated;

-- Add p_as_customer so staff rescheduling from customer screens follow customer rules (0.8, Q2).
drop function public.reschedule_appointment(uuid, timestamptz, boolean);
CREATE FUNCTION public.reschedule_appointment(appointment_id uuid, new_starts_at timestamp with time zone, target_override boolean DEFAULT false, p_as_customer boolean DEFAULT false)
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
  -- p_as_customer forces customer rules even for staff (0.8).
  staff_actor := not coalesce(p_as_customer, false) and (owner_actor or exists (
    select 1 from public.professionals b where b.id = target.professional_id and b.user_id = actor_id and b.active
  ));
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
    -- Tell enforce_self_booking this reschedule acts as a customer (0.8).
    if coalesce(p_as_customer, false) then
      perform set_config('zenc.acting_as', 'customer', true);
    end if;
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
    perform set_config('zenc.acting_as', '', true);
  exception
    when exclusion_violation then
      perform set_config('zenc.acting_as', '', true);
      raise exception using errcode = 'P0001', message = 'SLOT_UNAVAILABLE';
  end;
end;
$function$;

revoke all on function public.reschedule_appointment(uuid, timestamptz, boolean, boolean) from public, anon;
grant execute on function public.reschedule_appointment(uuid, timestamptz, boolean, boolean) to authenticated;

CREATE OR REPLACE FUNCTION public.set_appointment_price(target_appointment_id uuid, target_price_cents integer, target_duration_minutes integer DEFAULT NULL::integer, target_confirm boolean DEFAULT false, target_override boolean DEFAULT false)
 RETURNS SETOF appointments
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
declare
  actor_id uuid := auth.uid();
  target public.appointments%rowtype;
  shop_timezone text;
  new_duration integer;
  blockers text[] := '{}';
begin
  if actor_id is null then
    raise exception using errcode = 'P0010', message = 'APPOINTMENT_FORBIDDEN';
  end if;

  select * into target from public.appointments where id = target_appointment_id for update;
  if not found then
    raise exception using errcode = 'P0012', message = 'APPOINTMENT_NOT_FOUND';
  end if;

  if not (public.is_shop_owner(target.shop_id) or public.is_own_professional(target.professional_id)) then
    raise exception using errcode = 'P0010', message = 'APPOINTMENT_FORBIDDEN';
  end if;
  -- A professional cannot price their own legacy self-booking; owners still can (Q6).
  if not public.is_shop_owner(target.shop_id) and exists (
    select 1 from public.customers c where c.id = target.customer_id and c.user_id = actor_id
  ) then
    raise exception using errcode = 'P0010', message = 'APPOINTMENT_FORBIDDEN';
  end if;
  if target.status not in ('scheduled', 'confirmed') then
    raise exception using errcode = 'P0013', message = 'APPOINTMENT_STATUS_INVALID';
  end if;
  if not target.price_on_request or target_price_cents is null or target_price_cents < 0 then
    raise exception using errcode = 'P0054', message = 'APPOINTMENT_PRICE_REQUIRED';
  end if;

  new_duration := coalesce(target_duration_minutes, target.service_duration_minutes_snapshot);
  if new_duration not between 5 and 720 then
    raise exception using errcode = 'P0055', message = 'APPOINTMENT_DURATION_UNAVAILABLE';
  end if;

  select s.timezone into shop_timezone from public.shops s where s.id = target.shop_id;

  -- A different length is checked like a new booking: touching the next appointment, a block or the end of the day needs the confirmation of
  -- the person in charge. This appointment does not block itself.
  if new_duration <> target.service_duration_minutes_snapshot then
    blockers := public.booking_blockers(
      target.professional_id, target.starts_at, target.starts_at + new_duration * interval '1 minute',
      target.starts_at + (new_duration + target.professional_buffer_minutes_snapshot) * interval '1 minute', target.id
    );
    if cardinality(blockers) > 0 and not target_override then
      raise exception using errcode = 'P0065', message = 'BOOKING_NEEDS_CONFIRMATION', detail = array_to_string(blockers, ',');
    end if;
  end if;

  begin
    update public.appointments
    set service_price_cents_snapshot = target_price_cents,
        service_duration_minutes_snapshot = new_duration,
        ends_at = starts_at + new_duration * interval '1 minute',
        occupied_until = starts_at + (new_duration + professional_buffer_minutes_snapshot) * interval '1 minute',
        overlap_allowed = case when new_duration <> target.service_duration_minutes_snapshot then target_override and 'occupied' = any(blockers) else overlap_allowed end,
        updated_at = clock_timestamp()
    where id = target.id;
  exception when exclusion_violation then
    raise exception using errcode = 'P0055', message = 'APPOINTMENT_DURATION_UNAVAILABLE';
  end;

  -- A separate update, so the usual scheduled -> confirmed notification to the customer goes out.
  if coalesce(target_confirm, false) and target.status = 'scheduled' then
    update public.appointments set status = 'confirmed', updated_at = clock_timestamp() where id = target.id;
  end if;

  return query select * from public.appointments where id = target.id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.set_my_appointment_status(appointment_id uuid, new_status appointment_status)
 RETURNS SETOF appointments
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
declare
  target public.appointments%rowtype;
begin
  if auth.uid() is null then
    raise exception using errcode = 'P0010', message = 'APPOINTMENT_FORBIDDEN';
  end if;

  select * into target
  from public.appointments
  where id = appointment_id
  for update;

  if not found then
    raise exception using errcode = 'P0012', message = 'APPOINTMENT_NOT_FOUND';
  end if;

  if not public.is_own_professional(target.professional_id) then
    raise exception using errcode = 'P0010', message = 'APPOINTMENT_FORBIDDEN';
  end if;
  -- A professional cannot mark their own legacy self-booking; owners still can (0.8, Q6).
  if exists (
    select 1 from public.customers c where c.id = target.customer_id and c.user_id = auth.uid()
  ) then
    raise exception using errcode = 'P0010', message = 'APPOINTMENT_FORBIDDEN';
  end if;

  if not (
    (new_status in ('completed', 'no_show') and target.status in ('scheduled', 'confirmed'))
    or (new_status = 'confirmed' and target.status = 'scheduled')
  ) then
    raise exception using errcode = 'P0013', message = 'APPOINTMENT_STATUS_INVALID';
  end if;

  return query
  update public.appointments
  set status = new_status, updated_at = clock_timestamp()
  where id = target.id
  returning *;
end;
$function$;

-- Non-blocking check for overlapping work bookings using ends_at without buffer (0.10).
CREATE FUNCTION public.my_work_conflict(p_starts_at timestamptz, p_ends_at timestamptz)
 RETURNS TABLE(has_conflict boolean, starts_at timestamptz, ends_at timestamptz)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
  with hit as (
    select a.starts_at, a.ends_at
    from public.professionals b
    join public.appointments a on a.professional_id = b.id
    where b.user_id = auth.uid()
      and b.active
      and b.archived_at is null
      and a.status in ('scheduled', 'confirmed')
      and a.starts_at < p_ends_at
      and a.ends_at > p_starts_at
    order by a.starts_at
    limit 1
  )
  select
    coalesce((select true from hit), false),
    (select h.starts_at from hit h),
    (select h.ends_at from hit h);
$function$;

revoke all on function public.my_work_conflict(timestamptz, timestamptz) from public, anon;
grant execute on function public.my_work_conflict(timestamptz, timestamptz) to authenticated;

