begin;

create extension if not exists pgtap with schema extensions;

select plan(48);

-- ---------------------------------------------------------------- fixtures
insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at)
values
  ('00000000-0000-0000-0000-000000000000', 'fd100000-0000-0000-0000-000000000001', 'authenticated', 'authenticated', 't76-owner@example.com', 'x', now()),
  ('00000000-0000-0000-0000-000000000000', 'fd100000-0000-0000-0000-000000000002', 'authenticated', 'authenticated', 't76-ana@example.com', 'x', now()),
  ('00000000-0000-0000-0000-000000000000', 'fd100000-0000-0000-0000-000000000003', 'authenticated', 'authenticated', 't76-bia@example.com', 'x', now()),
  ('00000000-0000-0000-0000-000000000000', 'fd100000-0000-0000-0000-000000000004', 'authenticated', 'authenticated', 't76-customer@example.com', 'x', now()),
  ('00000000-0000-0000-0000-000000000000', 'fd100000-0000-0000-0000-000000000005', 'authenticated', 'authenticated', 't76-other-owner@example.com', 'x', now());
update public.profiles set role = 'owner' where user_id in ('fd100000-0000-0000-0000-000000000001', 'fd100000-0000-0000-0000-000000000005');
update public.profiles set role = 'professional' where user_id in ('fd100000-0000-0000-0000-000000000002', 'fd100000-0000-0000-0000-000000000003');
insert into public.shops (id, name, slug, owner_user_id, booking_window_days) values
  ('fd200000-0000-0000-0000-000000000001', 'T76 A', 't76-a', 'fd100000-0000-0000-0000-000000000001', 365),
  ('fd200000-0000-0000-0000-000000000002', 'T76 B', 't76-b', 'fd100000-0000-0000-0000-000000000005', 30);
insert into public.professionals (id, shop_id, name, user_id) values
  ('fd300000-0000-0000-0000-000000000001', 'fd200000-0000-0000-0000-000000000001', 'Ana', 'fd100000-0000-0000-0000-000000000002'),
  ('fd300000-0000-0000-0000-000000000002', 'fd200000-0000-0000-0000-000000000001', 'Bia', 'fd100000-0000-0000-0000-000000000003');
insert into public.customers (id, shop_id, user_id, full_name, email) values
  ('fd400000-0000-0000-0000-000000000001', 'fd200000-0000-0000-0000-000000000001', 'fd100000-0000-0000-0000-000000000004', 'Customer', 't76-c@example.com'),
  ('fd400000-0000-0000-0000-000000000002', 'fd200000-0000-0000-0000-000000000001', null, 'Walk In', 't76-w@example.com');
-- A = normal (R$ 50, 30 min); B = price on request (estimate 60 min), the professional's own price is ignored
insert into public.services (id, shop_id, name, duration_minutes, price_cents, price_on_request) values
  ('fd500000-0000-0000-0000-000000000001', 'fd200000-0000-0000-0000-000000000001', 'Svc A', 30, 5000, false),
  ('fd500000-0000-0000-0000-000000000002', 'fd200000-0000-0000-0000-000000000001', 'Tranças', 60, null, true);
insert into public.professional_services (id, shop_id, professional_id, service_id, price_override_cents) values
  ('fd600000-0000-0000-0000-000000000001', 'fd200000-0000-0000-0000-000000000001', 'fd300000-0000-0000-0000-000000000001', 'fd500000-0000-0000-0000-000000000001', null),
  ('fd600000-0000-0000-0000-000000000002', 'fd200000-0000-0000-0000-000000000001', 'fd300000-0000-0000-0000-000000000001', 'fd500000-0000-0000-0000-000000000002', 9999),
  ('fd600000-0000-0000-0000-000000000003', 'fd200000-0000-0000-0000-000000000001', 'fd300000-0000-0000-0000-000000000002', 'fd500000-0000-0000-0000-000000000002', null);
