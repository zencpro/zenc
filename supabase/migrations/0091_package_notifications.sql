-- Package notifications: the customer is told when a package is activated (by the business) and when it is ended; appointment notifications of a
-- package appointment carry the package name. The constraint lists are re-created with the two new values (the current lists plus ours).
alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind = any (array[
  'appointment_awaiting_confirmation', 'appointment_booked', 'appointment_confirmed', 'appointment_cancelled', 'appointment_rescheduled',
  'recurrence_requested', 'recurrence_accepted', 'recurrence_rejected', 'recurrence_cancel_requested', 'recurrence_cancel_accepted',
  'recurrence_cancel_declined', 'payout_due', 'payout_paid', 'package_activated', 'package_ended'
]));
alter table public.notification_outbox drop constraint notification_outbox_event_type_check;
alter table public.notification_outbox add constraint notification_outbox_event_type_check check (event_type = any (array[
  'appointment.booked', 'appointment.cancelled', 'appointment.rescheduled', 'appointment.reminder', 'recurrence.conflict',
  'appointment.confirmed', 'staff.awaiting_confirmation', 'staff.booked', 'staff.cancelled', 'staff.rescheduled',
  'recurrence.requested', 'recurrence.accepted', 'recurrence.rejected', 'recurrence.cancel_requested', 'recurrence.cancel_accepted',
  'recurrence.cancel_declined', 'payout.due', 'payout.paid', 'appointment.reminder_email', 'package.activated', 'package.ended'
]));

create or replace function public.add_inbox_notification(target_user uuid, target_kind text, appt appointments, key_suffix text DEFAULT ''::text, push_event text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
declare
  event_params jsonb;
  inbox_key text := format('%s:%s:%s%s', appt.id, target_kind, target_user, key_suffix);
begin
  if target_user is null or target_user is not distinct from auth.uid() then
    return;
  end if;

  select jsonb_build_object(
    'service_name', appt.service_name_snapshot,
    'starts_at', appt.starts_at,
    'customer_name', c.full_name,
    'professional_name', b.name
  ) || case when appt.customer_package_item_id is null then '{}'::jsonb else coalesce((
    select jsonb_build_object('package_name', cp.name)
    from public.customer_package_items i join public.customer_packages cp on cp.id = i.customer_package_id
    where i.id = appt.customer_package_item_id
  ), '{}'::jsonb) end
  into event_params
  from public.customers c, public.professionals b
  where c.id = appt.customer_id and c.shop_id = appt.shop_id
    and b.id = appt.professional_id and b.shop_id = appt.shop_id;

  if event_params is null then
    return;
  end if;

  insert into public.notifications (user_id, kind, appointment_id, params, event_key)
  values (target_user, target_kind, appt.id, event_params, inbox_key)
  on conflict (event_key) do nothing;

  if found and push_event is not null then
    insert into public.notification_outbox (event_key, event_type, recipient_user_id, appointment_id, payload)
    values (
      'push:' || inbox_key, push_event, target_user, appt.id,
      event_params || jsonb_build_object('appointment_id', appt.id, 'shop_id', appt.shop_id, 'status', appt.status)
    )
    on conflict (event_key) do nothing;
  end if;
end;
$function$;

create or replace function public.sell_package(
  target_customer_id uuid,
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
    null, null, null, first_item, public.package_item_price(first_item)
  );

  -- The customer (when they have an account) is told the package is active; the seller is never notified of their own sale.
  perform public.add_inbox_event(
    (select c.user_id from public.customers c where c.id = target_customer_id), pkg.shop_id, 'package_activated',
    jsonb_build_object('package_name', pkg.name, 'customer_package_id', sold_id), 'package:' || sold_id || ':activated', 'package.activated'
  );

  return query select * from public.customer_packages where id = sold_id;
end;
$$;

create or replace function public.end_package(target_customer_package_id uuid)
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

  perform public.add_inbox_event(
    (select c.user_id from public.customers c where c.id = pkg.customer_id), pkg.shop_id, 'package_ended',
    jsonb_build_object('package_name', pkg.name, 'customer_package_id', pkg.id), 'package:' || pkg.id || ':ended', 'package.ended'
  );

  return query select * from public.customer_packages where id = pkg.id;
end;
$$;
