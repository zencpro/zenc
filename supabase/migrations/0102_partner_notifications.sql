-- What went to "the owner" now goes to every partner. A business with one partner gets exactly the same rows and keys as before.
-- Each function is its latest definition with only the recipient changed.

CREATE OR REPLACE FUNCTION public.appointments_inbox_events()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
declare
  customer_user uuid;
  professional_user uuid;
  owner_user uuid;
  staff_kind text;
  customer_kind text;
  push_event text;
  suffix text := '';
begin
  -- The recurrence engine inserts up to 90 days at once; that must not flood professionals and owners.
  if new.source = 'recurrence' then
    return new;
  end if;

  select user_id into customer_user from public.customers where id = new.customer_id and shop_id = new.shop_id;
  select user_id into professional_user from public.professionals where id = new.professional_id and shop_id = new.shop_id;

  if tg_op = 'INSERT' then
    staff_kind := case new.status
      when 'scheduled' then 'appointment_awaiting_confirmation'
      when 'confirmed' then 'appointment_booked'
    end;
    customer_kind := case new.status when 'confirmed' then 'appointment_confirmed' end;
  elsif new.status = 'cancelled' and old.status <> 'cancelled' then
    staff_kind := 'appointment_cancelled';
    customer_kind := 'appointment_cancelled';
  elsif new.status = 'confirmed' and old.status = 'scheduled' then
    customer_kind := 'appointment_confirmed';
  elsif new.starts_at is distinct from old.starts_at and new.status in ('scheduled', 'confirmed') then
    staff_kind := 'appointment_rescheduled';
    customer_kind := 'appointment_rescheduled';
    suffix := ':' || new.starts_at::text;
  end if;

  -- Customer cancelled/rescheduled pushes already come from enqueue_appointment_notification, and an INSERT already
  -- pushes "booked" to the customer; only the scheduled -> confirmed UPDATE is new.
  if customer_kind is not null then
    perform public.add_inbox_notification(
      customer_user, customer_kind, new, suffix,
      case when tg_op = 'UPDATE' and customer_kind = 'appointment_confirmed' then 'appointment.confirmed' end
    );
  end if;

  if staff_kind is not null then
    push_event := 'staff.' || replace(staff_kind, 'appointment_', '');
    perform public.add_inbox_notification(professional_user, staff_kind, new, suffix, push_event);
    for owner_user in select public.shop_partner_ids(new.shop_id) loop
      if owner_user is distinct from professional_user then
        perform public.add_inbox_notification(owner_user, staff_kind, new, suffix, push_event);
      end if;
    end loop;
  end if;

  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.request_recurrence(target_professional_service_id uuid, target_interval_weeks integer, target_start_date date, target_start_time time without time zone, target_replaces_series_id uuid DEFAULT NULL::uuid, target_replaces_request_id uuid DEFAULT NULL::uuid)
 RETURNS SETOF recurrence_requests
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
declare
  bs public.professional_services%rowtype;
  cust public.customers%rowtype;
  tz text;
  local_today date;
  created public.recurrence_requests%rowtype;
  owner_user uuid;
  professional_user uuid;
  params jsonb;
begin
  select * into bs from public.professional_services where id = target_professional_service_id and active;
  select * into cust from public.customers where user_id = auth.uid() and shop_id = bs.shop_id and active;
  if bs.id is null or cust.id is null then
    raise exception using errcode = 'P0007', message = 'CUSTOMER_UNAVAILABLE';
  end if;
  if target_replaces_series_id is not null and not exists (
    select 1 from public.recurrence_series s where s.id = target_replaces_series_id and s.customer_id = cust.id and s.active
  ) then
    raise exception using errcode = 'P0015', message = 'RECURRENCE_INVALID';
  end if;
  if target_replaces_request_id is not null then
    update public.recurrence_requests set status = 'cancelled', decided_at = clock_timestamp()
    where id = target_replaces_request_id and customer_id = cust.id and status = 'pending';
    if not found then
      raise exception using errcode = 'P0015', message = 'RECURRENCE_INVALID';
    end if;
  end if;
  select timezone into tz from public.shops where id = bs.shop_id;
  local_today := (clock_timestamp() at time zone tz)::date;
  if not exists (select 1 from public.recurrence_plans pl where pl.service_id = bs.service_id and pl.interval_weeks = target_interval_weeks and pl.active)
     or target_start_date < local_today or target_start_date > local_today + 90 then
    raise exception using errcode = 'P0015', message = 'RECURRENCE_INVALID';
  end if;
  if not exists (
    select 1 from public.get_available_slots(bs.professional_id, target_start_date, bs.id) slot where slot.local_time = target_start_time
  ) then
    raise exception using errcode = 'P0001', message = 'SLOT_UNAVAILABLE';
  end if;

  insert into public.recurrence_requests (shop_id, customer_id, professional_id, professional_service_id, interval_weeks, local_start_date, local_start_time, replaces_series_id)
  values (bs.shop_id, cust.id, bs.professional_id, bs.id, target_interval_weeks, target_start_date, target_start_time, target_replaces_series_id)
  returning * into created;

  select user_id into professional_user from public.professionals where id = bs.professional_id;
  params := jsonb_build_object('customer_name', cust.full_name, 'interval_weeks', target_interval_weeks,
    'service_name', (select name from public.services where id = bs.service_id));
  perform public.add_inbox_event(professional_user, bs.shop_id, 'recurrence_requested', params, format('recreq:%s:%s', created.id, professional_user), 'recurrence.requested');
  for owner_user in select public.shop_partner_ids(bs.shop_id) loop
    if owner_user is distinct from professional_user then
      perform public.add_inbox_event(owner_user, bs.shop_id, 'recurrence_requested', params, format('recreq:%s:%s', created.id, owner_user), 'recurrence.requested');
    end if;
  end loop;

  return next created;
