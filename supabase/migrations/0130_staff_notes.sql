-- What staff write on a booking stays with the staff. It was in appointments.notes, which the customer of the booking may read
-- (docs/superpowers/specs/2027-01-01-staff-notes-design.md).
create table public.appointment_staff_notes (
  appointment_id uuid primary key references public.appointments (id) on delete cascade,
  note text not null check (char_length(note) <= 500)
);

-- No policy and no grant: only the functions below reach it.
alter table public.appointment_staff_notes enable row level security;
revoke all on public.appointment_staff_notes from public, anon, authenticated;

-- The notes written until now. Nothing about the booking changes, so its triggers (notices, checks) have nothing to do here.
insert into public.appointment_staff_notes (appointment_id, note)
select id, notes from public.appointments where source <> 'customer' and notes is not null;

alter table public.appointments disable trigger user;
update public.appointments set notes = null where source <> 'customer' and notes is not null;
alter table public.appointments enable trigger user;

-- The only writer.
CREATE OR REPLACE FUNCTION public.book_appointment_internal(target_professional_service_id uuid, target_customer_id uuid, target_starts_at timestamp with time zone, target_source appointment_source, target_notes text, target_special_price_cents integer DEFAULT NULL::integer, target_recurrence_series_id uuid DEFAULT NULL::uuid, target_recurrence_occurrence_date date DEFAULT NULL::date, target_package_item_id uuid DEFAULT NULL::uuid, target_package_price_cents integer DEFAULT NULL::integer, target_agreed_price_cents integer DEFAULT NULL::integer, target_duration_minutes integer DEFAULT NULL::integer, target_override boolean DEFAULT false)
 RETURNS SETOF appointments
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
declare
  booked public.appointments%rowtype;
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
  -- Nobody books with themself as a customer (0.7).
  if target_source = 'customer' and exists (
    select 1 from public.professionals b
    where b.id = target.professional_id and b.user_id = target.customer_user_id
  ) then
    raise exception using errcode = 'P0073', message = 'SELF_BOOKING_NOT_ALLOWED';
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

  -- Customer bookings enforce the daily limit even for owners (0.8).
  if target_source = 'customer' and exists (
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
      'scheduled', target_source, case when target_source = 'customer' then nullif(btrim(target_notes), '') end,
      target.service_name, appointment_duration,
      appointment_price, target.buffer_minutes,
      target_recurrence_series_id, target_recurrence_occurrence_date, target_package_item_id, target.price_on_request, target_override and 'occupied' = any(blockers)
    ) returning * into booked;
  exception when exclusion_violation then
    raise exception using errcode = 'P0001', message = 'SLOT_UNAVAILABLE';
  end;

  -- The customer may read the booking; what the staff wrote stays out of it.
  if target_source <> 'customer' and nullif(btrim(target_notes), '') is not null then
    insert into public.appointment_staff_notes (appointment_id, note) values (booked.id, btrim(target_notes));
  end if;

  return next booked;
end;
$function$;

-- The two agendas of the staff: the note of the customer, or else the one of the staff.
CREATE OR REPLACE FUNCTION public.list_owner_agenda(target_shop_id uuid, range_start date, range_end date, page_limit integer DEFAULT 100, page_offset integer DEFAULT 0)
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
    coalesce(appointments.notes, (select n.note from public.appointment_staff_notes n where n.appointment_id = appointments.id)),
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

CREATE OR REPLACE FUNCTION public.list_my_professional_agenda(range_start date, range_end date, page_limit integer DEFAULT 100, page_offset integer DEFAULT 0)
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
    coalesce(appointments.notes, (select n.note from public.appointment_staff_notes n where n.appointment_id = appointments.id)),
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
