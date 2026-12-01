begin;

create extension if not exists pgtap with schema extensions;

select plan(11);

-- The price-on-request triggers read tables the caller cannot (recurrence_plans, package_items...): 076 ran them as the table owner and missed
-- that they must be security definer. Everything here runs as the authenticated users the app signs in as.
insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at)
values
  ('00000000-0000-0000-0000-000000000000', 'fe100000-0000-0000-0000-000000000001', 'authenticated', 'authenticated', 't77-owner@example.com', 'x', now()),
  ('00000000-0000-0000-0000-000000000000', 'fe100000-0000-0000-0000-000000000002', 'authenticated', 'authenticated', 't77-ana@example.com', 'x', now());
update public.profiles set role = 'owner' where user_id = 'fe100000-0000-0000-0000-000000000001';
update public.profiles set role = 'professional' where user_id = 'fe100000-0000-0000-0000-000000000002';
insert into public.shops (id, name, slug, owner_user_id) values ('fe200000-0000-0000-0000-000000000001', 'T77', 't77', 'fe100000-0000-0000-0000-000000000001');
insert into public.professionals (id, shop_id, name, user_id) values ('fe300000-0000-0000-0000-000000000001', 'fe200000-0000-0000-0000-000000000001', 'Ana', 'fe100000-0000-0000-0000-000000000002');
insert into public.services (id, shop_id, name, duration_minutes, price_cents, price_on_request) values
  ('fe500000-0000-0000-0000-000000000001', 'fe200000-0000-0000-0000-000000000001', 'Free', 30, 5000, false),
  ('fe500000-0000-0000-0000-000000000002', 'fe200000-0000-0000-0000-000000000001', 'In package', 30, 5000, false),
  ('fe500000-0000-0000-0000-000000000003', 'fe200000-0000-0000-0000-000000000001', 'In plan', 30, 5000, false),
  ('fe500000-0000-0000-0000-000000000004', 'fe200000-0000-0000-0000-000000000001', 'Quote', 30, null, true);
insert into public.packages (id, shop_id, name, price_cents, active) values ('fe700000-0000-0000-0000-000000000001', 'fe200000-0000-0000-0000-000000000001', 'Kit', 4000, true);
insert into public.package_items (package_id, shop_id, service_id, quantity) values ('fe700000-0000-0000-0000-000000000001', 'fe200000-0000-0000-0000-000000000001', 'fe500000-0000-0000-0000-000000000002', 1);
insert into public.recurrence_plans (id, shop_id, service_id, name, interval_weeks, price_cents) values ('fe800000-0000-0000-0000-000000000001', 'fe200000-0000-0000-0000-000000000001', 'fe500000-0000-0000-0000-000000000003', 'Plan', 2, 4000);

set local role authenticated;
select set_config('request.jwt.claim.role', 'authenticated', true);
select set_config('request.jwt.claim.sub', 'fe100000-0000-0000-0000-000000000001', true);

select lives_ok($$ update public.services set price_on_request = true, price_cents = null where id = 'fe500000-0000-0000-0000-000000000001' $$, 'the owner turns an existing service into price on request');
select is((select price_on_request from public.services where id = 'fe500000-0000-0000-0000-000000000001'), true, 'and it is saved');
select lives_ok($$ update public.services set price_on_request = false, price_cents = 5000 where id = 'fe500000-0000-0000-0000-000000000001' $$, 'and back');
select throws_ok($$ update public.services set price_on_request = true, price_cents = null where id = 'fe500000-0000-0000-0000-000000000002' $$, 'P0056', 'SERVICE_PRICE_LOCKED', 'a service in an active package is locked (not a permission error)');
select throws_ok($$ update public.services set price_on_request = true, price_cents = null where id = 'fe500000-0000-0000-0000-000000000003' $$, 'P0056', 'SERVICE_PRICE_LOCKED', 'so is one in an active recurrence plan');
select throws_ok(
  $$ select public.save_package(target_active := true, target_description := null, target_items := '[{"service_id":"fe500000-0000-0000-0000-000000000004","quantity":1}]'::jsonb, target_name := 'Bad', target_package_id := null, target_price_cents := 1000, target_shop_id := 'fe200000-0000-0000-0000-000000000001', target_validity_days := null) $$,
  'P0047', 'PACKAGE_INVALID', 'saving a package with a price-on-request service is refused as the owner');
select lives_ok($$ update public.professional_services set price_override_cents = 100 where false $$, 'professional_services stays writable');

select set_config('request.jwt.claim.sub', 'fe100000-0000-0000-0000-000000000002', true);
select lives_ok($$ update public.services set price_on_request = true, price_cents = null where id = 'fe500000-0000-0000-0000-000000000001' $$, 'a professional''s update does not error...');
reset role;
select is((select price_on_request from public.services where id = 'fe500000-0000-0000-0000-000000000001'), false, '...but changes nothing: a professional cannot convert a service');

set local role authenticated;
select set_config('request.jwt.claim.role', 'authenticated', true);
select set_config('request.jwt.claim.sub', 'fe100000-0000-0000-0000-000000000001', true);
insert into public.professional_services (id, shop_id, professional_id, service_id, price_override_cents) values ('fe600000-0000-0000-0000-000000000001', 'fe200000-0000-0000-0000-000000000001', 'fe300000-0000-0000-0000-000000000001', 'fe500000-0000-0000-0000-000000000004', 777);
select is((select price_override_cents from public.professional_services where id = 'fe600000-0000-0000-0000-000000000001'), null, 'an own price on a price-on-request service is cleared even when the owner sets it');
select lives_ok($$ update public.services set price_on_request = true, price_cents = null where id = 'fe500000-0000-0000-0000-000000000001' $$, 'switching on works and clears overrides as the owner');
reset role;

select * from finish();
rollback;
