begin;

create extension if not exists pgtap with schema extensions;

select plan(46);

-- ---------------------------------------------------------------- fixtures
insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at)
values
  ('00000000-0000-0000-0000-000000000000', 'f9000000-0000-0000-0000-000000000001', 'authenticated', 'authenticated', 't69-owner@example.com', 'x', now()),
  ('00000000-0000-0000-0000-000000000000', 'f9000000-0000-0000-0000-000000000002', 'authenticated', 'authenticated', 't69-ana@example.com', 'x', now()),
  ('00000000-0000-0000-0000-000000000000', 'f9000000-0000-0000-0000-000000000003', 'authenticated', 'authenticated', 't69-bruno@example.com', 'x', now()),
  ('00000000-0000-0000-0000-000000000000', 'f9000000-0000-0000-0000-000000000004', 'authenticated', 'authenticated', 't69-customer@example.com', 'x', now()),
  ('00000000-0000-0000-0000-000000000000', 'f9000000-0000-0000-0000-000000000005', 'authenticated', 'authenticated', 't69-other-owner@example.com', 'x', now()),
  ('00000000-0000-0000-0000-000000000000', 'f9000000-0000-0000-0000-000000000006', 'authenticated', 'authenticated', 't69-other-customer@example.com', 'x', now());
update public.profiles set role = 'owner' where user_id in ('f9000000-0000-0000-0000-000000000001', 'f9000000-0000-0000-0000-000000000005');
update public.profiles set role = 'professional' where user_id in ('f9000000-0000-0000-0000-000000000002', 'f9000000-0000-0000-0000-000000000003');
insert into public.shops (id, name, slug, owner_user_id) values
  ('f9100000-0000-0000-0000-000000000001', 'T69 A', 't69-a', 'f9000000-0000-0000-0000-000000000001'),
  ('f9100000-0000-0000-0000-000000000002', 'T69 B', 't69-b', 'f9000000-0000-0000-0000-000000000005');
-- The packages tests book up to 90 days ahead: open the agenda that far (the booking window defaults to 30 days).
update public.shops set booking_window_days = 365 where id = 'f9100000-0000-0000-0000-000000000001';
insert into public.professionals (id, shop_id, name, user_id) values
  ('f9300000-0000-0000-0000-000000000001', 'f9100000-0000-0000-0000-000000000001', 'Ana', 'f9000000-0000-0000-0000-000000000002'),
  ('f9300000-0000-0000-0000-000000000002', 'f9100000-0000-0000-0000-000000000001', 'Bruno', 'f9000000-0000-0000-0000-000000000003');
insert into public.customers (id, shop_id, user_id, full_name, email) values
  ('f9200000-0000-0000-0000-000000000001', 'f9100000-0000-0000-0000-000000000001', 'f9000000-0000-0000-0000-000000000004', 'Customer', 't69-c@example.com'),
  ('f9200000-0000-0000-0000-000000000002', 'f9100000-0000-0000-0000-000000000002', 'f9000000-0000-0000-0000-000000000006', 'Other customer', 't69-oc@example.com');
insert into public.services (id, shop_id, name, duration_minutes, price_cents) values
  ('f9400000-0000-0000-0000-000000000001', 'f9100000-0000-0000-0000-000000000001', 'Svc A', 30, 5000),
  ('f9400000-0000-0000-0000-000000000002', 'f9100000-0000-0000-0000-000000000001', 'Svc B', 30, 3000),
  ('f9400000-0000-0000-0000-000000000003', 'f9100000-0000-0000-0000-000000000001', 'Svc C', 30, 1000),
  ('f9400000-0000-0000-0000-000000000004', 'f9100000-0000-0000-0000-000000000002', 'Svc D', 30, 4000);
