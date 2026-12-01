-- How far ahead the agenda is open, per business (default 30 days, 1..365). One rule for everyone: customers, the owner and professionals,
-- booking and rescheduling. It is enforced where every path ends, a trigger on appointments, so book_appointment, book_appointment_internal,
-- professional_book_new_customer, reschedule_appointment and any future path are covered without redefining those functions.

alter table public.shops add column booking_window_days smallint not null default 30 check (booking_window_days between 1 and 365);

-- Readable where the shop is read for booking; only the owner can change it (the shops_update_owner policy limits the rows).
grant select (booking_window_days) on table public.shops to anon, authenticated;
grant update (booking_window_days) on table public.shops to authenticated;

create function public.enforce_booking_window()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  shop_row record;
begin
  -- Not limited: plan (recurrence) materialization keeps its own horizon, closed statuses, jobs without a user, and changes that keep an
  -- already booked time (confirming or editing an appointment that now lies beyond a lowered window).
  if new.source = 'recurrence' or new.status not in ('scheduled', 'confirmed') or auth.uid() is null then
    return new;
  end if;
  if tg_op = 'UPDATE' and new.starts_at = old.starts_at and old.status in ('scheduled', 'confirmed') then
    return new;
  end if;

  select s.booking_window_days, s.timezone into shop_row from public.shops s where s.id = new.shop_id;

  if (new.starts_at at time zone shop_row.timezone)::date > (clock_timestamp() at time zone shop_row.timezone)::date + shop_row.booking_window_days then
    raise exception using errcode = 'P0053', message = 'BOOKING_WINDOW_CLOSED';
  end if;

  return new;
end;
$$;

revoke all on function public.enforce_booking_window() from public, anon, authenticated;

create trigger appointments_booking_window
  before insert or update on public.appointments
  for each row
  execute function public.enforce_booking_window();

-- Owner only: how many active appointments of the shop start after `local today + window`, and that cut-off day (the warning before lowering).
create function public.count_appointments_beyond_window(p_shop_id uuid, p_window_days integer)
returns table (total integer, cutoff date)
language plpgsql
stable
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  shop_timezone text;
  cutoff_day date;
begin
  if auth.uid() is null or not public.is_shop_owner(p_shop_id) then
    raise exception using errcode = '42501', message = 'FORBIDDEN';
  end if;
  if p_window_days is null or p_window_days not between 1 and 365 then
    raise exception using errcode = 'P0053', message = 'BOOKING_WINDOW_CLOSED';
  end if;

  select s.timezone into shop_timezone from public.shops s where s.id = p_shop_id;
  cutoff_day := (clock_timestamp() at time zone shop_timezone)::date + p_window_days;

  return query
  select count(*)::integer, cutoff_day
  from public.appointments a
  where a.shop_id = p_shop_id and a.status in ('scheduled', 'confirmed') and (a.starts_at at time zone shop_timezone)::date > cutoff_day;
end;
$$;

revoke all on function public.count_appointments_beyond_window(uuid, integer) from public, anon;
grant execute on function public.count_appointments_beyond_window(uuid, integer) to authenticated;
