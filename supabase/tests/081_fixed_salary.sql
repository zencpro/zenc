begin;

create extension if not exists pgtap with schema extensions;

select no_plan();

create function pg_temp.today() returns date language sql as $$ select (now() at time zone 'America/Sao_Paulo')::date $$;

insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at)
values
  ('00000000-0000-0000-0000-000000000000', '5a900000-0000-0000-0000-000000000001', 'authenticated', 'authenticated', 't81-owner@example.com', 'x', now()),
  ('00000000-0000-0000-0000-000000000000', '5a900000-0000-0000-0000-000000000002', 'authenticated', 'authenticated', 't81-ana@example.com', 'x', now()),
  ('00000000-0000-0000-0000-000000000000', '5a900000-0000-0000-0000-000000000003', 'authenticated', 'authenticated', 't81-other@example.com', 'x', now());
update public.profiles set role = 'owner' where user_id in ('5a900000-0000-0000-0000-000000000001', '5a900000-0000-0000-0000-000000000003');
update public.profiles set role = 'professional' where user_id = '5a900000-0000-0000-0000-000000000002';
insert into public.shops (id, name, slug, owner_user_id, timezone) values
  ('5aa00000-0000-0000-0000-000000000001', 'T81', 't81-a', '5a900000-0000-0000-0000-000000000001', 'America/Sao_Paulo'),
  ('5aa00000-0000-0000-0000-000000000002', 'T81 other', 't81-b', '5a900000-0000-0000-0000-000000000003', 'America/Sao_Paulo');
-- Ana: commission 40, with an account. Bia: commission 20, for the checks. Rui: chair rent.
insert into public.professionals (id, shop_id, user_id, name, compensation_type, commission_percent, chair_rental_amount_cents, chair_rental_frequency, created_at) values
  ('5ab00000-0000-0000-0000-000000000001', '5aa00000-0000-0000-0000-000000000001', '5a900000-0000-0000-0000-000000000002', 'Ana', 'commission', 40, null, null, now() - interval '200 days'),
  ('5ab00000-0000-0000-0000-000000000002', '5aa00000-0000-0000-0000-000000000001', null, 'Bia', 'commission', 20, null, null, now() - interval '200 days'),
  ('5ab00000-0000-0000-0000-000000000003', '5aa00000-0000-0000-0000-000000000001', null, 'Rui', 'chair_rental', 0, 30000, 'monthly', now() - interval '200 days');

create function pg_temp.as_user(who uuid) returns void language sql as $$
  select set_config('role', 'authenticated', true), set_config('request.jwt.claim.role', 'authenticated', true), set_config('request.jwt.claim.sub', who::text, true)
$$;
create function pg_temp.salary(pro uuid, percent numeric, amount integer, sched public.payout_schedule, d1 integer, d2 integer default null) returns text language sql as $$
  select format($f$select * from public.set_professional_compensation(%L, 'salary', %L, null, null, false, %L, %L, %L, %L)$f$, pro, percent, amount, sched, d1, d2)
$$;

------------------------------------------------------------------ the type
select pg_temp.as_user('5a900000-0000-0000-0000-000000000001');

