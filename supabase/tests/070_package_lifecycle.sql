begin;

create extension if not exists pgtap with schema extensions;

select plan(35);

-- ---------------------------------------------------------------- fixtures (same shape as 069)
insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at)
values
  ('00000000-0000-0000-0000-000000000000', 'fa000000-0000-0000-0000-000000000001', 'authenticated', 'authenticated', 't70-owner@example.com', 'x', now()),
  ('00000000-0000-0000-0000-000000000000', 'fa000000-0000-0000-0000-000000000002', 'authenticated', 'authenticated', 't70-ana@example.com', 'x', now()),
  ('00000000-0000-0000-0000-000000000000', 'fa000000-0000-0000-0000-000000000004', 'authenticated', 'authenticated', 't70-customer@example.com', 'x', now()),
  ('00000000-0000-0000-0000-000000000000', 'fa000000-0000-0000-0000-000000000005', 'authenticated', 'authenticated', 't70-other-owner@example.com', 'x', now());
update public.profiles set role = 'owner' where user_id in ('fa000000-0000-0000-0000-000000000001', 'fa000000-0000-0000-0000-000000000005');
update public.profiles set role = 'professional' where user_id = 'fa000000-0000-0000-0000-000000000002';
insert into public.shops (id, name, slug, owner_user_id) values
  ('fa100000-0000-0000-0000-000000000001', 'T70 A', 't70-a', 'fa000000-0000-0000-0000-000000000001'),
  ('fa100000-0000-0000-0000-000000000002', 'T70 B', 't70-b', 'fa000000-0000-0000-0000-000000000005');
-- The packages tests book up to 90 days ahead: open the agenda that far (the booking window defaults to 30 days).
update public.shops set booking_window_days = 365 where id = 'fa100000-0000-0000-0000-000000000001';
insert into public.professionals (id, shop_id, name, user_id) values ('fa300000-0000-0000-0000-000000000001', 'fa100000-0000-0000-0000-000000000001', 'Ana', 'fa000000-0000-0000-0000-000000000002');
insert into public.customers (id, shop_id, user_id, full_name, email) values ('fa200000-0000-0000-0000-000000000001', 'fa100000-0000-0000-0000-000000000001', 'fa000000-0000-0000-0000-000000000004', 'Customer', 't70-c@example.com');
insert into public.services (id, shop_id, name, duration_minutes, price_cents) values
  ('fa400000-0000-0000-0000-000000000001', 'fa100000-0000-0000-0000-000000000001', 'Svc A', 30, 5000),
  ('fa400000-0000-0000-0000-000000000002', 'fa100000-0000-0000-0000-000000000001', 'Svc B', 30, 3000);
insert into public.professional_services (id, shop_id, professional_id, service_id) values
  ('fa500000-0000-0000-0000-000000000001', 'fa100000-0000-0000-0000-000000000001', 'fa300000-0000-0000-0000-000000000001', 'fa400000-0000-0000-0000-000000000001'),
  ('fa500000-0000-0000-0000-000000000002', 'fa100000-0000-0000-0000-000000000001', 'fa300000-0000-0000-0000-000000000001', 'fa400000-0000-0000-0000-000000000002');
insert into public.working_periods (shop_id, professional_id, weekday, start_time, end_time)
select 'fa100000-0000-0000-0000-000000000001', 'fa300000-0000-0000-0000-000000000001', d, '09:00', '18:00' from generate_series(1, 7) d;
-- Noiva = A x1 + B x2 (validity 30); Solo = B x1 (no validity)
insert into public.packages (id, shop_id, name, price_cents, validity_days) values
  ('fa600000-0000-0000-0000-000000000001', 'fa100000-0000-0000-0000-000000000001', 'Noiva', 10003, 30),
  ('fa600000-0000-0000-0000-000000000002', 'fa100000-0000-0000-0000-000000000001', 'Solo', 3000, null);
insert into public.package_items (package_id, shop_id, service_id, quantity) values
  ('fa600000-0000-0000-0000-000000000001', 'fa100000-0000-0000-0000-000000000001', 'fa400000-0000-0000-0000-000000000001', 1),
  ('fa600000-0000-0000-0000-000000000001', 'fa100000-0000-0000-0000-000000000001', 'fa400000-0000-0000-0000-000000000002', 2),
  ('fa600000-0000-0000-0000-000000000002', 'fa100000-0000-0000-0000-000000000001', 'fa400000-0000-0000-0000-000000000002', 1);
create temporary table t70 as
select n, ((current_date + n)::timestamp + time '10:00') at time zone 'America/Sao_Paulo' as ts from generate_series(1, 60) n;
grant select on t70 to authenticated;

