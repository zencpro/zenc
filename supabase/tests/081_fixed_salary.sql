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

select * from finish();
rollback;
