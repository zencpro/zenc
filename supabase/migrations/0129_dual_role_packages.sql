-- A package seen and used from the customer's side is the person's own, also for who works at the business (as cancel_appointment, 0126).
drop function public.get_customer_package(uuid);
CREATE FUNCTION public.get_customer_package(target_id uuid, p_as_customer boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
declare
  cp public.customer_packages%rowtype;
  staff boolean;
begin
  select * into cp from public.customer_packages where id = target_id;
  if not found or not public.can_view_customer_package(cp.shop_id, cp.customer_id) then
    raise exception using errcode = 'P0048', message = 'PACKAGE_NOT_AVAILABLE';
  end if;
  -- Asked from the customer's side by somebody who works there: only their own package, seen as any customer sees it (0.1, 0.8).
  if coalesce(p_as_customer, false) and not public.is_my_record(cp.customer_id, cp.shop_id) then
    raise exception using errcode = 'P0048', message = 'PACKAGE_NOT_AVAILABLE';
  end if;
  staff := not coalesce(p_as_customer, false) and (public.is_shop_owner(cp.shop_id) or public.is_shop_professional(cp.shop_id));
  if not staff and cp.hidden_from_customer then
    raise exception using errcode = 'P0048', message = 'PACKAGE_NOT_AVAILABLE';
  end if;

  return jsonb_build_object(
    'id', cp.id, 'customer_id', cp.customer_id,
    'shop_id', cp.shop_id,
    -- On a number-only join nothing confirmed, what the business sold is read, not used.
    'locked', not staff and public.link_restricted(cp.customer_id) and cp.sold_by_user_id is distinct from auth.uid(),
    'refusable', not staff and cp.sold_by_user_id is distinct from auth.uid()
      and exists (select 1 from public.customer_links l where l.customer_id = cp.customer_id and l.user_id = auth.uid() and l.ended_at is null),
    'shop_contact', (select jsonb_build_object('phone', s.phone, 'whatsapp', s.whatsapp, 'address_cep', s.address_cep, 'address_street', s.address_street,
      'address_number', s.address_number, 'address_complement', s.address_complement, 'address_district', s.address_district, 'address_city', s.address_city,
      'address_state', s.address_state, 'address_city_ibge', s.address_city_ibge) from public.shops s where s.id = cp.shop_id),
    'shop_timezone', (select s.timezone from public.shops s where s.id = cp.shop_id),
    'shop_name', (select s.name from public.shops s where s.id = cp.shop_id),
    'shop_slug', (select s.slug from public.shops s where s.id = cp.shop_id),
    'customer_name', (select case when not staff and public.record_private(c.id) then public.account_name(c.user_id) else c.full_name end from public.customers c where c.id = cp.customer_id and c.shop_id = cp.shop_id),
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
      where i.customer_package_id = cp.id and (staff or not a.hidden_from_customer)
    ), '[]'::jsonb)
  );
end;
$function$;

revoke all on function public.get_customer_package(uuid, boolean) from public, anon;
grant execute on function public.get_customer_package(uuid, boolean) to authenticated;

drop function public.book_package_item(uuid, uuid, timestamptz, text, boolean);
CREATE FUNCTION public.book_package_item(target_customer_package_id uuid, target_professional_service_id uuid, target_starts_at timestamp with time zone, target_notes text DEFAULT NULL::text, target_override boolean DEFAULT false, p_as_customer boolean DEFAULT false)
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

  -- Asked from the customer's side: only their own package, also for somebody who works there (0.8).
  if coalesce(p_as_customer, false) and pkg.customer_user_id is distinct from actor_id then
    raise exception using errcode = 'P0048', message = 'PACKAGE_NOT_AVAILABLE';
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

  if booking_source = 'customer' and pkg.sold_by_user_id is distinct from actor_id and public.link_restricted(pkg.customer_id) then
    raise exception using errcode = 'P0068', message = 'LINK_UNCONFIRMED';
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

revoke all on function public.book_package_item(uuid, uuid, timestamptz, text, boolean, boolean) from public, anon;
grant execute on function public.book_package_item(uuid, uuid, timestamptz, text, boolean, boolean) to authenticated;
