-- Staff override, part 1: an appointment a staff member confirmed on top of another leaves the occupancy exclusion (so two customers still can
-- never double-book), and the opening/block logic of get_available_slots becomes shared helpers that explain WHY a window is not free.

alter table public.appointments add column overlap_allowed boolean not null default false;

-- Recreating the constraint rebuilds its GiST index under an ACCESS EXCLUSIVE lock on appointments: seconds, with the few businesses in production.
alter table public.appointments drop constraint appointments_active_professional_occupancy;
alter table public.appointments add constraint appointments_active_professional_occupancy
  exclude using gist (professional_id with =, tstzrange(starts_at, occupied_until, '[)') with &&)
  where (status in ('scheduled', 'confirmed') and not overlap_allowed);

-- The day's merged openings (working periods + opening overrides) of a professional, in shop-local time.
create function public.professional_raw_openings(p_professional_id uuid, p_local_date date)
returns tsmultirange
language sql
stable
security definer
set search_path = pg_catalog, public, pg_temp
as $$
  select coalesce(range_agg(openings.opening_range), '{}'::tsmultirange)
  from (
    select tsrange(p_local_date + wp.start_time, p_local_date + wp.end_time, '[)') as opening_range
    from public.professionals p
    join public.working_periods wp on wp.shop_id = p.shop_id and wp.professional_id = p.id
    where p.id = p_professional_id and wp.weekday = extract(isodow from p_local_date)::smallint
    union all
    select tsrange(p_local_date + so.start_time, p_local_date + so.end_time, '[)')
    from public.professionals p
    join public.schedule_overrides so on so.shop_id = p.shop_id and so.professional_id = p.id
    where p.id = p_professional_id and so.local_date = p_local_date and so.kind = 'opening'
  ) openings
$$;

-- The day's blocks: block overrides (the whole day when they have no times) and the professional's daily lunch.
create function public.professional_block_ranges(p_professional_id uuid, p_local_date date)
returns tsmultirange
language sql
stable
security definer
set search_path = pg_catalog, public, pg_temp
as $$
  select coalesce(range_agg(blocks.block_range), '{}'::tsmultirange)
  from (
    select case
      when so.start_time is null then tsrange(p_local_date::timestamp, (p_local_date + 1)::timestamp, '[)')
      else tsrange(p_local_date + so.start_time, p_local_date + so.end_time, '[)')
    end as block_range
    from public.professionals p
    join public.schedule_overrides so on so.shop_id = p.shop_id and so.professional_id = p.id
    where p.id = p_professional_id and so.local_date = p_local_date and so.kind = 'block'
    union all
    select tsrange(p_local_date + p.lunch_start, p_local_date + p.lunch_end, '[)')
    from public.professionals p
    where p.id = p_professional_id and p.lunch_start is not null
  ) blocks
$$;

create function public.professional_open_ranges(p_professional_id uuid, p_local_date date)
returns tsmultirange
language sql
stable
security definer
set search_path = pg_catalog, public, pg_temp
as $$
  select public.professional_raw_openings(p_professional_id, p_local_date) - public.professional_block_ranges(p_professional_id, p_local_date)
$$;

-- Why the window [p_starts_at, p_occupied_until) is not a free booking, in a fixed order: occupied (an active appointment overlaps it; the
-- appointment named in p_exclude_appointment_id does not count), blocked (a block or the lunch touches it), closed_day (no hours that day at
-- all), outside_hours (the day has hours but the window is not inside one). Empty: it is free. Internal: the RPCs call it, nobody else.
create function public.booking_blockers(
  p_professional_id uuid,
  p_starts_at timestamptz,
  p_ends_at timestamptz,
  p_occupied_until timestamptz,
  p_exclude_appointment_id uuid default null
)
returns text[]
language plpgsql
stable
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  tz text;
  local_start timestamp;
  local_end timestamp;
  local_day date;
  window_range tsrange;
  reasons text[] := '{}';
begin
  select s.timezone into tz
  from public.professionals p join public.shops s on s.id = p.shop_id
  where p.id = p_professional_id;

  local_start := p_starts_at at time zone tz;
  local_end := p_occupied_until at time zone tz;
  local_day := local_start::date;
  window_range := tsrange(local_start, local_end, '[)');

  if exists (
    select 1 from public.appointments a
    where a.professional_id = p_professional_id
      and a.status in ('scheduled', 'confirmed')
      and (p_exclude_appointment_id is null or a.id <> p_exclude_appointment_id)
      and tstzrange(p_starts_at, p_occupied_until, '[)') && tstzrange(a.starts_at, a.occupied_until, '[)')
  ) then
    reasons := array_append(reasons, 'occupied');
  end if;

  if isempty(public.professional_raw_openings(p_professional_id, local_day)) then
    return array_append(reasons, 'closed_day');
  end if;
  if tsmultirange(window_range) && public.professional_block_ranges(p_professional_id, local_day) then
    return array_append(reasons, 'blocked');
  end if;
  if not (tsmultirange(window_range) <@ public.professional_open_ranges(p_professional_id, local_day)) then
    reasons := array_append(reasons, 'outside_hours');
  end if;

  return reasons;
end;
$$;

revoke all on function public.professional_raw_openings(uuid, date), public.professional_block_ranges(uuid, date),
  public.professional_open_ranges(uuid, date), public.booking_blockers(uuid, timestamptz, timestamptz, timestamptz, uuid)
  from public, anon, authenticated;
-- get_available_slots is a security definer owned by the same role, so it can call them.

create or replace function public.get_available_slots(professional_id uuid, local_date date, professional_service_id uuid, p_duration_minutes integer DEFAULT NULL::integer, p_exclude_appointment_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(local_date date, local_time time without time zone, starts_at timestamp with time zone, ends_at timestamp with time zone)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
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
  opening_bounds as (
    select
      lower(effective.opening_range) as local_starts_at,
      upper(effective.opening_range) as local_ends_at
    from target
    cross join lateral unnest(public.professional_open_ranges(target.professional_id, $2)) as effective(opening_range)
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
$function$;
