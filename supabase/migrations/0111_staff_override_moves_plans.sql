-- Staff override, part 3: moves, extensions, plans and the conflict/reactivate paths honor target_override / the series flag.

alter table public.recurrence_series add column allow_overrides boolean not null default false;

drop function public.reschedule_appointment(uuid, timestamptz);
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
$function$;
revoke all on function public.reschedule_appointment(uuid, timestamptz, boolean) from public, anon;
grant execute on function public.reschedule_appointment(uuid, timestamptz, boolean) to authenticated;

drop function public.set_appointment_price(uuid, integer, integer, boolean);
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
revoke all on function public.set_appointment_price(uuid, integer, integer, boolean, boolean) from public, anon;
grant execute on function public.set_appointment_price(uuid, integer, integer, boolean, boolean) to authenticated;

drop function public.resolve_recurrence_conflict(uuid, timestamptz);
CREATE OR REPLACE FUNCTION public.resolve_recurrence_conflict(target_conflict_id uuid, new_starts_at timestamp with time zone DEFAULT NULL::timestamp with time zone, target_override boolean DEFAULT false)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
declare
  conflict public.recurrence_conflicts%rowtype;
  series public.recurrence_series%rowtype;
  new_id uuid;
  blockers text[] := '{}';
  shop_zone text;
  slot_professional uuid;
  slot_minutes integer;
  slot_buffer integer;
  local_start timestamp;
begin
  select * into conflict from public.recurrence_conflicts where id = target_conflict_id for update;
  if not found then
    raise exception using errcode = 'P0012', message = 'APPOINTMENT_NOT_FOUND';
  end if;

  select * into series from public.recurrence_series where id = conflict.series_id;
  if auth.uid() is null or not public.is_shop_owner(series.shop_id) then
    raise exception using errcode = 'P0010', message = 'APPOINTMENT_FORBIDDEN';
  end if;
  if conflict.status = 'resolved' then
    raise exception using errcode = 'P0035', message = 'RECURRENCE_CONFLICT_RESOLVED';
  end if;

  if new_starts_at is not null then
    -- Staff pick the replacement time: any 5-minute mark; a time that is not free asks for the confirmation. The owner is the only caller, so
    -- the booking below runs as a confirmed one once this has been checked (it then flags a real overlap by itself).
    select sh.timezone, ps.professional_id, coalesce(ps.duration_override_minutes, s.duration_minutes), p.buffer_minutes
    into shop_zone, slot_professional, slot_minutes, slot_buffer
    from public.professional_services ps
    join public.services s on s.id = ps.service_id
    join public.professionals p on p.id = ps.professional_id
    join public.shops sh on sh.id = ps.shop_id
    where ps.id = series.professional_service_id;
    local_start := new_starts_at at time zone shop_zone;
    if extract(second from local_start) <> 0 or mod(extract(minute from local_start)::integer, 5) <> 0 then
      raise exception using errcode = 'P0009', message = 'INVALID_BOOKING_START';
    end if;
    blockers := public.booking_blockers(
      slot_professional, new_starts_at, new_starts_at + slot_minutes * interval '1 minute',
      new_starts_at + (slot_minutes + slot_buffer) * interval '1 minute'
    );
    if cardinality(blockers) > 0 and not target_override then
      raise exception using errcode = 'P0065', message = 'BOOKING_NEEDS_CONFIRMATION', detail = array_to_string(blockers, ',');
    end if;

    -- The replacement is the series' occurrence for the conflicted date (any day), at the plan's price.
    select booked.id into new_id
    from public.book_appointment_internal(
      series.professional_service_id, series.customer_id, new_starts_at, 'recurrence', null,
      series.special_price_cents, series.id, conflict.occurrence_date, null, null, null, null, true
    ) booked;
  end if;

  update public.recurrence_conflicts
  set status = 'resolved', resolved_at = clock_timestamp(), resolution_appointment_id = new_id
  where id = conflict.id;
end;
$function$;
revoke all on function public.resolve_recurrence_conflict(uuid, timestamptz, boolean) from public, anon;
grant execute on function public.resolve_recurrence_conflict(uuid, timestamptz, boolean) to authenticated;

drop function public.create_recurrence_for_customer(uuid, uuid, integer, date, time);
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
$function$;
revoke all on function public.create_recurrence_for_customer(uuid, uuid, integer, date, time, boolean) from public, anon;
grant execute on function public.create_recurrence_for_customer(uuid, uuid, integer, date, time, boolean) to authenticated;

CREATE OR REPLACE FUNCTION public.ensure_recurrence_window(target_shop_id uuid, through_date date)
 RETURNS TABLE(appointments_created integer, conflicts_created integer)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
declare
  target_timezone text;
  local_today date;
  series_row public.recurrence_series%rowtype;
  current_occurrence_date date;
  occurrence_starts_at timestamptz;