insert into public.professional_services (id, shop_id, professional_id, service_id) values
  ('f9500000-0000-0000-0000-000000000001', 'f9100000-0000-0000-0000-000000000001', 'f9300000-0000-0000-0000-000000000001', 'f9400000-0000-0000-0000-000000000001'),
  ('f9500000-0000-0000-0000-000000000002', 'f9100000-0000-0000-0000-000000000001', 'f9300000-0000-0000-0000-000000000001', 'f9400000-0000-0000-0000-000000000002'),
  ('f9500000-0000-0000-0000-000000000003', 'f9100000-0000-0000-0000-000000000001', 'f9300000-0000-0000-0000-000000000001', 'f9400000-0000-0000-0000-000000000003'),
  ('f9500000-0000-0000-0000-000000000004', 'f9100000-0000-0000-0000-000000000001', 'f9300000-0000-0000-0000-000000000002', 'f9400000-0000-0000-0000-000000000002');
insert into public.working_periods (shop_id, professional_id, weekday, start_time, end_time)
select 'f9100000-0000-0000-0000-000000000001', p.id, d, '09:00', '18:00'
from (values ('f9300000-0000-0000-0000-000000000001'::uuid), ('f9300000-0000-0000-0000-000000000002'::uuid)) p(id), generate_series(1, 7) d;

-- Noiva = A x1 + B x2 for 10003 (shares 4546 + 5457, B units 2728 + 2729); Duo = B x1 for 2500; Inactive = A x1 (inactive)
insert into public.packages (id, shop_id, name, price_cents, validity_days) values
  ('f9600000-0000-0000-0000-000000000001', 'f9100000-0000-0000-0000-000000000001', 'Noiva', 10003, 30),
  ('f9600000-0000-0000-0000-000000000002', 'f9100000-0000-0000-0000-000000000001', 'Duo', 2500, null);
insert into public.packages (id, shop_id, name, price_cents, validity_days, active) values
  ('f9600000-0000-0000-0000-000000000003', 'f9100000-0000-0000-0000-000000000001', 'Inactive', 100, null, false);
insert into public.package_items (package_id, shop_id, service_id, quantity) values
  ('f9600000-0000-0000-0000-000000000001', 'f9100000-0000-0000-0000-000000000001', 'f9400000-0000-0000-0000-000000000001', 1),
  ('f9600000-0000-0000-0000-000000000001', 'f9100000-0000-0000-0000-000000000001', 'f9400000-0000-0000-0000-000000000002', 2),
  ('f9600000-0000-0000-0000-000000000002', 'f9100000-0000-0000-0000-000000000001', 'f9400000-0000-0000-0000-000000000002', 1),
  ('f9600000-0000-0000-0000-000000000003', 'f9100000-0000-0000-0000-000000000001', 'f9400000-0000-0000-0000-000000000001', 1);
insert into public.packages (id, shop_id, name, price_cents) values ('f9600000-0000-0000-0000-000000000004', 'f9100000-0000-0000-0000-000000000002', 'Other shop package', 100);
insert into public.package_items (package_id, shop_id, service_id, quantity) values ('f9600000-0000-0000-0000-000000000004', 'f9100000-0000-0000-0000-000000000002', 'f9400000-0000-0000-0000-000000000004', 1);

-- one slot per day at 10:00 shop time: day n is today + n
create temporary table t69 as
select n, ((current_date + n)::timestamp + time '10:00') at time zone 'America/Sao_Paulo' as ts from generate_series(1, 40) n;
grant select on t69 to authenticated;

set local role authenticated;
select set_config('request.jwt.claim.role', 'authenticated', true);

