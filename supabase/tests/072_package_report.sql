begin;

create extension if not exists pgtap with schema extensions;

select plan(13);

insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at)
values
  ('00000000-0000-0000-0000-000000000000', 'fc000000-0000-0000-0000-000000000001', 'authenticated', 'authenticated', 't72-owner@example.com', 'x', now()),
  ('00000000-0000-0000-0000-000000000000', 'fc000000-0000-0000-0000-000000000002', 'authenticated', 'authenticated', 't72-ana@example.com', 'x', now());
update public.profiles set role = 'owner' where user_id = 'fc000000-0000-0000-0000-000000000001';
update public.profiles set role = 'professional' where user_id = 'fc000000-0000-0000-0000-000000000002';
insert into public.shops (id, name, slug, owner_user_id) values ('fc100000-0000-0000-0000-000000000001', 'T72', 't72-a', 'fc000000-0000-0000-0000-000000000001');
insert into public.professionals (id, shop_id, name, user_id) values ('fc300000-0000-0000-0000-000000000001', 'fc100000-0000-0000-0000-000000000001', 'Ana', 'fc000000-0000-0000-0000-000000000002');
insert into public.customers (id, shop_id, full_name, email) values ('fc200000-0000-0000-0000-000000000001', 'fc100000-0000-0000-0000-000000000001', 'Customer', 't72-c@example.com');
insert into public.services (id, shop_id, name, duration_minutes, price_cents) values
  ('fc400000-0000-0000-0000-000000000001', 'fc100000-0000-0000-0000-000000000001', 'Svc A', 30, 5000),
  ('fc400000-0000-0000-0000-000000000002', 'fc100000-0000-0000-0000-000000000001', 'Svc B', 30, 3000);
insert into public.professional_services (id, shop_id, professional_id, service_id) values
  ('fc500000-0000-0000-0000-000000000001', 'fc100000-0000-0000-0000-000000000001', 'fc300000-0000-0000-0000-000000000001', 'fc400000-0000-0000-0000-000000000001'),
  ('fc500000-0000-0000-0000-000000000002', 'fc100000-0000-0000-0000-000000000001', 'fc300000-0000-0000-0000-000000000001', 'fc400000-0000-0000-0000-000000000002');
insert into public.working_periods (shop_id, professional_id, weekday, start_time, end_time)
select 'fc100000-0000-0000-0000-000000000001', 'fc300000-0000-0000-0000-000000000001', d, '09:00', '18:00' from generate_series(1, 7) d;
insert into public.packages (id, shop_id, name, price_cents) values ('fc600000-0000-0000-0000-000000000001', 'fc100000-0000-0000-0000-000000000001', 'Noiva', 10000);
insert into public.package_items (package_id, shop_id, service_id, quantity) values ('fc600000-0000-0000-0000-000000000001', 'fc100000-0000-0000-0000-000000000001', 'fc400000-0000-0000-0000-000000000001', 1);
create temporary table t72 as
select n, ((current_date + n)::timestamp + time '10:00') at time zone 'America/Sao_Paulo' as ts from generate_series(1, 10) n;
grant select on t72 to authenticated;

-- a package appointment (share 10000) and a normal appointment (3000), both completed today
set local role authenticated;
select set_config('request.jwt.claim.role', 'authenticated', true);
select set_config('request.jwt.claim.sub', 'fc000000-0000-0000-0000-000000000001', true);
select set_config('t72.pkg', (select id::text from public.sell_package('fc200000-0000-0000-0000-000000000001', 'fc600000-0000-0000-0000-000000000001', 'fc500000-0000-0000-0000-000000000001', (select ts from t72 where n = 3))), false);
select * from public.book_appointment('fc500000-0000-0000-0000-000000000002', 'fc200000-0000-0000-0000-000000000001', (select ts from t72 where n = 4), 'owner', null);
reset role;
update public.appointments
set status = 'completed', starts_at = now() - interval '1 hour', ends_at = now() - interval '30 minutes', occupied_until = now() - interval '30 minutes'
where shop_id = 'fc100000-0000-0000-0000-000000000001';

