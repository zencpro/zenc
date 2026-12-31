CREATE OR REPLACE FUNCTION public.add_inbox_event(target_user uuid, target_shop uuid, target_kind text, target_params jsonb, target_key text, push_event text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
begin
  if target_user is null or target_user is not distinct from auth.uid() then return; end if;
  insert into public.notifications (user_id, shop_id, kind, params, event_key) values (target_user, target_shop, target_kind, target_params, target_key)
  on conflict (event_key) do nothing;
  if found and push_event is not null then
    insert into public.notification_outbox (event_key, event_type, recipient_user_id, payload)
    values ('push:' || target_key, push_event, target_user, target_params || jsonb_build_object('shop_id', target_shop))
    on conflict (event_key) do nothing;
  end if;
end;
$function$;

CREATE OR REPLACE FUNCTION public.add_inbox_notification(target_user uuid, target_kind text, appt appointments, key_suffix text DEFAULT ''::text, push_event text DEFAULT NULL::text)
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
    'customer_name', case when c.user_id = target_user and public.record_private(c.id) then public.account_name(target_user) else c.full_name end,
    'professional_name', b.name
  )
  -- Somebody whose join nothing confirmed booked for themselves: the business keeps the name it typed, and is told who it is in part.
  || case when c.user_id is distinct from target_user and public.record_private(c.id) and public.booked_by_account(appt.id)
    then jsonb_build_object('booked_by_account', public.partial_name(c.user_id)) else '{}'::jsonb end
  || case when appt.price_on_request then jsonb_build_object('price_on_request', true) else '{}'::jsonb end
  || case when appt.customer_package_item_id is null then '{}'::jsonb else coalesce((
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

  -- The booking that joined the record to the account: "<business> booked a time for you", instead of the ordinary notices.
  if tg_op = 'INSERT' and new.status in ('scheduled', 'confirmed') and current_setting('zenc.linked', true) = new.customer_id::text then
    customer_kind := 'appointment_booked_for_you';
  end if;

  -- Customer cancelled/rescheduled pushes already come from enqueue_appointment_notification, and an INSERT already
  -- pushes "booked" to the customer; only the scheduled -> confirmed UPDATE is new.
  if customer_kind is not null then
    perform public.add_inbox_notification(
      customer_user, customer_kind, new, suffix,
      case when customer_kind = 'appointment_booked_for_you' then 'appointment.booked_for_you'
        when tg_op = 'UPDATE' and customer_kind = 'appointment_confirmed' then 'appointment.confirmed' end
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

CREATE OR REPLACE FUNCTION public.record_professional_payout(target_professional_id uuid, payout_amount_cents integer, payout_paid_on date, payout_note text DEFAULT NULL::text)
 RETURNS professional_payouts
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
declare
  sh public.shops%rowtype;
  target public.professionals%rowtype;
  result public.professional_payouts;
  clean_note text := nullif(btrim(payout_note), '');
  inbox_key text;
  start_date date;
  commission_open integer;
  salary_part integer := 0;
  salary_paid integer;
  salary_owed integer;
  today date;
begin
  select * into sh from public.shops where owner_user_id = public.my_primary_user_id() order by created_at, id limit 1;
  if not found then
    raise exception using errcode = 'P0029', message = 'REPORT_FORBIDDEN';
  end if;

  -- Locked: two payments at once must not both count the same open commission.
  select * into target from public.professionals b where b.id = target_professional_id and b.shop_id = sh.id for update;
  if not found or payout_amount_cents is null or payout_amount_cents <= 0 or payout_paid_on is null
    or (clean_note is not null and char_length(clean_note) > 200)
    -- Chair rent has payouts only while something from before the switch is being tracked.
    or (target.compensation_type = 'chair_rental' and target.payout_tracking_start is null)
  then
    raise exception using errcode = 'P0040', message = 'PAYOUT_INVALID';
  end if;

  if exists (select 1 from public.professional_pay_terms t where t.professional_id = target.id and t.compensation_type = 'salary') then
    start_date := coalesce(target.payout_tracking_start, (target.created_at at time zone sh.timezone)::date);
    -- The commission still open is covered first; the rest is salary.
    commission_open := greatest(public.payout_commission_cents(target.id, start_date, sh.timezone)
      - (select coalesce(sum(p.amount_cents - p.salary_cents), 0)::int from public.professional_payouts p where p.professional_id = target.id and p.paid_on >= start_date), 0);
    salary_part := greatest(payout_amount_cents - commission_open, 0);

    -- Never more salary than is owed. With a commission, money above it is commission paid ahead: Revenue counts that when the work
    -- is done, so calling it salary here would charge it twice. Without a commission there is nothing to count it again.
    if target.compensation_type <> 'salary' or target.commission_percent > 0 then
      today := (clock_timestamp() at time zone sh.timezone)::date;
      select coalesce(sum(p.salary_cents), 0)::int into salary_paid from public.professional_payouts p
      where p.professional_id = target.id and p.paid_on >= start_date;
      salary_owed := public.salary_due_cents(target.id, start_date, today, sh.timezone) - salary_paid;
      -- Nothing overdue and still salaried: this may be the next salary, paid early.
      if salary_owed <= 0 and target.compensation_type = 'salary' then
        salary_owed := public.salary_due_cents(target.id, start_date, (
          select min(d) from public.payout_due_dates(target.payout_schedule, target.payout_day_1, target.payout_day_2, today + 1, today + 62) d
        ), sh.timezone) - salary_paid;
      end if;
      salary_part := least(salary_part, greatest(salary_owed, 0));
    end if;
  end if;

  insert into public.professional_payouts (shop_id, professional_id, amount_cents, paid_on, note, salary_cents)
  values (sh.id, target_professional_id, payout_amount_cents, payout_paid_on, clean_note, salary_part)
  returning * into result;

  if target.user_id is not null and target.user_id is distinct from auth.uid() then
    inbox_key := 'payout_paid:' || result.id;

    insert into public.notifications (user_id, kind, params, event_key)
    values (target.user_id, 'payout_paid', jsonb_build_object('amount_cents', result.amount_cents, 'paid_on', result.paid_on), inbox_key)
    on conflict (event_key) do nothing;

    insert into public.notification_outbox (event_key, event_type, recipient_user_id, payload)
    values ('push:' || inbox_key, 'payout.paid', target.user_id, jsonb_build_object('amount_cents', result.amount_cents, 'paid_on', result.paid_on))
    on conflict (event_key) do nothing;
  end if;

  return result;
end;
$function$;

CREATE OR REPLACE FUNCTION public.notifications_set_shop()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
begin
  if new.shop_id is null and new.appointment_id is not null then
    select shop_id into new.shop_id from public.appointments where id = new.appointment_id;
  end if;
  if new.shop_id is null then
    select m.shop_id into new.shop_id from public.shop_members m where m.user_id = new.user_id;
  end if;
  if new.shop_id is null then
    select p.shop_id into new.shop_id from public.professionals p where p.user_id = new.user_id and p.active limit 1;
  end if;
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.count_unread_notifications(p_shop_id uuid DEFAULT NULL::uuid)
 RETURNS integer
 LANGUAGE sql
 STABLE
AS $function$
  select count(*)::int from public.notifications
  where user_id = auth.uid() and read_at is null and (p_shop_id is null or shop_id is null or shop_id = p_shop_id);
$function$;

CREATE OR REPLACE FUNCTION public.mark_notifications_read(target_ids uuid[] DEFAULT NULL::uuid[], p_shop_id uuid DEFAULT NULL::uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
declare
  changed integer;
begin
  if auth.uid() is null then
    raise exception using errcode = 'P0016', message = 'NOTIFICATION_FORBIDDEN';
  end if;

  update public.notifications
  set read_at = clock_timestamp()
  where user_id = auth.uid() and read_at is null and (target_ids is null or id = any (target_ids))
    and (p_shop_id is null or shop_id is null or shop_id = p_shop_id);
  get diagnostics changed = row_count;

  return changed;
end;
$function$;

CREATE OR REPLACE FUNCTION public.delete_notifications(target_ids uuid[] DEFAULT NULL::uuid[], p_shop_id uuid DEFAULT NULL::uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
declare
  removed integer;
begin
  if auth.uid() is null then
    raise exception using errcode = 'P0016', message = 'NOTIFICATION_FORBIDDEN';
  end if;

  delete from public.notifications
  where user_id = auth.uid() and (target_ids is null or id = any (target_ids))
    and (p_shop_id is null or shop_id is null or shop_id = p_shop_id);
  get diagnostics removed = row_count;

  return removed;
end;
$function$;

