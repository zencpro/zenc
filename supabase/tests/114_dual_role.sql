begin;

create extension if not exists pgtap with schema extensions;

select no_plan();

create function pg_temp.u(n integer) returns uuid language sql as $$
  select ('a1140000-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid
$$;
create function pg_temp.id(kind integer, n integer) returns uuid language sql as $$
  select ('a114' || kind || '000-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid
$$;
create function pg_temp.as_user(who uuid) returns void language sql as $$
  select set_config('role', 'authenticated', true),
    set_config('request.jwt.claim.role', 'authenticated', true),
    set_config('request.jwt.claim.sub', who::text, true)
$$;
create function pg_temp.as_anon() returns void language sql as $$
  select set_config('role', 'anon', true),
    set_config('request.jwt.claim.role', 'anon', true),
    set_config('request.jwt.claim.sub', '', true)
$$;
create function pg_temp.run(sql text) returns text language plpgsql as $$
begin
  execute sql;
  return 'ok';
exception when others then
  return sqlstate;
end $$;
create function pg_temp.run_count(sql text) returns text language plpgsql as $$
declare
  n integer;
begin
  execute sql;
  get diagnostics n = row_count;
  return 'ok:' || n;
exception when others then
  return sqlstate;
end $$;
create function pg_temp.signup(n integer, name text, phone text default null) returns void language sql as $$
  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, last_sign_in_at, created_at, updated_at, raw_user_meta_data,
    confirmation_token, recovery_token, email_change, email_change_token_new, email_change_token_current, phone_change, phone_change_token, reauthentication_token)
  values ('00000000-0000-0000-0000-000000000000', pg_temp.u(n), 'authenticated', 'authenticated', 't114-' || n || '@example.com', 'x',
    now(), now(), now(), now(),
    jsonb_strip_nulls(jsonb_build_object('full_name', name, 'phone', phone)), '', '', '', '', '', '', '', '')
$$;
create function pg_temp.today() returns date language sql as $$
  select (now() at time zone 'America/Sao_Paulo')::date
$$;
create function pg_temp.local_ts(day_offset integer, h integer, m integer) returns timestamptz language sql as $$
  select ((pg_temp.today() + day_offset)::timestamp + make_interval(hours => h, mins => m)) at time zone 'America/Sao_Paulo'
$$;
create function pg_temp.open_slot(p_pro uuid, p_day date, p_ps uuid) returns timestamptz language sql security definer as $$
  select s.starts_at from public.get_available_slots(p_pro, p_day, p_ps) s order by s.starts_at limit 1
$$;
-- Counts top-level arguments of a function call starting right after '('. Returns -1 if unbalanced.
create function pg_temp.count_call_args(src text, open_pos integer) returns integer language plpgsql immutable as $$
declare
  len integer := length(src);
  i integer := open_pos + 1;
  depth integer := 1;
  in_str boolean := false;
  commas integer := 0;
  has_token boolean := false;
  ch text;
begin
  while i <= len and depth > 0 loop
    ch := substr(src, i, 1);
    if in_str then
      if ch = '''' then
        if substr(src, i + 1, 1) = '''' then
          i := i + 1;
        else
          in_str := false;
        end if;
      end if;
    elsif ch = '''' then
      in_str := true;
      has_token := true;
    elsif ch = '(' then
      depth := depth + 1;
      has_token := true;
    elsif ch = ')' then
      depth := depth - 1;
    elsif ch = ',' and depth = 1 then
      commas := commas + 1;
    elsif ch !~ '[[:space:]]' then
      has_token := true;
    end if;
    i := i + 1;
  end loop;
  if depth <> 0 then return -1; end if;
  if not has_token then return 0; end if;
  return commas + 1;
end $$;
-- Finds public functions that emit a dual kind without passing audience (Q3).
create function pg_temp.dual_calls_without_audience() returns text[] language plpgsql stable as $$
declare
  fn record;
  body text;
  needle text;
  offset_pos integer;
  rel integer;
  call_pos integer;
  paren_rel integer;
  min_args integer;
  m text[];
  bad text[] := '{}';
begin
  for fn in
    select p.proname, p.prosrc
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname not in ('notification_audience', 'notifications_set_audience', 'add_inbox_event', 'add_inbox_notification')
  loop
    body := regexp_replace(fn.prosrc, '--[^\n]*', '', 'g');
    if body !~ '(appointment_cancelled|appointment_rescheduled)' then
      continue;
    end if;
    if body !~* '(add_inbox_notification|add_inbox_event|insert\s+into\s+public\.notifications)' then
      continue;
    end if;
    foreach needle in array array['add_inbox_notification', 'add_inbox_event'] loop
      min_args := case when needle = 'add_inbox_notification' then 6 else 7 end;
      offset_pos := 1;
      loop
        rel := strpos(substr(body, offset_pos), needle);
        exit when rel = 0;
        call_pos := offset_pos + rel - 1;
        paren_rel := strpos(substr(body, call_pos + length(needle)), '(');
        if paren_rel = 0 or pg_temp.count_call_args(body, call_pos + length(needle) + paren_rel - 1) < min_args then
          bad := array_append(bad, fn.proname || ':' || needle);
        end if;
        offset_pos := call_pos + length(needle);
      end loop;
    end loop;
    for m in select regexp_matches(body, 'insert\s+into\s+public\.notifications\s*\(([^)]*)\)', 'gi') loop
      if m[1] !~* '\maudience\M' then
        bad := array_append(bad, fn.proname || ':insert_notifications');
      end if;
    end loop;
  end loop;
  return bad;
end $$;

update public.app_settings set email_claim_enabled = true;
insert into public.app_settings (email_claim_enabled) select true where not exists (select 1 from public.app_settings);

-- 1 owner A (also pro A1), 2 partner A, 3 pro A2, 4 owner B (also pro B1),
-- 5 plain customer, 6 staff B (pro B2, customer in A), 7 staff B (pro B3, fresh link check in A).
select
  pg_temp.signup(1, 'Owner A', '11911400001'),
  pg_temp.signup(2, 'Partner A', '11911400002'),
  pg_temp.signup(3, 'Pro A2', '11911400003'),
  pg_temp.signup(4, 'Owner B', '11911400004'),
  pg_temp.signup(5, 'Plain Cust', '11911400005'),
  pg_temp.signup(6, 'Staff B', '11911400006'),
  pg_temp.signup(7, 'Staff B3', '11911400007');

update public.profiles set role = 'owner' where user_id in (pg_temp.u(1), pg_temp.u(2), pg_temp.u(4));
update public.profiles set role = 'professional' where user_id in (pg_temp.u(3), pg_temp.u(6), pg_temp.u(7));

insert into public.shops (id, name, slug, owner_user_id, timezone, self_booking_enabled, booking_window_days, setup_completed_at) values
  (pg_temp.id(1, 1), 'Shop A', 't114-a', pg_temp.u(1), 'America/Sao_Paulo', true, 30, now()),
  (pg_temp.id(1, 2), 'Shop B', 't114-b', pg_temp.u(4), 'America/Sao_Paulo', true, 30, now());

insert into public.shop_members (shop_id, user_id, created_at) values
  (pg_temp.id(1, 1), pg_temp.u(2), now() + interval '1 second');

insert into public.professionals (id, shop_id, user_id, name, active, archived_at, commission_percent, payout_schedule, payout_day_1, payout_tracking_start) values
  (pg_temp.id(2, 1), pg_temp.id(1, 1), pg_temp.u(1), 'Pro A1', true, null, 50, 'none', null, null),
  (pg_temp.id(2, 2), pg_temp.id(1, 1), pg_temp.u(3), 'Pro A2', true, null, 50, 'weekly', extract(dow from pg_temp.today())::smallint, pg_temp.today() - 20),
  (pg_temp.id(2, 3), pg_temp.id(1, 2), pg_temp.u(4), 'Pro B1', true, null, 50, 'none', null, null),
  (pg_temp.id(2, 4), pg_temp.id(1, 2), pg_temp.u(6), 'Pro B2', true, null, 50, 'none', null, null),
  (pg_temp.id(2, 5), pg_temp.id(1, 2), pg_temp.u(7), 'Pro B3', true, null, 50, 'none', null, null);

insert into public.working_periods (shop_id, professional_id, weekday, start_time, end_time)
select p.shop_id, p.id, d, '09:00', '18:00'
from public.professionals p, generate_series(1, 7) d
where p.shop_id in (pg_temp.id(1, 1), pg_temp.id(1, 2));

insert into public.services (id, shop_id, name, duration_minutes, price_cents, price_on_request) values
  (pg_temp.id(3, 1), pg_temp.id(1, 1), 'Cut', 30, 5000, false),
  (pg_temp.id(3, 2), pg_temp.id(1, 1), 'Quote', 30, 0, true),
  (pg_temp.id(3, 3), pg_temp.id(1, 2), 'Style', 30, 6000, false);

delete from public.professional_services where shop_id in (pg_temp.id(1, 1), pg_temp.id(1, 2));
insert into public.professional_services (id, shop_id, professional_id, service_id) values
  (pg_temp.id(4, 1), pg_temp.id(1, 1), pg_temp.id(2, 1), pg_temp.id(3, 1)),
  (pg_temp.id(4, 2), pg_temp.id(1, 1), pg_temp.id(2, 2), pg_temp.id(3, 1)),
  (pg_temp.id(4, 3), pg_temp.id(1, 1), pg_temp.id(2, 1), pg_temp.id(3, 2)),
  (pg_temp.id(4, 4), pg_temp.id(1, 1), pg_temp.id(2, 2), pg_temp.id(3, 2)),
  (pg_temp.id(4, 5), pg_temp.id(1, 2), pg_temp.id(2, 3), pg_temp.id(3, 3));

insert into public.packages (id, shop_id, name, price_cents, active) values
  (pg_temp.id(7, 1), pg_temp.id(1, 1), 'Pkg A', 5000, true);
insert into public.package_items (package_id, shop_id, service_id, quantity) values
  (pg_temp.id(7, 1), pg_temp.id(1, 1), pg_temp.id(3, 1), 3);
insert into public.recurrence_plans (id, shop_id, service_id, interval_weeks, name, price_cents, active) values
  (pg_temp.id(9, 1), pg_temp.id(1, 1), pg_temp.id(3, 1), 1, 'Weekly', 4500, true);

insert into public.customers (id, shop_id, user_id, full_name, email, phone, confirmed_at) values
  (pg_temp.id(5, 1), pg_temp.id(1, 1), pg_temp.u(1), 'Owner A', 't114-1@example.com', '11911400001', now()),
  (pg_temp.id(5, 2), pg_temp.id(1, 1), pg_temp.u(3), 'Pro A2', 't114-3@example.com', '11911400003', now()),
  (pg_temp.id(5, 3), pg_temp.id(1, 1), pg_temp.u(5), 'Plain Cust', 't114-5@example.com', '11911400005', now()),
  (pg_temp.id(5, 4), pg_temp.id(1, 1), pg_temp.u(6), 'Staff B', 't114-6@example.com', '11911400006', now()),
  (pg_temp.id(5, 5), pg_temp.id(1, 2), pg_temp.u(5), 'Plain Cust', 't114-5@example.com', '11911400005', now()),
  (pg_temp.id(5, 7), pg_temp.id(1, 2), pg_temp.u(3), 'Pro A2', 't114-3@example.com', '11911400003', now());

-- Active package owned by owner A so test 5 can call book_package_item directly.
insert into public.customer_packages (id, shop_id, customer_id, package_id, name, price_cents, status, sold_by_user_id) values
  (pg_temp.id(8, 1), pg_temp.id(1, 1), pg_temp.id(5, 1), pg_temp.id(7, 1), 'Pkg A', 5000, 'active', pg_temp.u(2));
insert into public.customer_package_items (customer_package_id, shop_id, service_id, quantity, item_total_cents, unit_share_cents) values
  (pg_temp.id(8, 1), pg_temp.id(1, 1), pg_temp.id(3, 1), 3, 5000, 1667);

-- 1. dual_role_work_place_returns_owner_and_pro_id_and_empty_for_customer
select pg_temp.as_user(pg_temp.u(1));
select results_eq(
  $$ select shop_id, slug, shop_name, role, professional_id from public.get_my_work_place() $$,
  $$ values (pg_temp.id(1, 1), 't114-a', 'Shop A', 'owner', pg_temp.id(2, 1)) $$,
  'owner who serves gets owner role and professional_id'
);
select pg_temp.as_user(pg_temp.u(2));
select results_eq(
  $$ select shop_id, role, professional_id from public.get_my_work_place() $$,
  $$ values (pg_temp.id(1, 1), 'partner', null::uuid) $$,
  'partner without pro row gets partner and null professional_id'
);
select pg_temp.as_user(pg_temp.u(3));
select results_eq(
  $$ select shop_id, role, professional_id from public.get_my_work_place() $$,
  $$ values (pg_temp.id(1, 1), 'professional', pg_temp.id(2, 2)) $$,
  'professional gets professional role and professional_id'
);
select pg_temp.as_user(pg_temp.u(5));
select is((select count(*)::int from public.get_my_work_place()), 0, 'plain customer gets empty work place');
reset role;

-- 2. dual_role_ensure_and_claim_work_for_owner_and_professional
-- Walk-in in Shop A matching owner B's confirmed email and phone.
insert into public.customers (id, shop_id, full_name, email, phone) values
  (pg_temp.id(5, 6), pg_temp.id(1, 1), 'Owner B walkin', 't114-4@example.com', '11911400004');
select pg_temp.as_user(pg_temp.u(1));
select is((select shop_id from public.ensure_my_customer(pg_temp.id(1, 2))), pg_temp.id(1, 2), 'owner A can ensure customer row at Shop B');
select pg_temp.as_user(pg_temp.u(3));
select is((select shop_id from public.ensure_my_customer(pg_temp.id(1, 2))), pg_temp.id(1, 2), 'pro A2 can ensure customer row at Shop B');
select pg_temp.as_user(pg_temp.u(4));
select is(public.claim_my_records(), 1, 'owner B claims matching walk-in in Shop A');
reset role;
select is((select user_id from public.customers where id = pg_temp.id(5, 6)), pg_temp.u(4), 'claimed walk-in belongs to owner B');

-- 3. dual_role_account_by_contact_and_link_for_staff_match_staff_elsewhere_without_leaking_shop
select is(public.account_by_contact('11911400007', null), pg_temp.u(7), 'account_by_contact matches staff elsewhere by phone');
select is(public.account_by_contact(null, 't114-7@example.com'), pg_temp.u(7), 'account_by_contact matches staff elsewhere by email');
select pg_temp.as_user(pg_temp.u(1));
select is(public.lookup_contact(pg_temp.id(1, 1), 't114-7@example.com') ->> 'status', 'account', 'lookup_contact matches staff elsewhere as plain account');
select is((public.lookup_contact(pg_temp.id(1, 1), 't114-7@example.com') ?| array['shop_id', 'shop_name', 'role']), false, 'lookup_contact leaks no shop or role');
select is((select has_account from public.owner_find_or_create_customer(pg_temp.id(1, 1), 'Staff B3', 't114-7@example.com', null)), true, 'owner_find_or_create_customer links staff elsewhere');
reset role;

-- 4. dual_role_business_a_cannot_read_business_b_or_staff_role
select pg_temp.as_user(pg_temp.u(1));
select throws_ok($$ select public.get_owner_customer(pg_temp.id(5, 5)) $$, 'P0007', 'CUSTOMER_UNAVAILABLE', 'owner A cannot read Shop B customer');
select is((select count(*)::int from public.appointments where shop_id = pg_temp.id(1, 2)), 0, 'owner A sees zero Shop B appointments');
select pg_temp.as_user(pg_temp.u(6));
select throws_ok($$ select public.get_owner_customer(pg_temp.id(5, 3)) $$, 'P0007', 'CUSTOMER_UNAVAILABLE', 'staff B cannot call get_owner_customer on Shop A');
select throws_ok($$ select * from public.list_owner_agenda(pg_temp.id(1, 1), pg_temp.today(), pg_temp.today() + 1) $$, 'P0010', 'APPOINTMENT_FORBIDDEN', 'staff B cannot call list_owner_agenda on Shop A');
reset role;

-- 5. dual_role_self_booking_blocked_for_pro_and_owner_as_pro_in_book_package_and_recurrence
select pg_temp.as_user(pg_temp.u(3));
select throws_ok(
  $$ select * from public.book_appointment(pg_temp.id(4, 2), pg_temp.id(5, 2), pg_temp.open_slot(pg_temp.id(2, 2), pg_temp.today() + 3, pg_temp.id(4, 2)), 'customer') $$,
  'P0073', 'SELF_BOOKING_NOT_ALLOWED', 'pro cannot book themself as customer'
);
select throws_ok(
  $$ select * from public.request_recurrence(pg_temp.id(4, 2), 1, pg_temp.today() + 3, '10:00') $$,
  'P0073', 'SELF_BOOKING_NOT_ALLOWED', 'pro cannot request recurrence with themself'
);
select pg_temp.as_user(pg_temp.u(1));
select throws_ok(
  $$ select * from public.book_appointment(pg_temp.id(4, 1), pg_temp.id(5, 1), pg_temp.open_slot(pg_temp.id(2, 1), pg_temp.today() + 3, pg_temp.id(4, 1)), 'customer') $$,
  'P0073', 'SELF_BOOKING_NOT_ALLOWED', 'owner who serves cannot book themself as customer'
);
select throws_ok(
  $$ select * from public.book_package_item(pg_temp.id(8, 1), pg_temp.id(4, 1), pg_temp.open_slot(pg_temp.id(2, 1), pg_temp.today() + 3, pg_temp.id(4, 1))) $$,
  'P0073', 'SELF_BOOKING_NOT_ALLOWED', 'owner cannot book package item with themself'
);
select throws_ok(
  $$ select * from public.request_package(pg_temp.id(7, 1), pg_temp.id(4, 1), pg_temp.open_slot(pg_temp.id(2, 1), pg_temp.today() + 3, pg_temp.id(4, 1))) $$,
  'P0073', 'SELF_BOOKING_NOT_ALLOWED', 'owner cannot request package with themself'
);
select throws_ok(
  $$ select * from public.request_recurrence(pg_temp.id(4, 1), 1, pg_temp.today() + 3, '10:00') $$,
  'P0073', 'SELF_BOOKING_NOT_ALLOWED', 'owner cannot request recurrence with themself'
);
-- Attack: plain customer cannot spoof staff source.
select pg_temp.as_user(pg_temp.u(5));
select throws_ok(
  $$ select * from public.book_appointment(pg_temp.id(4, 2), pg_temp.id(5, 3), pg_temp.local_ts(3, 10, 0), 'owner') $$,
  'P0008', 'BOOKING_FORBIDDEN', 'customer cannot spoof owner source'
);
select throws_ok(
  $$ select * from public.book_appointment(pg_temp.id(4, 2), pg_temp.id(5, 3), pg_temp.local_ts(3, 10, 0), 'professional') $$,
  'P0008', 'BOOKING_FORBIDDEN', 'customer cannot spoof professional source'
);
reset role;

-- 6. dual_role_owner_as_customer_enforces_daily_limit_window_and_self_booking_off
select pg_temp.as_user(pg_temp.u(1));
select lives_ok(
  $$ select * from public.book_appointment(pg_temp.id(4, 2), pg_temp.id(5, 1), pg_temp.local_ts(4, 10, 0), 'customer') $$,
  'owner books first appointment of day with colleague as customer'
);
select throws_ok(
  $$ select * from public.book_appointment(pg_temp.id(4, 2), pg_temp.id(5, 1), pg_temp.local_ts(4, 11, 0), 'customer') $$,
  'P0002', 'DAILY_BOOKING_LIMIT', 'owner as customer hits daily limit on same day'
);
select throws_ok(
  $$ select * from public.book_appointment(pg_temp.id(4, 2), pg_temp.id(5, 1), pg_temp.local_ts(35, 10, 0), 'customer') $$,
  'P0053', 'BOOKING_WINDOW_CLOSED', 'owner as customer hits booking window'
);
select lives_ok(
  $$ select * from public.book_appointment(pg_temp.id(4, 2), pg_temp.id(5, 1), pg_temp.local_ts(4, 12, 0), 'owner', null, null, null, true) $$,
  'owner panel booking with owner source still bypasses daily limit'
);
reset role;
update public.shops set self_booking_enabled = false where id = pg_temp.id(1, 1);
select pg_temp.as_user(pg_temp.u(1));
select throws_ok(
  $$ select * from public.book_appointment(pg_temp.id(4, 2), pg_temp.id(5, 1), pg_temp.local_ts(5, 10, 0), 'customer') $$,
  'P0057', 'SELF_BOOKING_OFF', 'owner as customer blocked when self_booking_enabled is false'
);
select lives_ok(
  $$ select * from public.book_appointment(pg_temp.id(4, 2), pg_temp.id(5, 1), pg_temp.local_ts(5, 10, 0), 'owner', null, null, null, true) $$,
  'owner panel booking still works when self_booking_enabled is false'
);
reset role;
update public.shops set self_booking_enabled = true where id = pg_temp.id(1, 1);

-- 7. dual_role_cancel_and_reschedule_as_customer_enforce_90_min_and_self_booking_off + old-signature compat
insert into public.appointments (
  id, shop_id, professional_id, customer_id, professional_service_id, service_id,
  starts_at, ends_at, occupied_until, status, source,
  service_name_snapshot, service_duration_minutes_snapshot, service_price_cents_snapshot, professional_buffer_minutes_snapshot
) values
  (pg_temp.id(6, 1), pg_temp.id(1, 1), pg_temp.id(2, 2), pg_temp.id(5, 1), pg_temp.id(4, 2), pg_temp.id(3, 1),
    clock_timestamp() + interval '40 minutes', clock_timestamp() + interval '70 minutes', clock_timestamp() + interval '70 minutes',
    'confirmed', 'customer', 'Cut', 30, 5000, 0),
  (pg_temp.id(6, 2), pg_temp.id(1, 1), pg_temp.id(2, 2), pg_temp.id(5, 1), pg_temp.id(4, 2), pg_temp.id(3, 1),
    pg_temp.local_ts(6, 10, 0), pg_temp.local_ts(6, 10, 30), pg_temp.local_ts(6, 10, 30),
    'confirmed', 'customer', 'Cut', 30, 5000, 0),
  (pg_temp.id(6, 3), pg_temp.id(1, 1), pg_temp.id(2, 2), pg_temp.id(5, 1), pg_temp.id(4, 2), pg_temp.id(3, 1),
    clock_timestamp() + interval '5 minutes', clock_timestamp() + interval '35 minutes', clock_timestamp() + interval '35 minutes',
    'confirmed', 'owner', 'Cut', 30, 5000, 0),
  (pg_temp.id(6, 4), pg_temp.id(1, 1), pg_temp.id(2, 2), pg_temp.id(5, 3), pg_temp.id(4, 2), pg_temp.id(3, 1),
    pg_temp.local_ts(7, 10, 0), pg_temp.local_ts(7, 10, 30), pg_temp.local_ts(7, 10, 30),
    'confirmed', 'customer', 'Cut', 30, 5000, 0);

select pg_temp.as_user(pg_temp.u(1));
select throws_ok(
  $$ select * from public.cancel_appointment(pg_temp.id(6, 1), true) $$,
  'P0011', 'APPOINTMENT_LIFECYCLE_LOCKED', 'owner cancelling as customer inside 90 min is blocked'
);
select throws_ok(
  $$ select * from public.reschedule_appointment(pg_temp.id(6, 1), pg_temp.local_ts(6, 14, 0), false, true) $$,
  'P0011', 'APPOINTMENT_LIFECYCLE_LOCKED', 'owner rescheduling as customer inside 90 min is blocked'
);
-- Reschedule succeeds as customer when allowed, and clears zenc.acting_as.
select lives_ok(
  $$ select * from public.reschedule_appointment(pg_temp.id(6, 2), pg_temp.local_ts(6, 11, 0), false, true) $$,
  'owner rescheduling as customer outside 90 min succeeds'
);
select is(coalesce(current_setting('zenc.acting_as', true), ''), '', 'zenc.acting_as is cleared after reschedule');
reset role;

update public.shops set self_booking_enabled = false where id = pg_temp.id(1, 1);
select pg_temp.as_user(pg_temp.u(1));
select throws_ok(
  $$ select * from public.reschedule_appointment(pg_temp.id(6, 2), pg_temp.local_ts(6, 12, 0), false, true) $$,
  'P0057', 'SELF_BOOKING_OFF', 'owner rescheduling as customer blocked when self_booking_enabled is false'
);
select is(coalesce(current_setting('zenc.acting_as', true), ''), '', 'zenc.acting_as is cleared after failed reschedule');
-- Old 3-arg call defaults p_as_customer = false (keeps staff bypass).
select lives_ok(
  $$ select * from public.reschedule_appointment(pg_temp.id(6, 2), pg_temp.local_ts(6, 12, 0), false) $$,
  'old 3-arg reschedule_appointment keeps staff bypass'
);
-- Old 1-arg cancel_appointment defaults p_as_customer = false (works inside 90 min for owner).
select lives_ok(
  $$ select * from public.cancel_appointment(pg_temp.id(6, 3)) $$,
  'old 1-arg cancel_appointment keeps staff bypass inside 90 min'
);
select lives_ok(
  $$ select * from public.cancel_appointment(pg_temp.id(6, 1), false) $$,
  'explicit p_as_customer = false keeps staff bypass inside 90 min'
);
reset role;
update public.shops set self_booking_enabled = true where id = pg_temp.id(1, 1);

-- Attacks: wrong actor passing p_as_customer = false or true.
select pg_temp.as_user(pg_temp.u(5));
select throws_ok(
  $$ select * from public.cancel_appointment(pg_temp.id(6, 2), false) $$,
  'P0010', 'APPOINTMENT_FORBIDDEN', 'plain customer cannot cancel another booking with p_as_customer = false'
);
select throws_ok(
  $$ select * from public.reschedule_appointment(pg_temp.id(6, 2), pg_temp.local_ts(6, 15, 0), false, false) $$,
  'P0010', 'APPOINTMENT_FORBIDDEN', 'plain customer cannot reschedule another booking with p_as_customer = false'
);
select pg_temp.as_user(pg_temp.u(3));
select throws_ok(
  $$ select * from public.cancel_appointment(pg_temp.id(6, 4), true) $$,
  'P0010', 'APPOINTMENT_FORBIDDEN', 'pro passing p_as_customer = true on customer booking is forbidden'
);
-- Authenticated with empty sub claim.
select set_config('role', 'authenticated', true),
  set_config('request.jwt.claim.role', 'authenticated', true),
  set_config('request.jwt.claim.sub', '', true);
select throws_ok($$ select * from public.ensure_my_customer(pg_temp.id(1, 1)) $$, '42501', null, 'empty sub cannot ensure customer');
select throws_ok($$ select * from public.cancel_appointment(pg_temp.id(6, 4), true) $$, 'P0010', 'APPOINTMENT_FORBIDDEN', 'empty sub cannot cancel');
select throws_ok($$ select public.get_owner_customer(pg_temp.id(5, 3)) $$, 'P0007', 'CUSTOMER_UNAVAILABLE', 'empty sub cannot read owner customer');
reset role;

-- 8. dual_role_pro_cannot_mark_or_price_own_legacy_appointment (owner stays allowed per Q6 & D7)
insert into public.appointments (
  id, shop_id, professional_id, customer_id, professional_service_id, service_id,
  starts_at, ends_at, occupied_until, status, source, price_on_request,
  service_name_snapshot, service_duration_minutes_snapshot, service_price_cents_snapshot, professional_buffer_minutes_snapshot
) values
  (pg_temp.id(6, 5), pg_temp.id(1, 1), pg_temp.id(2, 2), pg_temp.id(5, 2), pg_temp.id(4, 4), pg_temp.id(3, 2),
    pg_temp.local_ts(8, 10, 0), pg_temp.local_ts(8, 10, 30), pg_temp.local_ts(8, 10, 30),
    'scheduled', 'customer', true, 'Quote', 30, null, 0),
  (pg_temp.id(6, 6), pg_temp.id(1, 1), pg_temp.id(2, 2), pg_temp.id(5, 1), pg_temp.id(4, 4), pg_temp.id(3, 2),
    pg_temp.local_ts(8, 11, 0), pg_temp.local_ts(8, 11, 30), pg_temp.local_ts(8, 11, 30),
    'scheduled', 'customer', true, 'Quote', 30, null, 0);

select pg_temp.as_user(pg_temp.u(3));
select throws_ok($$ select * from public.set_my_appointment_status(pg_temp.id(6, 5), 'completed') $$, 'P0010', 'APPOINTMENT_FORBIDDEN', 'pro cannot complete own legacy self-booking');
select throws_ok($$ select * from public.set_my_appointment_status(pg_temp.id(6, 5), 'no_show') $$, 'P0010', 'APPOINTMENT_FORBIDDEN', 'pro cannot mark no_show on own legacy self-booking');
select throws_ok($$ select * from public.set_appointment_price(pg_temp.id(6, 5), 5000) $$, 'P0010', 'APPOINTMENT_FORBIDDEN', 'pro cannot price own legacy self-booking');
select pg_temp.as_user(pg_temp.u(1));
select lives_ok($$ select * from public.set_appointment_price(pg_temp.id(6, 5), 5000) $$, 'owner can still price pro legacy self-booking (Q6)');
select lives_ok($$ select * from public.set_owner_appointment_status(pg_temp.id(6, 5), 'completed') $$, 'owner can still complete pro legacy self-booking (Q6)');
select lives_ok($$ select * from public.set_appointment_price(pg_temp.id(6, 6), 5000) $$, 'owner can price own booking with colleague (D7)');
select lives_ok($$ select * from public.set_owner_appointment_status(pg_temp.id(6, 6), 'completed') $$, 'owner can complete own booking with colleague (D7)');
reset role;

-- 9. dual_role_owner_cannot_update_own_customer_row_via_rls
select pg_temp.as_user(pg_temp.u(1));
select is(pg_temp.run_count(format('update public.customers set active = false, archived_at = now() where id = %L', pg_temp.id(5, 1))), 'ok:0', 'owner cannot update own customer row via RLS');
select is(pg_temp.run_count(format('update public.customers set active = false, archived_at = now() where id = %L', pg_temp.id(5, 3))), 'ok:1', 'owner can still update another customer row');
select is(pg_temp.run_count(format('update public.customers set active = true, archived_at = null where id = %L', pg_temp.id(5, 3))), 'ok:1', 'and take it back');
reset role;
select is((select active from public.customers where id = pg_temp.id(5, 1)), true, 'owner own customer row stayed active');
update public.customers set active = true where id = pg_temp.id(5, 3);

-- 10. dual_role_staff_cannot_read_or_write_own_customer_note_or_detail
select pg_temp.as_user(pg_temp.u(1));
select throws_ok($$ select public.get_owner_customer(pg_temp.id(5, 1)) $$, 'P0007', 'CUSTOMER_UNAVAILABLE', 'owner cannot read own customer detail in panel');
select lives_ok($$ select public.get_owner_customer(pg_temp.id(5, 2)) $$, 'owner can still read teammate customer detail');
select is((select count(*)::int from public.search_shop_customers(pg_temp.id(1, 1), '') where id = pg_temp.id(5, 1)), 0, 'search_shop_customers hides owner own record');
select pg_temp.as_user(pg_temp.u(3));
select throws_ok($$ select public.get_my_customer(pg_temp.id(5, 2)) $$, 'P0007', 'CUSTOMER_UNAVAILABLE', 'pro cannot read own customer detail');
select throws_ok($$ select public.set_my_customer_note(pg_temp.id(5, 2), 'self note') $$, 'P0007', 'CUSTOMER_UNAVAILABLE', 'pro cannot write note on own record');
select lives_ok($$ select public.set_my_customer_note(pg_temp.id(5, 3), 'prefers scissors') $$, 'pro can still write note on another customer');
select is((select count(*)::int from public.list_my_customers() where customer_id = pg_temp.id(5, 2)), 0, 'list_my_customers hides pro own record');
select is((select count(*)::int from public.list_my_customers() where customer_id = pg_temp.id(5, 3)), 1, 'list_my_customers keeps other clients');
select is((select count(*)::int from public.search_shop_customers(pg_temp.id(1, 1), '') where id = pg_temp.id(5, 2)), 0, 'search_shop_customers hides pro own record');
reset role;

-- 11. dual_role_export_my_data_omits_staff_written_notes
insert into public.recurrence_series (id, shop_id, customer_id, professional_service_id, local_start_date, local_start_time, interval_weeks) values
  (pg_temp.id(9, 2), pg_temp.id(1, 1), pg_temp.id(5, 3), pg_temp.id(4, 2), pg_temp.today() - 10, '10:00', 1);
insert into public.appointments (
  id, shop_id, professional_id, customer_id, professional_service_id, service_id,
  starts_at, ends_at, occupied_until, status, source, notes, recurrence_series_id, recurrence_occurrence_date,
  service_name_snapshot, service_duration_minutes_snapshot, service_price_cents_snapshot, professional_buffer_minutes_snapshot
) values
  (pg_temp.id(6, 7), pg_temp.id(1, 1), pg_temp.id(2, 2), pg_temp.id(5, 3), pg_temp.id(4, 2), pg_temp.id(3, 1),
    pg_temp.local_ts(-10, 10, 0), pg_temp.local_ts(-10, 10, 30), pg_temp.local_ts(-10, 10, 30),
    'completed', 'customer', 'cust note', null, null, 'Cut', 30, 5000, 0),
  (pg_temp.id(6, 8), pg_temp.id(1, 1), pg_temp.id(2, 2), pg_temp.id(5, 3), pg_temp.id(4, 2), pg_temp.id(3, 1),
    pg_temp.local_ts(-9, 10, 0), pg_temp.local_ts(-9, 10, 30), pg_temp.local_ts(-9, 10, 30),
    'completed', 'owner', 'owner secret', null, null, 'Cut', 30, 5000, 0),
  (pg_temp.id(6, 9), pg_temp.id(1, 1), pg_temp.id(2, 2), pg_temp.id(5, 3), pg_temp.id(4, 2), pg_temp.id(3, 1),
    pg_temp.local_ts(-8, 10, 0), pg_temp.local_ts(-8, 10, 30), pg_temp.local_ts(-8, 10, 30),
    'completed', 'professional', 'pro secret', null, null, 'Cut', 30, 5000, 0),
  (pg_temp.id(6, 10), pg_temp.id(1, 1), pg_temp.id(2, 2), pg_temp.id(5, 3), pg_temp.id(4, 2), pg_temp.id(3, 1),
    pg_temp.local_ts(-7, 10, 0), pg_temp.local_ts(-7, 10, 30), pg_temp.local_ts(-7, 10, 30),
    'completed', 'recurrence', 'rec secret', pg_temp.id(9, 2), pg_temp.today() - 7, 'Cut', 30, 5000, 0);

select pg_temp.as_user(pg_temp.u(5));
select is(
  (select e ->> 'notes' from jsonb_array_elements(public.export_my_data() -> 'appointments') e where e ->> 'source' = 'customer' and (e ->> 'id')::uuid = pg_temp.id(6, 7)),
  'cust note', 'export_my_data keeps customer-written notes'
);
select is(
  (select count(*)::int from jsonb_array_elements(public.export_my_data() -> 'appointments') e where e ->> 'source' in ('owner', 'professional', 'recurrence') and (e ? 'notes')),
  0, 'export_my_data omits notes key for staff and recurrence appointments'
);
reset role;

-- 12. dual_role_work_conflict_detects_overlap_and_ignores_buffer_and_cancelled
insert into public.appointments (
  id, shop_id, professional_id, customer_id, professional_service_id, service_id,
  starts_at, ends_at, occupied_until, status, source,
  service_name_snapshot, service_duration_minutes_snapshot, service_price_cents_snapshot, professional_buffer_minutes_snapshot
) values
  (pg_temp.id(6, 11), pg_temp.id(1, 1), pg_temp.id(2, 2), pg_temp.id(5, 3), pg_temp.id(4, 2), pg_temp.id(3, 1),
    pg_temp.local_ts(10, 10, 0), pg_temp.local_ts(10, 10, 30), pg_temp.local_ts(10, 10, 45),
    'confirmed', 'customer', 'Cut', 30, 5000, 15),
  (pg_temp.id(6, 12), pg_temp.id(1, 1), pg_temp.id(2, 2), pg_temp.id(5, 3), pg_temp.id(4, 2), pg_temp.id(3, 1),
    pg_temp.local_ts(10, 14, 0), pg_temp.local_ts(10, 14, 30), pg_temp.local_ts(10, 14, 45),
    'cancelled', 'customer', 'Cut', 30, 5000, 15);

select pg_temp.as_user(pg_temp.u(3));
select results_eq(
  $$ select has_conflict, starts_at, ends_at from public.my_work_conflict(pg_temp.local_ts(10, 10, 15), pg_temp.local_ts(10, 10, 45)) $$,
  $$ values (true, pg_temp.local_ts(10, 10, 0), pg_temp.local_ts(10, 10, 30)) $$,
  'work conflict detects overlapping confirmed appointment'
);
select results_eq(
  $$ select has_conflict, starts_at, ends_at from public.my_work_conflict(pg_temp.local_ts(10, 10, 30), pg_temp.local_ts(10, 11, 0)) $$,
  $$ values (false, null::timestamptz, null::timestamptz) $$,
  'work conflict ignores buffer time after ends_at'
);
select results_eq(
  $$ select has_conflict, starts_at, ends_at from public.my_work_conflict(pg_temp.local_ts(10, 14, 0), pg_temp.local_ts(10, 14, 30)) $$,
  $$ values (false, null::timestamptz, null::timestamptz) $$,
  'work conflict ignores cancelled appointments'
);

-- 13. dual_role_work_conflict_only_queries_caller_own_schedule
select pg_temp.as_user(pg_temp.u(5));
select results_eq(
  $$ select has_conflict, starts_at, ends_at from public.my_work_conflict(pg_temp.local_ts(10, 10, 0), pg_temp.local_ts(10, 10, 30)) $$,
  $$ values (false, null::timestamptz, null::timestamptz) $$,
  'plain customer sees no conflict even when pro A2 is booked'
);
reset role;

-- 14. dual_role_notifications_audience_splits_work_and_personal_same_appointment_no_collision + Q3/Q4 checks
-- Owner A (u1) is customer AND partner of Shop A; pro A2 (u3) cancels, so u1 gets BOTH personal and work rows on the same appt.
insert into public.appointments (
  id, shop_id, professional_id, customer_id, professional_service_id, service_id,
  starts_at, ends_at, occupied_until, status, source,
  service_name_snapshot, service_duration_minutes_snapshot, service_price_cents_snapshot, professional_buffer_minutes_snapshot
) values
  (pg_temp.id(6, 13), pg_temp.id(1, 1), pg_temp.id(2, 2), pg_temp.id(5, 1), pg_temp.id(4, 2), pg_temp.id(3, 1),
    pg_temp.local_ts(11, 10, 0), pg_temp.local_ts(11, 10, 30), pg_temp.local_ts(11, 10, 30),
    'confirmed', 'customer', 'Cut', 30, 5000, 0);
delete from public.notifications where appointment_id = pg_temp.id(6, 13);
select pg_temp.as_user(pg_temp.u(3));
select lives_ok($$ select * from public.cancel_appointment(pg_temp.id(6, 13), false) $$, 'pro A2 cancels owner A booking');
reset role;

select is(
  (select count(*)::int from public.notifications where appointment_id = pg_temp.id(6, 13) and user_id = pg_temp.u(1) and kind = 'appointment_cancelled' and audience = 'personal' and event_key not like '%:work'),
  1, 'owner A gets personal cancellation row without :work key suffix'
);
select is(
  (select count(*)::int from public.notifications where appointment_id = pg_temp.id(6, 13) and user_id = pg_temp.u(1) and kind = 'appointment_cancelled' and audience = 'work' and event_key like '%:work'),
  1, 'owner A also gets work cancellation row with :work key suffix (no collision)'
);

-- Unread count / mark read / delete scoping with p_audience and old-signature compatibility.
delete from public.notifications where user_id = pg_temp.u(1);
insert into public.notifications (user_id, shop_id, kind, params, event_key, audience) values
  (pg_temp.u(1), pg_temp.id(1, 1), 'appointment_cancelled', '{}', 't114-u1-a-pers', 'personal'),
  (pg_temp.u(1), pg_temp.id(1, 1), 'appointment_cancelled', '{}', 't114-u1-a-work', 'work'),
  (pg_temp.u(1), pg_temp.id(1, 2), 'appointment_confirmed', '{}', 't114-u1-b-pers', 'personal');
select pg_temp.as_user(pg_temp.u(1));
select is(public.count_unread_notifications(pg_temp.id(1, 1), 'personal'), 2, 'personal count spans Shop A and Shop B and excludes work rows');
select is(public.count_unread_notifications(pg_temp.id(1, 1), 'work'), 1, 'work count includes only Shop A work rows');
select is(public.count_unread_notifications(), 3, 'old 0-arg count_unread_notifications counts all rows');
select is(public.count_unread_notifications(pg_temp.id(1, 1)), 2, 'old 1-arg count_unread_notifications uses shop filter');
select is(public.mark_notifications_read(null, pg_temp.id(1, 1), 'work'), 1, 'mark read for work touches only Shop A work row');
select is(public.count_unread_notifications(pg_temp.id(1, 1), 'personal'), 2, 'personal rows remain unread after marking work read');
select is(public.mark_notifications_read(null, pg_temp.id(1, 1)), 1, 'old 2-arg mark_notifications_read marks remaining Shop A row');
select is(public.delete_notifications(null, pg_temp.id(1, 1), 'personal'), 2, 'delete for personal deletes Shop A and Shop B personal rows');
select is(public.delete_notifications(null, pg_temp.id(1, 1)), 1, 'old 2-arg delete_notifications removes remaining Shop A work row');
reset role;

-- Q4: internal helpers called the old way (without target_audience) still classify via notification_audience.
select lives_ok(
  $$ select public.add_inbox_event(pg_temp.u(2), pg_temp.id(1, 1), 'recurrence_requested', '{}'::jsonb, 't114-old-event', null) $$,
  'old 6-arg add_inbox_event still works'
);
select is((select audience from public.notifications where user_id = pg_temp.u(2) and kind = 'recurrence_requested' and event_key like 't114-old-event%'), 'work', 'old 6-arg add_inbox_event classifies work kind');
select lives_ok(
  $$ select public.add_inbox_notification(pg_temp.u(5), 'appointment_confirmed', (select a from public.appointments a where a.id = pg_temp.id(6, 7)), ':t114old', null) $$,
  'old 5-arg add_inbox_notification still works'
);
select is((select audience from public.notifications where user_id = pg_temp.u(5) and kind = 'appointment_confirmed' and event_key like '%:t114old%'), 'personal', 'old 5-arg add_inbox_notification classifies personal kind');

-- Q3: trigger never raises for dual kind without audience (falls back to personal), and unknown kind returns null from classifier.
select lives_ok(
  $$ insert into public.notifications (user_id, shop_id, kind, params, event_key) values (pg_temp.u(5), pg_temp.id(1, 1), 'appointment_cancelled', '{}', 't114-dual-fallback') $$,
  'dual kind without audience falls back instead of raising (Q3)'
);
select is((select audience from public.notifications where event_key = 't114-dual-fallback'), 'personal', 'dual kind fallback audience is personal (Q3)');
select is(public.notification_audience('unknown'), null, 'unknown kind returns null from notification_audience');

-- Q3: exhaustive check against notifications_kind_check constraint.
select ok(
  (select count(*) from pg_constraint c, lateral regexp_matches(pg_get_constraintdef(c.oid), '''([a-z0-9_]+)''', 'g') m
   where c.conrelid = 'public.notifications'::regclass and c.conname = 'notifications_kind_check') >= 19,
  'notifications_kind_check exposes all allowed kinds'
);
select is(
  (select array_agg(m[1] order by m[1])
   from pg_constraint c, lateral regexp_matches(pg_get_constraintdef(c.oid), '''([a-z0-9_]+)''', 'g') m
   where c.conrelid = 'public.notifications'::regclass and c.conname = 'notifications_kind_check'
     and public.notification_audience(m[1]) not in ('work', 'personal')),
  null::text[],
  'every non-dual kind in notifications_kind_check classifies to work or personal'
);
select is(
  (select array_agg(m[1] order by m[1])
   from pg_constraint c, lateral regexp_matches(pg_get_constraintdef(c.oid), '''([a-z0-9_]+)''', 'g') m
   where c.conrelid = 'public.notifications'::regclass and c.conname = 'notifications_kind_check'
     and public.notification_audience(m[1]) is null),
  array['appointment_cancelled', 'appointment_rescheduled'],
  'only the two dual kinds return null from notification_audience'
);
select is(pg_temp.dual_calls_without_audience(), '{}'::text[], 'no function emits dual notification kinds without audience (Q3)');

-- 15. dual_role_notifications_set_shop_keeps_records_found_unscoped
insert into public.notifications (user_id, kind, params, event_key) values (pg_temp.u(1), 'records_found', '{}', 't114-rf');
select is((select shop_id from public.notifications where event_key = 't114-rf'), null::uuid, 'records_found for owner stays unscoped');
select is((select audience from public.notifications where event_key = 't114-rf'), 'personal', 'records_found has personal audience');

-- 16. dual_role_payout_notifications_carry_shop_id_and_work_audience
insert into public.appointments (
  id, shop_id, professional_id, customer_id, professional_service_id, service_id,
  starts_at, ends_at, occupied_until, status, source,
  service_name_snapshot, service_duration_minutes_snapshot, service_price_cents_snapshot, professional_buffer_minutes_snapshot
) values
  (pg_temp.id(6, 14), pg_temp.id(1, 1), pg_temp.id(2, 2), pg_temp.id(5, 3), pg_temp.id(4, 2), pg_temp.id(3, 1),
    pg_temp.local_ts(-2, 10, 0), pg_temp.local_ts(-2, 10, 30), pg_temp.local_ts(-2, 10, 30),
    'completed', 'customer', 'Cut', 30, 10000, 0);
select ok(public.enqueue_payout_due_notifications(pg_temp.local_ts(0, 9, 0)) >= 1, 'enqueue_payout_due_notifications creates work notices');
select is((select shop_id from public.notifications where user_id = pg_temp.u(1) and kind = 'payout_due' order by created_at desc limit 1), pg_temp.id(1, 1), 'payout_due carries shop_id');
select is((select audience from public.notifications where user_id = pg_temp.u(1) and kind = 'payout_due' order by created_at desc limit 1), 'work', 'payout_due has work audience');
select is((select payload ->> 'shop_id' from public.notification_outbox where recipient_user_id = pg_temp.u(1) and event_type = 'payout.due' order by created_at desc limit 1), pg_temp.id(1, 1)::text, 'payout.due push payload carries shop_id');

select pg_temp.as_user(pg_temp.u(1));
select lives_ok($$ select public.record_professional_payout(pg_temp.id(2, 2), 5000, pg_temp.today()) $$, 'owner records payout for pro A2');
reset role;
select is((select shop_id from public.notifications where user_id = pg_temp.u(3) and kind = 'payout_paid' order by created_at desc limit 1), pg_temp.id(1, 1), 'payout_paid carries shop_id');
select is((select audience from public.notifications where user_id = pg_temp.u(3) and kind = 'payout_paid' order by created_at desc limit 1), 'work', 'payout_paid has work audience');
select is((select payload ->> 'shop_id' from public.notification_outbox where recipient_user_id = pg_temp.u(3) and event_type = 'payout.paid' order by created_at desc limit 1), pg_temp.id(1, 1)::text, 'payout.paid push payload carries shop_id');

-- 17. dual_role_anon_denied_new_rpcs_and_professionals_user_id_still_hidden + old overloads dropped
select hasnt_function('public', 'cancel_appointment', array['uuid'], 'old cancel_appointment(uuid) dropped');
select hasnt_function('public', 'reschedule_appointment', array['uuid', 'timestamptz', 'boolean'], 'old 3-arg reschedule_appointment dropped');
select hasnt_function('public', 'add_inbox_event', array['uuid', 'uuid', 'text', 'jsonb', 'text', 'text'], 'old 6-arg add_inbox_event dropped');
select hasnt_function('public', 'add_inbox_notification', array['uuid', 'text', 'public.appointments', 'text', 'text'], 'old 5-arg add_inbox_notification dropped');
select hasnt_function('public', 'count_unread_notifications', array['uuid'], 'old 1-arg count_unread_notifications dropped');
select hasnt_function('public', 'mark_notifications_read', array['uuid[]', 'uuid'], 'old 2-arg mark_notifications_read dropped');
select hasnt_function('public', 'delete_notifications', array['uuid[]', 'uuid'], 'old 2-arg delete_notifications dropped');

select is(has_column_privilege('anon', 'public.professionals', 'user_id', 'select'), false, 'anon cannot select professionals.user_id');
select is(has_column_privilege('authenticated', 'public.professionals', 'user_id', 'select'), false, 'authenticated cannot select professionals.user_id');
select is(has_function_privilege('authenticated', 'public.notification_audience(text)', 'execute'), false, 'authenticated cannot call notification_audience');
select is(has_function_privilege('authenticated', 'public.notifications_set_audience()', 'execute'), false, 'authenticated cannot call notifications_set_audience');
select is(has_function_privilege('authenticated', 'public.add_inbox_event(uuid, uuid, text, jsonb, text, text, text)', 'execute'), false, 'authenticated cannot call add_inbox_event');
select is(has_function_privilege('authenticated', 'public.add_inbox_notification(uuid, text, public.appointments, text, text, text)', 'execute'), false, 'authenticated cannot call add_inbox_notification');

select pg_temp.as_anon();
select throws_ok($$ select * from public.get_my_work_place() $$, '42501', null, 'anon denied get_my_work_place');
select throws_ok($$ select * from public.my_work_conflict(now(), now() + interval '30 minutes') $$, '42501', null, 'anon denied my_work_conflict');
select throws_ok($$ select * from public.cancel_appointment(pg_temp.id(6, 4)) $$, '42501', null, 'anon denied old 1-arg cancel_appointment');
select throws_ok($$ select * from public.cancel_appointment(pg_temp.id(6, 4), true) $$, '42501', null, 'anon denied 2-arg cancel_appointment');
select throws_ok($$ select * from public.reschedule_appointment(pg_temp.id(6, 4), now() + interval '1 day', false) $$, '42501', null, 'anon denied old 3-arg reschedule_appointment');
select throws_ok($$ select * from public.reschedule_appointment(pg_temp.id(6, 4), now() + interval '1 day', false, true) $$, '42501', null, 'anon denied 4-arg reschedule_appointment');
select throws_ok($$ select public.count_unread_notifications(pg_temp.id(1, 1)) $$, '42501', null, 'anon denied old 1-arg count_unread_notifications');
select throws_ok($$ select public.count_unread_notifications(pg_temp.id(1, 1), 'personal') $$, '42501', null, 'anon denied 2-arg count_unread_notifications');
select throws_ok($$ select public.mark_notifications_read(null, pg_temp.id(1, 1)) $$, '42501', null, 'anon denied old 2-arg mark_notifications_read');
select throws_ok($$ select public.mark_notifications_read(null, pg_temp.id(1, 1), 'personal') $$, '42501', null, 'anon denied 3-arg mark_notifications_read');
select throws_ok($$ select public.delete_notifications(null, pg_temp.id(1, 1)) $$, '42501', null, 'anon denied old 2-arg delete_notifications');
select throws_ok($$ select public.delete_notifications(null, pg_temp.id(1, 1), 'personal') $$, '42501', null, 'anon denied 3-arg delete_notifications');
select throws_ok($$ select public.add_inbox_event(pg_temp.u(1), pg_temp.id(1, 1), 'payout_due', '{}'::jsonb, 'k', null, 'work') $$, '42501', null, 'anon denied 7-arg add_inbox_event');
select throws_ok($$ select public.add_inbox_notification(pg_temp.u(1), 'appointment_confirmed', null::public.appointments, '', null, 'personal') $$, '42501', null, 'anon denied 6-arg add_inbox_notification');
select throws_ok($$ select public.notification_audience('payout_due') $$, '42501', null, 'anon denied notification_audience');
reset role;

-- 18. dual_role_professional_deletion_blocked_by_future_personal_or_work_booking_and_owner_still_blocked
-- Clear pro A2's earlier future bookings, of both sides, so we isolate each one.
update public.appointments set status = 'cancelled' where starts_at > clock_timestamp()
  and (professional_id = pg_temp.id(2, 2) or customer_id in (select id from public.customers where user_id = pg_temp.u(3)));
-- A plan still running blocks the deletion too.
update public.recurrence_series set active = false, ended_at = clock_timestamp() where active;
insert into public.appointments (
  id, shop_id, professional_id, customer_id, professional_service_id, service_id,
  starts_at, ends_at, occupied_until, status, source,
  service_name_snapshot, service_duration_minutes_snapshot, service_price_cents_snapshot, professional_buffer_minutes_snapshot
) values
  (pg_temp.id(6, 15), pg_temp.id(1, 2), pg_temp.id(2, 3), pg_temp.id(5, 7), pg_temp.id(4, 5), pg_temp.id(3, 3),
    pg_temp.local_ts(12, 10, 0), pg_temp.local_ts(12, 10, 30), pg_temp.local_ts(12, 10, 30),
    'confirmed', 'customer', 'Style', 30, 6000, 0);

select pg_temp.as_user(pg_temp.u(3));
select throws_ok($$ select public.prepare_account_deletion() $$, 'P0018', 'ACCOUNT_DELETION_BLOCKED', 'pro deletion blocked by future personal booking alone');
reset role;

update public.appointments set status = 'cancelled' where id = pg_temp.id(6, 15);
insert into public.appointments (
  id, shop_id, professional_id, customer_id, professional_service_id, service_id,
  starts_at, ends_at, occupied_until, status, source,
  service_name_snapshot, service_duration_minutes_snapshot, service_price_cents_snapshot, professional_buffer_minutes_snapshot
) values
  (pg_temp.id(6, 16), pg_temp.id(1, 1), pg_temp.id(2, 2), pg_temp.id(5, 3), pg_temp.id(4, 2), pg_temp.id(3, 1),
    pg_temp.local_ts(12, 11, 0), pg_temp.local_ts(12, 11, 30), pg_temp.local_ts(12, 11, 30),
    'confirmed', 'customer', 'Cut', 30, 5000, 0);

select pg_temp.as_user(pg_temp.u(3));
select throws_ok($$ select public.prepare_account_deletion() $$, 'P0018', 'ACCOUNT_DELETION_BLOCKED', 'pro deletion blocked by future work booking alone');
reset role;

update public.appointments set status = 'cancelled' where id = pg_temp.id(6, 16);
select pg_temp.as_user(pg_temp.u(3));
select lives_ok($$ select public.prepare_account_deletion() $$, 'pro deletion succeeds once personal and work future bookings are cancelled');
select pg_temp.as_user(pg_temp.u(1));
select throws_ok($$ select public.prepare_account_deletion() $$, '42501', 'FORBIDDEN', 'owner deletion is still blocked');
reset role;

-- 19. The phone rules for staff who type a customer do not stand in the way of staff who ARE the customer.
select pg_temp.signup(8, 'Owner C', '11911400008'), pg_temp.signup(9, 'Pro C', '11911400009');
update public.profiles set role = 'owner' where user_id = pg_temp.u(8);
update public.profiles set role = 'professional' where user_id = pg_temp.u(9);
insert into public.shops (id, name, slug, owner_user_id, timezone, setup_completed_at) values
  (pg_temp.id(1, 3), 'Shop C', 't114-c', pg_temp.u(8), 'America/Sao_Paulo', now());
insert into public.professionals (id, shop_id, user_id, name, active) values
  (pg_temp.id(2, 8), pg_temp.id(1, 3), pg_temp.u(8), 'Owner C', true), (pg_temp.id(2, 9), pg_temp.id(1, 3), pg_temp.u(9), 'Pro C', true);
insert into public.services (id, shop_id, name, duration_minutes, price_cents) values (pg_temp.id(3, 9), pg_temp.id(1, 3), 'Cut', 30, 5000);
delete from public.professional_services where shop_id = pg_temp.id(1, 3);
insert into public.professional_services (id, shop_id, professional_id, service_id) values (pg_temp.id(4, 9), pg_temp.id(1, 3), pg_temp.id(2, 8), pg_temp.id(3, 9));
insert into public.customers (id, shop_id, full_name, phone) values (pg_temp.id(5, 19), pg_temp.id(1, 3), 'Nick', '11911400008');

select pg_temp.as_user(pg_temp.u(8));
select lives_ok($$ select public.ensure_my_customer(pg_temp.id(1, 3)) $$, 'an owner whose number is on another record can still be a customer of the own business');
reset role;
select is((select phone from public.customers where shop_id = pg_temp.id(1, 3) and user_id = pg_temp.u(8)), null, 'the number stays with the record that had it, as for any customer');
update auth.users set email_confirmed_at = null where id = pg_temp.u(9);
select pg_temp.as_user(pg_temp.u(9));
select lives_ok($$ select public.ensure_my_customer(pg_temp.id(1, 3)) $$, 'staff with an e-mail not confirmed can be a customer of the own business');
select lives_ok($$ select public.update_my_profile('Pro C', '11911400019') $$, 'and can change their number');
reset role;
update auth.users set email_confirmed_at = now() where id = pg_temp.u(9);

insert into public.customer_links (shop_id, customer_id, user_id, matched_by, checked, typed_name, typed_phone)
select shop_id, id, pg_temp.u(9), 'phone', false, 'Someone', '11911400029' from public.customers where shop_id = pg_temp.id(1, 3) and user_id = pg_temp.u(9);
insert into public.appointments (id, shop_id, professional_id, customer_id, professional_service_id, service_id, starts_at, ends_at, occupied_until, status, source,
  service_name_snapshot, service_duration_minutes_snapshot, service_price_cents_snapshot, professional_buffer_minutes_snapshot)
select pg_temp.id(6, 20 + n), pg_temp.id(1, 3), pg_temp.id(2, 8), c.id, pg_temp.id(4, 9), pg_temp.id(3, 9), pg_temp.local_ts(8 + n, 10, 0), pg_temp.local_ts(8 + n, 10, 30),
  pg_temp.local_ts(8 + n, 10, 30), 'confirmed', case n when 1 then 'customer' else 'owner' end::public.appointment_source, 'Cut', 30, 5000, 0
from public.customers c, generate_series(1, 2) n where c.shop_id = pg_temp.id(1, 3) and c.user_id = pg_temp.u(9);
select pg_temp.as_user(pg_temp.u(9));
select lives_ok($$ select public.refuse_item(pg_temp.id(6, 22)) $$, 'staff can say that a booking of the own business is not theirs');
reset role;
select is((select c.user_id from public.appointments a join public.customers c on c.id = a.customer_id where a.id = pg_temp.id(6, 22)), null, 'the refused booking left their record');
select is(coalesce(current_setting('zenc.self_customer', true), ''), '', 'the mark does not stay on');

select pg_temp.as_user(pg_temp.u(8));
select throws_ok($$ insert into public.customers (shop_id, full_name, phone) values (pg_temp.id(1, 3), 'Typed', '11911400008') $$, 'P0071', null, 'staff who type a number in use are still refused');
select is((select count(*)::int from public.find_customers_by_name('Owner C')), 0, 'the search by name does not return the person who searches');
reset role;
update public.customers set created_by_professional_id = pg_temp.id(2, 9) where shop_id = pg_temp.id(1, 3) and user_id = pg_temp.u(9);
select pg_temp.as_user(pg_temp.u(9));
select is((select count(*)::int from public.professional_search_customers('Pro C')), 0, 'nor does the search of the professional');
reset role;

-- 20. A package from the customer's side is the person's own, whoever they work for.
insert into public.customer_packages (id, shop_id, customer_id, package_id, name, price_cents, status, sold_by_user_id, paid_at) values
  (pg_temp.id(8, 5), pg_temp.id(1, 1), pg_temp.id(5, 3), pg_temp.id(7, 1), 'Pkg of somebody else', 5000, 'active', pg_temp.u(2), now());
insert into public.customer_package_items (customer_package_id, shop_id, service_id, quantity, item_total_cents, unit_share_cents) values
  (pg_temp.id(8, 5), pg_temp.id(1, 1), pg_temp.id(3, 1), 3, 5000, 1667);
update public.customer_packages set paid_at = now() where id = pg_temp.id(8, 1);
select pg_temp.as_user(pg_temp.u(1));
select throws_ok($$ select public.get_customer_package(pg_temp.id(8, 5), true) $$, 'P0048', null, 'an owner does not open the package of a customer from the customer side');
select throws_ok($$ select * from public.book_package_item(pg_temp.id(8, 5), pg_temp.id(4, 2), pg_temp.local_ts(9, 15, 0), null, false, true) $$, 'P0048', null, 'nor books with it there');
select is(public.get_customer_package(pg_temp.id(8, 5)) ->> 'paid_at' is not null, true, 'the panel, asking the old way, still opens it with its payment');
select is(public.get_customer_package(pg_temp.id(8, 1), true) ->> 'paid_at', null, 'the own package is seen as a customer sees it, without the payment');
select is(public.get_customer_package(pg_temp.id(8, 1), true) ->> 'refusable' is not null, true, 'and opens');
select pg_temp.as_user(pg_temp.u(5));
select is(public.get_customer_package(pg_temp.id(8, 5), true) ->> 'id', pg_temp.id(8, 5)::text, 'a plain customer opens theirs');
select throws_ok($$ select public.get_customer_package(pg_temp.id(8, 1), true) $$, 'P0048', null, 'and not the one of the owner');
select throws_ok($$ select public.get_customer_package(pg_temp.id(8, 1), false) $$, 'P0048', null, 'whatever they say about who they are');
select pg_temp.as_anon();
select throws_ok($$ select public.get_customer_package(pg_temp.id(8, 1), true) $$, '42501', null, 'anon denied get_customer_package');
select throws_ok($$ select * from public.book_package_item(pg_temp.id(8, 1), pg_temp.id(4, 2), now(), null, false, true) $$, '42501', null, 'anon denied book_package_item');
reset role;

select * from finish();
rollback;