select throws_ok(pg_temp.salary('5ab00000-0000-0000-0000-000000000002', null, null, 'monthly', 5), 'P0021', null, 'a salary needs an amount');
select throws_ok(pg_temp.salary('5ab00000-0000-0000-0000-000000000002', null, 0, 'monthly', 5), 'P0021', null, 'above zero');
select throws_ok(pg_temp.salary('5ab00000-0000-0000-0000-000000000002', null, 100000, null, null), 'P0021', null, 'and a period');
select throws_ok(pg_temp.salary('5ab00000-0000-0000-0000-000000000002', null, 100000, 'none', null), 'P0021', null, 'which cannot be "no schedule"');
select throws_ok(pg_temp.salary('5ab00000-0000-0000-0000-000000000002', null, 100000, 'monthly', null), 'P0021', null, 'with its day');
select throws_ok(pg_temp.salary('5ab00000-0000-0000-0000-000000000002', null, 100000, 'biweekly', 5), 'P0021', null, 'two days when twice a month');
select throws_ok(pg_temp.salary('5ab00000-0000-0000-0000-000000000002', null, 100000, 'biweekly', 20, 5), 'P0021', null, 'in order');
select throws_ok(pg_temp.salary('5ab00000-0000-0000-0000-000000000002', 101, 100000, 'monthly', 5), 'P0021', null, 'a percent stays within 100');
select throws_ok($$ select * from public.set_professional_compensation('5ab00000-0000-0000-0000-000000000002', 'salary', null, 1000, 'monthly', false, 100000, 'monthly', 5::smallint) $$, 'P0021', null, 'a salary takes no chair rent');
select throws_ok($$ select * from public.set_professional_compensation('5ab00000-0000-0000-0000-000000000002', 'commission', 30, null, null, false, 100000) $$, 'P0021', null, 'a commission takes no salary');
select throws_ok($$ select * from public.set_professional_compensation('5ab00000-0000-0000-0000-000000000002', 'chair_rental', null, 1000, 'monthly', false, null, 'monthly', 5::smallint) $$, 'P0021', null, 'chair rent takes no salary period');

select results_eq(
  $$ select compensation_type::text, commission_percent, salary_amount_cents from public.set_professional_compensation('5ab00000-0000-0000-0000-000000000002', 'salary', null, null, null, false, 150000, 'biweekly', 5::smallint, 20::smallint) $$,
  $$ values ('salary', 0::numeric, 150000) $$,
  'a salary is saved, with no commission unless one is given');
reset role;
select results_eq(
  $$ select payout_schedule::text, payout_day_1::int, payout_day_2::int, payout_tracking_start is not null from public.professionals where id = '5ab00000-0000-0000-0000-000000000002' $$,
  $$ values ('biweekly', 5, 20, true) $$,
  'and its period is the payout schedule, tracked');

------------------------------------------------------------------ the history
select is((select count(*)::int from public.professional_pay_terms where professional_id = '5ab00000-0000-0000-0000-000000000001'), 0, 'someone who never changed has no history');

select pg_temp.as_user('5a900000-0000-0000-0000-000000000001');
select lives_ok(pg_temp.salary('5ab00000-0000-0000-0000-000000000001', 10, 200000, 'monthly', 5), 'Ana goes from 40% to a salary plus 10%');
select lives_ok($$ select * from public.set_professional_compensation('5ab00000-0000-0000-0000-000000000001', 'commission', 30) $$, 'and back to commission');
reset role;

create temporary table t81_terms as
select row_number() over (order by effective_from) as n, effective_from, compensation_type::text as type, salary_amount_cents
from public.professional_pay_terms where professional_id = '5ab00000-0000-0000-0000-000000000001';

select results_eq($$ select type, salary_amount_cents from t81_terms order by n $$, $$ values ('commission', null::int), ('salary', 200000), ('commission', null) $$, 'three periods are kept');
select is((select effective_from from t81_terms where n = 1), 'epoch'::timestamptz, 'the first one from the beginning');
select is(public.pay_type_at('5ab00000-0000-0000-0000-000000000001', now() - interval '100 days')::text, 'commission', 'long ago it was commission');
select is(public.pay_type_at('5ab00000-0000-0000-0000-000000000001', (select effective_from from t81_terms where n = 2))::text, 'salary', 'then a salary');
select is(public.pay_type_at('5ab00000-0000-0000-0000-000000000001', clock_timestamp())::text, 'commission', 'now commission again');
select is(public.pay_type_at('5ab00000-0000-0000-0000-000000000003', now())::text, 'chair_rental', 'with no history, the current type speaks for all time');
select is(public.commission_percent_at('5ab00000-0000-0000-0000-000000000001', now() - interval '100 days'), 40::numeric, 'the old percent still applies to old work');
select is(public.commission_percent_at('5ab00000-0000-0000-0000-000000000001', (select effective_from from t81_terms where n = 2)), 10::numeric, 'the salary period has its own');

