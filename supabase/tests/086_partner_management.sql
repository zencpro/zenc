begin;

create extension if not exists pgtap with schema extensions;

select no_plan();

create function pg_temp.u(n integer) returns uuid language sql as $$ select ('ab900000-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid $$;
create function pg_temp.as_user(who uuid) returns void language sql as $$
  select set_config('role', 'authenticated', true), set_config('request.jwt.claim.role', 'authenticated', true), set_config('request.jwt.claim.sub', who::text, true)
$$;

-- 1 creator, 2 professional with an account, 3 a customer, 4 invited partner who never signed in, 5 a partner.
insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, last_sign_in_at)
select '00000000-0000-0000-0000-000000000000', pg_temp.u(n), 'authenticated', 'authenticated', 't86-' || n || '@example.com', 'x',
  case when n = 4 then null else now() end, case when n = 4 then null else now() end
from generate_series(1, 5) n;
update public.profiles set full_name = 'Person ' || right(user_id::text, 1) where user_id::text like 'ab9%';
update public.profiles set role = 'owner' where user_id in (pg_temp.u(1), pg_temp.u(4), pg_temp.u(5));
update public.profiles set role = 'professional' where user_id = pg_temp.u(2);
insert into public.shops (id, name, slug, owner_user_id, timezone) values ('aba00000-0000-0000-0000-000000000001', 'T86', 't86-a', pg_temp.u(1), 'America/Sao_Paulo');
insert into public.shop_members (shop_id, user_id, created_at) values
  ('aba00000-0000-0000-0000-000000000001', pg_temp.u(4), now() + interval '1 second'),
  ('aba00000-0000-0000-0000-000000000001', pg_temp.u(5), now() + interval '2 seconds');
insert into public.professionals (id, shop_id, user_id, name) values ('abb00000-0000-0000-0000-000000000002', 'aba00000-0000-0000-0000-000000000001', pg_temp.u(2), 'Pro');

create function pg_temp.role_of(who uuid) returns text language sql security definer as $$ select role::text from public.profiles where user_id = who $$;
create function pg_temp.pro_of(who uuid) returns uuid language sql security definer as $$ select id from public.professionals where user_id = who $$;
create function pg_temp.member(who uuid) returns boolean language sql security definer as $$ select exists (select 1 from public.shop_members where user_id = who) $$;

------------------------------------------------------------------ who can
select pg_temp.as_user(pg_temp.u(2));
select throws_ok($$ select * from public.list_shop_partners() $$, '42501', null, 'staff do not list partners');
select throws_ok($$ select public.remove_partner(pg_temp.u(5)) $$, '42501', null, 'nor remove one');
select throws_ok($$ select public.promote_professional_to_partner('abb00000-0000-0000-0000-000000000002') $$, '42501', null, 'nor promote themselves');
select throws_ok($$ select public.drop_partner('aba00000-0000-0000-0000-000000000001', pg_temp.u(5)) $$, '42501', null, 'the helper is closed');

select pg_temp.as_user(pg_temp.u(5));
select results_eq(
  $$ select full_name, email, signed_in, is_me from public.list_shop_partners() $$,
  $$ values ('Person 1', 't86-1@example.com', true, false), ('Person 4', 't86-4@example.com', false, false), ('Person 5', 't86-5@example.com', true, true) $$,
  'any partner sees them all');

------------------------------------------------------------------ promote and demote
select throws_ok($$ select public.promote_professional_to_partner('abb00000-0000-0000-0000-000000000099') $$, 'P0062', null, 'only a professional of this business with an account');
select lives_ok($$ select public.promote_professional_to_partner('abb00000-0000-0000-0000-000000000002') $$, 'a professional becomes partner');
reset role;
select ok(pg_temp.member(pg_temp.u(2)) and pg_temp.role_of(pg_temp.u(2)) = 'owner', 'with the owner''s access');
select is((select user_id from public.professionals where id = 'abb00000-0000-0000-0000-000000000002'), pg_temp.u(2), 'and goes on attending');

select pg_temp.as_user(pg_temp.u(5));
select lives_ok($$ select public.demote_partner(pg_temp.u(2)) $$, 'and back to staff');
reset role;
select ok(not pg_temp.member(pg_temp.u(2)) and pg_temp.role_of(pg_temp.u(2)) = 'professional', 'without it');
select pg_temp.as_user(pg_temp.u(1));
select lives_ok($$ select public.demote_partner(pg_temp.u(5)) $$, 'a partner who never attended is demoted');
reset role;
select results_eq($$ select name, active, shop_id from public.professionals where user_id = pg_temp.u(5) $$,
  $$ values ('Person 5', true, 'aba00000-0000-0000-0000-000000000001'::uuid) $$, 'and gets a professional of their own');

------------------------------------------------------------------ the last partner
-- Left: 1 (signed in) and 4 (never signed in): 4 cannot be the one who keeps the business.
select pg_temp.as_user(pg_temp.u(1));
select throws_ok($$ select public.leave_business() $$, 'P0064', null, 'the only partner who ever entered cannot leave');
select throws_ok($$ select public.demote_partner(pg_temp.u(1)) $$, 'P0064', null, 'nor step down');
select throws_ok($$ select public.remove_partner(pg_temp.u(1)) $$, 'P0064', null, 'nor remove themselves');
select lives_ok($$ select public.remove_partner(pg_temp.u(4)) $$, 'the one who never entered can be removed');
reset role;
select ok(not pg_temp.member(pg_temp.u(4)) and pg_temp.role_of(pg_temp.u(4)) = 'customer', 'and is a plain account again');