-- ---------------------------------------------------------------- selling
select set_config('request.jwt.claim.sub', 'f9000000-0000-0000-0000-000000000001', true);
select lives_ok(
  $$ select * from public.sell_package('f9200000-0000-0000-0000-000000000001', 'f9600000-0000-0000-0000-000000000001', 'f9500000-0000-0000-0000-000000000001', (select ts from t69 where n = 3)) $$,
  'the owner sells the package: first item with Ana'
);
reset role;
select set_config('t69.sold', (select id::text from public.customer_packages where package_id = 'f9600000-0000-0000-0000-000000000001'), false);
select is((select status::text from public.customer_packages where id = current_setting('t69.sold')::uuid), 'active', 'a sold package starts active');
select is((select (activated_at is not null)::text || '/' || (expires_on = (now() at time zone 'America/Sao_Paulo')::date + 30)::text || '/' || (sold_by_user_id = 'f9000000-0000-0000-0000-000000000001')::text from public.customer_packages where id = current_setting('t69.sold')::uuid), 'true/true/true', 'activated now, expires validity days later, sold by the owner');
select is((select string_agg(item_total_cents::text, ',' order by item_total_cents) from public.customer_package_items where customer_package_id = current_setting('t69.sold')::uuid), '4546,5457', 'the item shares are frozen');
select is((select sum(item_total_cents)::int from public.customer_package_items where customer_package_id = current_setting('t69.sold')::uuid), 10003, 'and sum to the package price');
select is(
  (select a.status::text || '/' || a.source::text || '/' || a.service_price_cents_snapshot::text from public.appointments a join public.customer_package_items i on i.id = a.customer_package_item_id where i.customer_package_id = current_setting('t69.sold')::uuid),
  'scheduled/owner/4546',
  'the first appointment is booked in the sale: scheduled, source owner, price = the share'
);

-- atomic: a taken slot leaves no second package behind
set local role authenticated;
select set_config('request.jwt.claim.role', 'authenticated', true);
select set_config('request.jwt.claim.sub', 'f9000000-0000-0000-0000-000000000001', true);
select throws_ok(
  $$ select * from public.sell_package('f9200000-0000-0000-0000-000000000001', 'f9600000-0000-0000-0000-000000000001', 'f9500000-0000-0000-0000-000000000001', (select ts from t69 where n = 3)) $$,
  'P0065', 'BOOKING_NEEDS_CONFIRMATION', 'a taken slot asks for confirmation instead of selling'
);
reset role;
select is((select count(*)::int from public.customer_packages where package_id = 'f9600000-0000-0000-0000-000000000001'), 1, 'and nothing was left behind (still one sold package)');
select is((select count(*)::int from public.customer_package_items where customer_package_id <> current_setting('t69.sold')::uuid), 0, 'no orphan items either');

-- a professional sells on their own calendar
set local role authenticated;
select set_config('request.jwt.claim.role', 'authenticated', true);
select set_config('request.jwt.claim.sub', 'f9000000-0000-0000-0000-000000000003', true);
select lives_ok(
  $$ select * from public.sell_package('f9200000-0000-0000-0000-000000000001', 'f9600000-0000-0000-0000-000000000002', 'f9500000-0000-0000-0000-000000000004', (select ts from t69 where n = 9)) $$,
  'a professional sells a package with their own service'
);
select throws_ok(
  $$ select * from public.sell_package('f9200000-0000-0000-0000-000000000001', 'f9600000-0000-0000-0000-000000000002', 'f9500000-0000-0000-0000-000000000002', (select ts from t69 where n = 10)) $$,
  'P0008', 'BOOKING_FORBIDDEN', 'but not on another professional''s calendar'
);
reset role;
select is((select source::text from public.appointments where service_id = 'f9400000-0000-0000-0000-000000000002' and professional_id = 'f9300000-0000-0000-0000-000000000002'), 'professional', 'the professional''s booking has source professional');
select is((select count(*)::int from public.customer_packages where package_id = 'f9600000-0000-0000-0000-000000000002'), 1, 'the rejected sale left nothing');

