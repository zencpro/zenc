begin;

create extension if not exists pgtap with schema extensions;

select plan(37);

-- ---------------------------------------------------------------- fixtures
insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at)
values
  ('00000000-0000-0000-0000-000000000000', 'fe000000-0000-0000-0000-000000000001', 'authenticated', 'authenticated', 't74-owner@example.com', 'x', now()),
  ('00000000-0000-0000-0000-000000000000', 'fe000000-0000-0000-0000-000000000002', 'authenticated', 'authenticated', 't74-ana@example.com', 'x', now()),
  ('00000000-0000-0000-0000-000000000000', 'fe000000-0000-0000-0000-000000000004', 'authenticated', 'authenticated', 't74-customer@example.com', 'x', now()),
  ('00000000-0000-0000-0000-000000000000', 'fe000000-0000-0000-0000-000000000005', 'authenticated', 'authenticated', 't74-other-owner@example.com', 'x', now()),
  ('00000000-0000-0000-0000-000000000000', 'fe000000-0000-0000-0000-000000000006', 'authenticated', 'authenticated', 't74-customer2@example.com', 'x', now());
update public.profiles set role = 'owner' where user_id in ('fe000000-0000-0000-0000-000000000001', 'fe000000-0000-0000-0000-000000000005');
update public.profiles set role = 'professional' where user_id = 'fe000000-0000-0000-0000-000000000002';
insert into public.shops (id, name, slug, owner_user_id) values
  ('fe100000-0000-0000-0000-000000000001', 'T74 A', 't74-a', 'fe000000-0000-0000-0000-000000000001'),
  ('fe100000-0000-0000-0000-000000000002', 'T74 B', 't74-b', 'fe000000-0000-0000-0000-000000000005');
-- The packages tests book up to 90 days ahead: open the agenda that far (the booking window defaults to 30 days).
update public.shops set booking_window_days = 365 where id = 'fe100000-0000-0000-0000-000000000001';
insert into public.professionals (id, shop_id, name, user_id) values ('fe300000-0000-0000-0000-000000000001', 'fe100000-0000-0000-0000-000000000001', 'Ana', 'fe000000-0000-0000-0000-000000000002');
insert into public.customers (id, shop_id, user_id, full_name, email) values
  ('fe200000-0000-0000-0000-000000000001', 'fe100000-0000-0000-0000-000000000001', 'fe000000-0000-0000-0000-000000000004', 'Customer', 't74-c@example.com'),
  ('fe200000-0000-0000-0000-000000000002', 'fe100000-0000-0000-0000-000000000001', 'fe000000-0000-0000-0000-000000000006', 'Customer Two', 't74-c2@example.com');
insert into public.services (id, shop_id, name, duration_minutes, price_cents) values
  ('fe400000-0000-0000-0000-000000000001', 'fe100000-0000-0000-0000-000000000001', 'Svc A', 30, 5000),
  ('fe400000-0000-0000-0000-000000000002', 'fe100000-0000-0000-0000-000000000001', 'Svc B', 30, 3000),
  ('fe400000-0000-0000-0000-000000000003', 'fe100000-0000-0000-0000-000000000001', 'Svc C', 30, 2000);
insert into public.professional_services (id, shop_id, professional_id, service_id) values
  ('fe500000-0000-0000-0000-000000000001', 'fe100000-0000-0000-0000-000000000001', 'fe300000-0000-0000-0000-000000000001', 'fe400000-0000-0000-0000-000000000001'),
  ('fe500000-0000-0000-0000-000000000002', 'fe100000-0000-0000-0000-000000000001', 'fe300000-0000-0000-0000-000000000001', 'fe400000-0000-0000-0000-000000000002'),
  ('fe500000-0000-0000-0000-000000000003', 'fe100000-0000-0000-0000-000000000001', 'fe300000-0000-0000-0000-000000000001', 'fe400000-0000-0000-0000-000000000003');
