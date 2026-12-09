begin;

create extension if not exists pgtap with schema extensions;

select no_plan();

-- ---------------------------------------------------------------- fixtures
insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at)
values
  ('00000000-0000-0000-0000-000000000000', 'f8200000-0000-0000-0000-000000000001', 'authenticated', 'authenticated', 't82-owner@example.com', 'x', now()),
  ('00000000-0000-0000-0000-000000000000', 'f8200000-0000-0000-0000-000000000002', 'authenticated', 'authenticated', 't82-ana@example.com', 'x', now()),
  ('00000000-0000-0000-0000-000000000000', 'f8200000-0000-0000-0000-000000000004', 'authenticated', 'authenticated', 't82-customer@example.com', 'x', now());
update public.profiles set role = 'owner' where user_id = 'f8200000-0000-0000-0000-000000000001';
update public.profiles set role = 'professional' where user_id = 'f8200000-0000-0000-0000-000000000002';
insert into public.shops (id, name, slug, owner_user_id, booking_window_days)
values ('f8210000-0000-0000-0000-000000000001', 'T82', 't82', 'f8200000-0000-0000-0000-000000000001', 365);
insert into public.professionals (id, shop_id, name, user_id) values ('f8230000-0000-0000-0000-000000000001', 'f8210000-0000-0000-0000-000000000001', 'Ana', 'f8200000-0000-0000-0000-000000000002');
insert into public.customers (id, shop_id, user_id, full_name, email)
values ('f8220000-0000-0000-0000-000000000001', 'f8210000-0000-0000-0000-000000000001', 'f8200000-0000-0000-0000-000000000004', 'Customer', 't82-c@example.com');
insert into public.services (id, shop_id, name, duration_minutes, price_cents) values ('f8240000-0000-0000-0000-000000000001', 'f8210000-0000-0000-0000-000000000001', 'Svc', 30, 5000);
insert into public.professional_services (id, shop_id, professional_id, service_id)
values ('f8250000-0000-0000-0000-000000000001', 'f8210000-0000-0000-0000-000000000001', 'f8230000-0000-0000-0000-000000000001', 'f8240000-0000-0000-0000-000000000001');
insert into public.working_periods (shop_id, professional_id, weekday, start_time, end_time)
select 'f8210000-0000-0000-0000-000000000001', 'f8230000-0000-0000-0000-000000000001', d, '09:00', '18:00' from generate_series(1, 7) d;
insert into public.packages (id, shop_id, name, price_cents, validity_days, active) values
  ('f8260000-0000-0000-0000-000000000001', 'f8210000-0000-0000-0000-000000000001', 'Trio', 12000, null, true),
  ('f8260000-0000-0000-0000-000000000002', 'f8210000-0000-0000-0000-000000000001', 'Duo', 8000, null, true);
insert into public.package_items (package_id, shop_id, service_id, quantity) values
  ('f8260000-0000-0000-0000-000000000001', 'f8210000-0000-0000-0000-000000000001', 'f8240000-0000-0000-0000-000000000001', 3),
  ('f8260000-0000-0000-0000-000000000002', 'f8210000-0000-0000-0000-000000000001', 'f8240000-0000-0000-0000-000000000001', 2);
insert into public.recurrence_plans (shop_id, service_id, interval_weeks, price_cents, name, active)
values ('f8210000-0000-0000-0000-000000000001', 'f8240000-0000-0000-0000-000000000001', 1, 4000, 'Semanal', true);
create temporary table t82 as
select n, ((((now() at time zone 'America/Sao_Paulo')::date + n)::timestamp + time '10:00') at time zone 'America/Sao_Paulo') as ts,
  (now() at time zone 'America/Sao_Paulo')::date + n as day
from generate_series(1, 60) n;
grant select on t82 to authenticated;

select is((select self_booking_enabled from public.shops where id = 'f8210000-0000-0000-0000-000000000001'), true, 'a business has self-booking on by default');
select is((select count(*)::int from public.shops where not self_booking_enabled), 0, 'and no existing business was switched off');

-- ---------------------------------------------------------------- on: everything works
set local role authenticated;
select set_config('request.jwt.claim.role', 'authenticated', true);
select set_config('request.jwt.claim.sub', 'f8200000-0000-0000-0000-000000000004', true);
select set_config('t82.appt', (select id::text from public.book_appointment('f8250000-0000-0000-0000-000000000001', 'f8220000-0000-0000-0000-000000000001', (select ts from t82 where n = 3), 'customer')), true);
select lives_ok($$ select * from public.reschedule_appointment(current_setting('t82.appt')::uuid, (select ts from t82 where n = 4)) $$, 'on: the customer moves their appointment');
select set_config('request.jwt.claim.sub', 'f8200000-0000-0000-0000-000000000001', true);
select set_config('t82.sold', (select id::text from public.sell_package('f8220000-0000-0000-0000-000000000001', 'f8260000-0000-0000-0000-000000000001', 'f8250000-0000-0000-0000-000000000001', (select ts from t82 where n = 5))), true);