-- who may sell, and what may be sold
set local role authenticated;
select set_config('request.jwt.claim.role', 'authenticated', true);
select set_config('request.jwt.claim.sub', 'f9000000-0000-0000-0000-000000000004', true);
select throws_ok($$ select * from public.sell_package('f9200000-0000-0000-0000-000000000001', 'f9600000-0000-0000-0000-000000000002', 'f9500000-0000-0000-0000-000000000004', (select ts from t69 where n = 11)) $$, 'P0051', 'PACKAGE_FORBIDDEN', 'a customer cannot sell a package');
select set_config('request.jwt.claim.sub', 'f9000000-0000-0000-0000-000000000005', true);
select throws_ok($$ select * from public.sell_package('f9200000-0000-0000-0000-000000000001', 'f9600000-0000-0000-0000-000000000002', 'f9500000-0000-0000-0000-000000000004', (select ts from t69 where n = 11)) $$, 'P0051', 'PACKAGE_FORBIDDEN', 'another shop''s owner cannot sell to this shop''s customer');
select set_config('request.jwt.claim.sub', 'f9000000-0000-0000-0000-000000000001', true);
select throws_ok($$ select * from public.sell_package('f9200000-0000-0000-0000-000000000001', 'f9600000-0000-0000-0000-000000000003', 'f9500000-0000-0000-0000-000000000001', (select ts from t69 where n = 11)) $$, 'P0048', 'PACKAGE_NOT_AVAILABLE', 'an inactive catalogue package cannot be sold');
select throws_ok($$ select * from public.sell_package('f9200000-0000-0000-0000-000000000001', 'f9600000-0000-0000-0000-000000000004', 'f9500000-0000-0000-0000-000000000001', (select ts from t69 where n = 11)) $$, 'P0048', 'PACKAGE_NOT_AVAILABLE', 'another shop''s package cannot be sold');
select throws_ok($$ select * from public.sell_package('f9200000-0000-0000-0000-000000000001', 'f9600000-0000-0000-0000-000000000002', 'f9500000-0000-0000-0000-000000000001', (select ts from t69 where n = 11)) $$, 'P0048', 'PACKAGE_NOT_AVAILABLE', 'the first service must be one of the package''s items');
select throws_ok($$ select * from public.sell_package('f9200000-0000-0000-0000-000000000002', 'f9600000-0000-0000-0000-000000000001', 'f9500000-0000-0000-0000-000000000001', (select ts from t69 where n = 11)) $$, 'P0051', 'PACKAGE_FORBIDDEN', 'a customer of another shop is not this owner''s customer');
reset role;
set local role anon;
select throws_ok($$ select * from public.sell_package('f9200000-0000-0000-0000-000000000001', 'f9600000-0000-0000-0000-000000000002', 'f9500000-0000-0000-0000-000000000004', now() + interval '3 days') $$, '42501', null, 'anon cannot call sell_package');
reset role;

-- ---------------------------------------------------------------- booking the next items
set local role authenticated;
select set_config('request.jwt.claim.role', 'authenticated', true);
select set_config('request.jwt.claim.sub', 'f9000000-0000-0000-0000-000000000001', true);
select lives_ok($$ select * from public.book_package_item(current_setting('t69.sold')::uuid, 'f9500000-0000-0000-0000-000000000002', (select ts from t69 where n = 4)) $$, 'the owner books the first B');
select set_config('request.jwt.claim.sub', 'f9000000-0000-0000-0000-000000000004', true);
select lives_ok($$ select * from public.book_package_item(current_setting('t69.sold')::uuid, 'f9500000-0000-0000-0000-000000000002', (select ts from t69 where n = 5)) $$, 'the customer books the second B themselves');
select throws_ok($$ select * from public.book_package_item(current_setting('t69.sold')::uuid, 'f9500000-0000-0000-0000-000000000002', (select ts from t69 where n = 6)) $$, 'P0049', 'PACKAGE_ITEM_EXHAUSTED', 'a third B is over the quantity');
select throws_ok($$ select * from public.book_package_item(current_setting('t69.sold')::uuid, 'f9500000-0000-0000-0000-000000000003', (select ts from t69 where n = 6)) $$, 'P0048', 'PACKAGE_NOT_AVAILABLE', 'a service that is not an item is rejected');
reset role;
select is(
  (select string_agg(a.service_price_cents_snapshot::text, ',' order by a.starts_at) from public.appointments a join public.customer_package_items i on i.id = a.customer_package_item_id where i.customer_package_id = current_setting('t69.sold')::uuid and i.service_id = 'f9400000-0000-0000-0000-000000000002'),
  '2728,2729',
  'the units of an item sum exactly to its share (2728 + 2729 = 5457)'
);

