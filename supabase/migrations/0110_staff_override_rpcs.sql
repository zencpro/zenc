-- Staff override, part 2: the booking RPCs take target_override. Without it staff get P0065 BOOKING_NEEDS_CONFIRMATION (DETAIL = the reasons);
-- customers (and plans without the series flag) keep SLOT_UNAVAILABLE exactly as before.

drop function public.book_appointment_internal(uuid, uuid, timestamptz, appointment_source, text, integer, uuid, date, uuid, integer, integer, integer);
CREATE OR REPLACE FUNCTION public.book_appointment_internal(target_professional_service_id uuid, target_customer_id uuid, target_starts_at timestamp with time zone, target_source appointment_source, target_notes text, target_special_price_cents integer DEFAULT NULL::integer, target_recurrence_series_id uuid DEFAULT NULL::uuid, target_recurrence_occurrence_date date DEFAULT NULL::date, target_package_item_id uuid DEFAULT NULL::uuid, target_package_price_cents integer DEFAULT NULL::integer, target_agreed_price_cents integer DEFAULT NULL::integer, target_duration_minutes integer DEFAULT NULL::integer, target_override boolean DEFAULT false)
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
  blockers text[] := '{}';
  local_start timestamp;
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

  if target_override and not (target_source in ('owner', 'professional') or (target_source = 'recurrence' and owner_actor)) then
    raise exception using errcode = 'P0008', message = 'BOOKING_FORBIDDEN';
  end if;

  if target_override or target_source in ('owner', 'professional') then
    -- Staff: any start on a 5-minute mark of the shop's clock; the reasons say why the time is not free.
    local_start := target_starts_at at time zone target.timezone;
    if extract(second from local_start) <> 0 or mod(extract(minute from local_start)::integer, 5) <> 0 then
      raise exception using errcode = 'P0009', message = 'INVALID_BOOKING_START';
    end if;
    blockers := public.booking_blockers(
      target.professional_id, target_starts_at, target_starts_at + appointment_duration * interval '1 minute',
      target_starts_at + (appointment_duration + target.buffer_minutes) * interval '1 minute'
    );
    if cardinality(blockers) > 0 and not target_override then
      raise exception using errcode = 'P0065', message = 'BOOKING_NEEDS_CONFIRMATION', detail = array_to_string(blockers, ',');
    end if;
  elsif not exists (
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
      recurrence_series_id, recurrence_occurrence_date, customer_package_item_id, price_on_request, overlap_allowed
    ) values (
      target.shop_id, target.professional_id, target_customer_id, target_professional_service_id, target.service_id,
      target_starts_at,
      target_starts_at + appointment_duration * interval '1 minute',
      target_starts_at + (appointment_duration + target.buffer_minutes) * interval '1 minute',
      'scheduled', target_source, nullif(btrim(target_notes), ''),
      target.service_name, appointment_duration,
      appointment_price, target.buffer_minutes,
      target_recurrence_series_id, target_recurrence_occurrence_date, target_package_item_id, target.price_on_request, target_override and 'occupied' = any(blockers)
    ) returning *;
  exception when exclusion_violation then
    raise exception using errcode = 'P0001', message = 'SLOT_UNAVAILABLE';
  end;
end;
$function$;

drop function public.book_appointment(uuid, uuid, timestamptz, appointment_source, text, integer, integer);
CREATE OR REPLACE FUNCTION public.book_appointment(professional_service_id uuid, customer_id uuid, starts_at timestamp with time zone, source appointment_source, notes text DEFAULT NULL::text, target_price_cents integer DEFAULT NULL::integer, target_duration_minutes integer DEFAULT NULL::integer, target_override boolean DEFAULT false)
 RETURNS SETOF appointments
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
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
    professional_service_id, customer_id, starts_at, source, notes, null, null, null, null, null, target_price_cents, target_duration_minutes, target_override
  );
end;
$function$;
grant execute on function public.book_appointment(uuid, uuid, timestamptz, appointment_source, text, integer, integer, boolean) to authenticated;

