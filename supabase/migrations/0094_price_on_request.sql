-- Services with price on request ("preço a combinar"). The service carries a flag; an appointment snapshots it. Its price snapshot is null until the
-- business agrees the price with the customer, which happens when confirming (set_appointment_price) and can be corrected until completion.
-- The rule that an appointment cannot be confirmed or completed without a price is a trigger, so the existing confirm functions stay untouched.

alter table public.services add column price_on_request boolean not null default false;
alter table public.services alter column price_cents drop not null;
alter table public.services add constraint services_price_required check (price_on_request or price_cents is not null);

alter table public.appointments add column price_on_request boolean not null default false;
alter table public.appointments alter column service_price_cents_snapshot drop not null;
alter table public.appointments add constraint appointments_price_required check (price_on_request or service_price_cents_snapshot is not null);

-- The snapshots stay immutable, except the agreed price and the adjusted duration of a price-on-request appointment until it is completed.
create or replace function public.prevent_appointment_snapshot_update()
returns trigger
language plpgsql
set search_path = pg_catalog, public, pg_temp
as $$
begin
  if old.service_name_snapshot is distinct from new.service_name_snapshot
    or old.professional_buffer_minutes_snapshot is distinct from new.professional_buffer_minutes_snapshot
    or old.price_on_request is distinct from new.price_on_request
    or (
      (old.service_duration_minutes_snapshot is distinct from new.service_duration_minutes_snapshot
        or old.service_price_cents_snapshot is distinct from new.service_price_cents_snapshot)
      and not (old.price_on_request and old.status in ('scheduled', 'confirmed'))
    )
  then
    raise exception using errcode = '22000', message = 'Appointment snapshots are immutable.';
  end if;

  return new;
end;
$$;

-- No confirmation or completion without a price.
create function public.require_price_before_confirmation()
returns trigger
language plpgsql
set search_path = pg_catalog, public, pg_temp
as $$
begin
  if new.status in ('confirmed', 'completed') and new.service_price_cents_snapshot is null then
    raise exception using errcode = 'P0054', message = 'APPOINTMENT_PRICE_REQUIRED';
  end if;

  return new;
end;
$$;

create trigger appointments_price_required
  before insert or update on public.appointments
  for each row
  execute function public.require_price_before_confirmation();

-- ---------------------------------------------------------------- availability with another duration
drop function public.get_available_slots(uuid, date, uuid);

