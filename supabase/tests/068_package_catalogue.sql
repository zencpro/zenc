begin;

create extension if not exists pgtap with schema extensions;

select plan(31);

insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at)
values
  ('00000000-0000-0000-0000-000000000000', 'f8000000-0000-0000-0000-000000000001', 'authenticated', 'authenticated', 't68-owner@example.com', 'x', now()),
  ('00000000-0000-0000-0000-000000000000', 'f8000000-0000-0000-0000-000000000002', 'authenticated', 'authenticated', 't68-pro@example.com', 'x', now()),
  ('00000000-0000-0000-0000-000000000000', 'f8000000-0000-0000-0000-000000000003', 'authenticated', 'authenticated', 't68-customer@example.com', 'x', now()),
  ('00000000-0000-0000-0000-000000000000', 'f8000000-0000-0000-0000-000000000004', 'authenticated', 'authenticated', 't68-other-owner@example.com', 'x', now()),
  ('00000000-0000-0000-0000-000000000000', 'f8000000-0000-0000-0000-000000000005', 'authenticated', 'authenticated', 't68-other-customer@example.com', 'x', now());
update public.profiles set role = 'owner' where user_id in ('f8000000-0000-0000-0000-000000000001', 'f8000000-0000-0000-0000-000000000004');
update public.profiles set role = 'professional' where user_id = 'f8000000-0000-0000-0000-000000000002';
insert into public.shops (id, name, slug, owner_user_id) values
  ('f8100000-0000-0000-0000-000000000001', 'T68 A', 't68-a', 'f8000000-0000-0000-0000-000000000001'),
  ('f8100000-0000-0000-0000-000000000002', 'T68 B', 't68-b', 'f8000000-0000-0000-0000-000000000004');
insert into public.professionals (id, shop_id, name, user_id) values ('f8300000-0000-0000-0000-000000000001', 'f8100000-0000-0000-0000-000000000001', 'Ana', 'f8000000-0000-0000-0000-000000000002');
insert into public.customers (id, shop_id, user_id, full_name, email) values
  ('f8200000-0000-0000-0000-000000000001', 'f8100000-0000-0000-0000-000000000001', 'f8000000-0000-0000-0000-000000000003', 'Customer A', 't68-ca@example.com'),
  ('f8200000-0000-0000-0000-000000000002', 'f8100000-0000-0000-0000-000000000002', 'f8000000-0000-0000-0000-000000000005', 'Customer B', 't68-cb@example.com');
insert into public.services (id, shop_id, name, duration_minutes, price_cents) values
  ('f8400000-0000-0000-0000-000000000001', 'f8100000-0000-0000-0000-000000000001', 'Cut', 30, 5000),
  ('f8400000-0000-0000-0000-000000000002', 'f8100000-0000-0000-0000-000000000001', 'Color', 60, 9000),
  ('f8400000-0000-0000-0000-000000000003', 'f8100000-0000-0000-0000-000000000002', 'Other shop service', 30, 4000);
insert into public.services (id, shop_id, name, duration_minutes, price_cents, active, archived_at) values
  ('f8400000-0000-0000-0000-000000000004', 'f8100000-0000-0000-0000-000000000001', 'Retired', 30, 1000, false, now());

set local role authenticated;
select set_config('request.jwt.claim.role', 'authenticated', true);
select set_config('request.jwt.claim.sub', 'f8000000-0000-0000-0000-000000000001', true);

-- the owner creates a package (Cut x2 + Color x1 = 19000 normal)
select lives_ok(
  $$ select public.save_package(null, 'f8100000-0000-0000-0000-000000000001', 'Noiva', 'Dia da noiva', 15000, 60,
       '[{"service_id":"f8400000-0000-0000-0000-000000000001","quantity":2},{"service_id":"f8400000-0000-0000-0000-000000000002","quantity":1}]'::jsonb, true) $$,
  'the owner creates a package'
);
select set_config('t68.pkg', (select id::text from public.list_packages('f8100000-0000-0000-0000-000000000001') where name = 'Noiva'), false);
select is((select normal_cents from public.list_packages('f8100000-0000-0000-0000-000000000001') where name = 'Noiva'), 19000, 'normal_cents is the sum of normal price x quantity');
select is((select jsonb_array_length(items) from public.list_packages('f8100000-0000-0000-0000-000000000001') where name = 'Noiva'), 2, 'the items are listed');
select is((select validity_days from public.list_packages('f8100000-0000-0000-0000-000000000001') where name = 'Noiva'), 60, 'validity is stored');

