begin;

create extension if not exists pgtap with schema extensions;

select plan(33);

-- ---------------------------------------------------------------- fixtures
insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at)
values
  ('00000000-0000-0000-0000-000000000000', 'ff000000-0000-0000-0000-000000000001', 'authenticated', 'authenticated', 't75-owner@example.com', 'x', now()),
  ('00000000-0000-0000-0000-000000000000', 'ff000000-0000-0000-0000-000000000002', 'authenticated', 'authenticated', 't75-ana@example.com', 'x', now()),
  ('00000000-0000-0000-0000-000000000000', 'ff000000-0000-0000-0000-000000000004', 'authenticated', 'authenticated', 't75-customer@example.com', 'x', now()),
  ('00000000-0000-0000-0000-000000000000', 'ff000000-0000-0000-0000-000000000005', 'authenticated', 'authenticated', 't75-other-owner@example.com', 'x', now());
update public.profiles set role = 'owner' where user_id in ('ff000000-0000-0000-0000-000000000001', 'ff000000-0000-0000-0000-000000000005');
update public.profiles set role = 'professional' where user_id = 'ff000000-0000-0000-0000-000000000002';
insert into public.shops (id, name, slug, owner_user_id) values
  ('ff100000-0000-0000-0000-000000000001', 'T75 A', 't75-a', 'ff000000-0000-0000-0000-000000000001'),
  ('ff100000-0000-0000-0000-000000000002', 'T75 B', 't75-b', 'ff000000-0000-0000-0000-000000000005');
insert into public.professionals (id, shop_id, name, user_id) values ('ff300000-0000-0000-0000-000000000001', 'ff100000-0000-0000-0000-000000000001', 'Ana', 'ff000000-0000-0000-0000-000000000002');
insert into public.customers (id, shop_id, user_id, full_name, email) values
  ('ff200000-0000-0000-0000-000000000001', 'ff100000-0000-0000-0000-000000000001', 'ff000000-0000-0000-0000-000000000004', 'Customer', 't75-c@example.com'),
  ('ff200000-0000-0000-0000-000000000002', 'ff100000-0000-0000-0000-000000000001', null, 'Walk In', 't75-w@example.com');
insert into public.services (id, shop_id, name, duration_minutes, price_cents) values ('ff400000-0000-0000-0000-000000000001', 'ff100000-0000-0000-0000-000000000001', 'Svc A', 30, 5000);
insert into public.professional_services (id, shop_id, professional_id, service_id) values ('ff500000-0000-0000-0000-000000000001', 'ff100000-0000-0000-0000-000000000001', 'ff300000-0000-0000-0000-000000000001', 'ff400000-0000-0000-0000-000000000001');
insert into public.working_periods (shop_id, professional_id, weekday, start_time, end_time)
select 'ff100000-0000-0000-0000-000000000001', 'ff300000-0000-0000-0000-000000000001', d, '00:00', '23:59' from generate_series(1, 7) d;
-- local days (shop timezone) counted from today, at 10:00 local
create temporary table t75 as
select n, ((((now() at time zone 'America/Sao_Paulo')::date + n)::timestamp + time '10:00') at time zone 'America/Sao_Paulo') as ts from generate_series(0, 120) n;
grant select on t75 to authenticated;

-- ---------------------------------------------------------------- the setting
select is((select booking_window_days from public.shops where id = 'ff100000-0000-0000-0000-000000000001'), 30::smallint, 'the window defaults to 30 days');
select throws_ok($$ update public.shops set booking_window_days = 0 where id = 'ff100000-0000-0000-0000-000000000001' $$, '23514', null, '0 days is rejected');
select throws_ok($$ update public.shops set booking_window_days = 366 where id = 'ff100000-0000-0000-0000-000000000001' $$, '23514', null, '366 days is rejected');