set local role authenticated;
select set_config('request.jwt.claim.role', 'authenticated', true);
select set_config('request.jwt.claim.sub', 'fa000000-0000-0000-0000-000000000001', true);
select set_config('t70.noiva', (select id::text from public.sell_package('fa200000-0000-0000-0000-000000000001', 'fa600000-0000-0000-0000-000000000001', 'fa500000-0000-0000-0000-000000000001', (select ts from t70 where n = 3))), false);
select * from public.book_package_item(current_setting('t70.noiva')::uuid, 'fa500000-0000-0000-0000-000000000002', (select ts from t70 where n = 4));
select * from public.book_package_item(current_setting('t70.noiva')::uuid, 'fa500000-0000-0000-0000-000000000002', (select ts from t70 where n = 5));
select set_config('t70.solo', (select id::text from public.sell_package('fa200000-0000-0000-0000-000000000001', 'fa600000-0000-0000-0000-000000000002', 'fa500000-0000-0000-0000-000000000002', (select ts from t70 where n = 20))), false);
reset role;

-- ---------------------------------------------------------------- completion
select is((select public.package_item_remaining(i.id) from public.customer_package_items i where i.customer_package_id = current_setting('t70.noiva')::uuid and i.service_id = 'fa400000-0000-0000-0000-000000000002'), 0, 'remaining counts scheduled appointments (B 2 of 2 booked)');
update public.appointments set status = 'no_show' where id = (select a.id from public.appointments a join public.customer_package_items i on i.id = a.customer_package_item_id where i.customer_package_id = current_setting('t70.noiva')::uuid and i.service_id = 'fa400000-0000-0000-0000-000000000002' order by a.starts_at limit 1);
select is((select public.package_item_remaining(i.id) from public.customer_package_items i where i.customer_package_id = current_setting('t70.noiva')::uuid and i.service_id = 'fa400000-0000-0000-0000-000000000002'), 1, 'a no-show gives the unit back');
select is((select status::text from public.customer_packages where id = current_setting('t70.noiva')::uuid), 'active', 'a no-show does not complete the package');
update public.appointments set status = 'completed' where customer_package_item_id = (select i.id from public.customer_package_items i where i.customer_package_id = current_setting('t70.noiva')::uuid and i.service_id = 'fa400000-0000-0000-0000-000000000001');
select is((select status::text from public.customer_packages where id = current_setting('t70.noiva')::uuid), 'active', 'one item done is not the whole package');
-- rebook the no-show unit (owner), then complete both B units
set local role authenticated;
select set_config('request.jwt.claim.role', 'authenticated', true);
select set_config('request.jwt.claim.sub', 'fa000000-0000-0000-0000-000000000001', true);
select * from public.book_package_item(current_setting('t70.noiva')::uuid, 'fa500000-0000-0000-0000-000000000002', (select ts from t70 where n = 6));
reset role;
update public.appointments set status = 'completed' where id in (select a.id from public.appointments a join public.customer_package_items i on i.id = a.customer_package_item_id where i.customer_package_id = current_setting('t70.noiva')::uuid and i.service_id = 'fa400000-0000-0000-0000-000000000002' and a.status = 'scheduled' order by a.starts_at limit 1);
select is((select status::text from public.customer_packages where id = current_setting('t70.noiva')::uuid), 'active', 'B 1 of 2 completed: still active');
update public.appointments set status = 'completed' where id in (select a.id from public.appointments a join public.customer_package_items i on i.id = a.customer_package_item_id where i.customer_package_id = current_setting('t70.noiva')::uuid and i.service_id = 'fa400000-0000-0000-0000-000000000002' and a.status = 'scheduled');
select is((select status::text from public.customer_packages where id = current_setting('t70.noiva')::uuid), 'completed', 'every item completed: the package completes');
-- a cancellation or no-show alone never completes
select is((select status::text from public.customer_packages where id = current_setting('t70.solo')::uuid), 'active', 'the other package is untouched');
update public.appointments set status = 'cancelled' where customer_package_item_id = (select i.id from public.customer_package_items i where i.customer_package_id = current_setting('t70.solo')::uuid);
select is((select status::text from public.customer_packages where id = current_setting('t70.solo')::uuid), 'active', 'a cancellation does not complete it');