------------------------------------------------------------------ the creator leaves
select pg_temp.as_user(pg_temp.u(1));
select lives_ok($$ select public.promote_professional_to_partner(pg_temp.pro_of(pg_temp.u(5))) $$, '5 is partner again');
select lives_ok($$ select public.leave_business() $$, 'now the creator can leave');
select ok(not public.is_shop_owner('aba00000-0000-0000-0000-000000000001'), 'and lost the access');
reset role;
select is((select owner_user_id from public.shops where id = 'aba00000-0000-0000-0000-000000000001'), pg_temp.u(5), 'the business now points to a partner who has signed in');
select ok(pg_temp.member(pg_temp.u(5)) and not pg_temp.member(pg_temp.u(1)), 'membership agrees');
select lives_ok($$ select public.materialize_recurrence_job() $$, 'the recurrence job still runs as that partner');
select pg_temp.as_user(pg_temp.u(5));
select ok(public.is_shop_owner('aba00000-0000-0000-0000-000000000001'), 'who keeps everything');
select lives_ok($$ select public.get_shop_report(current_date - 7, current_date) $$, 'reports included');

------------------------------------------------------------------ removing a staff member's access
-- Pro is on a salary and has a visit already booked.
reset role;
insert into public.customers (id, shop_id, full_name) values ('abc00000-0000-0000-0000-000000000001', 'aba00000-0000-0000-0000-000000000001', 'Client');
insert into public.services (id, shop_id, name, duration_minutes, price_cents) values ('abd00000-0000-0000-0000-000000000001', 'aba00000-0000-0000-0000-000000000001', 'Cut', 30, 1000);
delete from public.professional_services where professional_id = 'abb00000-0000-0000-0000-000000000002';
insert into public.professional_services (id, shop_id, professional_id, service_id) values ('abe00000-0000-0000-0000-000000000001', 'aba00000-0000-0000-0000-000000000001', 'abb00000-0000-0000-0000-000000000002', 'abd00000-0000-0000-0000-000000000001');
insert into public.appointments (id, shop_id, professional_id, customer_id, professional_service_id, service_id, starts_at, ends_at, occupied_until, status,
  service_name_snapshot, service_duration_minutes_snapshot, service_price_cents_snapshot, professional_buffer_minutes_snapshot)
values ('abf00000-0000-0000-0000-000000000001', 'aba00000-0000-0000-0000-000000000001', 'abb00000-0000-0000-0000-000000000002', 'abc00000-0000-0000-0000-000000000001',
  'abe00000-0000-0000-0000-000000000001', 'abd00000-0000-0000-0000-000000000001', now() + interval '3 days', now() + interval '3 days 30 minutes', now() + interval '3 days 30 minutes', 'scheduled', 'Cut', 30, 1000, 0);
select pg_temp.as_user(pg_temp.u(5));
select count(*) from public.set_professional_compensation('abb00000-0000-0000-0000-000000000002', 'salary', 0, null, null, false, 100000, 'monthly', 5::smallint);
select throws_ok($$ select public.remove_staff_access(pg_temp.pro_of(pg_temp.u(5))) $$, 'P0061', null, 'a partner is removed as partner');
select lives_ok($$ select public.remove_staff_access('abb00000-0000-0000-0000-000000000002') $$, 'staff lose their access');
reset role;
select results_eq($$ select user_id, active, archived_at is not null, name from public.professionals where id = 'abb00000-0000-0000-0000-000000000002' $$,
  $$ values (null::uuid, false, true, 'Pro') $$, 'and the professional is deactivated, as "Desativar" does it');
select is((select status::text from public.appointments where id = 'abf00000-0000-0000-0000-000000000001'), 'scheduled', 'what was already booked stays booked');
select is((select salary_amount_cents from public.professional_pay_terms where professional_id = 'abb00000-0000-0000-0000-000000000002' order by effective_from desc limit 1), null::int, 'the salary stops with them');
select pg_temp.as_user(pg_temp.u(5));
select lives_ok($$ update public.professionals set active = true, archived_at = null where id = 'abb00000-0000-0000-0000-000000000002' $$, 'and they can be reactivated later');
reset role;
select is((select active from public.professionals where id = 'abb00000-0000-0000-0000-000000000002'), true, 'back, with no account until invited again');
select is(pg_temp.role_of(pg_temp.u(2)), 'customer', 'the account goes back to customer');
select pg_temp.as_user(pg_temp.u(5));
select throws_ok($$ select public.remove_staff_access('abb00000-0000-0000-0000-000000000002') $$, 'P0062', null, 'nothing left to remove');
reset role;

select results_eq(
  $$ select action from public.shop_member_events where shop_id = 'aba00000-0000-0000-0000-000000000001' and action <> 'created' order by id $$,
  $$ values ('promoted'), ('demoted'), ('demoted'), ('removed'), ('promoted'), ('left'), ('removed') $$,
  'every change is logged');

select * from finish();
rollback;