drop function public.sell_package(uuid, uuid, uuid, timestamptz, text);
CREATE OR REPLACE FUNCTION public.sell_package(target_customer_id uuid, target_package_id uuid, target_professional_service_id uuid, target_starts_at timestamp with time zone, target_notes text DEFAULT NULL::text, target_override boolean DEFAULT false)
 RETURNS SETOF customer_packages
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
declare
  actor_id uuid := auth.uid();
  customer_row record;
  pkg public.packages%rowtype;
  service_row record;
  sold_id uuid;
  first_item uuid;
  booking_source public.appointment_source;
begin
  if actor_id is null then
    raise exception using errcode = 'P0008', message = 'BOOKING_FORBIDDEN';
  end if;

  select c.shop_id, c.active, sh.timezone, sh.setup_completed_at
  into customer_row
  from public.customers c
  join public.shops sh on sh.id = c.shop_id
  where c.id = target_customer_id;

  if not found or not customer_row.active then
    raise exception using errcode = 'P0007', message = 'CUSTOMER_UNAVAILABLE';
  end if;

  if public.is_shop_owner(customer_row.shop_id) then
    booking_source := 'owner';
  elsif public.is_shop_professional(customer_row.shop_id) then
    booking_source := 'professional';
  else
    raise exception using errcode = 'P0051', message = 'PACKAGE_FORBIDDEN';
  end if;

  if customer_row.setup_completed_at is null then
    raise exception using errcode = 'P0044', message = 'SHOP_NOT_READY';
  end if;

  select * into pkg from public.packages where id = target_package_id and shop_id = customer_row.shop_id and active;
  if not found then
    raise exception using errcode = 'P0048', message = 'PACKAGE_NOT_AVAILABLE';
  end if;

  select ps.service_id, ps.shop_id into service_row from public.professional_services ps where ps.id = target_professional_service_id;
  if not found or service_row.shop_id <> pkg.shop_id
    or not exists (select 1 from public.package_items i where i.package_id = pkg.id and i.service_id = service_row.service_id)
  then
    raise exception using errcode = 'P0048', message = 'PACKAGE_NOT_AVAILABLE';
  end if;

  insert into public.customer_packages (shop_id, customer_id, package_id, name, price_cents, validity_days, status, activated_at, expires_on, sold_by_user_id)
  values (
    pkg.shop_id, target_customer_id, pkg.id, pkg.name, pkg.price_cents, pkg.validity_days, 'active', clock_timestamp(),
    case when pkg.validity_days is null then null else (clock_timestamp() at time zone customer_row.timezone)::date + pkg.validity_days end,
    actor_id
  )
  returning id into sold_id;

  insert into public.customer_package_items (customer_package_id, shop_id, service_id, quantity, item_total_cents, unit_share_cents)
  select sold_id, pkg.shop_id, t.service_id, t.quantity, t.item_total_cents, t.unit_share_cents
  from public.package_item_totals(
    pkg.price_cents,
    (select jsonb_agg(jsonb_build_object('service_id', s.id, 'name', s.name, 'price_cents', s.price_cents, 'quantity', i.quantity))
     from public.package_items i join public.services s on s.id = i.service_id and s.shop_id = i.shop_id where i.package_id = pkg.id)
  ) t;

  select i.id into first_item from public.customer_package_items i where i.customer_package_id = sold_id and i.service_id = service_row.service_id;

  perform public.book_appointment_internal(
    target_professional_service_id, target_customer_id, target_starts_at, booking_source, target_notes,
    null, null, null, first_item, public.package_item_price(first_item), null, null, target_override
  );

  -- The customer (when they have an account) is told the package is active; the seller is never notified of their own sale.
  perform public.add_inbox_event(
    (select c.user_id from public.customers c where c.id = target_customer_id), pkg.shop_id, 'package_activated',
    jsonb_build_object('package_name', pkg.name, 'customer_package_id', sold_id), 'package:' || sold_id || ':activated', 'package.activated'
  );

  return query select * from public.customer_packages where id = sold_id;
