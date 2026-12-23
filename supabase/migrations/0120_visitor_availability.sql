-- Visitor availability (0120): let anon read list_unavailable_dates clamped to today through the shop's booking window
-- (returning nothing for unfinished or self-booking-off shops), ignore duration/exclude overrides in get_available_slots for anon,
-- and revoke the unintended public/anon execute grant left on count_unread_notifications(uuid) by 0069.

create or replace function public.list_unavailable_dates(professional_id uuid, from_date date, to_date date)
returns setof date
language plpgsql
stable
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  target public.professionals%rowtype;
  shop_row record;
  eff_from date := from_date;
  eff_to date := to_date;
  local_today date;
begin
  if to_date < from_date then
    return;
  end if;

  if auth.uid() is not null and to_date - from_date > 120 then
    raise exception using errcode = 'P0043', message = 'UNAVAILABLE_DATES_RANGE_TOO_LARGE';
  end if;

  select * into target from public.professionals where professionals.id = professional_id and professionals.active;

  if not found then
    return;
  end if;

  if auth.uid() is null then
    select s.timezone, s.booking_window_days, s.setup_completed_at, s.self_booking_enabled
      into shop_row
      from public.shops s
      where s.id = target.shop_id;

    if not found or shop_row.setup_completed_at is null or not shop_row.self_booking_enabled then
      return;
    end if;

    local_today := (clock_timestamp() at time zone shop_row.timezone)::date;
    eff_from := greatest(from_date, local_today);
    eff_to := least(to_date, local_today + shop_row.booking_window_days);

    if eff_to < eff_from then
      return;
    end if;
  end if;

  return query
  select day::date
  from generate_series(eff_from::timestamp, eff_to::timestamp, interval '1 day') as day
  where isempty(
    coalesce(
      (
        select range_agg(openings.opening_range)
        from (
          select tsrange(day + working_periods.start_time, day + working_periods.end_time, '[)') as opening_range
          from public.working_periods
          where working_periods.shop_id = target.shop_id
            and working_periods.professional_id = target.id
            and working_periods.weekday = extract(isodow from day)::smallint
          union all
          select tsrange(day + schedule_overrides.start_time, day + schedule_overrides.end_time, '[)')
          from public.schedule_overrides
          where schedule_overrides.shop_id = target.shop_id
            and schedule_overrides.professional_id = target.id
            and schedule_overrides.local_date = day::date
            and schedule_overrides.kind = 'opening'
        ) as openings
      ),
      '{}'::tsmultirange
    )
    - coalesce(
      (
        select range_agg(blocks.block_range)
        from (
          select case
            when schedule_overrides.start_time is null then tsrange(day, day + interval '1 day', '[)')
            else tsrange(day + schedule_overrides.start_time, day + schedule_overrides.end_time, '[)')
          end as block_range
          from public.schedule_overrides
          where schedule_overrides.shop_id = target.shop_id
            and schedule_overrides.professional_id = target.id
            and schedule_overrides.local_date = day::date
            and schedule_overrides.kind = 'block'
          union all
          select tsrange(day + target.lunch_start, day + target.lunch_end, '[)')
          where target.lunch_start is not null
        ) as blocks
      ),
      '{}'::tsmultirange
    )
  )
  order by day;
end;
$$;

revoke all on function public.list_unavailable_dates(uuid, date, date) from public;
grant execute on function public.list_unavailable_dates(uuid, date, date) to anon, authenticated;

revoke all on function public.count_unread_notifications(uuid) from public, anon;
grant execute on function public.count_unread_notifications(uuid) to authenticated;

create or replace function public.get_available_slots(
  professional_id uuid,
  local_date date,
  professional_service_id uuid,
  p_duration_minutes integer default null::integer,
  p_exclude_appointment_id uuid default null::uuid
)
returns table(local_date date, local_time time without time zone, starts_at timestamp with time zone, ends_at timestamp with time zone)
language sql
stable
security definer
set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
  with target as (
    select
      professionals.id as professional_id,
      professionals.shop_id,
      shops.timezone,
      coalesce(
        case when auth.uid() is null then null else $4 end,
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
      and (auth.uid() is null or $5 is null or appointments.id <> $5)
      and tstzrange(
        slots.starts_at,
        slots.ends_at + slots.buffer_duration,
        '[)'
      ) && tstzrange(appointments.starts_at, appointments.occupied_until, '[)')
  )
  order by slots.local_time;
$function$;