create function public.get_available_slots(
  professional_id uuid,
  local_date date,
  professional_service_id uuid,
  p_duration_minutes integer default null,
  p_exclude_appointment_id uuid default null
)
returns table (
  local_date date,
  local_time time,
  starts_at timestamptz,
  ends_at timestamptz
)
language sql
stable
security definer
set search_path = pg_catalog, public, pg_temp
as $$
  with target as (
    select
      professionals.id as professional_id,
      professionals.shop_id,
      shops.timezone,
      coalesce(
        $4,
        professional_services.duration_override_minutes,
        services.duration_minutes
      ) * interval '1 minute' as service_duration,
      professionals.buffer_minutes * interval '1 minute' as buffer_duration
    from public.professional_services
    inner join public.professionals
      on professionals.id = professional_services.professional_id
     and professionals.shop_id = professional_services.shop_id
    inner join public.services
      on services.id = professional_services.service_id
     and services.shop_id = professional_services.shop_id
    inner join public.shops
      on shops.id = professionals.shop_id
    where professional_services.id = $3
      and professionals.id = $1
      and professional_services.active
      and professionals.active
      and services.active
  ),
  raw_openings as (
    select tsrange(
      $2 + working_periods.start_time,
      $2 + working_periods.end_time,
      '[)'
    ) as opening_range
    from target
    inner join public.working_periods
      on working_periods.shop_id = target.shop_id
     and working_periods.professional_id = target.professional_id
    where working_periods.weekday = extract(isodow from $2)::smallint

    union all

    select tsrange(
      $2 + schedule_overrides.start_time,
      $2 + schedule_overrides.end_time,
      '[)'
    ) as opening_range
    from target
    inner join public.schedule_overrides
      on schedule_overrides.shop_id = target.shop_id
     and schedule_overrides.professional_id = target.professional_id
    where schedule_overrides.local_date = $2
      and schedule_overrides.kind = 'opening'
  ),
  ordered_openings as (
    select
      opening_range,
      max(upper(opening_range)) over (
        order by lower(opening_range), upper(opening_range)
        rows between unbounded preceding and 1 preceding
      ) as prior_end
    from raw_openings
  ),
  marked_openings as (
    select
      opening_range,
      case
        when prior_end is null or lower(opening_range) > prior_end then 1
        else 0
      end as starts_group
    from ordered_openings
  ),
  grouped_openings as (
    select
      opening_range,
      sum(starts_group) over (
        order by lower(opening_range), upper(opening_range)
        rows unbounded preceding
      ) as group_id
    from marked_openings
  ),
  merged_openings as (
    select tsrange(
      min(lower(opening_range)),
      max(upper(opening_range)),
      '[)'
    ) as opening_range
    from grouped_openings
    group by group_id
  ),
  raw_blocks as (
    select case
      when schedule_overrides.start_time is null then tsrange(
        $2::timestamp,
        ($2 + 1)::timestamp,
        '[)'
      )
      else tsrange(
        $2 + schedule_overrides.start_time,
        $2 + schedule_overrides.end_time,
        '[)'
      )
    end as block_range
    from target
    inner join public.schedule_overrides
      on schedule_overrides.shop_id = target.shop_id
     and schedule_overrides.professional_id = target.professional_id
    where schedule_overrides.local_date = $2
      and schedule_overrides.kind = 'block'

    union all

    -- The professional's daily lunch break.
    select tsrange($2 + professionals.lunch_start, $2 + professionals.lunch_end, '[)')
    from target
    inner join public.professionals
      on professionals.id = target.professional_id
     and professionals.shop_id = target.shop_id
    where professionals.lunch_start is not null
  ),
  effective_openings as (
    select unnest(
      tsmultirange(merged_openings.opening_range)
      - coalesce(
          (
            select range_agg(raw_blocks.block_range)
            from raw_blocks
          ),
          '{}'::tsmultirange
        )
    ) as opening_range
    from merged_openings
  ),
  opening_bounds as (
    select
      lower(opening_range) as local_starts_at,
      upper(opening_range) as local_ends_at
    from effective_openings
  ),
  grid_bounds as (
    select
      opening_bounds.*,
      date_trunc('day', local_starts_at)
        + ceil(
            extract(
              epoch from local_starts_at - date_trunc('day', local_starts_at)
            ) / 900.0
          ) * interval '15 minutes' as first_candidate
    from opening_bounds
  ),
  candidates as (
    select distinct candidate.local_starts_at
    from target
    inner join grid_bounds on true
    cross join lateral generate_series(
      grid_bounds.first_candidate,
      grid_bounds.local_ends_at - target.service_duration - target.buffer_duration,
      interval '15 minutes'
    ) as candidate(local_starts_at)
  ),
  slots as (
    select
      $2 as local_date,
      candidates.local_starts_at::time as local_time,
      candidates.local_starts_at at time zone target.timezone as starts_at,
      candidates.local_starts_at at time zone target.timezone
        + target.service_duration as ends_at,
      target.buffer_duration,
      target.professional_id,
      target.shop_id
    from candidates
    cross join target
  )
  select slots.local_date, slots.local_time, slots.starts_at, slots.ends_at
  from slots
  where not exists (
    select 1
    from public.appointments
    where appointments.shop_id = slots.shop_id
      and appointments.professional_id = slots.professional_id
      and appointments.status in ('scheduled', 'confirmed')
      and ($5 is null or appointments.id <> $5)
      and tstzrange(
        slots.starts_at,
        slots.ends_at + slots.buffer_duration,
        '[)'
      ) && tstzrange(appointments.starts_at, appointments.occupied_until, '[)')
  )
  order by slots.local_time;