insert into public.working_periods (shop_id, professional_id, weekday, start_time, end_time)
select 'fe100000-0000-0000-0000-000000000001', 'fe300000-0000-0000-0000-000000000001', d, '09:00', '18:00' from generate_series(1, 7) d;
-- Noiva = A x1 + B x2 (30 days); Solo = B x1 (no validity); Off = inactive; Other = shop B
insert into public.packages (id, shop_id, name, price_cents, validity_days, active) values
  ('fe600000-0000-0000-0000-000000000001', 'fe100000-0000-0000-0000-000000000001', 'Noiva', 10003, 30, true),
  ('fe600000-0000-0000-0000-000000000002', 'fe100000-0000-0000-0000-000000000001', 'Solo', 3000, null, true),
  ('fe600000-0000-0000-0000-000000000003', 'fe100000-0000-0000-0000-000000000001', 'Off', 3000, null, false),
  ('fe600000-0000-0000-0000-000000000004', 'fe100000-0000-0000-0000-000000000002', 'Other', 3000, null, true);
insert into public.package_items (package_id, shop_id, service_id, quantity) values
  ('fe600000-0000-0000-0000-000000000001', 'fe100000-0000-0000-0000-000000000001', 'fe400000-0000-0000-0000-000000000001', 1),
  ('fe600000-0000-0000-0000-000000000001', 'fe100000-0000-0000-0000-000000000001', 'fe400000-0000-0000-0000-000000000002', 2),
  ('fe600000-0000-0000-0000-000000000002', 'fe100000-0000-0000-0000-000000000001', 'fe400000-0000-0000-0000-000000000002', 1),
  ('fe600000-0000-0000-0000-000000000003', 'fe100000-0000-0000-0000-000000000001', 'fe400000-0000-0000-0000-000000000002', 1);
create temporary table t74 as
select n, ((current_date + n)::timestamp + time '10:00') at time zone 'America/Sao_Paulo' as ts from generate_series(1, 90) n;
grant select on t74 to authenticated;

-- ---------------------------------------------------------------- request
set local role authenticated;
select set_config('request.jwt.claim.role', 'authenticated', true);
select set_config('request.jwt.claim.sub', 'fe000000-0000-0000-0000-000000000004', true);
select set_config('t74.noiva', (select id::text from public.request_package('fe600000-0000-0000-0000-000000000001', 'fe500000-0000-0000-0000-000000000001', (select ts from t74 where n = 3))), false);
reset role;

select is((select status::text || '/' || (activated_at is null)::text || '/' || (expires_on is null)::text || '/' || name || '/' || price_cents::text || '/' || validity_days::text from public.customer_packages where id = current_setting('t74.noiva')::uuid),
  'pending/true/true/Noiva/10003/30', 'a request creates a pending package (snapshots, not activated, no expiry yet)');
select is((select customer_id from public.customer_packages where id = current_setting('t74.noiva')::uuid), 'fe200000-0000-0000-0000-000000000001'::uuid, 'for the customer of the calling user');
select is((select count(*)::int || '/' || sum(item_total_cents)::int from public.customer_package_items where customer_package_id = current_setting('t74.noiva')::uuid), '2/10003', 'with its items and shares summing to the total');
select is((select a.status::text || '/' || a.source::text || '/' || a.service_price_cents_snapshot::text from public.appointments a join public.customer_package_items i on i.id = a.customer_package_item_id where i.customer_package_id = current_setting('t74.noiva')::uuid),
  'scheduled/customer/4546', 'and the first appointment awaiting confirmation at the share of its item');
select is((select count(*)::int from public.notifications where user_id = 'fe000000-0000-0000-0000-000000000001' and kind = 'appointment_awaiting_confirmation' and params ->> 'package_name' = 'Noiva'), 1, 'the owner gets the awaiting-confirmation notice carrying the package name');
select is((select count(*)::int from public.notifications where user_id = 'fe000000-0000-0000-0000-000000000002' and kind = 'appointment_awaiting_confirmation' and params ->> 'package_name' = 'Noiva'), 1, 'and so does the professional of the appointment');

