-- A customer requests a package: the package starts `pending` together with its first appointment (awaiting confirmation). The business confirming that
-- appointment activates the package (the validity counts from then); cancelling it while the package is pending ends the package.

create function public.request_package(
  target_package_id uuid,
  target_professional_service_id uuid,
  target_starts_at timestamptz,
  target_notes text default null
)
returns setof public.customer_packages
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  actor_id uuid := auth.uid();
  pkg public.packages%rowtype;
  customer_row record;
  service_row record;
  sold_id uuid;
  first_item uuid;
begin
  if actor_id is null then
    raise exception using errcode = 'P0008', message = 'BOOKING_FORBIDDEN';
  end if;

  select * into pkg from public.packages where id = target_package_id and active;
  if not found then
    raise exception using errcode = 'P0048', message = 'PACKAGE_NOT_AVAILABLE';
  end if;

  -- Only the customer of the calling user in the package's shop (staff and strangers have no such row).
  select c.id, c.active, sh.setup_completed_at
  into customer_row
  from public.customers c
  join public.shops sh on sh.id = c.shop_id
  where c.shop_id = pkg.shop_id and c.user_id = actor_id;

  if not found then
    raise exception using errcode = 'P0008', message = 'BOOKING_FORBIDDEN';
  end if;
  if not customer_row.active then
    raise exception using errcode = 'P0007', message = 'CUSTOMER_UNAVAILABLE';
  end if;
  if customer_row.setup_completed_at is null then
    raise exception using errcode = 'P0044', message = 'SHOP_NOT_READY';
  end if;

  select ps.service_id, ps.shop_id into service_row from public.professional_services ps where ps.id = target_professional_service_id;
  if not found or service_row.shop_id <> pkg.shop_id
    or not exists (select 1 from public.package_items i where i.package_id = pkg.id and i.service_id = service_row.service_id)
  then
    raise exception using errcode = 'P0048', message = 'PACKAGE_NOT_AVAILABLE';
  end if;

  begin
    insert into public.customer_packages (shop_id, customer_id, package_id, name, price_cents, validity_days, status, sold_by_user_id)
    values (pkg.shop_id, customer_row.id, pkg.id, pkg.name, pkg.price_cents, pkg.validity_days, 'pending', actor_id)
    returning id into sold_id;
  exception when unique_violation then
    raise exception using errcode = 'P0052', message = 'PACKAGE_REQUEST_DUPLICATE';
  end;

  insert into public.customer_package_items (customer_package_id, shop_id, service_id, quantity, item_total_cents, unit_share_cents)
  select sold_id, pkg.shop_id, t.service_id, t.quantity, t.item_total_cents, t.unit_share_cents
  from public.package_item_totals(
    pkg.price_cents,
    (select jsonb_agg(jsonb_build_object('service_id', s.id, 'name', s.name, 'price_cents', s.price_cents, 'quantity', i.quantity))
     from public.package_items i join public.services s on s.id = i.service_id and s.shop_id = i.shop_id where i.package_id = pkg.id)
  ) t;

  select i.id into first_item from public.customer_package_items i where i.customer_package_id = sold_id and i.service_id = service_row.service_id;

  perform public.book_appointment_internal(
    target_professional_service_id, customer_row.id, target_starts_at, 'customer', target_notes,
    null, null, null, first_item, public.package_item_price(first_item)
  );

  return query select * from public.customer_packages where id = sold_id;
end;
$$;

revoke all on function public.request_package(uuid, uuid, timestamptz, text) from public, anon;
grant execute on function public.request_package(uuid, uuid, timestamptz, text) to authenticated;

-- The 0088 trigger function with the two pending-package transitions added (the completion logic is unchanged).
create or replace function public.package_appointment_lifecycle()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  sold_package uuid;
  activated record;
begin
  if new.customer_package_item_id is null then
    return new;
  end if;

  select i.customer_package_id into sold_package from public.customer_package_items i where i.id = new.customer_package_item_id;

  -- Confirming the first appointment of a requested package activates it; the validity counts from now, in the shop's day.
  if new.status = 'confirmed' and old.status is distinct from 'confirmed' then
    update public.customer_packages cp
    set status = 'active', activated_at = clock_timestamp(), updated_at = clock_timestamp(),
        expires_on = case when cp.validity_days is null then null else (clock_timestamp() at time zone sh.timezone)::date + cp.validity_days end
    from public.shops sh
    where cp.id = sold_package and cp.status = 'pending' and sh.id = cp.shop_id
    returning cp.id, cp.name, cp.shop_id, cp.customer_id into activated;

    if found then
      perform public.add_inbox_event(
        (select c.user_id from public.customers c where c.id = activated.customer_id), activated.shop_id, 'package_activated',
        jsonb_build_object('package_name', activated.name, 'customer_package_id', activated.id), 'package:' || activated.id || ':activated', 'package.activated'
      );
    end if;
  end if;

  -- Cancelling the first appointment while the package is pending ends the package (only the normal appointment notice goes out).
  if new.status = 'cancelled' and old.status is distinct from 'cancelled' and coalesce(current_setting('zenc.rescheduling', true), 'off') <> 'on' then
    update public.customer_packages
    set status = 'ended', ended_at = clock_timestamp(), ended_by = auth.uid(), updated_at = clock_timestamp()
    where id = sold_package and status = 'pending';
  end if;

  if new.status = 'completed' and old.status is distinct from 'completed' then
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

-- reschedule_appointment (the 0088 body) marks its temporary cancellation, so rescheduling a pending package's first appointment does not end it.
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

  -- The cancellation below is only a way to free the slot while it is checked: the package trigger must not treat it as a real one.
  perform set_config('zenc.rescheduling', 'on', true);
  update public.appointments
  set status = 'cancelled', updated_at = clock_timestamp()
  where id = target.id;
  perform set_config('zenc.rescheduling', 'off', true);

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
