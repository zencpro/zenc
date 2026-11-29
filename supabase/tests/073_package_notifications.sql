begin;

create extension if not exists pgtap with schema extensions;

select plan(10);

insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at)
values
  ('00000000-0000-0000-0000-000000000000', 'fd000000-0000-0000-0000-000000000011', 'authenticated', 'authenticated', 't73-owner@example.com', 'x', now()),
  ('00000000-0000-0000-0000-000000000000', 'fd000000-0000-0000-0000-000000000012', 'authenticated', 'authenticated', 't73-ana@example.com', 'x', now()),
  ('00000000-0000-0000-0000-000000000000', 'fd000000-0000-0000-0000-000000000014', 'authenticated', 'authenticated', 't73-customer@example.com', 'x', now());
update public.profiles set role = 'owner' where user_id = 'fd000000-0000-0000-0000-000000000011';
update public.profiles set role = 'professional' where user_id = 'fd000000-0000-0000-0000-000000000012';
insert into public.shops (id, name, slug, owner_user_id) values ('fd100000-0000-0000-0000-000000000001', 'T73', 't73-a', 'fd000000-0000-0000-0000-000000000011');
insert into public.professionals (id, shop_id, name, user_id) values ('fd300000-0000-0000-0000-000000000001', 'fd100000-0000-0000-0000-000000000001', 'Ana', 'fd000000-0000-0000-0000-000000000012');
insert into public.customers (id, shop_id, user_id, full_name, email) values
  ('fd200000-0000-0000-0000-000000000001', 'fd100000-0000-0000-0000-000000000001', 'fd000000-0000-0000-0000-000000000014', 'Customer', 't73-c@example.com'),
  ('fd200000-0000-0000-0000-000000000002', 'fd100000-0000-0000-0000-000000000001', null, 'No account', 't73-n@example.com');
insert into public.services (id, shop_id, name, duration_minutes, price_cents) values ('fd400000-0000-0000-0000-000000000001', 'fd100000-0000-0000-0000-000000000001', 'Svc A', 30, 5000);
insert into public.professional_services (id, shop_id, professional_id, service_id) values ('fd500000-0000-0000-0000-000000000001', 'fd100000-0000-0000-0000-000000000001', 'fd300000-0000-0000-0000-000000000001', 'fd400000-0000-0000-0000-000000000001');
insert into public.working_periods (shop_id, professional_id, weekday, start_time, end_time)
select 'fd100000-0000-0000-0000-000000000001', 'fd300000-0000-0000-0000-000000000001', d, '09:00', '18:00' from generate_series(1, 7) d;
insert into public.packages (id, shop_id, name, price_cents) values ('fd600000-0000-0000-0000-000000000001', 'fd100000-0000-0000-0000-000000000001', 'Noiva', 10000);
insert into public.package_items (package_id, shop_id, service_id, quantity) values ('fd600000-0000-0000-0000-000000000001', 'fd100000-0000-0000-0000-000000000001', 'fd400000-0000-0000-0000-000000000001', 2);
create temporary table t73 as
select n, ((current_date + n)::timestamp + time '10:00') at time zone 'America/Sao_Paulo' as ts from generate_series(1, 20) n;
grant select on t73 to authenticated;

select lives_ok($$ insert into public.notifications (user_id, kind, params, event_key) values ('fd000000-0000-0000-0000-000000000014', 'package_activated', '{}'::jsonb, 't73:probe:a'), ('fd000000-0000-0000-0000-000000000014', 'package_ended', '{}'::jsonb, 't73:probe:b') $$, 'the inbox accepts the two package kinds');
select lives_ok($$ insert into public.notification_outbox (event_key, event_type, recipient_user_id, payload) values ('t73:probe:c', 'package.activated', 'fd000000-0000-0000-0000-000000000014', '{}'::jsonb), ('t73:probe:d', 'package.ended', 'fd000000-0000-0000-0000-000000000014', '{}'::jsonb) $$, 'and the outbox the two package events');
delete from public.notifications where event_key like 't73:probe:%';
delete from public.notification_outbox where event_key like 't73:probe:%';

-- selling to a customer with an account notifies them (inbox + push), once
set local role authenticated;
select set_config('request.jwt.claim.role', 'authenticated', true);
select set_config('request.jwt.claim.sub', 'fd000000-0000-0000-0000-000000000011', true);
select set_config('t73.sold', (select id::text from public.sell_package('fd200000-0000-0000-0000-000000000001', 'fd600000-0000-0000-0000-000000000001', 'fd500000-0000-0000-0000-000000000001', (select ts from t73 where n = 3))), false);
select set_config('t73.noacct', (select id::text from public.sell_package('fd200000-0000-0000-0000-000000000002', 'fd600000-0000-0000-0000-000000000001', 'fd500000-0000-0000-0000-000000000001', (select ts from t73 where n = 4))), false);
reset role;
select is((select count(*)::int from public.notifications where user_id = 'fd000000-0000-0000-0000-000000000014' and kind = 'package_activated' and params ->> 'package_name' = 'Noiva'), 1, 'the customer is told the package was activated');
select is((select count(*)::int from public.notification_outbox where recipient_user_id = 'fd000000-0000-0000-0000-000000000014' and event_type = 'package.activated' and payload ->> 'package_name' = 'Noiva'), 1, 'with a push event');
select is((select count(*)::int from public.notifications where kind = 'package_activated'), 1, 'a customer without an account gets nothing');
select is((select count(*)::int from public.notifications where user_id = 'fd000000-0000-0000-0000-000000000011' and kind like 'package_%'), 0, 'the owner is not notified of their own sale');

-- the appointment notifications of a package appointment carry the package name
select is((select params ->> 'package_name' from public.notifications where user_id = 'fd000000-0000-0000-0000-000000000012' and kind = 'appointment_awaiting_confirmation' order by created_at limit 1), 'Noiva', 'the professional''s appointment notification names the package');

-- ending notifies the customer
set local role authenticated;
select set_config('request.jwt.claim.role', 'authenticated', true);
select set_config('request.jwt.claim.sub', 'fd000000-0000-0000-0000-000000000011', true);
select * from public.end_package(current_setting('t73.sold')::uuid);
reset role;
select is((select count(*)::int from public.notifications where user_id = 'fd000000-0000-0000-0000-000000000014' and kind = 'package_ended' and params ->> 'package_name' = 'Noiva'), 1, 'the customer is told the package was ended');
select is((select count(*)::int from public.notification_outbox where recipient_user_id = 'fd000000-0000-0000-0000-000000000014' and event_type = 'package.ended'), 1, 'with a push event');

-- a normal appointment notification has no package key at all
select is((select count(*)::int from public.notifications where params ? 'package_name' and kind like 'appointment_%' and appointment_id is not null and appointment_id not in (select a.id from public.appointments a where a.customer_package_item_id is not null)), 0, 'normal appointment notifications are unchanged');

select * from finish();
rollback;