set local role authenticated;
select set_config('request.jwt.claim.role', 'authenticated', true);
select set_config('request.jwt.claim.sub', 'ff000000-0000-0000-0000-000000000001', true);
select lives_ok($$ update public.shops set booking_window_days = 7 where id = 'ff100000-0000-0000-0000-000000000001' $$, 'the owner changes it');
select set_config('request.jwt.claim.sub', 'ff000000-0000-0000-0000-000000000002', true);
update public.shops set booking_window_days = 90 where id = 'ff100000-0000-0000-0000-000000000001';
select set_config('request.jwt.claim.sub', 'ff000000-0000-0000-0000-000000000004', true);
update public.shops set booking_window_days = 90 where id = 'ff100000-0000-0000-0000-000000000001';
reset role;
select is((select booking_window_days from public.shops where id = 'ff100000-0000-0000-0000-000000000001'), 7::smallint, 'a professional and a customer cannot (the update touches no row)');

-- ---------------------------------------------------------------- booking (window = 7)
set local role authenticated;
select set_config('request.jwt.claim.role', 'authenticated', true);
select set_config('request.jwt.claim.sub', 'ff000000-0000-0000-0000-000000000004', true);
select lives_ok($$ select * from public.book_appointment('ff500000-0000-0000-0000-000000000001', 'ff200000-0000-0000-0000-000000000001', (select ts from t75 where n = 7), 'customer') $$, 'a customer books the last open day');
select throws_ok($$ select * from public.book_appointment('ff500000-0000-0000-0000-000000000001', 'ff200000-0000-0000-0000-000000000001', (select ts from t75 where n = 8), 'customer') $$, 'P0053', 'BOOKING_WINDOW_CLOSED', 'and not the day after');
select set_config('request.jwt.claim.sub', 'ff000000-0000-0000-0000-000000000001', true);
select lives_ok($$ select * from public.book_appointment('ff500000-0000-0000-0000-000000000001', 'ff200000-0000-0000-0000-000000000002', (select ts from t75 where n = 7) + interval '2 hours', 'owner') $$, 'the owner books the last open day too');
select throws_ok($$ select * from public.book_appointment('ff500000-0000-0000-0000-000000000001', 'ff200000-0000-0000-0000-000000000002', (select ts from t75 where n = 8), 'owner') $$, 'P0053', 'BOOKING_WINDOW_CLOSED', 'and is stopped beyond it');
select set_config('request.jwt.claim.sub', 'ff000000-0000-0000-0000-000000000002', true);
select lives_ok($$ select * from public.book_appointment('ff500000-0000-0000-0000-000000000001', 'ff200000-0000-0000-0000-000000000002', (select ts from t75 where n = 6), 'professional') $$, 'the professional books inside the window');
select throws_ok($$ select * from public.book_appointment('ff500000-0000-0000-0000-000000000001', 'ff200000-0000-0000-0000-000000000002', (select ts from t75 where n = 8), 'professional') $$, 'P0053', 'BOOKING_WINDOW_CLOSED', 'and is stopped beyond it');
select throws_ok($$ select * from public.professional_book_new_customer('ff500000-0000-0000-0000-000000000001', (select ts from t75 where n = 8), 'Ghost') $$, 'P0053', 'BOOKING_WINDOW_CLOSED', 'booking for a new customer is stopped beyond it');
select lives_ok($$ select * from public.professional_book_new_customer('ff500000-0000-0000-0000-000000000001', (select ts from t75 where n = 5), 'Ghost') $$, 'and works inside it');
reset role;

-- the shop's local day decides: 23:30 local on the last open day passes even when its UTC date is one day later
set local role authenticated;
select set_config('request.jwt.claim.role', 'authenticated', true);
select set_config('request.jwt.claim.sub', 'ff000000-0000-0000-0000-000000000001', true);
select lives_ok($$ select * from public.book_appointment('ff500000-0000-0000-0000-000000000001', 'ff200000-0000-0000-0000-000000000002', (select ts from t75 where n = 7) + interval '13 hours', 'owner') $$, 'the shop''s local day is what counts (23:00 local on the last day is the next UTC day)');
reset role;