select pg_temp.as_user('5a900000-0000-0000-0000-000000000001');
select lives_ok($$ select * from public.set_professional_compensation('5ab00000-0000-0000-0000-000000000001', 'commission', 35, null, null, true) $$, 'a retroactive change after the switch');
reset role;
select is(public.commission_percent_at('5ab00000-0000-0000-0000-000000000001', (select effective_from from t81_terms where n = 3)), 35::numeric, 'reaches back to where the current type began');
select is(public.commission_percent_at('5ab00000-0000-0000-0000-000000000001', (select effective_from from t81_terms where n = 2)), 10::numeric, 'not into the salary period');
select is(public.commission_percent_at('5ab00000-0000-0000-0000-000000000001', now() - interval '100 days'), 40::numeric, 'nor before it');

------------------------------------------------------------------ who can
select pg_temp.as_user('5a900000-0000-0000-0000-000000000002');
select throws_ok(pg_temp.salary('5ab00000-0000-0000-0000-000000000001', null, 900000, 'monthly', 5), '42501', null, 'a professional cannot set their own pay');
select throws_ok($$ select * from public.professional_pay_terms $$, '42501', null, 'nor read the history table');
select throws_ok($$ select public.pay_type_at('5ab00000-0000-0000-0000-000000000001', now()) $$, '42501', null, 'nor call its helpers');
select throws_ok($$ select public.write_pay_term('5ab00000-0000-0000-0000-000000000001') $$, '42501', null, 'least of all the one that writes');
select pg_temp.as_user('5a900000-0000-0000-0000-000000000003');
select throws_ok(pg_temp.salary('5ab00000-0000-0000-0000-000000000001', null, 900000, 'monthly', 5), '42501', null, 'another owner cannot either');
reset role;

------------------------------------------------------------------ archiving and the schedule
update public.professionals set active = false, archived_at = now() where id = '5ab00000-0000-0000-0000-000000000002';
select is((select salary_amount_cents from public.professional_pay_terms where professional_id = '5ab00000-0000-0000-0000-000000000002' order by effective_from desc limit 1), null::int, 'archiving stops the salary');
update public.professionals set active = true, archived_at = null where id = '5ab00000-0000-0000-0000-000000000002';
select is((select salary_amount_cents from public.professional_pay_terms where professional_id = '5ab00000-0000-0000-0000-000000000002' order by effective_from desc limit 1), 150000, 'reactivating starts it again');

select pg_temp.as_user('5a900000-0000-0000-0000-000000000001');
select throws_ok($$ select public.set_professional_payout_schedule('5ab00000-0000-0000-0000-000000000002', 'none') $$, 'P0039', null, 'a salaried professional keeps a schedule');
select throws_ok($$ select public.set_professional_payout_schedule('5ab00000-0000-0000-0000-000000000002', 'monthly') $$, 'P0039', null, 'with its day');
select lives_ok($$ select public.set_professional_payout_schedule('5ab00000-0000-0000-0000-000000000002', 'weekly', 1::smallint) $$, 'and can change it');
reset role;
select results_eq(
  $$ select schedule::text, day_1::int, salary_amount_cents from public.professional_pay_terms where professional_id = '5ab00000-0000-0000-0000-000000000002' order by effective_from desc limit 1 $$,
  $$ values ('weekly', 1, 150000) $$,
  'which is history too');

select pg_temp.as_user('5a900000-0000-0000-0000-000000000001');
select lives_ok($$ select * from public.set_professional_compensation('5ab00000-0000-0000-0000-000000000002', 'chair_rental', null, 30000, 'monthly') $$, 'salary to chair rent');
reset role;
select results_eq(
  $$ select payout_schedule::text, salary_amount_cents, payout_tracking_start is not null from public.professionals where id = '5ab00000-0000-0000-0000-000000000002' $$,
  $$ values ('none', null::int, true) $$,
  'drops the schedule and the amount, and keeps tracking what is still owed');