set local role authenticated;
select set_config('request.jwt.claim.role', 'authenticated', true);
select set_config('request.jwt.claim.sub', 'fe000000-0000-0000-0000-000000000004', true);
select throws_ok($$ select * from public.request_package('fe600000-0000-0000-0000-000000000001', 'fe500000-0000-0000-0000-000000000001', (select ts from t74 where n = 10)) $$, 'P0052', 'PACKAGE_REQUEST_DUPLICATE', 'a second request for the same package while one is pending is a duplicate');
select throws_ok($$ select * from public.request_package('fe600000-0000-0000-0000-000000000002', 'fe500000-0000-0000-0000-000000000001', (select ts from t74 where n = 10)) $$, 'P0048', 'PACKAGE_NOT_AVAILABLE', 'the first service must be an item of the package');
select throws_ok($$ select * from public.request_package('fe600000-0000-0000-0000-000000000003', 'fe500000-0000-0000-0000-000000000002', (select ts from t74 where n = 10)) $$, 'P0048', 'PACKAGE_NOT_AVAILABLE', 'an inactive catalogue package cannot be requested');
select throws_ok($$ select * from public.request_package('fe600000-0000-0000-0000-000000000004', 'fe500000-0000-0000-0000-000000000002', (select ts from t74 where n = 10)) $$, 'P0008', 'BOOKING_FORBIDDEN', 'another shop''s package: the customer has no account there');
select set_config('request.jwt.claim.sub', 'fe000000-0000-0000-0000-000000000006', true);
select throws_ok($$ select * from public.request_package('fe600000-0000-0000-0000-000000000002', 'fe500000-0000-0000-0000-000000000002', (select ts from t74 where n = 3)) $$, 'P0001', 'SLOT_UNAVAILABLE', 'a taken slot is rejected');
select set_config('request.jwt.claim.sub', 'fe000000-0000-0000-0000-000000000004', true);
select throws_ok($$ select * from public.request_package('fe600000-0000-0000-0000-000000000002', 'fe500000-0000-0000-0000-000000000002', (select ts from t74 where n = 3) + interval '2 hours') $$, 'P0002', 'DAILY_BOOKING_LIMIT', 'the daily limit applies');
select lives_ok($$ select * from public.request_package('fe600000-0000-0000-0000-000000000002', 'fe500000-0000-0000-0000-000000000002', (select ts from t74 where n = 12)) $$, 'a different package can be requested meanwhile');
select throws_ok($$ select * from public.book_package_item(current_setting('t74.noiva')::uuid, 'fe500000-0000-0000-0000-000000000002', (select ts from t74 where n = 6)) $$, 'P0048', 'PACKAGE_NOT_AVAILABLE', 'a pending package cannot receive more bookings');
select is((select count(*)::int from public.list_customer_packages('fe100000-0000-0000-0000-000000000001')), 2, 'the customer''s own packages, pending ones included, are listed');
select is((select count(*)::int from public.list_customer_packages('fe100000-0000-0000-0000-000000000001', 'pending')), 2, 'and filterable as pending');

select set_config('request.jwt.claim.sub', 'fe000000-0000-0000-0000-000000000001', true);
select throws_ok($$ select * from public.request_package('fe600000-0000-0000-0000-000000000002', 'fe500000-0000-0000-0000-000000000002', (select ts from t74 where n = 20)) $$, 'P0008', 'BOOKING_FORBIDDEN', 'the owner is not a customer');
select set_config('request.jwt.claim.sub', 'fe000000-0000-0000-0000-000000000002', true);
select throws_ok($$ select * from public.request_package('fe600000-0000-0000-0000-000000000002', 'fe500000-0000-0000-0000-000000000002', (select ts from t74 where n = 20)) $$, 'P0008', 'BOOKING_FORBIDDEN', 'neither is a professional');
select set_config('request.jwt.claim.sub', '', true);
select throws_ok($$ select * from public.request_package('fe600000-0000-0000-0000-000000000002', 'fe500000-0000-0000-0000-000000000002', (select ts from t74 where n = 20)) $$, 'P0008', 'BOOKING_FORBIDDEN', 'an anonymous caller is rejected');
reset role;

update public.shops set setup_completed_at = null where id = 'fe100000-0000-0000-0000-000000000001';
set local role authenticated;
select set_config('request.jwt.claim.role', 'authenticated', true);
select set_config('request.jwt.claim.sub', 'fe000000-0000-0000-0000-000000000006', true);
select throws_ok($$ select * from public.request_package('fe600000-0000-0000-0000-000000000002', 'fe500000-0000-0000-0000-000000000002', (select ts from t74 where n = 20)) $$, 'P0044', 'SHOP_NOT_READY', 'a shop that has not opened yet accepts no request');
reset role;
update public.shops set setup_completed_at = now() where id = 'fe100000-0000-0000-0000-000000000001';