-- ---------------------------------------------------------------- reschedule rule
-- Solo gets a validity by hand (it was sold without one) and a fresh appointment
update public.customer_packages set expires_on = (select (ts at time zone 'America/Sao_Paulo')::date from t70 where n = 30) where id = current_setting('t70.solo')::uuid;
set local role authenticated;
select set_config('request.jwt.claim.role', 'authenticated', true);
select set_config('request.jwt.claim.sub', 'fa000000-0000-0000-0000-000000000004', true);
select * from public.book_package_item(current_setting('t70.solo')::uuid, 'fa500000-0000-0000-0000-000000000002', (select ts from t70 where n = 25));
reset role;
select set_config('t70.appt', (select a.id::text from public.appointments a join public.customer_package_items i on i.id = a.customer_package_item_id where i.customer_package_id = current_setting('t70.solo')::uuid and a.status = 'scheduled'), false);
set local role authenticated;
select set_config('request.jwt.claim.role', 'authenticated', true);
select set_config('request.jwt.claim.sub', 'fa000000-0000-0000-0000-000000000004', true);
select lives_ok($$ select * from public.reschedule_appointment(current_setting('t70.appt')::uuid, (select ts from t70 where n = 28)) $$, 'a customer can move a package appointment within the validity');
select throws_ok($$ select * from public.reschedule_appointment(current_setting('t70.appt')::uuid, (select ts from t70 where n = 31)) $$, 'P0050', 'PACKAGE_EXPIRED', 'but not past the validity');
select lives_ok($$ select * from public.reschedule_appointment(current_setting('t70.appt')::uuid, (select ts from t70 where n = 30)) $$, 'the last day of the validity is allowed');
select set_config('request.jwt.claim.sub', 'fa000000-0000-0000-0000-000000000001', true);
select lives_ok($$ select * from public.reschedule_appointment(current_setting('t70.appt')::uuid, (select ts from t70 where n = 33)) $$, 'the owner may move it past the validity');
select set_config('request.jwt.claim.sub', 'fa000000-0000-0000-0000-000000000002', true);
select lives_ok($$ select * from public.reschedule_appointment(current_setting('t70.appt')::uuid, (select ts from t70 where n = 34)) $$, 'so may the professional');
-- a normal appointment is not affected
select set_config('request.jwt.claim.sub', 'fa000000-0000-0000-0000-000000000004', true);
select * from public.book_appointment('fa500000-0000-0000-0000-000000000001', 'fa200000-0000-0000-0000-000000000001', (select ts from t70 where n = 40), 'customer', null);
select lives_ok($$ select * from public.reschedule_appointment((select id from public.appointments where service_id = 'fa400000-0000-0000-0000-000000000001' and customer_package_item_id is null and status = 'scheduled'), (select ts from t70 where n = 45)) $$, 'a normal appointment moves as before');
reset role;

-- ---------------------------------------------------------------- paid / unpaid
set local role authenticated;
select set_config('request.jwt.claim.role', 'authenticated', true);
select set_config('request.jwt.claim.sub', 'fa000000-0000-0000-0000-000000000002', true);
select throws_ok($$ select * from public.set_package_paid(current_setting('t70.solo')::uuid, true) $$, 'P0051', 'PACKAGE_FORBIDDEN', 'a professional cannot mark a package paid');
select set_config('request.jwt.claim.sub', 'fa000000-0000-0000-0000-000000000004', true);
select throws_ok($$ select * from public.set_package_paid(current_setting('t70.solo')::uuid, true) $$, 'P0051', 'PACKAGE_FORBIDDEN', 'nor the customer');
select set_config('request.jwt.claim.sub', 'fa000000-0000-0000-0000-000000000005', true);
select throws_ok($$ select * from public.set_package_paid(current_setting('t70.solo')::uuid, true) $$, 'P0051', 'PACKAGE_FORBIDDEN', 'nor another shop''s owner');
select set_config('request.jwt.claim.sub', 'fa000000-0000-0000-0000-000000000001', true);
select is((select (paid_at is not null)::text from public.set_package_paid(current_setting('t70.solo')::uuid, true)), 'true', 'the owner marks it paid');
select is((select (paid_at is not null)::text from public.set_package_paid(current_setting('t70.solo')::uuid, true)), 'true', 'marking twice is harmless');
select is((select (paid_at is null)::text from public.set_package_paid(current_setting('t70.solo')::uuid, false)), 'true', 'and unmarks it');
reset role;

-- ---------------------------------------------------------------- ending
-- a third package for the ending scenarios: Noiva again (A x1 + B x2), with a past completed unit, a no-show and two future appointments
set local role authenticated;
select set_config('request.jwt.claim.role', 'authenticated', true);
select set_config('request.jwt.claim.sub', 'fa000000-0000-0000-0000-000000000001', true);
select set_config('t70.ending', (select id::text from public.sell_package('fa200000-0000-0000-0000-000000000001', 'fa600000-0000-0000-0000-000000000001', 'fa500000-0000-0000-0000-000000000001', (select ts from t70 where n = 11))), false);
select * from public.book_package_item(current_setting('t70.ending')::uuid, 'fa500000-0000-0000-0000-000000000002', (select ts from t70 where n = 12));
select * from public.book_package_item(current_setting('t70.ending')::uuid, 'fa500000-0000-0000-0000-000000000002', (select ts from t70 where n = 13));
reset role;
-- the first appointment is "in the past" and was completed
update public.appointments set starts_at = now() - interval '5 days', ends_at = now() - interval '5 days' + interval '30 minutes', occupied_until = now() - interval '5 days' + interval '30 minutes', status = 'completed'
where id = (select a.id from public.appointments a join public.customer_package_items i on i.id = a.customer_package_item_id where i.customer_package_id = current_setting('t70.ending')::uuid and i.service_id = 'fa400000-0000-0000-0000-000000000001');
update public.appointments set status = 'no_show' where id = (select a.id from public.appointments a join public.customer_package_items i on i.id = a.customer_package_item_id where i.customer_package_id = current_setting('t70.ending')::uuid and i.service_id = 'fa400000-0000-0000-0000-000000000002' order by a.starts_at limit 1);

