begin;

create extension if not exists pgtap with schema extensions;

select plan(18);

-- A shop with a single appointment (R$ 50), a plan visit (R$ 40), a package item visit (share R$ 30), a cancelled and a no-show, and a package paid in the period.
insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at)
values
  ('00000000-0000-0000-0000-000000000000', 'fd900000-0000-0000-0000-000000000001', 'authenticated', 'authenticated', 't78-owner@example.com', 'x', now()),
  ('00000000-0000-0000-0000-000000000000', 'fd900000-0000-0000-0000-000000000002', 'authenticated', 'authenticated', 't78-ana@example.com', 'x', now()),
  ('00000000-0000-0000-0000-000000000000', 'fd900000-0000-0000-0000-000000000003', 'authenticated', 'authenticated', 't78-other@example.com', 'x', now());
update public.profiles set role = 'owner' where user_id in ('fd900000-0000-0000-0000-000000000001', 'fd900000-0000-0000-0000-000000000003');
update public.profiles set role = 'professional' where user_id = 'fd900000-0000-0000-0000-000000000002';
insert into public.shops (id, name, slug, owner_user_id) values
  ('fda00000-0000-0000-0000-000000000001', 'T78', 't78-a', 'fd900000-0000-0000-0000-000000000001'),
  ('fda00000-0000-0000-0000-000000000002', 'T78 other', 't78-b', 'fd900000-0000-0000-0000-000000000003');
insert into public.professionals (id, shop_id, name, user_id, commission_percent) values ('fdb00000-0000-0000-0000-000000000001', 'fda00000-0000-0000-0000-000000000001', 'Ana', 'fd900000-0000-0000-0000-000000000002', 40);
insert into public.customers (id, shop_id, full_name, email) values ('fdc00000-0000-0000-0000-000000000001', 'fda00000-0000-0000-0000-000000000001', 'Customer', 't78-c@example.com');
insert into public.services (id, shop_id, name, duration_minutes, price_cents) values
  ('fdd00000-0000-0000-0000-000000000001', 'fda00000-0000-0000-0000-000000000001', 'Svc A', 30, 5000),
  ('fdd00000-0000-0000-0000-000000000002', 'fda00000-0000-0000-0000-000000000001', 'Svc B', 30, 4000),
  ('fdd00000-0000-0000-0000-000000000003', 'fda00000-0000-0000-0000-000000000001', 'Svc C', 30, 3000);
insert into public.professional_services (id, shop_id, professional_id, service_id) values
  ('fde00000-0000-0000-0000-000000000001', 'fda00000-0000-0000-0000-000000000001', 'fdb00000-0000-0000-0000-000000000001', 'fdd00000-0000-0000-0000-000000000001'),
  ('fde00000-0000-0000-0000-000000000002', 'fda00000-0000-0000-0000-000000000001', 'fdb00000-0000-0000-0000-000000000001', 'fdd00000-0000-0000-0000-000000000002'),
  ('fde00000-0000-0000-0000-000000000003', 'fda00000-0000-0000-0000-000000000001', 'fdb00000-0000-0000-0000-000000000001', 'fdd00000-0000-0000-0000-000000000003');
insert into public.working_periods (shop_id, professional_id, weekday, start_time, end_time)
select 'fda00000-0000-0000-0000-000000000001', 'fdb00000-0000-0000-0000-000000000001', d, '09:00', '18:00' from generate_series(1, 7) d;
insert into public.packages (id, shop_id, name, price_cents) values ('fdf00000-0000-0000-0000-000000000001', 'fda00000-0000-0000-0000-000000000001', 'Kit', 9000);
insert into public.package_items (package_id, shop_id, service_id, quantity) values ('fdf00000-0000-0000-0000-000000000001', 'fda00000-0000-0000-0000-000000000001', 'fdd00000-0000-0000-0000-000000000003', 1);
create temporary table t78 as
select n, ((current_date + n)::timestamp + time '10:00') at time zone 'America/Sao_Paulo' as ts from generate_series(1, 10) n;
grant select on t78 to authenticated;

