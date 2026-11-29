-- Package reads (RPCs with role checks, like the other lists) and the package columns of both agendas.

-- Who may read the packages of a customer: the shop's owner, the shop's active professionals, and the customer themself.
create function public.can_view_customer_package(p_shop_id uuid, p_customer_id uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public, pg_temp
as $$
  select auth.uid() is not null and (
    public.is_shop_owner(p_shop_id)
    or public.is_shop_professional(p_shop_id)
    or exists (select 1 from public.customers c where c.id = p_customer_id and c.shop_id = p_shop_id and c.user_id = auth.uid())
  );
$$;

revoke all on function public.can_view_customer_package(uuid, uuid) from public, anon, authenticated;

-- Progress of each item: quantity, booked (scheduled, confirmed, completed), completed, remaining (the open units).
create function public.package_items_progress(p_customer_package_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = pg_catalog, public, pg_temp
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'item_id', i.id,
    'service_id', i.service_id,
    'service_name', s.name,
    'quantity', i.quantity,
    'booked', b.booked,
    'completed', b.completed,
    'remaining', i.quantity - b.booked
  ) order by s.name, i.id), '[]'::jsonb)
  from public.customer_package_items i
  join public.services s on s.id = i.service_id and s.shop_id = i.shop_id
  cross join lateral (
    select count(*) filter (where a.status in ('scheduled', 'confirmed', 'completed'))::integer as booked,
           count(*) filter (where a.status = 'completed')::integer as completed
    from public.appointments a where a.customer_package_item_id = i.id
  ) b
  where i.customer_package_id = p_customer_package_id;
$$;

revoke all on function public.package_items_progress(uuid) from public, anon, authenticated;

create function public.list_customer_packages(p_shop_id uuid, p_status public.package_status default null, p_customer_id uuid default null)
returns table (
  id uuid, customer_id uuid, customer_name text, package_id uuid, name text, price_cents integer, status public.package_status,
  paid_at timestamptz, activated_at timestamptz, expires_on date, no_show_count integer, remaining_total integer, total_units integer, items jsonb
)
language plpgsql
stable
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  staff boolean := public.is_shop_owner(p_shop_id) or public.is_shop_professional(p_shop_id);
begin
  if auth.uid() is null then
    return;
  end if;

  return query
  select cp.id, cp.customer_id, c.full_name, cp.package_id, cp.name, cp.price_cents, cp.status,
    -- Payment is the business's information: a customer's own list never carries it.
    case when staff then cp.paid_at end,
    cp.activated_at, cp.expires_on,
    (select count(*)::integer from public.appointments a join public.customer_package_items i on i.id = a.customer_package_item_id
      where i.customer_package_id = cp.id and a.status = 'no_show'),
    (select coalesce(sum(i.quantity), 0)::integer from public.customer_package_items i where i.customer_package_id = cp.id)
      - (select count(*)::integer from public.appointments a join public.customer_package_items i on i.id = a.customer_package_item_id
         where i.customer_package_id = cp.id and a.status in ('scheduled', 'confirmed', 'completed')),
    (select coalesce(sum(i.quantity), 0)::integer from public.customer_package_items i where i.customer_package_id = cp.id),
    public.package_items_progress(cp.id)
  from public.customer_packages cp
  join public.customers c on c.id = cp.customer_id and c.shop_id = cp.shop_id
  where cp.shop_id = p_shop_id
    and public.can_view_customer_package(cp.shop_id, cp.customer_id)
    and (p_status is null or cp.status = p_status)
    and (p_customer_id is null or cp.customer_id = p_customer_id)
  order by cp.created_at desc, cp.id;
end;
$$;

create function public.get_customer_package(target_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  cp public.customer_packages%rowtype;
  staff boolean;
begin
  select * into cp from public.customer_packages where id = target_id;
  if not found or not public.can_view_customer_package(cp.shop_id, cp.customer_id) then
    raise exception using errcode = 'P0048', message = 'PACKAGE_NOT_AVAILABLE';
  end if;
  staff := public.is_shop_owner(cp.shop_id) or public.is_shop_professional(cp.shop_id);

  return jsonb_build_object(
    'id', cp.id, 'customer_id', cp.customer_id,
    'customer_name', (select c.full_name from public.customers c where c.id = cp.customer_id and c.shop_id = cp.shop_id),
    'package_id', cp.package_id, 'name', cp.name, 'price_cents', cp.price_cents, 'status', cp.status,
    'paid_at', case when staff then cp.paid_at end,
    'activated_at', cp.activated_at, 'expires_on', cp.expires_on, 'validity_days', cp.validity_days,
    'items', public.package_items_progress(cp.id),
    'appointments', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', a.id, 'starts_at', a.starts_at, 'status', a.status, 'service_id', a.service_id, 'service_name', a.service_name_snapshot,
        'professional_id', a.professional_id, 'professional_name', pr.name, 'price_cents', a.service_price_cents_snapshot
      ) order by a.starts_at, a.id)
      from public.appointments a
      join public.customer_package_items i on i.id = a.customer_package_item_id
      join public.professionals pr on pr.id = a.professional_id and pr.shop_id = a.shop_id
      where i.customer_package_id = cp.id
    ), '[]'::jsonb)
  );
end;
$$;

revoke all on function public.list_customer_packages(uuid, public.package_status, uuid), public.get_customer_package(uuid) from public, anon;
grant execute on function public.list_customer_packages(uuid, public.package_status, uuid), public.get_customer_package(uuid) to authenticated;

drop function public.list_owner_agenda(uuid, date, date, integer, integer);
CREATE FUNCTION public.list_owner_agenda(target_shop_id uuid, range_start date, range_end date, page_limit integer DEFAULT 100, page_offset integer DEFAULT 0)
 RETURNS TABLE(id uuid, shop_id uuid, professional_id uuid, customer_id uuid, professional_service_id uuid, service_id uuid, starts_at timestamp with time zone, ends_at timestamp with time zone, occupied_until timestamp with time zone, status appointment_status, source appointment_source, notes text, service_name_snapshot text, service_duration_minutes_snapshot integer, service_price_cents_snapshot integer, professional_buffer_minutes_snapshot integer, created_at timestamp with time zone, updated_at timestamp with time zone, professional_name text, customer_name text, customer_phone text, package_name text, customer_package_id uuid, package_paid boolean, package_completed_before integer)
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
    appointments.notes,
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
    ) end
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

revoke all on function public.list_owner_agenda(uuid, date, date, integer, integer) from public, anon;
grant execute on function public.list_owner_agenda(uuid, date, date, integer, integer) to authenticated;

drop function public.list_my_professional_agenda(date, date, integer, integer);
CREATE FUNCTION public.list_my_professional_agenda(range_start date, range_end date, page_limit integer DEFAULT 100, page_offset integer DEFAULT 0)
 RETURNS TABLE(id uuid, shop_id uuid, professional_id uuid, customer_id uuid, professional_service_id uuid, service_id uuid, starts_at timestamp with time zone, ends_at timestamp with time zone, occupied_until timestamp with time zone, status appointment_status, source appointment_source, notes text, service_name_snapshot text, service_duration_minutes_snapshot integer, service_price_cents_snapshot integer, professional_buffer_minutes_snapshot integer, created_at timestamp with time zone, updated_at timestamp with time zone, professional_name text, customer_name text, customer_phone text, package_name text, customer_package_id uuid, package_paid boolean, package_completed_before integer)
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
    appointments.notes,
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
    ) end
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

revoke all on function public.list_my_professional_agenda(date, date, integer, integer) from public, anon;
grant execute on function public.list_my_professional_agenda(date, date, integer, integer) to authenticated;