-- a package without validity
select lives_ok(
  $$ select public.save_package(null, 'f8100000-0000-0000-0000-000000000001', 'Sem validade', null, 0, null, '[{"service_id":"f8400000-0000-0000-0000-000000000001","quantity":1}]'::jsonb, true) $$,
  'no validity and a zero price are allowed'
);

-- editing replaces the item set
select lives_ok(
  $$ select public.save_package(current_setting('t68.pkg')::uuid, 'f8100000-0000-0000-0000-000000000001', 'Noiva', 'Novo texto', 14000, 90,
       '[{"service_id":"f8400000-0000-0000-0000-000000000002","quantity":3}]'::jsonb, true) $$,
  'the owner edits the package'
);
select is((select jsonb_array_length(items) from public.list_packages('f8100000-0000-0000-0000-000000000001') where id = current_setting('t68.pkg')::uuid), 1, 'the item set was replaced');
select is((select price_cents from public.list_packages('f8100000-0000-0000-0000-000000000001') where id = current_setting('t68.pkg')::uuid), 14000, 'the price changed');

-- validation
select throws_ok($$ select public.save_package(null, 'f8100000-0000-0000-0000-000000000001', '  ', null, 100, null, '[{"service_id":"f8400000-0000-0000-0000-000000000001","quantity":1}]'::jsonb, true) $$, 'P0047', 'PACKAGE_INVALID', 'a blank name is invalid');
select throws_ok($$ select public.save_package(null, 'f8100000-0000-0000-0000-000000000001', 'X', null, -1, null, '[{"service_id":"f8400000-0000-0000-0000-000000000001","quantity":1}]'::jsonb, true) $$, 'P0047', 'PACKAGE_INVALID', 'a negative price is invalid');
select throws_ok($$ select public.save_package(null, 'f8100000-0000-0000-0000-000000000001', 'X', null, 100, 0, '[{"service_id":"f8400000-0000-0000-0000-000000000001","quantity":1}]'::jsonb, true) $$, 'P0047', 'PACKAGE_INVALID', 'validity 0 is invalid');
select throws_ok($$ select public.save_package(null, 'f8100000-0000-0000-0000-000000000001', 'X', null, 100, 731, '[{"service_id":"f8400000-0000-0000-0000-000000000001","quantity":1}]'::jsonb, true) $$, 'P0047', 'PACKAGE_INVALID', 'validity above 730 is invalid');
select throws_ok($$ select public.save_package(null, 'f8100000-0000-0000-0000-000000000001', 'X', null, 100, null, '[]'::jsonb, true) $$, 'P0047', 'PACKAGE_INVALID', 'a package needs at least one item');
select throws_ok($$ select public.save_package(null, 'f8100000-0000-0000-0000-000000000001', 'X', null, 100, null, '[{"service_id":"f8400000-0000-0000-0000-000000000001","quantity":0}]'::jsonb, true) $$, 'P0047', 'PACKAGE_INVALID', 'quantity 0 is invalid');
select throws_ok($$ select public.save_package(null, 'f8100000-0000-0000-0000-000000000001', 'X', null, 100, null, '[{"service_id":"f8400000-0000-0000-0000-000000000001","quantity":51}]'::jsonb, true) $$, 'P0047', 'PACKAGE_INVALID', 'quantity above 50 is invalid');
select throws_ok($$ select public.save_package(null, 'f8100000-0000-0000-0000-000000000001', 'X', null, 100, null, '[{"service_id":"f8400000-0000-0000-0000-000000000001","quantity":1},{"service_id":"f8400000-0000-0000-0000-000000000001","quantity":2}]'::jsonb, true) $$, 'P0047', 'PACKAGE_INVALID', 'a service appears once');
select throws_ok($$ select public.save_package(null, 'f8100000-0000-0000-0000-000000000001', 'X', null, 100, null, '[{"service_id":"f8400000-0000-0000-0000-000000000003","quantity":1}]'::jsonb, true) $$, 'P0047', 'PACKAGE_INVALID', 'a service of another shop is invalid');
select throws_ok($$ select public.save_package(null, 'f8100000-0000-0000-0000-000000000001', 'X', null, 100, null, '[{"service_id":"f8400000-0000-0000-0000-000000000004","quantity":1}]'::jsonb, true) $$, 'P0047', 'PACKAGE_INVALID', 'an archived service is invalid');