-- ---------------------------------------------------------------- reschedule
select set_config('t75.mine', (select a.id::text from public.appointments a where a.customer_id = 'ff200000-0000-0000-0000-000000000001' limit 1), false);
set local role authenticated;
select set_config('request.jwt.claim.role', 'authenticated', true);
select set_config('request.jwt.claim.sub', 'ff000000-0000-0000-0000-000000000004', true);
select throws_ok($$ select * from public.reschedule_appointment(current_setting('t75.mine')::uuid, (select ts from t75 where n = 8)) $$, 'P0053', 'BOOKING_WINDOW_CLOSED', 'a customer cannot reschedule beyond the window');
select lives_ok($$ select * from public.reschedule_appointment(current_setting('t75.mine')::uuid, (select ts from t75 where n = 6) + interval '3 hours') $$, 'but can inside it');
select set_config('request.jwt.claim.sub', 'ff000000-0000-0000-0000-000000000001', true);
select throws_ok($$ select * from public.reschedule_appointment(current_setting('t75.mine')::uuid, (select ts from t75 where n = 9)) $$, 'P0053', 'BOOKING_WINDOW_CLOSED', 'the owner cannot either');
select set_config('request.jwt.claim.sub', 'ff000000-0000-0000-0000-000000000002', true);
select throws_ok($$ select * from public.reschedule_appointment(current_setting('t75.mine')::uuid, (select ts from t75 where n = 9)) $$, 'P0053', 'BOOKING_WINDOW_CLOSED', 'nor the professional');
reset role;
select is((select (starts_at at time zone 'America/Sao_Paulo')::date from public.appointments where id = current_setting('t75.mine')::uuid), ((now() at time zone 'America/Sao_Paulo')::date + 6), 'a refused reschedule leaves the appointment where it was');

-- ---------------------------------------------------------------- raising it again
update public.shops set booking_window_days = 30 where id = 'ff100000-0000-0000-0000-000000000001';
set local role authenticated;
select set_config('request.jwt.claim.role', 'authenticated', true);
select set_config('request.jwt.claim.sub', 'ff000000-0000-0000-0000-000000000004', true);
select lives_ok($$ select * from public.book_appointment('ff500000-0000-0000-0000-000000000001', 'ff200000-0000-0000-0000-000000000001', (select ts from t75 where n = 25), 'customer') $$, 'a wider window opens the days again');
reset role;

-- ---------------------------------------------------------------- lowering keeps what is booked
update public.shops set booking_window_days = 7 where id = 'ff100000-0000-0000-0000-000000000001';
select set_config('t75.far', (select a.id::text from public.appointments a where a.customer_id = 'ff200000-0000-0000-0000-000000000001' and (a.starts_at at time zone 'America/Sao_Paulo')::date = (now() at time zone 'America/Sao_Paulo')::date + 25), false);
set local role authenticated;
select set_config('request.jwt.claim.role', 'authenticated', true);
select set_config('request.jwt.claim.sub', 'ff000000-0000-0000-0000-000000000001', true);
select lives_ok($$ select public.set_owner_appointment_status(current_setting('t75.far')::uuid, 'confirmed') $$, 'an appointment beyond the lowered window can still be confirmed');
select set_config('request.jwt.claim.sub', 'ff000000-0000-0000-0000-000000000004', true);
select lives_ok($$ select public.cancel_appointment(current_setting('t75.far')::uuid) $$, 'and cancelled by the customer');
reset role;
select is((select status::text from public.appointments where id = current_setting('t75.far')::uuid), 'cancelled', 'it stays in the agenda as cancelled');