------------------------------------------------------------------ what falls due (fixed dates)
insert into public.professionals (id, shop_id, name, commission_percent, active, archived_at) values
  ('5ab00000-0000-0000-0000-000000000004', '5aa00000-0000-0000-0000-000000000001', 'Cal', 0, false, now()),
  ('5ab00000-0000-0000-0000-000000000005', '5aa00000-0000-0000-0000-000000000001', 'Cal two', 0, false, now());
insert into public.professional_pay_terms (shop_id, professional_id, effective_from, compensation_type, salary_amount_cents, schedule, day_1, day_2) values
  ('5aa00000-0000-0000-0000-000000000001', '5ab00000-0000-0000-0000-000000000004', 'epoch', 'commission', null, 'none', null, null),
  ('5aa00000-0000-0000-0000-000000000001', '5ab00000-0000-0000-0000-000000000004', '2027-01-10 15:00+00', 'salary', 100000, 'monthly', 5, null),
  ('5aa00000-0000-0000-0000-000000000001', '5ab00000-0000-0000-0000-000000000004', '2027-03-05 15:00+00', 'salary', 120000, 'monthly', 5, null),
  ('5aa00000-0000-0000-0000-000000000001', '5ab00000-0000-0000-0000-000000000004', '2027-05-20 15:00+00', 'chair_rental', null, 'none', null, null),
  ('5aa00000-0000-0000-0000-000000000001', '5ab00000-0000-0000-0000-000000000005', '2027-01-01 15:00+00', 'salary', 50000, 'biweekly', 29, 31);

select is(public.salary_due_cents('5ab00000-0000-0000-0000-000000000004', '2027-01-01', '2027-12-31', 'America/Sao_Paulo'), 460000,
  'full amount on each due date from the day it is set or changed: 100000 + 3 x 120000, nothing after leaving the salary');
select is(public.salary_due_cents('5ab00000-0000-0000-0000-000000000004', '2027-03-06', '2027-12-31', 'America/Sao_Paulo'), 240000, 'counted from the date asked');
select is(public.salary_due_cents('5ab00000-0000-0000-0000-000000000004', '2027-01-01', '2027-02-04', 'America/Sao_Paulo'), 0, 'nothing before the first due date');
select is(public.salary_due_cents('5ab00000-0000-0000-0000-000000000005', '2027-02-01', '2027-02-28', 'America/Sao_Paulo'), 50000, 'days 29 and 31 fall together at the end of February');
select is(public.salary_due_cents('5ab00000-0000-0000-0000-000000000005', '2027-03-01', '2027-03-31', 'America/Sao_Paulo'), 100000, 'and are two in March');

------------------------------------------------------------------ balance and payments
-- Sal: a salary of 200000 + 10% since 10 days ago, due 3 days ago, with an account. Com: plain commission. Gone: salaried, to leave for chair rent.
delete from public.professionals where id in ('5ab00000-0000-0000-0000-000000000004', '5ab00000-0000-0000-0000-000000000005');
update public.professionals set user_id = null where id = '5ab00000-0000-0000-0000-000000000001';
insert into public.professionals (id, shop_id, user_id, name, commission_percent, created_at) values
  ('5ab00000-0000-0000-0000-000000000006', '5aa00000-0000-0000-0000-000000000001', '5a900000-0000-0000-0000-000000000002', 'Sal', 0, now() - interval '200 days'),
  ('5ab00000-0000-0000-0000-000000000007', '5aa00000-0000-0000-0000-000000000001', null, 'Com', 50, now() - interval '200 days'),
  ('5ab00000-0000-0000-0000-000000000008', '5aa00000-0000-0000-0000-000000000001', null, 'Gone', 0, now() - interval '200 days');
insert into public.customers (id, shop_id, full_name, email) values ('5ac00000-0000-0000-0000-000000000001', '5aa00000-0000-0000-0000-000000000001', 'Client', 't81-c@example.com');
insert into public.services (id, shop_id, name, duration_minutes, price_cents) values ('5ad00000-0000-0000-0000-000000000001', '5aa00000-0000-0000-0000-000000000001', 'Big job', 30, 300000);
insert into public.professional_services (shop_id, professional_id, service_id)
select '5aa00000-0000-0000-0000-000000000001', p, '5ad00000-0000-0000-0000-000000000001'
from unnest(array['5ab00000-0000-0000-0000-000000000006', '5ab00000-0000-0000-0000-000000000007', '5ab00000-0000-0000-0000-000000000008']::uuid[]) p
on conflict do nothing;