-- cancel one unit and rebook: the counted prices still sum to the share
update public.appointments set status = 'cancelled' where id = (select a.id from public.appointments a join public.customer_package_items i on i.id = a.customer_package_item_id where i.customer_package_id = current_setting('t69.sold')::uuid and i.service_id = 'f9400000-0000-0000-0000-000000000002' order by a.starts_at limit 1);
set local role authenticated;
select set_config('request.jwt.claim.role', 'authenticated', true);
select set_config('request.jwt.claim.sub', 'f9000000-0000-0000-0000-000000000001', true);
select lives_ok($$ select * from public.book_package_item(current_setting('t69.sold')::uuid, 'f9500000-0000-0000-0000-000000000002', (select ts from t69 where n = 7)) $$, 'a cancelled unit can be booked again');
reset role;
select is(
  (select sum(a.service_price_cents_snapshot)::int from public.appointments a join public.customer_package_items i on i.id = a.customer_package_item_id where i.customer_package_id = current_setting('t69.sold')::uuid and i.service_id = 'f9400000-0000-0000-0000-000000000002' and a.status in ('scheduled', 'confirmed', 'completed')),
  5457,
  'after cancel and rebook the counted prices still sum to the item share'
);
-- no-show reopens the item the same way
update public.appointments set status = 'no_show' where id = (select a.id from public.appointments a join public.customer_package_items i on i.id = a.customer_package_item_id where i.customer_package_id = current_setting('t69.sold')::uuid and i.service_id = 'f9400000-0000-0000-0000-000000000002' and a.status = 'scheduled' order by a.starts_at limit 1);
set local role authenticated;
select set_config('request.jwt.claim.role', 'authenticated', true);
select set_config('request.jwt.claim.sub', 'f9000000-0000-0000-0000-000000000001', true);
select lives_ok($$ select * from public.book_package_item(current_setting('t69.sold')::uuid, 'f9500000-0000-0000-0000-000000000002', (select ts from t69 where n = 8)) $$, 'a no-show reopens the item');
reset role;
select is(
  (select sum(a.service_price_cents_snapshot)::int from public.appointments a join public.customer_package_items i on i.id = a.customer_package_item_id where i.customer_package_id = current_setting('t69.sold')::uuid and i.service_id = 'f9400000-0000-0000-0000-000000000002' and a.status in ('scheduled', 'confirmed', 'completed')),
  5457,
  'and the counted prices still sum to the item share'
);

-- parties: another customer, a professional of another professional's service
set local role authenticated;
select set_config('request.jwt.claim.role', 'authenticated', true);
select set_config('request.jwt.claim.sub', 'f9000000-0000-0000-0000-000000000006', true);
select throws_ok($$ select * from public.book_package_item(current_setting('t69.sold')::uuid, 'f9500000-0000-0000-0000-000000000001', (select ts from t69 where n = 12)) $$, 'P0008', 'BOOKING_FORBIDDEN', 'another customer cannot book into this package');
select set_config('request.jwt.claim.sub', 'f9000000-0000-0000-0000-000000000003', true);
select throws_ok($$ select * from public.book_package_item(current_setting('t69.sold')::uuid, 'f9500000-0000-0000-0000-000000000001', (select ts from t69 where n = 12)) $$, 'P0008', 'BOOKING_FORBIDDEN', 'a professional books only on their own calendar');
reset role;