-- deactivate and the active catalogue
select lives_ok($$ select public.set_package_active((select id from public.list_packages('f8100000-0000-0000-0000-000000000001') where name = 'Sem validade'), false) $$, 'the owner deactivates a package');
select is((select active from public.list_packages('f8100000-0000-0000-0000-000000000001') where name = 'Sem validade'), false, 'it is inactive in the owner list');

-- who can do what
select set_config('request.jwt.claim.sub', 'f8000000-0000-0000-0000-000000000002', true);
select throws_ok($$ select public.save_package(null, 'f8100000-0000-0000-0000-000000000001', 'X', null, 100, null, '[{"service_id":"f8400000-0000-0000-0000-000000000001","quantity":1}]'::jsonb, true) $$, 'P0010', 'APPOINTMENT_FORBIDDEN', 'a professional cannot create packages');
select throws_ok($$ select * from public.list_packages('f8100000-0000-0000-0000-000000000001') $$, 'P0010', 'APPOINTMENT_FORBIDDEN', 'the full catalogue is for the owner');
select is((select count(*)::int from public.list_active_packages('f8100000-0000-0000-0000-000000000001')), 1, 'a professional sees only the active packages of the shop');

select set_config('request.jwt.claim.sub', 'f8000000-0000-0000-0000-000000000003', true);
select is((select count(*)::int from public.list_active_packages('f8100000-0000-0000-0000-000000000001')), 1, 'a customer of the shop sees the active catalogue');
select throws_ok($$ select public.set_package_active(current_setting('t68.pkg')::uuid, false) $$, 'P0010', 'APPOINTMENT_FORBIDDEN', 'a customer cannot deactivate packages');

select set_config('request.jwt.claim.sub', 'f8000000-0000-0000-0000-000000000005', true);
select is((select count(*)::int from public.list_active_packages('f8100000-0000-0000-0000-000000000001')), 1, 'any signed-in account sees what a business offers');

select set_config('request.jwt.claim.sub', 'f8000000-0000-0000-0000-000000000004', true);
select is((select count(*)::int from public.list_active_packages('f8100000-0000-0000-0000-000000000001')), 1, 'another shop''s owner too, but cannot touch it (below)');
select throws_ok($$ select public.save_package(current_setting('t68.pkg')::uuid, 'f8100000-0000-0000-0000-000000000002', 'Hijack', null, 1, null, '[{"service_id":"f8400000-0000-0000-0000-000000000003","quantity":1}]'::jsonb, true) $$, 'P0010', 'APPOINTMENT_FORBIDDEN', 'an owner cannot edit another shop''s package through their own shop id');

reset role;
set local role anon;
select throws_ok($$ select public.list_active_packages('f8100000-0000-0000-0000-000000000001') $$, '42501', null, 'anon has no access');
reset role;

-- a catalogue package that has an archived service is not sellable
update public.services set active = false, archived_at = now() where id = 'f8400000-0000-0000-0000-000000000002';
set local role authenticated;
select set_config('request.jwt.claim.role', 'authenticated', true);
select set_config('request.jwt.claim.sub', 'f8000000-0000-0000-0000-000000000003', true);
select is((select count(*)::int from public.list_active_packages('f8100000-0000-0000-0000-000000000001')), 0, 'a package with an archived service is hidden from sale');
reset role;

-- editing the catalogue never changes a sold package
insert into public.customer_packages (id, shop_id, customer_id, package_id, name, price_cents, validity_days, status)
values ('f8600000-0000-0000-0000-000000000001', 'f8100000-0000-0000-0000-000000000001', 'f8200000-0000-0000-0000-000000000001', current_setting('t68.pkg')::uuid, 'Noiva (sold)', 15000, 60, 'active');
update public.packages set name = 'Renamed', price_cents = 1 where id = current_setting('t68.pkg')::uuid;
select is((select name || '/' || price_cents::text || '/' || validity_days::text from public.customer_packages where id = 'f8600000-0000-0000-0000-000000000001'), 'Noiva (sold)/15000/60', 'a sold package keeps its snapshot');

select * from finish();
rollback;