-- recurrence materialization is not cut by the window (the claim is set even as the table owner, so the exemption is the source, not a missing user)
insert into public.recurrence_series (id, shop_id, customer_id, professional_service_id, local_start_date, local_start_time, interval_weeks)
values ('ff600000-0000-0000-0000-000000000001', 'ff100000-0000-0000-0000-000000000001', 'ff200000-0000-0000-0000-000000000001', 'ff500000-0000-0000-0000-000000000001', current_date, '10:00', 1);
select set_config('request.jwt.claim.sub', 'ff000000-0000-0000-0000-000000000001', true);
select lives_ok($$ insert into public.appointments (shop_id, professional_id, customer_id, service_id, professional_service_id, starts_at, ends_at, occupied_until, status, source, service_name_snapshot, service_duration_minutes_snapshot, service_price_cents_snapshot, professional_buffer_minutes_snapshot, recurrence_series_id, recurrence_occurrence_date)
  select 'ff100000-0000-0000-0000-000000000001', 'ff300000-0000-0000-0000-000000000001', 'ff200000-0000-0000-0000-000000000001', 'ff400000-0000-0000-0000-000000000001', 'ff500000-0000-0000-0000-000000000001', ts, ts + interval '30 minutes', ts + interval '30 minutes', 'scheduled', 'recurrence', 'Svc A', 30, 5000, 0, 'ff600000-0000-0000-0000-000000000001', (ts at time zone 'America/Sao_Paulo')::date from t75 where n = 60 $$, 'a recurrence appointment far ahead is accepted');
select throws_ok($$ insert into public.appointments (shop_id, professional_id, customer_id, service_id, professional_service_id, starts_at, ends_at, occupied_until, status, source, service_name_snapshot, service_duration_minutes_snapshot, service_price_cents_snapshot, professional_buffer_minutes_snapshot)
  select 'ff100000-0000-0000-0000-000000000001', 'ff300000-0000-0000-0000-000000000001', 'ff200000-0000-0000-0000-000000000001', 'ff400000-0000-0000-0000-000000000001', 'ff500000-0000-0000-0000-000000000001', ts, ts + interval '30 minutes', ts + interval '30 minutes', 'scheduled', 'owner', 'Svc A', 30, 5000, 0 from t75 where n = 61 $$, 'P0053', 'BOOKING_WINDOW_CLOSED', 'while the same insert from a person is stopped');

-- ---------------------------------------------------------------- the count
set local role authenticated;
select set_config('request.jwt.claim.role', 'authenticated', true);
select set_config('request.jwt.claim.sub', 'ff000000-0000-0000-0000-000000000001', true);
select is((select total from public.count_appointments_beyond_window('ff100000-0000-0000-0000-000000000001', 3)), 6, 'the count covers the active appointments after the cut-off (days 5, 6, 6, 7, 7 and the far recurrence one; the cancelled one is not counted)');
select is((select cutoff from public.count_appointments_beyond_window('ff100000-0000-0000-0000-000000000001', 3)), ((now() at time zone 'America/Sao_Paulo')::date + 3), 'with the cut-off date in the shop''s day');
select is((select total from public.count_appointments_beyond_window('ff100000-0000-0000-0000-000000000001', 365)), 0, 'nothing is beyond a year');
select throws_ok($$ select * from public.count_appointments_beyond_window('ff100000-0000-0000-0000-000000000001', 0) $$, 'P0053', 'BOOKING_WINDOW_CLOSED', 'a value outside 1..365 is rejected');
select throws_ok($$ select * from public.count_appointments_beyond_window('ff100000-0000-0000-0000-000000000002', 3) $$, '42501', 'FORBIDDEN', 'another shop''s owner is refused');
select set_config('request.jwt.claim.sub', 'ff000000-0000-0000-0000-000000000002', true);
select throws_ok($$ select * from public.count_appointments_beyond_window('ff100000-0000-0000-0000-000000000001', 3) $$, '42501', 'FORBIDDEN', 'a professional is refused');
select set_config('request.jwt.claim.sub', 'ff000000-0000-0000-0000-000000000004', true);
select throws_ok($$ select * from public.count_appointments_beyond_window('ff100000-0000-0000-0000-000000000001', 3) $$, '42501', 'FORBIDDEN', 'a customer is refused');
select set_config('request.jwt.claim.sub', '', true);
select throws_ok($$ select * from public.count_appointments_beyond_window('ff100000-0000-0000-0000-000000000001', 3) $$, '42501', 'FORBIDDEN', 'an anonymous caller is refused');
reset role;

select * from finish();
rollback;