create function pg_temp.appt(pro uuid, days_back integer) returns void language sql as $$
  insert into public.appointments (
    shop_id, professional_id, customer_id, professional_service_id, service_id, starts_at, ends_at, occupied_until, status,
    service_name_snapshot, service_duration_minutes_snapshot, service_price_cents_snapshot, professional_buffer_minutes_snapshot)
  select bs.shop_id, bs.professional_id, '5ac00000-0000-0000-0000-000000000001', bs.id, bs.service_id,
    (pg_temp.today() - days_back + time '10:00') at time zone 'America/Sao_Paulo',
    (pg_temp.today() - days_back + time '10:30') at time zone 'America/Sao_Paulo',
    (pg_temp.today() - days_back + time '10:30') at time zone 'America/Sao_Paulo',
    'completed', 'Big job', 30, 300000, 0
  from public.professional_services bs where bs.professional_id = pro
$$;

-- Pay set through the app's function, then moved back to `days_back` days ago.
create function pg_temp.salaried_since(pro uuid, percent numeric, due date, days_back integer) returns void language plpgsql as $$
declare
  start_at timestamptz := (pg_temp.today() - days_back + time '00:00') at time zone 'America/Sao_Paulo';
begin
  perform pg_temp.as_user('5a900000-0000-0000-0000-000000000001');
  perform public.set_professional_compensation(pro, 'salary', percent, null, null, false, 200000, 'monthly', extract(day from due)::smallint);
  perform set_config('role', 'postgres', true);
  update public.professional_pay_terms set effective_from = start_at where professional_id = pro and effective_from > 'epoch';
  update public.professional_commission_rates set effective_from = start_at where professional_id = pro and effective_from > 'epoch';
  update public.professionals set payout_tracking_start = pg_temp.today() - 30 where id = pro;
end;
$$;

select pg_temp.salaried_since('5ab00000-0000-0000-0000-000000000006', 10, pg_temp.today() - 3, 10);
select pg_temp.appt('5ab00000-0000-0000-0000-000000000006', 5);
-- Before the salary, at 0%: adds nothing.
select pg_temp.appt('5ab00000-0000-0000-0000-000000000006', 20);

create function pg_temp.overview(pro uuid) returns table (earned integer, balance integer, status text, prior_open integer) language sql as $$
  select earned_cents, balance_cents, status, prior_open_cents from public.get_payout_overview() where professional_id = pro
$$;

select pg_temp.as_user('5a900000-0000-0000-0000-000000000001');
select results_eq($$ select * from pg_temp.overview('5ab00000-0000-0000-0000-000000000006') $$, $$ values (230000, 230000, 'pending', 230000) $$,
  'owed: the salary that fell due plus the commission since it');
reset role;

-- The same salary due today instead.
update public.professional_pay_terms set day_1 = extract(day from pg_temp.today())::smallint where professional_id = '5ab00000-0000-0000-0000-000000000006' and compensation_type = 'salary';
update public.professionals set payout_day_1 = extract(day from pg_temp.today())::smallint where id = '5ab00000-0000-0000-0000-000000000006';
select pg_temp.as_user('5a900000-0000-0000-0000-000000000001');
select results_eq($$ select status, prior_open from pg_temp.overview('5ab00000-0000-0000-0000-000000000006') $$, $$ values ('due_today', 230000) $$, 'on payday it is what is due');
reset role;
select is((select count(*)::int from public.payout_due_professionals('5aa00000-0000-0000-0000-000000000001', pg_temp.today()) where professional_id = '5ab00000-0000-0000-0000-000000000006'), 1, 'and the owner is reminded');