-- Ana works 09:00-18:00 every day; Bia only 09:00-10:30
insert into public.working_periods (shop_id, professional_id, weekday, start_time, end_time)
select 'fd200000-0000-0000-0000-000000000001', 'fd300000-0000-0000-0000-000000000001', d, '09:00', '18:00' from generate_series(1, 7) d;
insert into public.working_periods (shop_id, professional_id, weekday, start_time, end_time)
select 'fd200000-0000-0000-0000-000000000001', 'fd300000-0000-0000-0000-000000000002', d, '09:00', '10:30' from generate_series(1, 7) d;
create temporary table t76 as
select n, ((((now() at time zone 'America/Sao_Paulo')::date + n)::timestamp + time '10:00') at time zone 'America/Sao_Paulo') as ts from generate_series(1, 60) n;
grant select on t76 to authenticated;

-- ---------------------------------------------------------------- the flag and the nullable price
select is((select price_on_request from public.services where name = 'Svc A'), false, 'the flag defaults to off');
select throws_ok($$ insert into public.services (shop_id, name, duration_minutes, price_cents) values ('fd200000-0000-0000-0000-000000000001', 'No price', 30, null) $$, '23514', null, 'a null price needs the flag');
select lives_ok($$ insert into public.services (shop_id, name, duration_minutes, price_cents, price_on_request) values ('fd200000-0000-0000-0000-000000000001', 'Quote', 30, null, true) $$, 'and is fine with it');
select throws_ok($$ insert into public.services (shop_id, name, duration_minutes, price_cents) values ('fd200000-0000-0000-0000-000000000001', 'Negative', 30, -1) $$, '23514', null, 'a negative price is still rejected');

select is((select price_override_cents from public.professional_services where id = 'fd600000-0000-0000-0000-000000000002'), null, 'the professional''s own price is cleared for a price-on-request service');
update public.professional_services set price_override_cents = 1234 where id = 'fd600000-0000-0000-0000-000000000002';
select is((select price_override_cents from public.professional_services where id = 'fd600000-0000-0000-0000-000000000002'), null, 'and cannot be set while the flag is on');
update public.professional_services set price_override_cents = 1234 where id = 'fd600000-0000-0000-0000-000000000001';
update public.services set price_on_request = true, price_cents = null where id = 'fd500000-0000-0000-0000-000000000001';
select is((select price_override_cents from public.professional_services where id = 'fd600000-0000-0000-0000-000000000001'), null, 'switching the flag on clears the existing overrides');
update public.services set price_on_request = false, price_cents = 5000 where id = 'fd500000-0000-0000-0000-000000000001';

-- ---------------------------------------------------------------- the customer books it
set local role authenticated;
select set_config('request.jwt.claim.role', 'authenticated', true);
select set_config('request.jwt.claim.sub', 'fd100000-0000-0000-0000-000000000004', true);
select set_config('t76.quote', (select id::text from public.book_appointment('fd600000-0000-0000-0000-000000000002', 'fd400000-0000-0000-0000-000000000001', (select ts from t76 where n = 3), 'customer')), false);
select throws_ok($$ select * from public.book_appointment('fd600000-0000-0000-0000-000000000002', 'fd400000-0000-0000-0000-000000000001', (select ts from t76 where n = 4), 'customer', null, 5000) $$, 'P0008', 'BOOKING_FORBIDDEN', 'a customer cannot name the price');
select lives_ok($$ select * from public.book_appointment('fd600000-0000-0000-0000-000000000001', 'fd400000-0000-0000-0000-000000000001', (select ts from t76 where n = 4), 'customer') $$, 'a normal service books as before');
reset role;

select is((select status::text || '/' || price_on_request::text || '/' || coalesce(service_price_cents_snapshot::text, 'null') || '/' || service_duration_minutes_snapshot::text from public.appointments where id = current_setting('t76.quote')::uuid), 'scheduled/true/null/60', 'the booking waits for confirmation with a null price and the estimated duration (the professional''s own price is ignored)');
select set_config('t76.normal', (select id::text from public.appointments where service_id = 'fd500000-0000-0000-0000-000000000001' and customer_id = 'fd400000-0000-0000-0000-000000000001'), false);
select is((select price_on_request::text || '/' || service_price_cents_snapshot::text from public.appointments where id = current_setting('t76.normal')::uuid), 'false/5000', 'a normal appointment keeps its price');
select is((select count(*)::int from public.notifications where user_id = 'fd100000-0000-0000-0000-000000000001' and kind = 'appointment_awaiting_confirmation' and params ->> 'price_on_request' = 'true'), 1, 'the owner''s awaiting-confirmation notice carries price_on_request');
select is((select count(*)::int from public.notifications where user_id = 'fd100000-0000-0000-0000-000000000001' and kind = 'appointment_awaiting_confirmation' and params ? 'price_on_request'), 1, 'and only the price-on-request one does');