end;
$function$;
grant execute on function public.sell_package(uuid, uuid, uuid, timestamptz, text, boolean) to authenticated;

drop function public.book_package_item(uuid, uuid, timestamptz, text);
CREATE OR REPLACE FUNCTION public.book_package_item(target_customer_package_id uuid, target_professional_service_id uuid, target_starts_at timestamp with time zone, target_notes text DEFAULT NULL::text, target_override boolean DEFAULT false)
 RETURNS SETOF appointments
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
declare
  actor_id uuid := auth.uid();
  pkg record;
  service_row record;
  item public.customer_package_items%rowtype;
  booking_source public.appointment_source;
  local_day date;
begin
  if actor_id is null then
    raise exception using errcode = 'P0008', message = 'BOOKING_FORBIDDEN';
  end if;

  -- The package row lock serializes the bookings of one package, so the remaining count below cannot be raced.
  select cp.*, c.user_id as customer_user_id, sh.timezone, sh.setup_completed_at
  into pkg
  from public.customer_packages cp
  join public.customers c on c.id = cp.customer_id and c.shop_id = cp.shop_id
  join public.shops sh on sh.id = cp.shop_id
  where cp.id = target_customer_package_id
  for update of cp;

  if not found then
    raise exception using errcode = 'P0048', message = 'PACKAGE_NOT_AVAILABLE';
  end if;

  select ps.id, ps.professional_id, ps.service_id, ps.shop_id
  into service_row
  from public.professional_services ps
  where ps.id = target_professional_service_id;

  if not found then
    raise exception using errcode = 'P0004', message = 'SERVICE_UNAVAILABLE';
  end if;

  if pkg.customer_user_id = actor_id then
    booking_source := 'customer';
  elsif public.is_shop_owner(pkg.shop_id) then
    booking_source := 'owner';
  elsif public.is_own_professional(service_row.professional_id) and service_row.shop_id = pkg.shop_id then
    booking_source := 'professional';
  else
    raise exception using errcode = 'P0008', message = 'BOOKING_FORBIDDEN';
  end if;

  if pkg.setup_completed_at is null then
    raise exception using errcode = 'P0044', message = 'SHOP_NOT_READY';
  end if;
  if pkg.status <> 'active' or service_row.shop_id <> pkg.shop_id then
    raise exception using errcode = 'P0048', message = 'PACKAGE_NOT_AVAILABLE';
  end if;

  select * into item from public.customer_package_items i where i.customer_package_id = pkg.id and i.service_id = service_row.service_id;
  if not found then
    raise exception using errcode = 'P0048', message = 'PACKAGE_NOT_AVAILABLE';
  end if;

  local_day := (target_starts_at at time zone pkg.timezone)::date;
  if pkg.expires_on is not null and local_day > pkg.expires_on then
    raise exception using errcode = 'P0050', message = 'PACKAGE_EXPIRED';
  end if;

  return query
  select * from public.book_appointment_internal(
    target_professional_service_id, pkg.customer_id, target_starts_at, booking_source, target_notes,
    null, null, null, item.id, public.package_item_price(item.id), null, null, target_override
  );
end;
$function$;
grant execute on function public.book_package_item(uuid, uuid, timestamptz, text, boolean) to authenticated;

-- New functions start with EXECUTE for PUBLIC: close it like the ones they replace (the internal one is never callable from the API).
revoke all on function public.book_appointment_internal(uuid, uuid, timestamptz, appointment_source, text, integer, uuid, date, uuid, integer, integer, integer, boolean) from public, anon, authenticated;
revoke all on function public.book_appointment(uuid, uuid, timestamptz, appointment_source, text, integer, integer, boolean) from public, anon;
revoke all on function public.sell_package(uuid, uuid, uuid, timestamptz, text, boolean) from public, anon;
revoke all on function public.book_package_item(uuid, uuid, timestamptz, text, boolean) from public, anon;