-- A payment covers the commission still open first; the rest is salary.
select pg_temp.as_user('5a900000-0000-0000-0000-000000000001');
select is((select salary_cents from public.record_professional_payout('5ab00000-0000-0000-0000-000000000006', 200000, pg_temp.today())), 170000, '30000 of commission were open, the rest is salary');
select is((select salary_cents from public.record_professional_payout('5ab00000-0000-0000-0000-000000000006', 30000, pg_temp.today())), 30000, 'with no commission open, all of it is salary');
select results_eq($$ select balance, status from pg_temp.overview('5ab00000-0000-0000-0000-000000000006') $$, $$ values (0, 'ok') $$, 'paid up');
reset role;
select is((select count(*)::int from public.payout_due_professionals('5aa00000-0000-0000-0000-000000000001', pg_temp.today()) where professional_id = '5ab00000-0000-0000-0000-000000000006'), 0, 'no reminder once paid');
select pg_temp.as_user('5a900000-0000-0000-0000-000000000001');
select is((select salary_cents from public.record_professional_payout('5ab00000-0000-0000-0000-000000000006', 1000, pg_temp.today())), 1000, 'paying ahead of a salary is salary too');
select is((select balance from pg_temp.overview('5ab00000-0000-0000-0000-000000000006')), -1000, 'and shows as paid over');
select is((select salary_cents from public.record_professional_payout('5ab00000-0000-0000-0000-000000000007', 5000, pg_temp.today())), 0, 'a commission payment has no salary in it');

select pg_temp.as_user('5a900000-0000-0000-0000-000000000002');
select is((public.get_my_payout_summary() ->> 'balance_cents')::int, -1000, 'the professional sees the same balance');
select ok(public.get_my_payout_summary()::text not like '%300000%', 'and never the revenue');
select throws_ok($$ select public.salary_due_cents('5ab00000-0000-0000-0000-000000000006', current_date, current_date, 'UTC') $$, '42501', null, 'the helpers are not callable');
select throws_ok($$ select public.payout_commission_cents('5ab00000-0000-0000-0000-000000000006', current_date, 'UTC') $$, '42501', null, 'neither of them');
reset role;

------------------------------------------------------------------ leaving a salary
select pg_temp.salaried_since('5ab00000-0000-0000-0000-000000000008', 0, pg_temp.today() - 3, 10);
select pg_temp.as_user('5a900000-0000-0000-0000-000000000001');
select lives_ok($$ select * from public.set_professional_compensation('5ab00000-0000-0000-0000-000000000008', 'chair_rental', null, 30000, 'monthly') $$, 'Gone moves to chair rent, still owed a salary');
select results_eq($$ select earned, balance, status from pg_temp.overview('5ab00000-0000-0000-0000-000000000008') $$, $$ values (200000, 200000, 'no_schedule') $$, 'and stays in the payouts while it is open');
reset role;
-- Work done while paying rent never counts as commission.
select pg_temp.appt('5ab00000-0000-0000-0000-000000000008', -1);
select pg_temp.as_user('5a900000-0000-0000-0000-000000000001');
select is((select earned from pg_temp.overview('5ab00000-0000-0000-0000-000000000008')), 200000, 'work in a chair-rent period is not commission');
select is((select amount_cents from public.record_professional_payout('5ab00000-0000-0000-0000-000000000008', 150000, pg_temp.today())), 150000, 'it can still be paid');
select is((select salary_cents from public.record_professional_payout('5ab00000-0000-0000-0000-000000000008', 60000, pg_temp.today())), 50000, 'for someone no longer salaried, only the salary still owed counts as salary');
select is((select balance from pg_temp.overview('5ab00000-0000-0000-0000-000000000008')), -10000, 'the rest shows as paid over');
reset role;

-- Archived on payday: that day's salary is not owed.
select pg_temp.salaried_since('5ab00000-0000-0000-0000-000000000007', 0, pg_temp.today(), 10);
select is(public.salary_due_cents('5ab00000-0000-0000-0000-000000000007', pg_temp.today() - 30, pg_temp.today(), 'America/Sao_Paulo'), 200000, 'due today');
update public.professionals set active = false, archived_at = now() where id = '5ab00000-0000-0000-0000-000000000007';
select is(public.salary_due_cents('5ab00000-0000-0000-0000-000000000007', pg_temp.today() - 30, pg_temp.today(), 'America/Sao_Paulo'), 0, 'archiving stops it');

