begin;

create extension if not exists pgtap with schema extensions;

select plan(25);

insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at)
values
  ('00000000-0000-0000-0000-000000000000', 'fb000000-0000-0000-0000-000000000001', 'authenticated', 'authenticated', 't71-owner@example.com', 'x', now()),
  ('00000000-0000-0000-0000-000000000000', 'fb000000-0000-0000-0000-000000000002', 'authenticated', 'authenticated', 't71-ana@example.com', 'x', now()),
  ('00000000-0000-0000-0000-000000000000', 'fb000000-0000-0000-0000-000000000004', 'authenticated', 'authenticated', 't71-customer@example.com', 'x', now()),
  ('00000000-0000-0000-0000-000000000000', 'fb000000-0000-0000-0000-000000000005', 'authenticated', 'authenticated', 't71-other-owner@example.com', 'x', now()),
  ('00000000-0000-0000-0000-000000000000', 'fb000000-0000-0000-0000-000000000006', 'authenticated', 'authenticated', 't71-other-customer@example.com', 'x', now());
update public.profiles set role = 'owner' where user_id in ('fb000000-0000-0000-0000-000000000001', 'fb000000-0000-0000-0000-000000000005');
update public.profiles set role = 'professional' where user_id = 'fb000000-0000-0000-0000-000000000002';
insert into public.shops (id, name, slug, owner_user_id) values
  ('fb100000-0000-0000-0000-000000000001', 'T71 A', 't71-a', 'fb000000-0000-0000-0000-000000000001'),
  ('fb100000-0000-0000-0000-000000000002', 'T71 B', 't71-b', 'fb000000-0000-0000-0000-000000000005');
insert into public.professionals (id, shop_id, name, user_id) values ('fb300000-0000-0000-0000-000000000001', 'fb100000-0000-0000-0000-000000000001', 'Ana', 'fb000000-0000-0000-0000-000000000002');
insert into public.customers (id, shop_id, user_id, full_name, email) values
  ('fb200000-0000-0000-0000-000000000001', 'fb100000-0000-0000-0000-000000000001', 'fb000000-0000-0000-0000-000000000004', 'Customer One', 't71-c1@example.com'),
  ('fb200000-0000-0000-0000-000000000002', 'fb100000-0000-0000-0000-000000000001', null, 'Customer Two', 't71-c2@example.com'),
  ('fb200000-0000-0000-0000-000000000003', 'fb100000-0000-0000-0000-000000000002', 'fb000000-0000-0000-0000-000000000006', 'Other Customer', 't71-oc@example.com');
insert into public.services (id, shop_id, name, duration_minutes, price_cents) values
  ('fb400000-0000-0000-0000-000000000001', 'fb100000-0000-0000-0000-000000000001', 'Svc A', 30, 5000),
  ('fb400000-0000-0000-0000-000000000002', 'fb100000-0000-0000-0000-000000000001', 'Svc B', 30, 3000);
insert into public.professional_services (id, shop_id, professional_id, service_id) values
  ('fb500000-0000-0000-0000-000000000001', 'fb100000-0000-0000-0000-000000000001', 'fb300000-0000-0000-0000-000000000001', 'fb400000-0000-0000-0000-000000000001'),
  ('fb500000-0000-0000-0000-000000000002', 'fb100000-0000-0000-0000-000000000001', 'fb300000-0000-0000-0000-000000000001', 'fb400000-0000-0000-0000-000000000002');
insert into public.working_periods (shop_id, professional_id, weekday, start_time, end_time)
select 'fb100000-0000-0000-0000-000000000001', 'fb300000-0000-0000-0000-000000000001', d, '09:00', '18:00' from generate_series(1, 7) d;
insert into public.packages (id, shop_id, name, price_cents, validity_days) values ('fb600000-0000-0000-0000-000000000001', 'fb100000-0000-0000-0000-000000000001', 'Noiva', 10003, 30);
insert into public.package_items (package_id, shop_id, service_id, quantity) values
  ('fb600000-0000-0000-0000-000000000001', 'fb100000-0000-0000-0000-000000000001', 'fb400000-0000-0000-0000-000000000001', 1),
  ('fb600000-0000-0000-0000-000000000001', 'fb100000-0000-0000-0000-000000000001', 'fb400000-0000-0000-0000-000000000002', 2);