set local role authenticated;
select set_config('request.jwt.claim.role', 'authenticated', true);
select set_config('request.jwt.claim.sub', 'fa000000-0000-0000-0000-000000000002', true);
select throws_ok($$ select * from public.end_package(current_setting('t70.ending')::uuid) $$, 'P0051', 'PACKAGE_FORBIDDEN', 'a professional cannot end a package');
select set_config('request.jwt.claim.sub', 'fa000000-0000-0000-0000-000000000004', true);
select throws_ok($$ select * from public.end_package(current_setting('t70.ending')::uuid) $$, 'P0051', 'PACKAGE_FORBIDDEN', 'nor the customer');
select set_config('request.jwt.claim.sub', 'fa000000-0000-0000-0000-000000000001', true);
select is((select status::text from public.end_package(current_setting('t70.ending')::uuid)), 'ended', 'the owner ends the package');
reset role;
select is((select (ended_at is not null)::text || '/' || (ended_by = 'fa000000-0000-0000-0000-000000000001')::text from public.customer_packages where id = current_setting('t70.ending')::uuid), 'true/true', 'ended_at and ended_by are recorded');
select is(
  (select string_agg(a.status::text, ',' order by a.starts_at) from public.appointments a join public.customer_package_items i on i.id = a.customer_package_item_id where i.customer_package_id = current_setting('t70.ending')::uuid),
  'completed,no_show,cancelled',
  'only the future appointment was cancelled; the past completed one and the no-show stay'
);
select is((select count(*)::int from public.notifications n where n.user_id = 'fa000000-0000-0000-0000-000000000004' and n.kind = 'appointment_cancelled' and n.appointment_id in (select a.id from public.appointments a join public.customer_package_items i on i.id = a.customer_package_item_id where i.customer_package_id = current_setting('t70.ending')::uuid)), 1, 'the customer got the normal cancellation notification for the cancelled appointment');
set local role authenticated;
select set_config('request.jwt.claim.role', 'authenticated', true);
select set_config('request.jwt.claim.sub', 'fa000000-0000-0000-0000-000000000001', true);
select throws_ok($$ select * from public.end_package(current_setting('t70.ending')::uuid) $$, 'P0048', 'PACKAGE_NOT_AVAILABLE', 'an ended package cannot be ended again');
select throws_ok($$ select * from public.book_package_item(current_setting('t70.ending')::uuid, 'fa500000-0000-0000-0000-000000000002', (select ts from t70 where n = 50)) $$, 'P0048', 'PACKAGE_NOT_AVAILABLE', 'the open items are lost: no more bookings');
reset role;

-- ---------------------------------------------------------------- expiry job
update public.customer_packages set status = 'active', expires_on = (now() at time zone 'America/Sao_Paulo')::date - 1 where id = current_setting('t70.solo')::uuid;
update public.customer_packages set status = 'active', expires_on = (now() at time zone 'America/Sao_Paulo')::date where id = current_setting('t70.noiva')::uuid;
select is(public.expire_packages(), 1, 'one package expired (the one whose date is before today)');
select is((select status::text from public.customer_packages where id = current_setting('t70.solo')::uuid), 'expired', 'it is expired');
select is((select status::text from public.customer_packages where id = current_setting('t70.noiva')::uuid), 'active', 'one expiring today is still active');
select is((select status::text from public.customer_packages where id = current_setting('t70.ending')::uuid), 'ended', 'an ended package is untouched');
select is((select count(*)::int from public.appointments a join public.customer_package_items i on i.id = a.customer_package_item_id where i.customer_package_id = current_setting('t70.solo')::uuid and a.status = 'scheduled'), 1, 'appointments already booked stay after the expiry');
select is(has_function_privilege('authenticated', 'public.expire_packages()', 'execute'), false, 'clients cannot run the expiry job');
select is((select count(*)::int from cron.job where jobname = 'zenc-expire-packages'), 1, 'the daily job is scheduled');

select * from finish();
rollback;