------------------------------------------------------------------ reports
create function pg_temp.row_of(pro uuid, from_date date, to_date date) returns jsonb language sql as $$
  select b from jsonb_array_elements(public.get_shop_report(from_date, to_date) -> 'professionals') b where b ->> 'professional_id' = pro::text
$$;

select pg_temp.as_user('5a900000-0000-0000-0000-000000000001');
select is((pg_temp.row_of('5ab00000-0000-0000-0000-000000000006', pg_temp.today() - 30, pg_temp.today()) ->> 'professional_share_cents')::int, 30000, 'a salaried share is the commission only');
select is((pg_temp.row_of('5ab00000-0000-0000-0000-000000000006', pg_temp.today() - 30, pg_temp.today()) ->> 'salary_paid_cents')::int, 201000, 'the salary part counts on the day it was paid');
select is((pg_temp.row_of('5ab00000-0000-0000-0000-000000000006', pg_temp.today() - 30, pg_temp.today() - 1) ->> 'salary_paid_cents')::int, 0, 'and not in another period');
select is((pg_temp.row_of('5ab00000-0000-0000-0000-000000000008', pg_temp.today(), pg_temp.today() + 2) ->> 'professional_share_cents')::int, 300000, 'work done while paying rent is theirs in full, as chair rent is');
reset role;

-- Idle: paid a salary and archived, with no appointment at all.
insert into public.professionals (id, shop_id, name, commission_percent) values ('5ab00000-0000-0000-0000-000000000009', '5aa00000-0000-0000-0000-000000000001', 'Idle', 0);
select pg_temp.salaried_since('5ab00000-0000-0000-0000-000000000009', 0, pg_temp.today() - 3, 10);
select pg_temp.as_user('5a900000-0000-0000-0000-000000000001');
select lives_ok($$ select public.record_professional_payout('5ab00000-0000-0000-0000-000000000009', 200000, pg_temp.today()) $$, 'Idle is paid');
reset role;
update public.professionals set active = false, archived_at = now() where id = '5ab00000-0000-0000-0000-000000000009';
select pg_temp.as_user('5a900000-0000-0000-0000-000000000001');
select is((pg_temp.row_of('5ab00000-0000-0000-0000-000000000009', pg_temp.today() - 30, pg_temp.today()) ->> 'salary_paid_cents')::int, 200000, 'an archived salaried professional keeps the cost in the report');
reset role;

-- Old: 50% commission with past work, then a salary. The past must not move.
insert into public.professionals (id, shop_id, user_id, name, commission_percent, created_at) values
  ('5ab00000-0000-0000-0000-000000000010', '5aa00000-0000-0000-0000-000000000001', null, 'Old', 50, now() - interval '200 days');
insert into public.professional_services (shop_id, professional_id, service_id) values ('5aa00000-0000-0000-0000-000000000001', '5ab00000-0000-0000-0000-000000000010', '5ad00000-0000-0000-0000-000000000001') on conflict do nothing;
select pg_temp.appt('5ab00000-0000-0000-0000-000000000010', 20);
select pg_temp.appt('5ab00000-0000-0000-0000-000000000010', 15);
select pg_temp.as_user('5a900000-0000-0000-0000-000000000001');
create temporary table t81_old as select pg_temp.row_of('5ab00000-0000-0000-0000-000000000010', pg_temp.today() - 30, pg_temp.today() - 12) as row;
reset role;
select pg_temp.salaried_since('5ab00000-0000-0000-0000-000000000010', 0, pg_temp.today() - 3, 10);
select pg_temp.as_user('5a900000-0000-0000-0000-000000000001');
select is(
  pg_temp.row_of('5ab00000-0000-0000-0000-000000000010', pg_temp.today() - 30, pg_temp.today() - 12) - 'compensation_type',
  (select row - 'compensation_type' from t81_old),
  'a past period reads the same after the switch to salary');