create temporary table t71 as
select n, ((current_date + n)::timestamp + time '10:00') at time zone 'America/Sao_Paulo' as ts from generate_series(1, 40) n;
grant select on t71 to authenticated;

-- customer one: Noiva with A done, one B scheduled, one B no-show; customer two: Noiva untouched except the first A; both active
set local role authenticated;
select set_config('request.jwt.claim.role', 'authenticated', true);
select set_config('request.jwt.claim.sub', 'fb000000-0000-0000-0000-000000000001', true);
select set_config('t71.one', (select id::text from public.sell_package('fb200000-0000-0000-0000-000000000001', 'fb600000-0000-0000-0000-000000000001', 'fb500000-0000-0000-0000-000000000001', (select ts from t71 where n = 3))), false);
select set_config('t71.two', (select id::text from public.sell_package('fb200000-0000-0000-0000-000000000002', 'fb600000-0000-0000-0000-000000000001', 'fb500000-0000-0000-0000-000000000001', (select ts from t71 where n = 4))), false);
select * from public.book_package_item(current_setting('t71.one')::uuid, 'fb500000-0000-0000-0000-000000000002', (select ts from t71 where n = 5));
select * from public.book_package_item(current_setting('t71.one')::uuid, 'fb500000-0000-0000-0000-000000000002', (select ts from t71 where n = 6));
reset role;
update public.appointments set status = 'completed' where id = (select a.id from public.appointments a join public.customer_package_items i on i.id = a.customer_package_item_id where i.customer_package_id = current_setting('t71.one')::uuid and i.service_id = 'fb400000-0000-0000-0000-000000000001');
update public.appointments set status = 'no_show' where id = (select a.id from public.appointments a join public.customer_package_items i on i.id = a.customer_package_item_id where i.customer_package_id = current_setting('t71.one')::uuid and i.service_id = 'fb400000-0000-0000-0000-000000000002' order by a.starts_at limit 1);
update public.customer_packages set paid_at = now() where id = current_setting('t71.one')::uuid;

-- ---------------------------------------------------------------- list_customer_packages
set local role authenticated;
select set_config('request.jwt.claim.role', 'authenticated', true);
select set_config('request.jwt.claim.sub', 'fb000000-0000-0000-0000-000000000001', true);
select is((select count(*)::int from public.list_customer_packages('fb100000-0000-0000-0000-000000000001')), 2, 'the owner sees every package of the shop');
select is((select count(*)::int from public.list_customer_packages('fb100000-0000-0000-0000-000000000001', 'completed')), 0, 'the status filter works');
select is((select count(*)::int from public.list_customer_packages('fb100000-0000-0000-0000-000000000001', 'active', 'fb200000-0000-0000-0000-000000000002')), 1, 'and so does the customer filter');
select is(
  (select no_show_count::text || '/' || remaining_total::text || '/' || total_units::text || '/' || customer_name from public.list_customer_packages('fb100000-0000-0000-0000-000000000001') where id = current_setting('t71.one')::uuid),
  '1/1/3/Customer One',
  'no-show count 1, remaining 1 of 3 (A done, B: scheduled + no-show -> 1 open), customer name'
);
select is(
  (select jsonb_path_query_array(items, '$[*] ? (@.service_name == "Svc B") .remaining')::text from public.list_customer_packages('fb100000-0000-0000-0000-000000000001') where id = current_setting('t71.one')::uuid),
  '[1]',
  'the item progress: B has 1 remaining'
);
select is(
  (select (jsonb_path_query_array(items, '$[*] ? (@.service_name == "Svc A") .completed')->>0) || '/' || (jsonb_path_query_array(items, '$[*] ? (@.service_name == "Svc A") .booked')->>0) from public.list_customer_packages('fb100000-0000-0000-0000-000000000001') where id = current_setting('t71.one')::uuid),
  '1/1',
  'A: 1 completed of 1 booked'
);
select is((select paid_at is not null from public.list_customer_packages('fb100000-0000-0000-0000-000000000001') where id = current_setting('t71.one')::uuid), true, 'the owner sees the paid date');

select set_config('request.jwt.claim.sub', 'fb000000-0000-0000-0000-000000000002', true);
select is((select count(*)::int from public.list_customer_packages('fb100000-0000-0000-0000-000000000001')), 2, 'a professional of the shop sees the shop''s packages');
select is((select paid_at is not null from public.list_customer_packages('fb100000-0000-0000-0000-000000000001') where id = current_setting('t71.one')::uuid), true, 'and the paid state (read only)');

