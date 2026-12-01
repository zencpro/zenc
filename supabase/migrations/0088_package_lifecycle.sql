-- Package lifecycle: completion, the reschedule rule, paid / unpaid, ending, expiry.

-- Units of an item still open: quantity minus the appointments that count (scheduled, confirmed, completed). Cancelled and no-show ones do not,
-- which is what reopens an item after a no-show.
create function public.package_item_remaining(target_item_id uuid)
returns integer
language sql
stable
security definer
set search_path = pg_catalog, public, pg_temp
as $$
  select i.quantity - (
    select count(*)::integer from public.appointments a
    where a.customer_package_item_id = i.id and a.status in ('scheduled', 'confirmed', 'completed')
  )
  from public.customer_package_items i
  where i.id = target_item_id;
$$;

revoke all on function public.package_item_remaining(uuid) from public, anon, authenticated;

-- One place for the side effects of appointment status changes, so every path (owner, professional, customer, direct updates) is covered.
-- A package completes when every item has `quantity` completed appointments (and only an active package completes).
create function public.package_appointment_lifecycle()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  sold_package uuid;
begin
  if new.customer_package_item_id is null then
    return new;
  end if;

  if new.status = 'completed' and old.status is distinct from 'completed' then
    select i.customer_package_id into sold_package from public.customer_package_items i where i.id = new.customer_package_item_id;

    update public.customer_packages cp
    set status = 'completed', updated_at = clock_timestamp()
    where cp.id = sold_package and cp.status = 'active'
      and not exists (
        select 1 from public.customer_package_items i
        where i.customer_package_id = cp.id
          and (select count(*) from public.appointments a where a.customer_package_item_id = i.id and a.status = 'completed') < i.quantity
      );
  end if;

  return new;
end;
$$;

create trigger appointments_package_lifecycle
  after update of status on public.appointments
  for each row
  when (old.status is distinct from new.status and new.customer_package_item_id is not null)
  execute function public.package_appointment_lifecycle();

-- Mark a package paid / unpaid: owner only.
create function public.set_package_paid(target_customer_package_id uuid, target_paid boolean)
returns setof public.customer_packages
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  owner_shop uuid;
begin
  select shop_id into owner_shop from public.customer_packages where id = target_customer_package_id;
  if owner_shop is null or not public.is_shop_owner(owner_shop) then
    raise exception using errcode = 'P0051', message = 'PACKAGE_FORBIDDEN';
  end if;

  return query
  update public.customer_packages
  set paid_at = case when coalesce(target_paid, false) then coalesce(paid_at, clock_timestamp()) end, updated_at = clock_timestamp()
  where id = target_customer_package_id
  returning *;
end;
$$;

-- End a package (owner only; active or pending): the open items are lost and its future appointments are cancelled through a plain status
-- update, so the usual appointment notifications go out.
create function public.end_package(target_customer_package_id uuid)
returns setof public.customer_packages
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  pkg public.customer_packages%rowtype;
begin
  select * into pkg from public.customer_packages where id = target_customer_package_id for update;
  if not found or not public.is_shop_owner(pkg.shop_id) then
    raise exception using errcode = 'P0051', message = 'PACKAGE_FORBIDDEN';
  end if;
  if pkg.status not in ('active', 'pending') then
    raise exception using errcode = 'P0048', message = 'PACKAGE_NOT_AVAILABLE';
  end if;

  update public.customer_packages
  set status = 'ended', ended_at = clock_timestamp(), ended_by = auth.uid(), updated_at = clock_timestamp()
  where id = pkg.id;

  update public.appointments a
  set status = 'cancelled', updated_at = clock_timestamp()
  from public.customer_package_items i
  where i.customer_package_id = pkg.id and a.customer_package_item_id = i.id
    and a.status in ('scheduled', 'confirmed') and a.starts_at > clock_timestamp();

  return query select * from public.customer_packages where id = pkg.id;
end;
$$;

-- Daily job: an active package whose last valid day (in the shop's time zone) has passed becomes expired. Appointments already booked stay.
create function public.expire_packages()
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  expired_count integer;
begin
  update public.customer_packages cp
  set status = 'expired', updated_at = clock_timestamp()
  from public.shops sh
  where sh.id = cp.shop_id and cp.status = 'active' and cp.expires_on is not null
    and cp.expires_on < (clock_timestamp() at time zone sh.timezone)::date;

  get diagnostics expired_count = row_count;
  return expired_count;
end;
$$;

revoke all on function public.expire_packages() from public, anon, authenticated;
revoke all on function public.set_package_paid(uuid, boolean), public.end_package(uuid) from public, anon;
grant execute on function public.set_package_paid(uuid, boolean), public.end_package(uuid) to authenticated;

do $schedule$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    execute 'create extension if not exists pg_cron with schema extensions';
    if to_regnamespace('cron') is not null then
      execute $sql$select cron.schedule('zenc-expire-packages', '30 3 * * *', 'select public.expire_packages();')$sql$;
    end if;
  end if;
end
$schedule$;

-- reschedule_appointment: the validity rule (the rest of the body is unchanged).
create or replace function public.reschedule_appointment(appointment_id uuid, new_starts_at timestamp with time zone)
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

  update public.appointments
  set status = 'cancelled', updated_at = clock_timestamp()
  where id = target.id;

  if not exists (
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
      updated_at = clock_timestamp()
    where id = target.id
    returning *;
  exception
    when exclusion_violation then
      raise exception using errcode = 'P0001', message = 'SLOT_UNAVAILABLE';
  end;
end;
$function$;