-- ---------------------------------------------------------------- confirm activates
select is((select count(*)::int from public.notifications where kind = 'package_activated' and user_id = 'fe000000-0000-0000-0000-000000000004'), 0, 'nothing is activated before the confirmation');
select set_config('t74.noiva_appt', (select a.id::text from public.appointments a join public.customer_package_items i on i.id = a.customer_package_item_id where i.customer_package_id = current_setting('t74.noiva')::uuid), false);
set local role authenticated;
select set_config('request.jwt.claim.role', 'authenticated', true);
select set_config('request.jwt.claim.sub', 'fe000000-0000-0000-0000-000000000001', true);
select public.set_owner_appointment_status(current_setting('t74.noiva_appt')::uuid, 'confirmed');
reset role;
select is((select status::text || '/' || (activated_at is not null)::text from public.customer_packages where id = current_setting('t74.noiva')::uuid), 'active/true', 'the owner confirming the first appointment activates the package');
select is((select expires_on from public.customer_packages where id = current_setting('t74.noiva')::uuid), ((now() at time zone 'America/Sao_Paulo')::date + 30), 'the expiry counts from the confirmation, in the shop''s day');
select is((select count(*)::int from public.notifications where kind = 'package_activated' and user_id = 'fe000000-0000-0000-0000-000000000004' and params ->> 'package_name' = 'Noiva'), 1, 'the customer is told it is active');
select is((select count(*)::int from public.notification_outbox where event_type = 'package.activated' and recipient_user_id = 'fe000000-0000-0000-0000-000000000004'), 1, 'and the push/e-mail event is queued once');

-- Solo (no validity): confirmed by the professional
select set_config('t74.solo_appt', (select a.id::text from public.appointments a join public.customer_package_items i on i.id = a.customer_package_item_id join public.customer_packages cp on cp.id = i.customer_package_id where cp.name = 'Solo'), false);
set local role authenticated;
select set_config('request.jwt.claim.role', 'authenticated', true);
select set_config('request.jwt.claim.sub', 'fe000000-0000-0000-0000-000000000002', true);
select public.set_my_appointment_status(current_setting('t74.solo_appt')::uuid, 'confirmed');
reset role;
select is((select status::text || '/' || (expires_on is null)::text from public.customer_packages where name = 'Solo'), 'active/true', 'the professional confirming also activates; a package without validity never expires');

-- no effect elsewhere
select is((select count(*)::int from public.notifications where kind = 'package_activated'), 2, 'one activation notice per package');
set local role authenticated;
select set_config('request.jwt.claim.role', 'authenticated', true);
select set_config('request.jwt.claim.sub', 'fe000000-0000-0000-0000-000000000001', true);
select * from public.book_package_item(current_setting('t74.noiva')::uuid, 'fe500000-0000-0000-0000-000000000002', (select ts from t74 where n = 6));
reset role;
update public.appointments set status = 'cancelled' where customer_package_item_id is not null and starts_at = (select ts from t74 where n = 6);
select is((select status::text from public.customer_packages where id = current_setting('t74.noiva')::uuid), 'active', 'cancelling an appointment of an active package leaves it active');
update public.appointments set status = 'confirmed' where customer_package_item_id is not null and starts_at = (select ts from t74 where n = 6);
select is((select count(*)::int from public.notifications where kind = 'package_activated'), 2, 'and confirming it again notifies nothing');