select set_config('request.jwt.claim.sub', 'fb000000-0000-0000-0000-000000000004', true);
select is((select count(*)::int from public.list_customer_packages('fb100000-0000-0000-0000-000000000001')), 1, 'a customer sees only their own package');
select is((select id from public.list_customer_packages('fb100000-0000-0000-0000-000000000001')), current_setting('t71.one')::uuid, 'the right one');
select is((select paid_at is null from public.list_customer_packages('fb100000-0000-0000-0000-000000000001')), true, 'without payment information');
select is((select count(*)::int from public.list_customer_packages('fb100000-0000-0000-0000-000000000001', null, 'fb200000-0000-0000-0000-000000000002')), 0, 'asking for another customer''s packages returns nothing');

select set_config('request.jwt.claim.sub', 'fb000000-0000-0000-0000-000000000006', true);
select is((select count(*)::int from public.list_customer_packages('fb100000-0000-0000-0000-000000000001')), 0, 'a customer of another shop sees nothing');
select set_config('request.jwt.claim.sub', 'fb000000-0000-0000-0000-000000000005', true);
select is((select count(*)::int from public.list_customer_packages('fb100000-0000-0000-0000-000000000001')), 0, 'another shop''s owner sees nothing');
reset role;
set local role anon;
select throws_ok($$ select * from public.list_customer_packages('fb100000-0000-0000-0000-000000000001') $$, '42501', null, 'anon has no access');
reset role;

-- ---------------------------------------------------------------- get_customer_package
set local role authenticated;
select set_config('request.jwt.claim.role', 'authenticated', true);
select set_config('request.jwt.claim.sub', 'fb000000-0000-0000-0000-000000000001', true);
select is((public.get_customer_package(current_setting('t71.one')::uuid) -> 'appointments') -> 0 ->> 'status', 'completed', 'the detail lists the package appointments in time order (first: A completed)');
select is(jsonb_array_length(public.get_customer_package(current_setting('t71.one')::uuid) -> 'appointments'), 3, 'three appointments (A, B, B)');
select is(public.get_customer_package(current_setting('t71.one')::uuid) ->> 'name', 'Noiva', 'and the package fields');
select set_config('request.jwt.claim.sub', 'fb000000-0000-0000-0000-000000000004', true);
select is(public.get_customer_package(current_setting('t71.one')::uuid) ->> 'paid_at', null, 'the customer''s detail has no payment information');
select throws_ok($$ select public.get_customer_package(current_setting('t71.two')::uuid) $$, 'P0048', 'PACKAGE_NOT_AVAILABLE', 'a customer cannot open another customer''s package');
select set_config('request.jwt.claim.sub', 'fb000000-0000-0000-0000-000000000005', true);
select throws_ok($$ select public.get_customer_package(current_setting('t71.one')::uuid) $$, 'P0048', 'PACKAGE_NOT_AVAILABLE', 'nor another shop''s owner');
reset role;

-- ---------------------------------------------------------------- agenda columns
set local role authenticated;
select set_config('request.jwt.claim.role', 'authenticated', true);
select set_config('request.jwt.claim.sub', 'fb000000-0000-0000-0000-000000000001', true);
select is(
  (select package_name || '/' || package_paid::text || '/' || package_completed_before::text from public.list_owner_agenda('fb100000-0000-0000-0000-000000000001', current_date, current_date + 10) where service_name_snapshot = 'Svc B' order by starts_at limit 1),
  'Noiva/true/1',
  'the owner agenda tags a package appointment: name, paid, other completed appointments of the package'
);
select is(
  (select package_completed_before from public.list_owner_agenda('fb100000-0000-0000-0000-000000000001', current_date, current_date + 10) where customer_name = 'Customer Two'),
  0,
  'the first appointment of an untouched package has no completed one before it'
);
select set_config('request.jwt.claim.sub', 'fb000000-0000-0000-0000-000000000002', true);
select is(
  (select count(*)::int from public.list_my_professional_agenda(current_date, current_date + 10) where package_name = 'Noiva'),
  4,
  'the professional agenda carries the same package tag (4 appointments)'
);
reset role;
select * from finish();
rollback;