select is((select (row ->> 'professional_share_cents')::int from t81_old), 300000, 'which was 50% of two jobs');

select is(
  (select salary_amount_cents from public.list_owner_professionals('5aa00000-0000-0000-0000-000000000001') where id = '5ab00000-0000-0000-0000-000000000006'),
  200000, 'the owner lists the salary');

select pg_temp.as_user('5a900000-0000-0000-0000-000000000002');
select results_eq($$ select compensation_type::text, salary_amount_cents, payout_schedule::text from public.get_my_professional_profile() $$, $$ values ('salary', 200000, 'monthly') $$, 'the professional reads their salary and when it is paid');
select is((public.get_my_professional_report(pg_temp.today() - 30, pg_temp.today()) ->> 'salary_cents')::int, 200000, 'earnings include the salary that fell due in the period');
select is((public.get_my_professional_report(pg_temp.today() - 30, pg_temp.today() - 1) ->> 'salary_cents')::int, 0, 'only in it');
select is((public.get_my_professional_report(pg_temp.today(), pg_temp.today() + 60) ->> 'salary_cents')::int, 200000, 'and never what has not fallen due yet');
select is((select sum((d ->> 'earnings_cents')::int)::int from jsonb_array_elements(public.get_my_professional_report(pg_temp.today() - 30, pg_temp.today()) -> 'days') d), 30000, 'the days show the commission only');
reset role;

------------------------------------------------------------------ never the same money twice
-- Salary + commission: money above the salary owed is commission paid ahead. Revenue counts that commission when the work is done, so
-- calling it salary would charge it twice.
reset role;
insert into public.professionals (id, shop_id, name, commission_percent) values
  ('5ab00000-0000-0000-0000-00000000000a', '5aa00000-0000-0000-0000-000000000001', 'Extra', 0),
  ('5ab00000-0000-0000-0000-00000000000b', '5aa00000-0000-0000-0000-000000000001', 'Early', 0);
insert into public.professional_services (shop_id, professional_id, service_id)
select '5aa00000-0000-0000-0000-000000000001', p, '5ad00000-0000-0000-0000-000000000001'
from unnest(array['5ab00000-0000-0000-0000-00000000000a', '5ab00000-0000-0000-0000-00000000000b']::uuid[]) p
on conflict do nothing;
select pg_temp.salaried_since('5ab00000-0000-0000-0000-00000000000a', 10, pg_temp.today() - 3, 10);
select pg_temp.salaried_since('5ab00000-0000-0000-0000-00000000000b', 10, pg_temp.today() + 3, 10);
select pg_temp.appt('5ab00000-0000-0000-0000-00000000000a', 5);

select pg_temp.as_user('5a900000-0000-0000-0000-000000000001');
select is((select salary_cents from public.record_professional_payout('5ab00000-0000-0000-0000-00000000000a', 260000, pg_temp.today())), 200000,
  'owed 200000 + 30000, paid 260000: only the salary owed is salary');
select is((select salary_cents from public.record_professional_payout('5ab00000-0000-0000-0000-00000000000b', 230000, pg_temp.today())), 200000,
  'paid before payday, with work not marked yet: one salary, the rest is commission ahead');
reset role;
select pg_temp.appt('5ab00000-0000-0000-0000-00000000000a', 2);
select pg_temp.appt('5ab00000-0000-0000-0000-00000000000b', 2);
select pg_temp.as_user('5a900000-0000-0000-0000-000000000001');
select is((select (r ->> 'professional_share_cents')::int + (r ->> 'salary_paid_cents')::int
  from pg_temp.row_of('5ab00000-0000-0000-0000-00000000000a', pg_temp.today() - 30, pg_temp.today()) r), 260000,
  'once that work is marked, Revenue charges exactly what was paid');
select is((select balance from pg_temp.overview('5ab00000-0000-0000-0000-00000000000a')), 0, 'and nothing is left');
reset role;

select * from finish();
rollback;