-- validity
update public.customer_packages set expires_on = (select (ts at time zone 'America/Sao_Paulo')::date from t69 where n = 20) where id = current_setting('t69.sold')::uuid;
set local role authenticated;
select set_config('request.jwt.claim.role', 'authenticated', true);
select set_config('request.jwt.claim.sub', 'f9000000-0000-0000-0000-000000000001', true);
-- free up one unit of B again so only validity can fail
reset role;
update public.appointments set status = 'cancelled' where id = (select a.id from public.appointments a join public.customer_package_items i on i.id = a.customer_package_item_id where i.customer_package_id = current_setting('t69.sold')::uuid and a.status = 'scheduled' and i.service_id = 'f9400000-0000-0000-0000-000000000002' order by a.starts_at limit 1);
set local role authenticated;
select set_config('request.jwt.claim.role', 'authenticated', true);
select set_config('request.jwt.claim.sub', 'f9000000-0000-0000-0000-000000000001', true);
select throws_ok($$ select * from public.book_package_item(current_setting('t69.sold')::uuid, 'f9500000-0000-0000-0000-000000000002', (select ts from t69 where n = 21)) $$, 'P0050', 'PACKAGE_EXPIRED', 'a date after the validity is rejected');
select lives_ok($$ select * from public.book_package_item(current_setting('t69.sold')::uuid, 'f9500000-0000-0000-0000-000000000002', (select ts from t69 where n = 20)) $$, 'the last day of the validity is allowed');
reset role;

-- statuses that cannot receive bookings
update public.appointments set status = 'cancelled' where id = (select a.id from public.appointments a join public.customer_package_items i on i.id = a.customer_package_item_id where i.customer_package_id = current_setting('t69.sold')::uuid and a.status = 'scheduled' and i.service_id = 'f9400000-0000-0000-0000-000000000002' order by a.starts_at desc limit 1);
update public.customer_packages set expires_on = null, status = 'ended' where id = current_setting('t69.sold')::uuid;
set local role authenticated;
select set_config('request.jwt.claim.role', 'authenticated', true);
select set_config('request.jwt.claim.sub', 'f9000000-0000-0000-0000-000000000001', true);
select throws_ok($$ select * from public.book_package_item(current_setting('t69.sold')::uuid, 'f9500000-0000-0000-0000-000000000002', (select ts from t69 where n = 25)) $$, 'P0048', 'PACKAGE_NOT_AVAILABLE', 'an ended package takes no bookings');
reset role;
update public.customer_packages set status = 'expired' where id = current_setting('t69.sold')::uuid;
set local role authenticated;
select set_config('request.jwt.claim.role', 'authenticated', true);
select set_config('request.jwt.claim.sub', 'f9000000-0000-0000-0000-000000000001', true);
select throws_ok($$ select * from public.book_package_item(current_setting('t69.sold')::uuid, 'f9500000-0000-0000-0000-000000000002', (select ts from t69 where n = 25)) $$, 'P0048', 'PACKAGE_NOT_AVAILABLE', 'an expired package takes no bookings');
reset role;
update public.customer_packages set status = 'active' where id = current_setting('t69.sold')::uuid;