-- ---------------------------------------------------------------- the switch is the owner's
select set_config('request.jwt.claim.sub', 'f8200000-0000-0000-0000-000000000004', true);
update public.shops set self_booking_enabled = false where id = 'f8210000-0000-0000-0000-000000000001';
reset role;
select is((select self_booking_enabled from public.shops where id = 'f8210000-0000-0000-0000-000000000001'), true, 'a customer cannot switch it off');
set local role authenticated;
select set_config('request.jwt.claim.sub', 'f8200000-0000-0000-0000-000000000001', true);
update public.shops set self_booking_enabled = false where id = 'f8210000-0000-0000-0000-000000000001';
reset role;
select is((select self_booking_enabled from public.shops where id = 'f8210000-0000-0000-0000-000000000001'), false, 'the owner can');
set local role anon;
select is((select self_booking_enabled from public.shops where id = 'f8210000-0000-0000-0000-000000000001'), false, 'a visitor of the link can read it');

-- ---------------------------------------------------------------- off: the customer is refused
set local role authenticated;
select set_config('request.jwt.claim.sub', 'f8200000-0000-0000-0000-000000000004', true);
select throws_ok($$ select * from public.book_appointment('f8250000-0000-0000-0000-000000000001', 'f8220000-0000-0000-0000-000000000001', (select ts from t82 where n = 8), 'customer') $$, 'P0057', 'SELF_BOOKING_OFF', 'off: no booking');
select throws_ok($$ select * from public.book_package_item(current_setting('t82.sold')::uuid, 'f8250000-0000-0000-0000-000000000001', (select ts from t82 where n = 8)) $$, 'P0057', 'SELF_BOOKING_OFF', 'off: no package visit');
select throws_ok($$ select * from public.request_package('f8260000-0000-0000-0000-000000000002', 'f8250000-0000-0000-0000-000000000001', (select ts from t82 where n = 8)) $$, 'P0057', 'SELF_BOOKING_OFF', 'off: no package request');
select is((select count(*)::int from public.list_customer_packages('f8210000-0000-0000-0000-000000000001')), 1, 'off: the refused request leaves no package behind, the sold one is still there');
select throws_ok($$ select * from public.reschedule_appointment(current_setting('t82.appt')::uuid, (select ts from t82 where n = 9)) $$, 'P0057', 'SELF_BOOKING_OFF', 'off: no reschedule');
select throws_ok($$ select * from public.request_recurrence('f8250000-0000-0000-0000-000000000001', 1, (select day from t82 where n = 10), '11:00') $$, 'P0057', 'SELF_BOOKING_OFF', 'off: no plan request');
select lives_ok($$ select * from public.cancel_appointment(current_setting('t82.appt')::uuid) $$, 'off: the customer still cancels');

-- ---------------------------------------------------------------- off: the business works as usual
select set_config('request.jwt.claim.sub', 'f8200000-0000-0000-0000-000000000001', true);
select set_config('t82.owned', (select id::text from public.book_appointment('f8250000-0000-0000-0000-000000000001', 'f8220000-0000-0000-0000-000000000001', (select ts from t82 where n = 12), 'owner')), true);
select lives_ok($$ select * from public.reschedule_appointment(current_setting('t82.owned')::uuid, (select ts from t82 where n = 13)) $$, 'off: the owner moves it');
select lives_ok($$ select * from public.book_package_item(current_setting('t82.sold')::uuid, 'f8250000-0000-0000-0000-000000000001', (select ts from t82 where n = 14)) $$, 'off: the owner books a package visit');
select set_config('request.jwt.claim.sub', 'f8200000-0000-0000-0000-000000000002', true);
select lives_ok($$ select * from public.book_appointment('f8250000-0000-0000-0000-000000000001', 'f8220000-0000-0000-0000-000000000001', (select ts from t82 where n = 15), 'professional') $$, 'off: the professional books');
select lives_ok($$ select * from public.reschedule_appointment(current_setting('t82.owned')::uuid, (select ts from t82 where n = 16)) $$, 'off: the professional moves theirs');
select lives_ok($$ select * from public.professional_book_new_customer('f8250000-0000-0000-0000-000000000001', (select ts from t82 where n = 17), 'Walk In') $$, 'off: the professional books a new customer');

-- ---------------------------------------------------------------- on again
reset role;
update public.shops set self_booking_enabled = true where id = 'f8210000-0000-0000-0000-000000000001';
set local role authenticated;
select set_config('request.jwt.claim.sub', 'f8200000-0000-0000-0000-000000000004', true);
select lives_ok($$ select * from public.book_appointment('f8250000-0000-0000-0000-000000000001', 'f8220000-0000-0000-0000-000000000001', (select ts from t82 where n = 20), 'customer') $$, 'on again: the customer books');
select lives_ok($$ select * from public.request_package('f8260000-0000-0000-0000-000000000002', 'f8250000-0000-0000-0000-000000000001', (select ts from t82 where n = 21)) $$, 'on again: and requests a package');
select is((select count(*)::int from public.request_recurrence('f8250000-0000-0000-0000-000000000001', 1, (select day from t82 where n = 22), '11:00')), 1, 'on again: and a plan');
reset role;

select * from finish();
rollback;