set local role authenticated;
select set_config('request.jwt.claim.role', 'authenticated', true);
select set_config('request.jwt.claim.sub', 'fc000000-0000-0000-0000-000000000001', true);
select set_config('t72.report', public.get_shop_report(current_date - 2, current_date + 1)::text, false);
select is((select sum((d ->> 'gross_cents')::int)::int from jsonb_array_elements(current_setting('t72.report')::jsonb -> 'days') d), 3000, 'the daily revenue ignores the package appointment (only the normal 3000)');
select is((select sum((d ->> 'completed')::int)::int from jsonb_array_elements(current_setting('t72.report')::jsonb -> 'days') d), 2, 'but both appointments count as completed');
select is((select sum((s ->> 'gross_cents')::int)::int from jsonb_array_elements(current_setting('t72.report')::jsonb -> 'services') s), 3000, 'the services breakdown ignores package appointments too');
select is((select (b ->> 'gross_cents')::int from jsonb_array_elements(current_setting('t72.report')::jsonb -> 'professionals') b where b ->> 'name' = 'Ana'), 13000, 'the professional''s production keeps the package share (commission base)');
select is((current_setting('t72.report')::jsonb -> 'packages' ->> 'paid_cents')::int, 0, 'an unpaid package counts nothing');
select is((current_setting('t72.report')::jsonb -> 'packages' ->> 'count')::int, 0, 'and is not counted');

-- paid today: counted in the period, on its paid date
reset role;
update public.customer_packages set paid_at = now() where id = current_setting('t72.pkg')::uuid;
set local role authenticated;
select set_config('request.jwt.claim.role', 'authenticated', true);
select set_config('request.jwt.claim.sub', 'fc000000-0000-0000-0000-000000000001', true);
select set_config('t72.report', public.get_shop_report(current_date - 2, current_date + 1)::text, false);
select is((current_setting('t72.report')::jsonb -> 'packages' ->> 'paid_cents')::int, 10000, 'a package paid in the period counts its total');
select is((current_setting('t72.report')::jsonb -> 'packages' -> 'items' -> 0 ->> 'name') || '/' || (current_setting('t72.report')::jsonb -> 'packages' -> 'items' -> 0 ->> 'customer_name'), 'Noiva/Customer', 'with the package and customer listed');
select is((select sum((d ->> 'gross_cents')::int)::int from jsonb_array_elements(current_setting('t72.report')::jsonb -> 'days') d), 3000, 'the daily revenue is unchanged (no double count)');
select is(current_setting('t72.report')::jsonb -> 'packages' -> 'items' -> 0 ->> 'paid_on', (select (now() at time zone s.timezone)::date::text from public.shops s where s.id = 'fc100000-0000-0000-0000-000000000001'), 'each listed package carries its paid date in the shop timezone');

-- paid long ago: another period
reset role;
update public.customer_packages set paid_at = now() - interval '100 days' where id = current_setting('t72.pkg')::uuid;
set local role authenticated;
select set_config('request.jwt.claim.role', 'authenticated', true);
select set_config('request.jwt.claim.sub', 'fc000000-0000-0000-0000-000000000001', true);
select is((public.get_shop_report(current_date - 2, current_date + 1) -> 'packages' ->> 'paid_cents')::int, 0, 'a package paid in an earlier period is not in this one');
select is((public.get_shop_report(current_date - 101, current_date - 99) -> 'packages' ->> 'paid_cents')::int, 10000, 'it is in the period of its paid date');

-- unmarking removes it
reset role;
update public.customer_packages set paid_at = null where id = current_setting('t72.pkg')::uuid;
set local role authenticated;
select set_config('request.jwt.claim.role', 'authenticated', true);
select set_config('request.jwt.claim.sub', 'fc000000-0000-0000-0000-000000000001', true);
select is((public.get_shop_report(current_date - 101, current_date - 99) -> 'packages' ->> 'paid_cents')::int, 0, 'unmarked packages count nothing');
reset role;

select * from finish();
rollback;