$$;

revoke all on function public.get_available_slots(uuid, date, uuid, integer, uuid) from public;
grant execute on function public.get_available_slots(uuid, date, uuid, integer, uuid) to anon, authenticated;

-- ---------------------------------------------------------------- booking
drop function public.book_appointment_internal(uuid, uuid, timestamptz, public.appointment_source, text, integer, uuid, date, uuid, integer);

CREATE FUNCTION public.book_appointment_internal(target_professional_service_id uuid, target_customer_id uuid, target_starts_at timestamp with time zone, target_source appointment_source, target_notes text, target_special_price_cents integer DEFAULT NULL::integer, target_recurrence_series_id uuid DEFAULT NULL::uuid, target_recurrence_occurrence_date date DEFAULT NULL::date, target_package_item_id uuid DEFAULT NULL::uuid, target_package_price_cents integer DEFAULT NULL::integer, target_agreed_price_cents integer DEFAULT NULL::integer, target_duration_minutes integer DEFAULT NULL::integer)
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

  if not (owner_actor or target_source = 'professional') and exists (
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

  if not exists (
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
      recurrence_series_id, recurrence_occurrence_date, customer_package_item_id, price_on_request
    ) values (
      target.shop_id, target.professional_id, target_customer_id, target_professional_service_id, target.service_id,
      target_starts_at,
      target_starts_at + appointment_duration * interval '1 minute',
      target_starts_at + (appointment_duration + target.buffer_minutes) * interval '1 minute',
      'scheduled', target_source, nullif(btrim(target_notes), ''),
      target.service_name, appointment_duration,
      appointment_price, target.buffer_minutes,
      target_recurrence_series_id, target_recurrence_occurrence_date, target_package_item_id, target.price_on_request
    ) returning *;
  exception when exclusion_violation then
    raise exception using errcode = 'P0001', message = 'SLOT_UNAVAILABLE';
  end;
end;
$function$;



revoke all on function public.book_appointment_internal(uuid, uuid, timestamptz, public.appointment_source, text, integer, uuid, date, uuid, integer, integer, integer) from public, anon, authenticated;

-- The two business paths pass the agreed price (and a duration) for a price-on-request service.
drop function public.book_appointment(uuid, uuid, timestamptz, public.appointment_source, text);
create function public.book_appointment(
  professional_service_id uuid,
  customer_id uuid,
  starts_at timestamptz,
  source public.appointment_source,
  notes text default null,
  target_price_cents integer default null,
  target_duration_minutes integer default null
)
returns setof public.appointments
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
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
    professional_service_id, customer_id, starts_at, source, notes, null, null, null, null, null, target_price_cents, target_duration_minutes
  );
end;
$$;

revoke all on function public.book_appointment(uuid, uuid, timestamptz, public.appointment_source, text, integer, integer) from public, anon;
grant execute on function public.book_appointment(uuid, uuid, timestamptz, public.appointment_source, text, integer, integer) to authenticated;

drop function public.professional_book_new_customer(uuid, timestamptz, text, text, text, text);
create function public.professional_book_new_customer(
  target_professional_service_id uuid,
  target_starts_at timestamptz,
  target_name text,
  target_email text default null,
  target_phone text default null,
  target_notes text default null,
  target_price_cents integer default null,
  target_duration_minutes integer default null
)
returns setof public.appointments
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  customer uuid;
begin
  select f.id into customer from public.professional_find_or_create_customer(target_name, target_email, target_phone) f;

  -- Same transaction: if the booking raises, the customer insert above is rolled back with it.
  return query
  select * from public.book_appointment_internal(
    target_professional_service_id, customer, target_starts_at, 'professional', target_notes, null, null, null, null, null, target_price_cents, target_duration_minutes
  );
