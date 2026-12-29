begin;

create extension if not exists pgtap with schema extensions;

select no_plan();

create function pg_temp.u(n integer) returns uuid language sql as $$ select ('a1090000-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid $$;
create function pg_temp.id(kind integer, n integer) returns uuid language sql as $$ select ('a109' || kind || '000-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid $$;

-- 1. Exact list of public functions executable by anon.
select is(
  (
    select array_agg(p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' order by p.proname, pg_get_function_identity_arguments(p.oid))
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.prorettype <> 'trigger'::regtype
      and has_function_privilege('anon', p.oid, 'EXECUTE')
  ),
  array[
    'get_available_slots(professional_id uuid, local_date date, professional_service_id uuid, p_duration_minutes integer, p_exclude_appointment_id uuid)',
    'list_hub_shops()',
    'list_unavailable_dates(professional_id uuid, from_date date, to_date date)',
    'resolve_effective_service(target_professional_service_id uuid)',
    'signup_phone_available(p_phone text)'
  ],
  'anon can execute exactly the five intended public functions'
);

-- Fixtures: owner, customer, three shops (open, unfinished, self-booking off), each with one pro working Mon-Fri 09:00-12:00.
insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at)
values
  ('00000000-0000-0000-0000-000000000000', pg_temp.u(1), 'authenticated', 'authenticated', 't109-owner1@example.com', 'x', now()),
  ('00000000-0000-0000-0000-000000000000', pg_temp.u(2), 'authenticated', 'authenticated', 't109-cust@example.com', 'x', now()),
  ('00000000-0000-0000-0000-000000000000', pg_temp.u(3), 'authenticated', 'authenticated', 't109-owner2@example.com', 'x', now()),
  ('00000000-0000-0000-0000-000000000000', pg_temp.u(4), 'authenticated', 'authenticated', 't109-owner3@example.com', 'x', now());
update public.profiles set role = 'owner' where user_id in (pg_temp.u(1), pg_temp.u(3), pg_temp.u(4));

insert into public.shops (id, name, slug, owner_user_id, timezone, setup_completed_at, self_booking_enabled, booking_window_days) values
  (pg_temp.id(1, 1), 'Open Shop', 't109-open', pg_temp.u(1), 'America/Sao_Paulo', now(), true, 14),
  (pg_temp.id(1, 2), 'Unfinished Shop', 't109-closed', pg_temp.u(3), 'America/Sao_Paulo', null, true, 14),
  (pg_temp.id(1, 3), 'No Self Booking', 't109-noself', pg_temp.u(4), 'America/Sao_Paulo', now(), false, 14);

insert into public.professionals (id, shop_id, name) values
  (pg_temp.id(2, 1), pg_temp.id(1, 1), 'Pro Open'),
  (pg_temp.id(2, 2), pg_temp.id(1, 2), 'Pro Closed'),
  (pg_temp.id(2, 3), pg_temp.id(1, 3), 'Pro NoSelf');

insert into public.customers (id, shop_id, user_id, full_name, email)
values (pg_temp.id(3, 1), pg_temp.id(1, 1), pg_temp.u(2), 'Cust', 't109-cust@example.com');

insert into public.services (id, shop_id, name, duration_minutes, price_cents) values
  (pg_temp.id(4, 1), pg_temp.id(1, 1), 'Cut', 30, 4000);

insert into public.professional_services (id, shop_id, professional_id, service_id) values
  (pg_temp.id(5, 1), pg_temp.id(1, 1), pg_temp.id(2, 1), pg_temp.id(4, 1));

insert into public.working_periods (shop_id, professional_id, weekday, start_time, end_time)
select s.id, p.id, w, '09:00', '12:00'
from public.shops s
join public.professionals p on p.shop_id = s.id
cross join generate_series(1, 5) as w
where s.id in (pg_temp.id(1, 1), pg_temp.id(1, 2), pg_temp.id(1, 3));

-- Pick a weekday inside the 14-day window (next Monday).
select set_config('t109.monday', (date_trunc('week', (clock_timestamp() at time zone 'America/Sao_Paulo')::date) + interval '7 days')::date::text, false);
select set_config('t109.today', (clock_timestamp() at time zone 'America/Sao_Paulo')::date::text, false);

-- Book 09:00-09:30 on next Monday so we can test p_exclude_appointment_id is ignored for anon.
insert into public.appointments (
  id, shop_id, professional_id, customer_id, professional_service_id, service_id,
  starts_at, ends_at, occupied_until, status, source,
  service_name_snapshot, service_duration_minutes_snapshot, service_price_cents_snapshot, professional_buffer_minutes_snapshot
) values (
  pg_temp.id(6, 1), pg_temp.id(1, 1), pg_temp.id(2, 1), pg_temp.id(3, 1), pg_temp.id(5, 1), pg_temp.id(4, 1),
  (current_setting('t109.monday')::date + time '09:00') at time zone 'America/Sao_Paulo',
  (current_setting('t109.monday')::date + time '09:30') at time zone 'America/Sao_Paulo',
  (current_setting('t109.monday')::date + time '09:30') at time zone 'America/Sao_Paulo',
  'scheduled', 'customer', 'Cut', 30, 4000, 0
);

-- Switch to anon.
set local role anon;

-- 2. Cannot book.
select throws_ok(
  format(
    $$ select * from public.book_appointment(%L, %L, %L::timestamptz, 'customer', null) $$,
    pg_temp.id(5, 1), pg_temp.id(3, 1),
    ((current_setting('t109.monday')::date + time '10:00') at time zone 'America/Sao_Paulo')::text
  ),
  '42501', null, 'anon cannot call book_appointment'
);

-- 3. Clamping: dates before today or beyond booking_window_days (14) are excluded, even for wide ranges.
select ok(
  not exists (
    select 1
    from public.list_unavailable_dates(
      pg_temp.id(2, 1),
      current_setting('t109.today')::date - 30,
      current_setting('t109.today')::date + 200
    ) as d
    where d < current_setting('t109.today')::date
       or d > current_setting('t109.today')::date + 14
  ),
  'anon range is clamped to [today, today + booking_window_days] without throwing P0043'
);

select ok(
  exists (
    select 1
    from public.list_unavailable_dates(
      pg_temp.id(2, 1),
      current_setting('t109.today')::date - 30,
      current_setting('t109.today')::date + 200
    ) as d
  ),
  'clamped range still returns weekend unavailable days inside the window'
);

-- 4. Unfinished and self-booking-off shops return nothing for anon.
select is(
  (select count(*)::int from public.list_unavailable_dates(
    pg_temp.id(2, 2),
    current_setting('t109.today')::date,
    current_setting('t109.today')::date + 14
  )),
  0,
  'unfinished shop returns nothing to anon'
);

select is(
  (select count(*)::int from public.list_unavailable_dates(
    pg_temp.id(2, 3),
    current_setting('t109.today')::date,
    current_setting('t109.today')::date + 14
  )),
  0,
  'self-booking-off shop returns nothing to anon'
);

-- 5. get_available_slots ignores p_duration_minutes and p_exclude_appointment_id for anon.
select is(
  (select array_agg(local_time order by local_time)
   from public.get_available_slots(pg_temp.id(2, 1), current_setting('t109.monday')::date, pg_temp.id(5, 1), 15, pg_temp.id(6, 1))),
  (select array_agg(local_time order by local_time)
   from public.get_available_slots(pg_temp.id(2, 1), current_setting('t109.monday')::date, pg_temp.id(5, 1), null, null)),
  'anon get_available_slots ignores p_duration_minutes and p_exclude_appointment_id'
);

-- 09:00 must stay occupied even though p_exclude_appointment_id named that booking.
select ok(
  not exists (
    select 1
    from public.get_available_slots(pg_temp.id(2, 1), current_setting('t109.monday')::date, pg_temp.id(5, 1), 30, pg_temp.id(6, 1))
    where local_time = time '09:00'
  ),
  'anon cannot probe or uncover an existing booking via p_exclude_appointment_id'
);

reset role;

-- 6. Authenticated callers keep both parameters working.
set local role authenticated;
select set_config('request.jwt.claim.sub', pg_temp.u(2)::text, true);
select set_config('request.jwt.claim.role', 'authenticated', true);

select ok(
  exists (
    select 1
    from public.get_available_slots(pg_temp.id(2, 1), current_setting('t109.monday')::date, pg_temp.id(5, 1), 30, pg_temp.id(6, 1))
    where local_time = time '09:00'
  ),
  'authenticated get_available_slots still honours p_exclude_appointment_id'
);

select * from finish();
rollback;
