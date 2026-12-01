begin;

create extension if not exists pgtap with schema extensions;

select plan(22);

insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at)
values
  ('00000000-0000-0000-0000-000000000000', 'f6000000-0000-0000-0000-000000000001', 'authenticated', 'authenticated', 't66-owner-a@example.com', 'x', now()),
  ('00000000-0000-0000-0000-000000000000', 'f6000000-0000-0000-0000-000000000002', 'authenticated', 'authenticated', 't66-owner-b@example.com', 'x', now());
update public.profiles set role = 'owner' where user_id in ('f6000000-0000-0000-0000-000000000001', 'f6000000-0000-0000-0000-000000000002');
insert into public.shops (id, name, slug, owner_user_id) values
  ('f6100000-0000-0000-0000-000000000001', 'T66 A', 't66-a', 'f6000000-0000-0000-0000-000000000001'),
  ('f6100000-0000-0000-0000-000000000002', 'T66 B', 't66-b', 'f6000000-0000-0000-0000-000000000002');
insert into public.services (id, shop_id, name, duration_minutes, price_cents) values
  ('f6400000-0000-0000-0000-000000000001', 'f6100000-0000-0000-0000-000000000001', 'A', 30, 5000),
  ('f6400000-0000-0000-0000-000000000002', 'f6100000-0000-0000-0000-000000000002', 'B in shop B', 30, 4000);
insert into public.customers (id, shop_id, full_name, email) values
  ('f6200000-0000-0000-0000-000000000001', 'f6100000-0000-0000-0000-000000000001', 'Customer A', 't66-ca@example.com'),
  ('f6200000-0000-0000-0000-000000000002', 'f6100000-0000-0000-0000-000000000002', 'Customer B', 't66-cb@example.com');

-- structure
select has_table('public', 'packages', 'packages exists');
select has_table('public', 'package_items', 'package_items exists');
select has_table('public', 'customer_packages', 'customer_packages exists');
select has_table('public', 'customer_package_items', 'customer_package_items exists');
select has_column('public', 'appointments', 'customer_package_item_id', 'appointments can point at a package item');
select is(
  (select count(*)::int from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relname in ('packages', 'package_items', 'customer_packages', 'customer_package_items') and c.relrowsecurity),
  4,
  'RLS is on for all four tables'
);
select is(
  (select count(*)::int from unnest(array['packages', 'package_items', 'customer_packages', 'customer_package_items']) t(name), unnest(array['select', 'insert', 'update', 'delete']) p(priv)
   where has_table_privilege('authenticated', 'public.' || t.name, p.priv) or has_table_privilege('anon', 'public.' || t.name, p.priv)),
  0,
  'clients have no direct privilege on the package tables (writes and reads go through functions)'
);

-- constraints (inserted as the table owner)
select lives_ok($$ insert into public.packages (id, shop_id, name, price_cents, validity_days) values ('f6500000-0000-0000-0000-000000000001', 'f6100000-0000-0000-0000-000000000001', 'Noiva', 20000, 60) $$, 'a package with validity');
select lives_ok($$ insert into public.packages (id, shop_id, name, price_cents) values ('f6500000-0000-0000-0000-000000000002', 'f6100000-0000-0000-0000-000000000001', 'Sem validade', 0) $$, 'no validity and a zero price are allowed');
select throws_ok($$ insert into public.packages (shop_id, name, price_cents) values ('f6100000-0000-0000-0000-000000000001', '  ', 100) $$, '23514', null, 'a blank name is rejected');
select throws_ok($$ insert into public.packages (shop_id, name, price_cents) values ('f6100000-0000-0000-0000-000000000001', 'X', -1) $$, '23514', null, 'a negative price is rejected');
select throws_ok($$ insert into public.packages (shop_id, name, price_cents, validity_days) values ('f6100000-0000-0000-0000-000000000001', 'X', 1, 0) $$, '23514', null, 'validity 0 is rejected');
select throws_ok($$ insert into public.packages (shop_id, name, price_cents, validity_days) values ('f6100000-0000-0000-0000-000000000001', 'X', 1, 731) $$, '23514', null, 'validity above 730 is rejected');

select lives_ok($$ insert into public.package_items (package_id, shop_id, service_id, quantity) values ('f6500000-0000-0000-0000-000000000001', 'f6100000-0000-0000-0000-000000000001', 'f6400000-0000-0000-0000-000000000001', 3) $$, 'an item');
select throws_ok($$ insert into public.package_items (package_id, shop_id, service_id, quantity) values ('f6500000-0000-0000-0000-000000000001', 'f6100000-0000-0000-0000-000000000001', 'f6400000-0000-0000-0000-000000000001', 1) $$, '23505', null, 'a service appears once per package');
select throws_ok($$ insert into public.package_items (package_id, shop_id, service_id, quantity) values ('f6500000-0000-0000-0000-000000000002', 'f6100000-0000-0000-0000-000000000001', 'f6400000-0000-0000-0000-000000000001', 51) $$, '23514', null, 'a quantity above 50 is rejected');
select throws_ok($$ insert into public.package_items (package_id, shop_id, service_id, quantity) values ('f6500000-0000-0000-0000-000000000002', 'f6100000-0000-0000-0000-000000000001', 'f6400000-0000-0000-0000-000000000002', 1) $$, '23503', null, 'an item cannot use a service of another shop');

select throws_ok($$ insert into public.customer_packages (shop_id, customer_id, name, price_cents) values ('f6100000-0000-0000-0000-000000000001', 'f6200000-0000-0000-0000-000000000002', 'X', 1) $$, '23503', null, 'a sold package cannot point at a customer of another shop');
select lives_ok($$ insert into public.customer_packages (id, shop_id, customer_id, package_id, name, price_cents) values ('f6600000-0000-0000-0000-000000000001', 'f6100000-0000-0000-0000-000000000001', 'f6200000-0000-0000-0000-000000000001', 'f6500000-0000-0000-0000-000000000001', 'Noiva', 20000) $$, 'a sold package starts pending');
select is((select status::text from public.customer_packages where id = 'f6600000-0000-0000-0000-000000000001'), 'pending', 'the default status is pending');
select lives_ok($$ delete from public.package_items where package_id = 'f6500000-0000-0000-0000-000000000001'; delete from public.packages where id = 'f6500000-0000-0000-0000-000000000001' $$, 'deleting a catalogue package works');
select is((select package_id from public.customer_packages where id = 'f6600000-0000-0000-0000-000000000001'), null::uuid, 'the sold copy survives with a null reference');

select * from finish();
rollback;