end;
$$;

revoke all on function public.professional_book_new_customer(uuid, timestamptz, text, text, text, text, integer, integer) from public, anon;
grant execute on function public.professional_book_new_customer(uuid, timestamptz, text, text, text, text, integer, integer) to authenticated;

-- ---------------------------------------------------------------- the agreed price (and duration), set or corrected by the business
create function public.set_appointment_price(
  target_appointment_id uuid,
  target_price_cents integer,
  target_duration_minutes integer default null,
  target_confirm boolean default false
)
returns setof public.appointments
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  actor_id uuid := auth.uid();
  target public.appointments%rowtype;
  shop_timezone text;
  new_duration integer;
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

  -- A different length must still fit the professional's agenda (openings, breaks, other appointments); this appointment does not block itself.
  if new_duration <> target.service_duration_minutes_snapshot and not exists (
    select 1
    from public.get_available_slots(target.professional_id, (target.starts_at at time zone shop_timezone)::date, target.professional_service_id, new_duration, target.id) slot
    where slot.starts_at = target.starts_at
  ) then
    raise exception using errcode = 'P0055', message = 'APPOINTMENT_DURATION_UNAVAILABLE';
  end if;

  begin
    update public.appointments
    set service_price_cents_snapshot = target_price_cents,
        service_duration_minutes_snapshot = new_duration,
        ends_at = starts_at + new_duration * interval '1 minute',
        occupied_until = starts_at + (new_duration + professional_buffer_minutes_snapshot) * interval '1 minute',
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
$$;

revoke all on function public.set_appointment_price(uuid, integer, integer, boolean) from public, anon;
grant execute on function public.set_appointment_price(uuid, integer, integer, boolean) to authenticated;

-- ---------------------------------------------------------------- plans and packages never hold such a service
create function public.reject_price_on_request_item()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
begin
  if exists (select 1 from public.services s where s.id = new.service_id and s.shop_id = new.shop_id and s.price_on_request) then
    raise exception using errcode = tg_argv[0], message = tg_argv[1];
  end if;

  return new;
end;
$$;

create trigger package_items_not_price_on_request
  before insert or update of service_id on public.package_items
  for each row
  execute function public.reject_price_on_request_item('P0047', 'PACKAGE_INVALID');

create trigger recurrence_plans_not_price_on_request
  before insert or update of service_id on public.recurrence_plans
  for each row
  when (new.active)
  execute function public.reject_price_on_request_item('P0015', 'RECURRENCE_INVALID');

-- The three trigger functions below are security definer: they read recurrence_plans, package_items, recurrence_series and services, which the
-- owner (or a professional) updating a service has no grant on, so as invoker the update failed with "permission denied for table recurrence_plans".
-- ...and a service already in an active plan, package or recurring series cannot become one.
create function public.guard_price_on_request_flag()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
begin
  if new.price_on_request and not old.price_on_request and (
    exists (select 1 from public.recurrence_plans p where p.service_id = new.id and p.active)
    or exists (select 1 from public.package_items i join public.packages pk on pk.id = i.package_id where i.service_id = new.id and pk.active)
    or exists (
      select 1 from public.recurrence_series rs join public.professional_services ps on ps.id = rs.professional_service_id and ps.shop_id = rs.shop_id
      where ps.service_id = new.id and rs.active
    )
  ) then
    raise exception using errcode = 'P0056', message = 'SERVICE_PRICE_LOCKED';
  end if;

  return new;
end;
$$;

create trigger services_price_on_request_guard
  before update of price_on_request on public.services
  for each row
  execute function public.guard_price_on_request_flag();

-- A professional's own price is ignored for a price-on-request service: it is cleared when the flag goes on and never stored while it is on,
-- so every list that resolves a service's price shows "no price" (null) for it.
create function public.clear_price_override_for_price_on_request()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
begin
  if new.price_override_cents is not null and exists (select 1 from public.services s where s.id = new.service_id and s.price_on_request) then
    new.price_override_cents := null;
  end if;

  return new;
