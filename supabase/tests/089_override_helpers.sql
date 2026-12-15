begin;

create extension if not exists pgtap with schema extensions;

select no_plan();

-- Mondays 2026-08-17/24/31; Sunday 2026-08-16. America/Sao_Paulo is UTC-3.
insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data)
values ('00000000-0000-0000-0000-000000000000', 'a8900000-0000-0000-0000-000000000001', 'authenticated', 'authenticated', 'ov-owner@example.com', 'hash', now(), '{"provider":"email","providers":["email"]}', '{"full_name":"Ov Owner"}');
update public.profiles set role = 'owner' where user_id = 'a8900000-0000-0000-0000-000000000001';
insert into public.shops (id, name, owner_user_id) values ('a8910000-0000-0000-0000-000000000001', 'Ov Shop', 'a8900000-0000-0000-0000-000000000001');
insert into public.professionals (id, shop_id, name, lunch_start, lunch_end) values
  ('a8920000-0000-0000-0000-000000000001', 'a8910000-0000-0000-0000-000000000001', 'Ov Pro', '15:00', '15:30');
insert into public.customers (id, shop_id, full_name) values ('a8930000-0000-0000-0000-000000000001', 'a8910000-0000-0000-0000-000000000001', 'Ana Souza');
insert into public.services (id, shop_id, name, duration_minutes, price_cents) values ('a8940000-0000-0000-0000-000000000001', 'a8910000-0000-0000-0000-000000000001', 'Cut', 30, 5000);
insert into public.professional_services (id, shop_id, professional_id, service_id) values ('a8950000-0000-0000-0000-000000000001', 'a8910000-0000-0000-0000-000000000001', 'a8920000-0000-0000-0000-000000000001', 'a8940000-0000-0000-0000-000000000001');
delete from public.working_periods where professional_id = 'a8920000-0000-0000-0000-000000000001';
insert into public.working_periods (shop_id, professional_id, weekday, start_time, end_time) values
  ('a8910000-0000-0000-0000-000000000001', 'a8920000-0000-0000-0000-000000000001', 1, '09:00', '12:00'),
  ('a8910000-0000-0000-0000-000000000001', 'a8920000-0000-0000-0000-000000000001', 1, '13:00', '17:00');
insert into public.schedule_overrides (shop_id, professional_id, local_date, kind, start_time, end_time) values
  ('a8910000-0000-0000-0000-000000000001', 'a8920000-0000-0000-0000-000000000001', '2026-08-24', 'block', null, null),
  ('a8910000-0000-0000-0000-000000000001', 'a8920000-0000-0000-0000-000000000001', '2026-08-31', 'block', '10:00', '11:00');

create function pg_temp.appt(at timestamptz, minutes integer, flagged boolean default false) returns uuid language sql as $$
  insert into public.appointments (shop_id, professional_id, customer_id, professional_service_id, service_id, starts_at, ends_at, occupied_until,
    service_name_snapshot, service_duration_minutes_snapshot, service_price_cents_snapshot, professional_buffer_minutes_snapshot, source, overlap_allowed)
  values ('a8910000-0000-0000-0000-000000000001', 'a8920000-0000-0000-0000-000000000001', 'a8930000-0000-0000-0000-000000000001',
    'a8950000-0000-0000-0000-000000000001', 'a8940000-0000-0000-0000-000000000001', at, at + minutes * interval '1 minute', at + minutes * interval '1 minute',
    'Cut', minutes, 5000, 0, 'owner', flagged) returning id
$$;
create function pg_temp.why(at timestamptz, minutes integer default 30, exclude_id uuid default null) returns text language sql as $$
  select array_to_string(public.booking_blockers('a8920000-0000-0000-0000-000000000001', at, at + minutes * interval '1 minute', at + minutes * interval '1 minute', exclude_id), ',')
$$;

select pg_temp.appt('2026-08-17 10:00:00-03', 30) as ten \gset
select pg_temp.appt('2026-08-17 08:00:00-03', 30) as eight \gset

select is(pg_temp.why('2026-08-17 09:00:00-03'), '', 'a free slot inside hours has no blockers');
select is(pg_temp.why('2026-08-17 10:15:00-03'), 'occupied', 'overlapping an appointment is occupied');
select is(pg_temp.why('2026-08-17 11:00:00-03'), '', 'right after an appointment is free');
select is(pg_temp.why('2026-08-17 08:30:00-03'), 'outside_hours', 'before opening is outside hours');
select is(pg_temp.why('2026-08-17 08:00:00-03'), 'occupied,outside_hours', 'reasons combine, in a fixed order');
select is(pg_temp.why('2026-08-17 15:00:00-03'), 'blocked', 'the lunch break is blocked');
select is(pg_temp.why('2026-08-16 10:00:00-03'), 'closed_day', 'a weekday with no hours is a closed day');
select is(pg_temp.why('2026-08-24 10:00:00-03'), 'blocked', 'a full-day block is blocked, not closed');
select is(pg_temp.why('2026-08-31 10:30:00-03'), 'blocked', 'a partial block is blocked');
select is(pg_temp.why('2026-08-17 16:45:00-03'), 'outside_hours', 'a service that ends after closing is outside hours');
select is(pg_temp.why('2026-08-17 10:00:00-03', 30, :'ten'), '', 'the appointment being moved does not block itself');
select is(
  array_to_string(public.booking_blockers('a8920000-0000-0000-0000-000000000001', '2026-08-17 10:30:00-03', '2026-08-17 10:55:00-03', '2026-08-17 11:05:00-03', null), ','),
  '', 'the occupied window includes the buffer passed in, and touching ends do not overlap');

-- Equivalence guard: the slots the customer sees are exactly the windows with no blockers.
select ok(not exists (
  select 1 from generate_series('2026-08-16'::date, '2026-08-31'::date, interval '1 day') d,
    lateral public.get_available_slots('a8920000-0000-0000-0000-000000000001', d::date, 'a8950000-0000-0000-0000-000000000001') s
  where cardinality(public.booking_blockers('a8920000-0000-0000-0000-000000000001', s.starts_at, s.ends_at, s.ends_at, null)) > 0
), 'every customer slot has no blockers');
select is(
  (select count(*)::int from public.get_available_slots('a8920000-0000-0000-0000-000000000001', '2026-08-17', 'a8950000-0000-0000-0000-000000000001') s where s.local_time = '10:00'),
  0, 'the occupied slot is not offered to customers');

-- The partial occupancy constraint.
select throws_ok($$select pg_temp.appt('2026-08-17 10:15:00-03', 30)$$, '23P01', null, 'two normal appointments cannot overlap');
select lives_ok($$select pg_temp.appt('2026-08-17 10:15:00-03', 30, true)$$, 'a staff-confirmed overlap is allowed');
select lives_ok($$select pg_temp.appt('2026-08-17 10:20:00-03', 30, true)$$, 'two flagged rows may overlap each other');
select throws_ok($$update public.appointments set overlap_allowed = false where starts_at = '2026-08-17 10:15:00-03'$$, '23P01', null, 'a flagged row cannot go back into the index while it overlaps');
select is(
  (select count(*)::int from public.get_available_slots('a8920000-0000-0000-0000-000000000001', '2026-08-17', 'a8950000-0000-0000-0000-000000000001') s where s.local_time between '09:45' and '10:45'),
  0, 'an override row keeps its time occupied for customers');

select * from finish();
rollback;