-- the normal booking rules still apply
set local role authenticated;
select set_config('request.jwt.claim.role', 'authenticated', true);
select set_config('request.jwt.claim.sub', 'f9000000-0000-0000-0000-000000000001', true);
select throws_ok($$ select * from public.book_package_item(current_setting('t69.sold')::uuid, 'f9500000-0000-0000-0000-000000000002', (select ts from t69 where n = 8)) $$, 'P0065', 'BOOKING_NEEDS_CONFIRMATION', 'a slot that is taken asks for confirmation');
-- the staff override: a sale whose first booking lands on a taken time asks first, and books on top once confirmed (flagged, so it leaves the occupancy constraint)
select throws_ok($$ select * from public.sell_package('f9200000-0000-0000-0000-000000000001', 'f9600000-0000-0000-0000-000000000002', 'f9500000-0000-0000-0000-000000000002', (select ts from t69 where n = 8)) $$, 'P0065', 'BOOKING_NEEDS_CONFIRMATION', 'selling onto a taken time asks for confirmation');
select lives_ok($$ select * from public.sell_package('f9200000-0000-0000-0000-000000000001', 'f9600000-0000-0000-0000-000000000002', 'f9500000-0000-0000-0000-000000000002', (select ts from t69 where n = 8), null, true) $$, 'confirmed, the sale books its first appointment on top');
reset role;
select ok(exists (select 1 from public.appointments where starts_at = (select ts from t69 where n = 8) and customer_package_item_id is not null and overlap_allowed), 'and that appointment is flagged');
set local role authenticated;
select set_config('request.jwt.claim.role', 'authenticated', true);
select set_config('request.jwt.claim.sub', 'f9000000-0000-0000-0000-000000000001', true);
select throws_ok($$ select * from public.book_package_item(current_setting('t69.sold')::uuid, 'f9500000-0000-0000-0000-000000000002', now() - interval '1 day') $$, 'P0009', 'INVALID_BOOKING_START', 'a start in the past is rejected');
select throws_ok($$ select * from public.book_package_item(current_setting('t69.sold')::uuid, '00000000-0000-0000-0000-000000000000', (select ts from t69 where n = 26)) $$, 'P0004', 'SERVICE_UNAVAILABLE', 'an unknown professional service is rejected');
-- the customer's daily limit applies to the customer, not to the business
select set_config('request.jwt.claim.sub', 'f9000000-0000-0000-0000-000000000004', true);
select throws_ok($$ select * from public.book_package_item(current_setting('t69.sold')::uuid, 'f9500000-0000-0000-0000-000000000002', (select ts from t69 where n = 5) + interval '2 hours') $$, 'P0002', 'DAILY_BOOKING_LIMIT', 'a customer cannot book two appointments on the same day');
reset role;
update public.shops set setup_completed_at = null where id = 'f9100000-0000-0000-0000-000000000001';
set local role authenticated;
select set_config('request.jwt.claim.role', 'authenticated', true);
select set_config('request.jwt.claim.sub', 'f9000000-0000-0000-0000-000000000001', true);
select throws_ok($$ select * from public.book_package_item(current_setting('t69.sold')::uuid, 'f9500000-0000-0000-0000-000000000002', (select ts from t69 where n = 27)) $$, 'P0044', 'SHOP_NOT_READY', 'a closed shop takes no package bookings');
reset role;
update public.shops set setup_completed_at = now() where id = 'f9100000-0000-0000-0000-000000000001';
update public.professionals set active = false, archived_at = now() where id = 'f9300000-0000-0000-0000-000000000001';
set local role authenticated;
select set_config('request.jwt.claim.role', 'authenticated', true);
select set_config('request.jwt.claim.sub', 'f9000000-0000-0000-0000-000000000001', true);
select throws_ok($$ select * from public.book_package_item(current_setting('t69.sold')::uuid, 'f9500000-0000-0000-0000-000000000002', (select ts from t69 where n = 28)) $$, 'P0005', 'PROFESSIONAL_UNAVAILABLE', 'an inactive professional cannot be booked');
reset role;
update public.professionals set active = true, archived_at = null where id = 'f9300000-0000-0000-0000-000000000001';

-- the public booking function cannot carry package data (only the agreed price and duration of price-on-request services); the internal one rejects incomplete package parameters
select has_function('public', 'book_appointment', array['uuid', 'uuid', 'timestamp with time zone', 'appointment_source', 'text', 'integer', 'integer', 'boolean'], 'book_appointment carries a price and a duration (price on request) and the staff override, but no package data');
select set_config('request.jwt.claim.sub', 'f9000000-0000-0000-0000-000000000001', true);
select throws_ok(
  $$ select * from public.book_appointment_internal('f9500000-0000-0000-0000-000000000001', 'f9200000-0000-0000-0000-000000000001', (select ts from t69 where n = 30), 'owner', null, null, null, null, (select id from public.customer_package_items limit 1), null) $$,
  'P0015', 'RECURRENCE_INVALID', 'a package item without its exact price is rejected'
);

select * from finish();
rollback;