end;
$function$;

CREATE OR REPLACE FUNCTION public.request_series_cancellation(target_series_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
declare
  series_row public.recurrence_series%rowtype;
  cust public.customers%rowtype;
  bs public.professional_services%rowtype;
  owner_user uuid;
  professional_user uuid;
  params jsonb;
begin
  select * into series_row from public.recurrence_series where id = target_series_id for update;
  select * into cust from public.customers where id = series_row.customer_id and user_id = auth.uid();
  if series_row.id is null or cust.id is null or not series_row.active or series_row.cancel_requested_at is not null then
    raise exception using errcode = 'P0037', message = 'RECURRENCE_CANCEL_NOT_ALLOWED';
  end if;

  update public.recurrence_series set cancel_requested_at = clock_timestamp(), updated_at = clock_timestamp() where id = series_row.id;

  select * into bs from public.professional_services where id = series_row.professional_service_id;
  select user_id into professional_user from public.professionals where id = bs.professional_id;
  params := jsonb_build_object('customer_name', cust.full_name, 'interval_weeks', series_row.interval_weeks,
    'service_name', (select name from public.services where id = bs.service_id));
  perform public.add_inbox_event(professional_user, series_row.shop_id, 'recurrence_cancel_requested', params, format('reccancelreq:%s:%s', series_row.id, professional_user), 'recurrence.cancel_requested');
  for owner_user in select public.shop_partner_ids(series_row.shop_id) loop
    if owner_user is distinct from professional_user then
      perform public.add_inbox_event(owner_user, series_row.shop_id, 'recurrence_cancel_requested', params, format('reccancelreq:%s:%s', series_row.id, owner_user), 'recurrence.cancel_requested');
    end if;
  end loop;
end;
$function$;

CREATE OR REPLACE FUNCTION public.enqueue_payout_due_notifications(now_at timestamp with time zone DEFAULT clock_timestamp())
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
declare
  sh record;
  local_date date;
  due_count integer;
  due_names jsonb;
  inbox_key text;
  event_params jsonb;
  created integer := 0;
  partner uuid;
begin
  for sh in select s.id, s.timezone from public.shops s loop
    continue when (now_at at time zone sh.timezone)::time < time '08:00';
    local_date := (now_at at time zone sh.timezone)::date;

    select count(*)::int, coalesce(jsonb_agg(d.professional_name order by d.professional_name) filter (where d.rn <= 3), '[]'::jsonb)
    into due_count, due_names
    from (
      select x.professional_name, row_number() over (order by x.professional_name) as rn
      from public.payout_due_professionals(sh.id, local_date) x
    ) d;

    continue when due_count = 0;

    event_params := jsonb_build_object('count', due_count, 'professional_names', due_names, 'date', local_date);

    for partner in select public.shop_partner_ids(sh.id) loop
      inbox_key := format('payout_due:%s:%s', partner, local_date);

      insert into public.notifications (user_id, kind, params, event_key)
      values (partner, 'payout_due', event_params, inbox_key)
      on conflict (event_key) do nothing;

      if found then
        insert into public.notification_outbox (event_key, event_type, recipient_user_id, payload)
        values ('push:' || inbox_key, 'payout.due', partner, event_params)
        on conflict (event_key) do nothing;
        created := created + 1;
      end if;
    end loop;
  end loop;

  return created;
end;
$function$;

CREATE OR REPLACE FUNCTION public.enqueue_recurrence_conflict_notification()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
declare
  conflict_row public.recurrence_conflicts%rowtype;
  series_shop_id uuid;
  owner_id uuid;
  partner uuid;
begin
  select * into conflict_row
  from public.recurrence_conflicts
  where id = coalesce(new.id, old.id);

  if not found or conflict_row.status <> 'open' then
    return coalesce(new, old);
  end if;

  select rs.shop_id, sh.owner_user_id
  into series_shop_id, owner_id
  from public.recurrence_series rs
  join public.shops sh on sh.id = rs.shop_id
  where rs.id = conflict_row.series_id;

  -- The primary partner keeps the key a one-owner business has always had; the others get their own.
  for partner in select public.shop_partner_ids(series_shop_id) loop
    insert into public.notification_outbox (
      event_key, event_type, recipient_user_id, recurrence_conflict_id, payload
    ) values (
      case when partner = owner_id then format('recurrence-conflict:%s', conflict_row.id) else format('recurrence-conflict:%s:%s', conflict_row.id, partner) end,
      'recurrence.conflict',
      partner,
      conflict_row.id,
      jsonb_build_object(
        'conflict_id', conflict_row.id,
        'series_id', conflict_row.series_id,
        'shop_id', series_shop_id,
        'occurrence_date', conflict_row.occurrence_date,
        'reason', conflict_row.reason
      )
    ) on conflict (event_key) do nothing;
  end loop;

  return coalesce(new, old);
end;
$function$;