set local role authenticated;
select set_config('request.jwt.claim.role', 'authenticated', true);
select set_config('request.jwt.claim.sub', 'fd900000-0000-0000-0000-000000000001', true);
select set_config('t78.pkg', (select id::text from public.sell_package('fdc00000-0000-0000-0000-000000000001', 'fdf00000-0000-0000-0000-000000000001', 'fde00000-0000-0000-0000-000000000003', (select ts from t78 where n = 2))), false);
select * from public.book_appointment('fde00000-0000-0000-0000-000000000001', 'fdc00000-0000-0000-0000-000000000001', (select ts from t78 where n = 3), 'owner', null);
select * from public.book_appointment('fde00000-0000-0000-0000-000000000002', 'fdc00000-0000-0000-0000-000000000001', (select ts from t78 where n = 4), 'owner', null);
select * from public.book_appointment('fde00000-0000-0000-0000-000000000001', 'fdc00000-0000-0000-0000-000000000001', (select ts from t78 where n = 5), 'owner', null);
select * from public.book_appointment('fde00000-0000-0000-0000-000000000001', 'fdc00000-0000-0000-0000-000000000001', (select ts from t78 where n = 6), 'owner', null);
reset role;

-- all of them happened yesterday (business time), one per hour from 10:00, so they land on one local day whatever the clock says; the second normal one (Svc B) is made a plan visit, the others get their statuses
insert into public.recurrence_series (id, shop_id, customer_id, professional_service_id, local_start_date, local_start_time, interval_weeks)
values ('fd800000-0000-0000-0000-000000000001', 'fda00000-0000-0000-0000-000000000001', 'fdc00000-0000-0000-0000-000000000001', 'fde00000-0000-0000-0000-000000000002', current_date - 30, '10:00', 1);
-- each one in its own hour (a professional cannot hold two at once)
with placed as (select id, row_number() over (order by created_at, id) as r from public.appointments where shop_id = 'fda00000-0000-0000-0000-000000000001')
update public.appointments a
set starts_at = (((current_date - 1)::timestamp + time '09:00') at time zone 'America/Sao_Paulo') + make_interval(hours => placed.r::int), ends_at = (((current_date - 1)::timestamp + time '09:00') at time zone 'America/Sao_Paulo') + make_interval(hours => placed.r::int) + interval '30 minutes', occupied_until = (((current_date - 1)::timestamp + time '09:00') at time zone 'America/Sao_Paulo') + make_interval(hours => placed.r::int) + interval '30 minutes',
    status = case service_id
      when 'fdd00000-0000-0000-0000-000000000003' then 'completed'::appointment_status
      when 'fdd00000-0000-0000-0000-000000000002' then 'completed'::appointment_status
      else status end
from placed where a.id = placed.id;
update public.appointments set source = 'recurrence', recurrence_series_id = 'fd800000-0000-0000-0000-000000000001', recurrence_occurrence_date = current_date
where service_id = 'fdd00000-0000-0000-0000-000000000002' and shop_id = 'fda00000-0000-0000-0000-000000000001';
-- of the three Svc A bookings: one completed, one cancelled, one no-show
with ranked as (select id, row_number() over (order by created_at, id) as r from public.appointments where service_id = 'fdd00000-0000-0000-0000-000000000001' and shop_id = 'fda00000-0000-0000-0000-000000000001')
update public.appointments a set status = case ranked.r when 1 then 'completed'::appointment_status when 2 then 'cancelled'::appointment_status else 'no_show'::appointment_status end
from ranked where a.id = ranked.id;

set local role authenticated;
select set_config('request.jwt.claim.role', 'authenticated', true);
select set_config('request.jwt.claim.sub', 'fd900000-0000-0000-0000-000000000001', true);
select set_config('t78.report', public.get_shop_report(current_date - 2, current_date + 1)::text, false);