-- ---------------------------------------------------------------- no confirmation or completion without a price
select throws_ok($$ update public.appointments set status = 'confirmed' where id = current_setting('t76.quote')::uuid $$, 'P0054', 'APPOINTMENT_PRICE_REQUIRED', 'it cannot be confirmed without a price');
set local role authenticated;
select set_config('request.jwt.claim.role', 'authenticated', true);
select set_config('request.jwt.claim.sub', 'fd100000-0000-0000-0000-000000000001', true);
select throws_ok($$ select public.set_owner_appointment_status(current_setting('t76.quote')::uuid, 'confirmed') $$, 'P0054', 'APPOINTMENT_PRICE_REQUIRED', 'the owner''s confirm function refuses it too');
select throws_ok($$ select public.set_owner_appointment_status(current_setting('t76.quote')::uuid, 'completed') $$, 'P0054', 'APPOINTMENT_PRICE_REQUIRED', 'and so does completing it');
select set_config('request.jwt.claim.sub', 'fd100000-0000-0000-0000-000000000002', true);
select throws_ok($$ select public.set_my_appointment_status(current_setting('t76.quote')::uuid, 'confirmed') $$, 'P0054', 'APPOINTMENT_PRICE_REQUIRED', 'as does the professional''s');

-- ---------------------------------------------------------------- setting the price
select set_config('request.jwt.claim.sub', 'fd100000-0000-0000-0000-000000000004', true);
select throws_ok($$ select * from public.set_appointment_price(current_setting('t76.quote')::uuid, 8000) $$, 'P0010', 'APPOINTMENT_FORBIDDEN', 'a customer cannot set it');
select set_config('request.jwt.claim.sub', 'fd100000-0000-0000-0000-000000000003', true);
select throws_ok($$ select * from public.set_appointment_price(current_setting('t76.quote')::uuid, 8000) $$, 'P0010', 'APPOINTMENT_FORBIDDEN', 'nor another professional');
select set_config('request.jwt.claim.sub', 'fd100000-0000-0000-0000-000000000005', true);
select throws_ok($$ select * from public.set_appointment_price(current_setting('t76.quote')::uuid, 8000) $$, 'P0010', 'APPOINTMENT_FORBIDDEN', 'nor another shop''s owner');
select set_config('request.jwt.claim.sub', '', true);
select throws_ok($$ select * from public.set_appointment_price(current_setting('t76.quote')::uuid, 8000) $$, 'P0010', 'APPOINTMENT_FORBIDDEN', 'nor an anonymous caller');
select set_config('request.jwt.claim.sub', 'fd100000-0000-0000-0000-000000000002', true);
select throws_ok($$ select * from public.set_appointment_price(current_setting('t76.quote')::uuid, -1) $$, 'P0054', 'APPOINTMENT_PRICE_REQUIRED', 'a negative price is refused');
select throws_ok($$ select * from public.set_appointment_price(current_setting('t76.quote')::uuid, null) $$, 'P0054', 'APPOINTMENT_PRICE_REQUIRED', 'and so is none');
select throws_ok($$ select * from public.set_appointment_price(current_setting('t76.normal')::uuid, 8000) $$, 'P0054', 'APPOINTMENT_PRICE_REQUIRED', 'a normal appointment has no agreed price to set');
select lives_ok($$ select * from public.set_appointment_price(current_setting('t76.quote')::uuid, 8000, null, true) $$, 'the appointment''s professional sets the price and confirms');
reset role;
select is((select status::text || '/' || service_price_cents_snapshot::text || '/' || service_duration_minutes_snapshot::text from public.appointments where id = current_setting('t76.quote')::uuid), 'confirmed/8000/60', 'it is confirmed at the agreed price, duration unchanged');
select is((select count(*)::int from public.notifications where user_id = 'fd100000-0000-0000-0000-000000000004' and kind = 'appointment_confirmed'), 1, 'the customer is told once');