-- ---------------------------------------------------------------- cancel while pending
set local role authenticated;
select set_config('request.jwt.claim.role', 'authenticated', true);
select set_config('request.jwt.claim.sub', 'fe000000-0000-0000-0000-000000000006', true);
select set_config('t74.two', (select id::text from public.request_package('fe600000-0000-0000-0000-000000000001', 'fe500000-0000-0000-0000-000000000001', (select ts from t74 where n = 30))), false);
reset role;
select set_config('t74.two_appt', (select a.id::text from public.appointments a join public.customer_package_items i on i.id = a.customer_package_item_id where i.customer_package_id = current_setting('t74.two')::uuid), false);
set local role authenticated;
select set_config('request.jwt.claim.role', 'authenticated', true);
select set_config('request.jwt.claim.sub', 'fe000000-0000-0000-0000-000000000006', true);
select public.cancel_appointment(current_setting('t74.two_appt')::uuid);
reset role;
select is((select status::text || '/' || (ended_at is not null)::text || '/' || (ended_by = 'fe000000-0000-0000-0000-000000000006')::text from public.customer_packages where id = current_setting('t74.two')::uuid), 'ended/true/true', 'the customer cancelling the first appointment ends the pending package');
select is((select count(*)::int from public.notifications where kind = 'package_ended'), 0, 'with no package notification (the appointment one goes out)');
select is((select count(*)::int from public.notifications where kind = 'appointment_cancelled' and user_id = 'fe000000-0000-0000-0000-000000000001'), 1, 'the normal cancellation notice reaches the owner');

-- an ended package does not block a new request for the same catalogue package
set local role authenticated;
select set_config('request.jwt.claim.role', 'authenticated', true);
select set_config('request.jwt.claim.sub', 'fe000000-0000-0000-0000-000000000006', true);
select set_config('t74.three', (select id::text from public.request_package('fe600000-0000-0000-0000-000000000001', 'fe500000-0000-0000-0000-000000000001', (select ts from t74 where n = 33))), false);
reset role;
select is((select status::text from public.customer_packages where id = current_setting('t74.three')::uuid), 'pending', 'an ended earlier package does not block a new request');

-- the owner cancelling it (direct status update) ends it too
update public.appointments set status = 'cancelled' where customer_package_item_id in (select id from public.customer_package_items where customer_package_id = current_setting('t74.three')::uuid);
select is((select status::text from public.customer_packages where id = current_setting('t74.three')::uuid), 'ended', 'a cancellation by the business ends it as well');

-- an active earlier package does not block a request either
set local role authenticated;
select set_config('request.jwt.claim.role', 'authenticated', true);
select set_config('request.jwt.claim.sub', 'fe000000-0000-0000-0000-000000000004', true);
select lives_ok($$ select * from public.request_package('fe600000-0000-0000-0000-000000000001', 'fe500000-0000-0000-0000-000000000001', (select ts from t74 where n = 40)) $$, 'an active earlier package does not block a new request');
reset role;

-- rescheduling the pending first appointment keeps it pending; a normal appointment is untouched
select set_config('t74.pending_appt', (select a.id::text from public.appointments a join public.customer_package_items i on i.id = a.customer_package_item_id join public.customer_packages cp on cp.id = i.customer_package_id where cp.customer_id = 'fe200000-0000-0000-0000-000000000001' and cp.status = 'pending' and cp.name = 'Noiva'), false);
set local role authenticated;
select set_config('request.jwt.claim.role', 'authenticated', true);
select set_config('request.jwt.claim.sub', 'fe000000-0000-0000-0000-000000000004', true);
select public.reschedule_appointment(current_setting('t74.pending_appt')::uuid, (select ts from t74 where n = 41));
reset role;
select is((select count(*)::int from public.customer_packages where customer_id = 'fe200000-0000-0000-0000-000000000001' and name = 'Noiva' and status = 'pending'), 1, 'rescheduling the pending first appointment keeps the package pending');

-- a normal appointment confirmed or cancelled changes no package
set local role authenticated;
select set_config('request.jwt.claim.role', 'authenticated', true);
select set_config('request.jwt.claim.sub', 'fe000000-0000-0000-0000-000000000001', true);
select set_config('t74.normal', (select id::text from public.book_appointment('fe500000-0000-0000-0000-000000000003', 'fe200000-0000-0000-0000-000000000002', (select ts from t74 where n = 50), 'owner')), false);
reset role;
update public.appointments set status = 'cancelled' where id = current_setting('t74.normal')::uuid;
select is((select count(*)::int from public.customer_packages where status = 'pending'), 1, 'a normal appointment changes no package (only the Noiva request of the customer stays pending)');

select * from finish();
rollback;