select is((select sum((d ->> 'single_cents')::int)::int from jsonb_array_elements(current_setting('t78.report')::jsonb -> 'days') d), 5000, 'single_cents: only the completed single appointment');
select is((select sum((d ->> 'plan_cents')::int)::int from jsonb_array_elements(current_setting('t78.report')::jsonb -> 'days') d), 4000, 'plan_cents: the completed plan visit');
select is((select sum((d ->> 'single_completed')::int)::int from jsonb_array_elements(current_setting('t78.report')::jsonb -> 'days') d), 1, 'single_completed counts the single appointment only');
select is((select sum((d ->> 'plan_completed')::int)::int from jsonb_array_elements(current_setting('t78.report')::jsonb -> 'days') d), 1, 'plan_completed counts the plan visit only');
select is((select count(*)::int from jsonb_array_elements(current_setting('t78.report')::jsonb -> 'days') d where (d ->> 'gross_cents')::int <> (d ->> 'single_cents')::int + (d ->> 'plan_cents')::int), 0, 'gross_cents = single_cents + plan_cents on every day');
select is((select sum((d ->> 'gross_cents')::int)::int from jsonb_array_elements(current_setting('t78.report')::jsonb -> 'days') d), 9000, 'the package visit (share 3000) is in none of them');
select is((select sum((d ->> 'completed')::int)::int from jsonb_array_elements(current_setting('t78.report')::jsonb -> 'days') d), 3, 'but it still counts as a completed visit');
select is((select sum((d ->> 'cancelled')::int)::int from jsonb_array_elements(current_setting('t78.report')::jsonb -> 'days') d), 1, 'cancelled keeps counting');
select is((select sum((d ->> 'no_show')::int)::int from jsonb_array_elements(current_setting('t78.report')::jsonb -> 'days') d), 1, 'and no-show');
select ok(current_setting('t78.report')::jsonb ?& array['days', 'professionals', 'services', 'packages'], 'every top-level key is still there');
select is((select count(*)::int from jsonb_array_elements(current_setting('t78.report')::jsonb -> 'days') d where d ?& array['date', 'completed', 'gross_cents', 'cancelled', 'no_show', 'upcoming']), 1, 'and the old keys of a day');

-- the package paid in the period: counted once, on its paid date, with no visit in the daily split
reset role;
update public.customer_packages set paid_at = now() where id = current_setting('t78.pkg')::uuid;
set local role authenticated;
select set_config('request.jwt.claim.role', 'authenticated', true);
select set_config('request.jwt.claim.sub', 'fd900000-0000-0000-0000-000000000001', true);
select set_config('t78.report', public.get_shop_report(current_date - 2, current_date + 1)::text, false);
select is((current_setting('t78.report')::jsonb -> 'packages' ->> 'paid_cents')::int, 9000, 'the paid package counts its full price');
select is((select sum((d ->> 'single_cents')::int + (d ->> 'plan_cents')::int)::int from jsonb_array_elements(current_setting('t78.report')::jsonb -> 'days') d), 9000, 'without adding to the split of the days');

-- what the professionals earn from package visits (the shop income is cash: the package was paid when it was, the visit's share is paid out when it happens)
select is((select sum((p ->> 'package_share_cents')::int)::int from jsonb_array_elements(current_setting('t78.report')::jsonb -> 'professionals') p), 3600, 'package_share_cents: 40% of the package visit (its snapshot is the whole package, 9000)');
select is((select sum((p ->> 'professional_share_cents')::int)::int from jsonb_array_elements(current_setting('t78.report')::jsonb -> 'professionals') p), 7200, 'it is part of the professional share (40% of the single, the plan visit and the package visit)');
reset role;
update public.customer_packages set paid_at = now() - interval '40 days' where id = current_setting('t78.pkg')::uuid;
set local role authenticated;
select set_config('request.jwt.claim.role', 'authenticated', true);
select set_config('request.jwt.claim.sub', 'fd900000-0000-0000-0000-000000000001', true);
select set_config('t78.report', public.get_shop_report(current_date - 2, current_date + 1)::text, false);
select is(
  (current_setting('t78.report')::jsonb -> 'packages' ->> 'paid_cents')::int || '/' || (select sum((p ->> 'package_share_cents')::int)::int from jsonb_array_elements(current_setting('t78.report')::jsonb -> 'professionals') p),
  '0/3600', 'a package paid in another period: no package revenue here, but the visit''s share is still paid out in this one');

-- another shop's owner sees none of it; a professional is refused
select set_config('request.jwt.claim.sub', 'fd900000-0000-0000-0000-000000000003', true);
select is((select count(*)::int from jsonb_array_elements(public.get_shop_report(current_date - 2, current_date + 1) -> 'days')), 0, 'another shop''s owner sees no days of this shop');
select set_config('request.jwt.claim.sub', 'fd900000-0000-0000-0000-000000000002', true);
select throws_ok($$ select public.get_shop_report(current_date - 2, current_date + 1) $$, 'P0029', 'REPORT_FORBIDDEN', 'a professional is refused');
reset role;

select * from finish();
rollback;
