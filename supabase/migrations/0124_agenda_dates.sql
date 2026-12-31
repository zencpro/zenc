-- Distinct local dates with at least one non-cancelled appointment inside [range_start, range_end] (up to 366 days).
-- target_shop is null -> the caller's own active professional row (removed/inactive gets 0 rows).
-- target_shop is not null -> the whole business, owners and partners only via is_shop_owner.
create or replace function public.list_agenda_dates(target_shop uuid, range_start date, range_end date)
returns setof date
language plpgsql
stable
security definer
set search_path = pg_catalog, public, pg_temp
as $function$
declare
  my_professional_id uuid;
  target_timezone text;
begin
  if auth.uid() is null then
    raise exception using errcode = 'P0010', message = 'APPOINTMENT_FORBIDDEN';
  end if;

  if range_start is null or range_end is null or range_end < range_start or (range_end - range_start) >= 366 then
    raise exception using errcode = 'P0014', message = 'AGENDA_INVALID_RANGE';
  end if;

  if target_shop is null then
    select p.id, s.timezone
    into my_professional_id, target_timezone
    from public.professionals p
    join public.shops s on s.id = p.shop_id
    where p.user_id = auth.uid() and p.active
    limit 1;

    if my_professional_id is null then
      return;
    end if;

    return query
    select distinct (a.starts_at at time zone target_timezone)::date
    from public.appointments a
    where a.professional_id = my_professional_id
      and a.status <> 'cancelled'
      and a.starts_at >= range_start::timestamp at time zone target_timezone
      and a.starts_at < (range_end + 1)::timestamp at time zone target_timezone
    order by 1;
    return; -- `return query` does not leave the function
  end if;

  if not coalesce(public.is_shop_owner(target_shop), false) then
    raise exception using errcode = 'P0010', message = 'APPOINTMENT_FORBIDDEN';
  end if;

  select s.timezone into target_timezone from public.shops s where s.id = target_shop;
  if target_timezone is null then
    return;
  end if;

  return query
  select distinct (a.starts_at at time zone target_timezone)::date
  from public.appointments a
  where a.shop_id = target_shop
    and a.status <> 'cancelled'
    and a.starts_at >= range_start::timestamp at time zone target_timezone
    and a.starts_at < (range_end + 1)::timestamp at time zone target_timezone
  order by 1;
end;
$function$;

revoke all on function public.list_agenda_dates(uuid, date, date) from public, anon;
grant execute on function public.list_agenda_dates(uuid, date, date) to authenticated;
