-- Staff override, part 4: what the staff time step reads. Both are security definer and answer only the owner/partners of the business and the
-- professional for their own agenda; the customer's availability (get_available_slots) is untouched.

-- The day's candidate times for one service: the free ones (the same rows get_available_slots gives) plus the ones that are free of hours and
-- blocks but taken by appointments, with who is there ("Ocupado · Ana" / "2 agendados").
create function public.list_staff_day_slots(
  target_professional_id uuid,
  target_date date,
  target_professional_service_id uuid,
  p_duration_minutes integer default null,
  p_exclude_appointment_id uuid default null
)
returns table (
  local_date date,
  local_time time,
  starts_at timestamptz,
  ends_at timestamptz,
  occupied boolean,
  occupant_count integer,
  occupant_first_name text
)
language plpgsql
stable
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  target_shop uuid;
begin
  select p.shop_id into target_shop from public.professionals p where p.id = $1;
  if target_shop is null or auth.uid() is null
     or not (public.is_shop_owner(target_shop) or public.is_own_professional($1)) then
    raise exception using errcode = '42501', message = 'FORBIDDEN';
  end if;

  return query
  with target as (
    select
      p.id as pid,
      sh.timezone as tz,
      coalesce($4, ps.duration_override_minutes, s.duration_minutes) * interval '1 minute' as dur,
      p.buffer_minutes * interval '1 minute' as buf
    from public.professional_services ps
    join public.professionals p on p.id = ps.professional_id and p.shop_id = ps.shop_id
    join public.services s on s.id = ps.service_id and s.shop_id = ps.shop_id
    join public.shops sh on sh.id = p.shop_id
    where ps.id = $3 and p.id = $1 and ps.active and p.active and s.active
  ),
  bounds as (
    select lower(r.opening_range) as ls, upper(r.opening_range) as le
    from target
    cross join lateral unnest(public.professional_open_ranges(target.pid, $2)) as r(opening_range)
  ),
  candidates as (
    select distinct c.local_starts_at
    from target
    join bounds on true
    cross join lateral generate_series(
      date_trunc('day', bounds.ls) + ceil(extract(epoch from bounds.ls - date_trunc('day', bounds.ls)) / 900.0) * interval '15 minutes',
      bounds.le - target.dur - target.buf,
      interval '15 minutes'
    ) as c(local_starts_at)
  ),
  slots as (
    select
      candidates.local_starts_at::time as slot_time,
      candidates.local_starts_at at time zone target.tz as slot_start,
      candidates.local_starts_at at time zone target.tz + target.dur as slot_end,
      target.buf as slot_buf
    from candidates cross join target
  )
  select
    $2,
    slots.slot_time,
    slots.slot_start,
    slots.slot_end,
    taken.n > 0,
    taken.n::integer,
    taken.first_name
  from slots
  cross join lateral (
    select count(*) as n, (array_agg(split_part(c.full_name, ' ', 1) order by a.starts_at))[1] as first_name
    from public.appointments a
    join public.customers c on c.id = a.customer_id
    where a.professional_id = $1
      and a.status in ('scheduled', 'confirmed')
      and ($5 is null or a.id <> $5)
      and tstzrange(slots.slot_start, slots.slot_end + slots.slot_buf, '[)') && tstzrange(a.starts_at, a.occupied_until, '[)')
  ) taken
  order by slots.slot_time;
end;
$$;

-- Why a start time (any 5-minute mark, e.g. from "Outro horário") is not free for this service: the reasons of booking_blockers, empty when it
-- is free. A start off the 5-minute grid is refused like the booking itself would.
create function public.check_staff_booking(
  target_professional_id uuid,
  target_starts_at timestamptz,
  target_professional_service_id uuid,
  p_duration_minutes integer default null,
  p_exclude_appointment_id uuid default null
)
returns text[]
language plpgsql
stable
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  target_shop uuid;
  tz text;
  minutes integer;
  buffer integer;
  local_start timestamp;
begin
  select p.shop_id into target_shop from public.professionals p where p.id = $1;
  if target_shop is null or auth.uid() is null
     or not (public.is_shop_owner(target_shop) or public.is_own_professional($1)) then
    raise exception using errcode = '42501', message = 'FORBIDDEN';
  end if;

  select sh.timezone, coalesce($4, ps.duration_override_minutes, s.duration_minutes), p.buffer_minutes
  into tz, minutes, buffer
  from public.professional_services ps
  join public.professionals p on p.id = ps.professional_id and p.shop_id = ps.shop_id
  join public.services s on s.id = ps.service_id and s.shop_id = ps.shop_id
  join public.shops sh on sh.id = p.shop_id
  where ps.id = $3 and p.id = $1;
  if minutes is null then
    raise exception using errcode = 'P0004', message = 'SERVICE_UNAVAILABLE';
  end if;

  local_start := $2 at time zone tz;
  if extract(second from local_start) <> 0 or mod(extract(minute from local_start)::integer, 5) <> 0 then
    raise exception using errcode = 'P0009', message = 'INVALID_BOOKING_START';
  end if;

  return public.booking_blockers($1, $2, $2 + minutes * interval '1 minute', $2 + (minutes + buffer) * interval '1 minute', $5);
end;
$$;

revoke all on function public.list_staff_day_slots(uuid, date, uuid, integer, uuid), public.check_staff_booking(uuid, timestamptz, uuid, integer, uuid) from public, anon;
grant execute on function public.list_staff_day_slots(uuid, date, uuid, integer, uuid), public.check_staff_booking(uuid, timestamptz, uuid, integer, uuid) to authenticated;