-- ---------------------------------------------------------------- correcting it, and the duration
set local role authenticated;
select set_config('request.jwt.claim.role', 'authenticated', true);
select set_config('request.jwt.claim.sub', 'fd100000-0000-0000-0000-000000000001', true);
select lives_ok($$ select * from public.set_appointment_price(current_setting('t76.quote')::uuid, 9000, 90) $$, 'the owner corrects the price and lengthens it to 90 minutes (it fits)');
select throws_ok($$ select * from public.set_appointment_price(current_setting('t76.quote')::uuid, 9000, 600) $$, 'P0065', 'BOOKING_NEEDS_CONFIRMATION', 'a duration that leaves the working hours needs the confirmation');
select throws_ok($$ select * from public.set_appointment_price(current_setting('t76.quote')::uuid, 9000, 2) $$, 'P0055', 'APPOINTMENT_DURATION_UNAVAILABLE', 'as is an absurd one');
reset role;
select is((select service_price_cents_snapshot::text || '/' || service_duration_minutes_snapshot::text || '/' || extract(epoch from ends_at - starts_at)::int::text from public.appointments where id = current_setting('t76.quote')::uuid), '9000/90/5400', 'the correction is stored, with the end moved; the refused ones changed nothing');

-- a neighbour: Ana has a normal appointment right after the 90 minutes, so 120 overlaps it
set local role authenticated;
select set_config('request.jwt.claim.role', 'authenticated', true);
select set_config('request.jwt.claim.sub', 'fd100000-0000-0000-0000-000000000001', true);
select * from public.book_appointment('fd600000-0000-0000-0000-000000000001', 'fd400000-0000-0000-0000-000000000002', (select ts from t76 where n = 3) + interval '105 minutes', 'owner');
select throws_ok($$ select * from public.set_appointment_price(current_setting('t76.quote')::uuid, 9000, 120) $$, 'P0065', 'BOOKING_NEEDS_CONFIRMATION', 'a duration that overlaps the next appointment needs the confirmation');
reset role;

-- completed: no more corrections
update public.appointments set status = 'completed' where id = current_setting('t76.quote')::uuid;
set local role authenticated;
select set_config('request.jwt.claim.role', 'authenticated', true);
select set_config('request.jwt.claim.sub', 'fd100000-0000-0000-0000-000000000001', true);
select throws_ok($$ select * from public.set_appointment_price(current_setting('t76.quote')::uuid, 100) $$, 'P0013', 'APPOINTMENT_STATUS_INVALID', 'a completed appointment cannot be re-priced');
reset role;
select throws_ok($$ update public.appointments set service_name_snapshot = 'x' where id = current_setting('t76.quote')::uuid $$, '22000', null, 'the other snapshots stay immutable');

-- ---------------------------------------------------------------- the business books it
set local role authenticated;
select set_config('request.jwt.claim.role', 'authenticated', true);
select set_config('request.jwt.claim.sub', 'fd100000-0000-0000-0000-000000000001', true);
select throws_ok($$ select * from public.book_appointment('fd600000-0000-0000-0000-000000000002', 'fd400000-0000-0000-0000-000000000002', (select ts from t76 where n = 6), 'owner') $$, 'P0054', 'APPOINTMENT_PRICE_REQUIRED', 'the owner must give the price');
select lives_ok($$ select * from public.book_appointment('fd600000-0000-0000-0000-000000000002', 'fd400000-0000-0000-0000-000000000002', (select ts from t76 where n = 6), 'owner', null, 7000, 90) $$, 'with the price and a duration it books');
reset role;
select is((select service_price_cents_snapshot::text || '/' || service_duration_minutes_snapshot::text from public.appointments where customer_id = 'fd400000-0000-0000-0000-000000000002' and service_id = 'fd500000-0000-0000-0000-000000000002' and starts_at = (select ts from t76 where n = 6)), '7000/90', 'the agreed price and duration are stored');
set local role authenticated;
select set_config('request.jwt.claim.role', 'authenticated', true);
select set_config('request.jwt.claim.sub', 'fd100000-0000-0000-0000-000000000001', true);
select throws_ok($$ select * from public.book_appointment('fd600000-0000-0000-0000-000000000003', 'fd400000-0000-0000-0000-000000000002', (select ts from t76 where n = 7), 'owner', null, 7000, 120) $$, 'P0065', 'BOOKING_NEEDS_CONFIRMATION', 'a duration that does not fit the professional''s day needs the owner''s confirmation (Bia works 09:00-10:30)');
select throws_ok($$ select * from public.book_appointment('fd600000-0000-0000-0000-000000000001', 'fd400000-0000-0000-0000-000000000002', (select ts from t76 where n = 8), 'owner', null, 7000) $$, 'P0015', 'RECURRENCE_INVALID', 'a normal service takes no agreed price');
reset role;