begin
  if auth.uid() is null or not public.is_shop_owner(target_shop_id) then
    raise exception using errcode = 'P0010', message = 'APPOINTMENT_FORBIDDEN';
  end if;

  select timezone into target_timezone from public.shops where id = target_shop_id;
  local_today := (clock_timestamp() at time zone target_timezone)::date;
  if through_date < local_today or through_date > local_today + 90 then
    raise exception using errcode = 'P0015', message = 'RECURRENCE_INVALID';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(format('recurrence:%s', target_shop_id), 0));
  appointments_created := 0;
  conflicts_created := 0;

  for series_row in
    select * from public.recurrence_series
    where shop_id = target_shop_id
      and active
      and local_start_date <= through_date
    order by id
  loop
    for current_occurrence_date in
      select series_row.local_start_date + (occurrence_number * series_row.interval_weeks * 7)
      from generate_series(
        0,
        floor((through_date - series_row.local_start_date)::numeric / (series_row.interval_weeks * 7))::integer
      ) as occurrence_number
      where series_row.local_start_date + (occurrence_number * series_row.interval_weeks * 7) >= local_today
    loop
      occurrence_starts_at := (current_occurrence_date + series_row.local_start_time) at time zone target_timezone;
      if occurrence_starts_at <= clock_timestamp()
        or exists (select 1 from public.recurrence_exceptions where series_id = series_row.id and occurrence_date = current_occurrence_date)
        or exists (select 1 from public.appointments where recurrence_series_id = series_row.id and recurrence_occurrence_date = current_occurrence_date)
        or exists (select 1 from public.recurrence_conflicts where series_id = series_row.id and occurrence_date = current_occurrence_date)
      then
        continue;
      end if;

      begin
        perform public.book_appointment_internal(
          series_row.professional_service_id,
          series_row.customer_id,
          occurrence_starts_at,
          'recurrence',
          null,
          series_row.special_price_cents,
          series_row.id,
          current_occurrence_date,
          null, null, null, null,
          series_row.allow_overrides
        );
        appointments_created := appointments_created + 1;
      exception when sqlstate 'P0001' then
        insert into public.recurrence_conflicts (series_id, occurrence_date, reason)
        values (series_row.id, current_occurrence_date, 'SLOT_UNAVAILABLE')
        on conflict (series_id, occurrence_date) do nothing;
        if found then
          conflicts_created := conflicts_created + 1;
        end if;
      end;
    end loop;
  end loop;

  return next;
end;
$function$;

CREATE OR REPLACE FUNCTION public.reactivate_recurrence_series(target_series_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
declare
  series_row public.recurrence_series%rowtype;
  appt record;
  tz text;
  local_today date;
  is_occupied boolean;
begin
  select * into series_row from public.recurrence_series where id = target_series_id for update;
  if not found or auth.uid() is null or not public.is_shop_owner(series_row.shop_id) then
    raise exception using errcode = 'P0010', message = 'APPOINTMENT_FORBIDDEN';
  end if;
  if series_row.active or series_row.ended_at is null then
    raise exception using errcode = 'P0036', message = 'RECURRENCE_SERIES_NOT_ENDED';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(format('recurrence:%s', series_row.shop_id), 0));
  select timezone into tz from public.shops where id = series_row.shop_id;
  local_today := (clock_timestamp() at time zone tz)::date;

  update public.recurrence_series set active = true, ended_at = null, updated_at = clock_timestamp() where id = series_row.id;

  -- Restore what the ending cancelled; individually cancelled occurrences and customer cancellations stay cancelled.
  for appt in
    select a.id, a.recurrence_occurrence_date
    from public.appointments a
    where a.recurrence_series_id = series_row.id and a.status = 'cancelled' and a.starts_at > clock_timestamp()
      and a.updated_at between series_row.ended_at - interval '5 seconds' and series_row.ended_at + interval '1 second'
      and not exists (
        select 1 from public.recurrence_exceptions e
        where e.series_id = series_row.id and e.occurrence_date = a.recurrence_occurrence_date
      )
    order by a.starts_at
  loop
    -- A row confirmed on top of another is outside the occupancy constraint, so the constraint cannot stop this restore: look first. A plan
    -- that was confirmed at creation keeps its overlaps; any other occurrence under an overlap becomes a conflict, like every collision.
    select 'occupied' = any(public.booking_blockers(a.professional_id, a.starts_at, a.ends_at, a.occupied_until, a.id)) into is_occupied
    from public.appointments a where a.id = appt.id;
    if coalesce(is_occupied, false) and not series_row.allow_overrides then
      update public.appointments
      set source = 'owner', recurrence_series_id = null, recurrence_occurrence_date = null
      where id = appt.id;
      insert into public.recurrence_conflicts (series_id, occurrence_date, reason)
      values (series_row.id, appt.recurrence_occurrence_date, 'SLOT_UNAVAILABLE')
      on conflict (series_id, occurrence_date) do nothing;
      continue;
    end if;

    begin
      update public.appointments set status = 'scheduled', overlap_allowed = coalesce(is_occupied, false), updated_at = clock_timestamp() where id = appt.id;
    exception when exclusion_violation then
      -- The slot was taken meanwhile: free the occurrence key (the cancelled row stays as plain history) and open a conflict.
      update public.appointments
      set source = 'owner', recurrence_series_id = null, recurrence_occurrence_date = null
      where id = appt.id;
      insert into public.recurrence_conflicts (series_id, occurrence_date, reason)
      values (series_row.id, appt.recurrence_occurrence_date, 'SLOT_UNAVAILABLE')
      on conflict (series_id, occurrence_date) do nothing;
    end;
  end loop;

  -- Dates that were never materialised are created as usual.
  perform public.ensure_recurrence_window(series_row.shop_id, local_today + 90);
end;
$function$;