end;
$$;

create trigger professional_services_price_on_request
  before insert or update of price_override_cents on public.professional_services
  for each row
  execute function public.clear_price_override_for_price_on_request();

create function public.clear_overrides_when_price_on_request()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
begin
  update public.professional_services set price_override_cents = null where service_id = new.id and price_override_cents is not null;

  return new;
end;
$$;

create trigger services_clear_overrides
  after update of price_on_request on public.services
  for each row
  when (new.price_on_request and not old.price_on_request)
  execute function public.clear_overrides_when_price_on_request();

-- ---------------------------------------------------------------- reads and notifications carry the flag
drop function public.list_owner_agenda(uuid, date, date, integer, integer);
CREATE FUNCTION public.list_owner_agenda(target_shop_id uuid, range_start date, range_end date, page_limit integer DEFAULT 100, page_offset integer DEFAULT 0)
 RETURNS TABLE(id uuid, shop_id uuid, professional_id uuid, customer_id uuid, professional_service_id uuid, service_id uuid, starts_at timestamp with time zone, ends_at timestamp with time zone, occupied_until timestamp with time zone, status appointment_status, source appointment_source, notes text, service_name_snapshot text, service_duration_minutes_snapshot integer, service_price_cents_snapshot integer, professional_buffer_minutes_snapshot integer, created_at timestamp with time zone, updated_at timestamp with time zone, professional_name text, customer_name text, customer_phone text, package_name text, customer_package_id uuid, package_paid boolean, package_completed_before integer, price_on_request boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
declare
  target_timezone text;
begin
  if auth.uid() is null or not public.is_shop_owner(target_shop_id) then
    raise exception using errcode = 'P0010', message = 'APPOINTMENT_FORBIDDEN';
  end if;

  if range_end < range_start
    or range_end - range_start > 31
    or page_limit not between 1 and 100
    or page_offset < 0
  then
    raise exception using errcode = 'P0014', message = 'AGENDA_INVALID_RANGE';
  end if;

  select shops.timezone
  into target_timezone
  from public.shops
  where shops.id = target_shop_id;

  return query
  select
    appointments.id,
    appointments.shop_id,
    appointments.professional_id,
    appointments.customer_id,
    appointments.professional_service_id,
    appointments.service_id,
    appointments.starts_at,
    appointments.ends_at,
    appointments.occupied_until,
    appointments.status,
    appointments.source,
    appointments.notes,
    appointments.service_name_snapshot,
    appointments.service_duration_minutes_snapshot,
    appointments.service_price_cents_snapshot,
    appointments.professional_buffer_minutes_snapshot,
    appointments.created_at,
    appointments.updated_at,
    professionals.name,
    customers.full_name,
    customers.phone,
    cp.name,
    cp.id,
    (cp.paid_at is not null),
    case when cp.id is null then 0 else (
      select count(*)::integer from public.appointments done
      join public.customer_package_items done_item on done_item.id = done.customer_package_item_id
      where done_item.customer_package_id = cp.id and done.status = 'completed' and done.id <> appointments.id
    ) end,
    appointments.price_on_request
  from public.appointments
  join public.professionals
    on professionals.id = appointments.professional_id
   and professionals.shop_id = appointments.shop_id
  join public.customers
    on customers.id = appointments.customer_id
   and customers.shop_id = appointments.shop_id
  left join public.customer_package_items cpi on cpi.id = appointments.customer_package_item_id
  left join public.customer_packages cp on cp.id = cpi.customer_package_id
  where appointments.shop_id = target_shop_id
    and appointments.starts_at >= range_start::timestamp at time zone target_timezone
    and appointments.starts_at < (range_end + 1)::timestamp at time zone target_timezone
  order by appointments.starts_at, appointments.id
  limit page_limit
  offset page_offset;
end;
$function$;

revoke all on function public.list_owner_agenda(uuid, date, date, integer, integer) from public, anon;
grant execute on function public.list_owner_agenda(uuid, date, date, integer, integer) to authenticated;

drop function public.list_my_professional_agenda(date, date, integer, integer);
CREATE FUNCTION public.list_my_professional_agenda(range_start date, range_end date, page_limit integer DEFAULT 100, page_offset integer DEFAULT 0)
 RETURNS TABLE(id uuid, shop_id uuid, professional_id uuid, customer_id uuid, professional_service_id uuid, service_id uuid, starts_at timestamp with time zone, ends_at timestamp with time zone, occupied_until timestamp with time zone, status appointment_status, source appointment_source, notes text, service_name_snapshot text, service_duration_minutes_snapshot integer, service_price_cents_snapshot integer, professional_buffer_minutes_snapshot integer, created_at timestamp with time zone, updated_at timestamp with time zone, professional_name text, customer_name text, customer_phone text, package_name text, customer_package_id uuid, package_paid boolean, package_completed_before integer, price_on_request boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
declare
  my_professional_id uuid;
  my_shop_id uuid;
  target_timezone text;
begin
  select professionals.id, professionals.shop_id
  into my_professional_id, my_shop_id
  from public.professionals
  where professionals.user_id = auth.uid() and professionals.active;

  if my_professional_id is null then
    raise exception using errcode = 'P0019', message = 'PROFESSIONAL_NOT_LINKED';
  end if;

  if range_end < range_start
    or range_end - range_start > 31
    or page_limit not between 1 and 100
    or page_offset < 0
  then
    raise exception using errcode = 'P0014', message = 'AGENDA_INVALID_RANGE';
  end if;

  select shops.timezone into target_timezone
  from public.shops
  where shops.id = my_shop_id;

  return query
  select
    appointments.id,
    appointments.shop_id,
    appointments.professional_id,
    appointments.customer_id,
    appointments.professional_service_id,
    appointments.service_id,
    appointments.starts_at,
    appointments.ends_at,
    appointments.occupied_until,
    appointments.status,
    appointments.source,
    appointments.notes,
    appointments.service_name_snapshot,
    appointments.service_duration_minutes_snapshot,
    appointments.service_price_cents_snapshot,
    appointments.professional_buffer_minutes_snapshot,
    appointments.created_at,
    appointments.updated_at,
    professionals.name,
    customers.full_name,
    -- The professional's own clients: the same data the Clients tab shows.
    customers.phone,
    cp.name,
    cp.id,
    (cp.paid_at is not null),
    case when cp.id is null then 0 else (
      select count(*)::integer from public.appointments done
      join public.customer_package_items done_item on done_item.id = done.customer_package_item_id
      where done_item.customer_package_id = cp.id and done.status = 'completed' and done.id <> appointments.id
    ) end,
    appointments.price_on_request
  from public.appointments
  join public.professionals
    on professionals.id = appointments.professional_id
   and professionals.shop_id = appointments.shop_id
  join public.customers
    on customers.id = appointments.customer_id
   and customers.shop_id = appointments.shop_id
  left join public.customer_package_items cpi on cpi.id = appointments.customer_package_item_id
  left join public.customer_packages cp on cp.id = cpi.customer_package_id
  where appointments.professional_id = my_professional_id
    and appointments.starts_at >= range_start::timestamp at time zone target_timezone
    and appointments.starts_at < (range_end + 1)::timestamp at time zone target_timezone
  order by appointments.starts_at, appointments.id
  limit page_limit
  offset page_offset;
end;
$function$;

revoke all on function public.list_my_professional_agenda(date, date, integer, integer) from public, anon;
grant execute on function public.list_my_professional_agenda(date, date, integer, integer) to authenticated;

create or replace function public.add_inbox_notification(target_user uuid, target_kind text, appt appointments, key_suffix text DEFAULT ''::text, push_event text DEFAULT NULL::text)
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
$function$;

