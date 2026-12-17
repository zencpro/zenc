-- Staff override, part 5: the staff time step tells "the start is inside an appointment" (occupied, with who) apart from "the start is free but the
-- service would run into the next appointment" (touches_at = that appointment's start). The return type changes, so the function is recreated.
drop function public.list_staff_day_slots(uuid, date, uuid, integer, uuid);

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
  occupant_first_name text,
  touches_at timestamptz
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
    taken.first_name,
    case when taken.n = 0 then taken.next_start end
  from slots
  cross join lateral (
    select
      count(*) filter (where a.starts_at <= slots.slot_start and a.occupied_until > slots.slot_start) as n,
      (array_agg(split_part(c.full_name, ' ', 1) order by a.starts_at) filter (where a.starts_at <= slots.slot_start and a.occupied_until > slots.slot_start))[1] as first_name,
      min(a.starts_at) filter (where a.starts_at > slots.slot_start) as next_start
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

revoke all on function public.list_staff_day_slots(uuid, date, uuid, integer, uuid) from public, anon;
grant execute on function public.list_staff_day_slots(uuid, date, uuid, integer, uuid) to authenticated;