-- ---------------------------------------------------------------- plans and packages
insert into public.packages (id, shop_id, name, price_cents, active) values ('fd700000-0000-0000-0000-000000000001', 'fd200000-0000-0000-0000-000000000001', 'Kit', 9000, true);
select throws_ok($$ insert into public.package_items (package_id, shop_id, service_id, quantity) values ('fd700000-0000-0000-0000-000000000001', 'fd200000-0000-0000-0000-000000000001', 'fd500000-0000-0000-0000-000000000002', 1) $$, 'P0047', 'PACKAGE_INVALID', 'a package cannot hold a price-on-request service');
select throws_ok($$ insert into public.recurrence_plans (shop_id, service_id, name, interval_weeks, price_cents) values ('fd200000-0000-0000-0000-000000000001', 'fd500000-0000-0000-0000-000000000002', 'Plan', 2, 5000) $$, 'P0015', 'RECURRENCE_INVALID', 'nor can a recurrence plan');
insert into public.package_items (package_id, shop_id, service_id, quantity) values ('fd700000-0000-0000-0000-000000000001', 'fd200000-0000-0000-0000-000000000001', 'fd500000-0000-0000-0000-000000000001', 1);
select throws_ok($$ update public.services set price_on_request = true, price_cents = null where id = 'fd500000-0000-0000-0000-000000000001' $$, 'P0056', 'SERVICE_PRICE_LOCKED', 'a service in an active package cannot become price on request');
update public.packages set active = false where id = 'fd700000-0000-0000-0000-000000000001';
insert into public.recurrence_plans (id, shop_id, service_id, name, interval_weeks, price_cents) values ('fd800000-0000-0000-0000-000000000001', 'fd200000-0000-0000-0000-000000000001', 'fd500000-0000-0000-0000-000000000001', 'Plan', 2, 4000);
select throws_ok($$ update public.services set price_on_request = true, price_cents = null where id = 'fd500000-0000-0000-0000-000000000001' $$, 'P0056', 'SERVICE_PRICE_LOCKED', 'nor one in an active plan');
update public.recurrence_plans set active = false where id = 'fd800000-0000-0000-0000-000000000001';
select lives_ok($$ update public.services set price_on_request = true, price_cents = null where id = 'fd500000-0000-0000-0000-000000000001' $$, 'once nothing holds it, the flag can be switched on');
update public.services set price_on_request = false, price_cents = 5000 where id = 'fd500000-0000-0000-0000-000000000001';

-- ---------------------------------------------------------------- reports and agendas tolerate a null price
set local role authenticated;
select set_config('request.jwt.claim.role', 'authenticated', true);
select set_config('request.jwt.claim.sub', 'fd100000-0000-0000-0000-000000000004', true);
select * from public.book_appointment('fd600000-0000-0000-0000-000000000002', 'fd400000-0000-0000-0000-000000000001', (select ts from t76 where n = 12), 'customer');
select set_config('request.jwt.claim.sub', 'fd100000-0000-0000-0000-000000000001', true);
select set_config('t76.report', public.get_shop_report(current_date - 1, current_date + 40)::text, false);
select is((select sum((d ->> 'gross_cents')::int)::int from jsonb_array_elements(current_setting('t76.report')::jsonb -> 'days') d), 9000, 'the report counts the agreed price and ignores the appointments still without one');
select is((select count(*)::int from public.list_owner_agenda('fd200000-0000-0000-0000-000000000001', current_date, current_date + 20) where price_on_request and service_price_cents_snapshot is null), 1, 'the owner agenda shows the flag and the missing price');
select is((select count(*)::int from public.list_owner_agenda('fd200000-0000-0000-0000-000000000001', current_date, current_date + 20) where price_on_request), 3, 'and the flagged appointments with their agreed price');
select set_config('request.jwt.claim.sub', 'fd100000-0000-0000-0000-000000000002', true);
select is((select count(*)::int from public.list_my_professional_agenda(current_date, current_date + 20) where price_on_request), 3, 'the professional agenda has the flag too');
reset role;

select * from finish();
rollback;
