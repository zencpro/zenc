begin;

create extension if not exists pgtap with schema extensions;

select no_plan();

insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, last_sign_in_at)
select '00000000-0000-0000-0000-000000000000', ('7b900000-0000-0000-0000-00000000000' || n)::uuid, 'authenticated', 'authenticated', 't83-' || n || '@example.com', 'x', now(), now()
from generate_series(1, 6) n;
-- 1 owner, 2 other shop's owner, 3 professional, 4 customer, 5 second partner, 6 an account waiting for a shop.
update public.profiles set role = 'owner' where user_id in ('7b900000-0000-0000-0000-000000000001', '7b900000-0000-0000-0000-000000000002', '7b900000-0000-0000-0000-000000000005');
update public.profiles set role = 'professional' where user_id = '7b900000-0000-0000-0000-000000000003';
insert into public.shops (id, name, slug, owner_user_id, timezone) values
  ('7ba00000-0000-0000-0000-000000000001', 'T83', 't83-a', '7b900000-0000-0000-0000-000000000001', 'America/Sao_Paulo'),
  ('7ba00000-0000-0000-0000-000000000002', 'T83 other', 't83-b', '7b900000-0000-0000-0000-000000000002', 'America/Sao_Paulo');
insert into public.professionals (id, shop_id, user_id, name, commission_percent) values
  ('7bb00000-0000-0000-0000-000000000001', '7ba00000-0000-0000-0000-000000000001', '7b900000-0000-0000-0000-000000000003', 'Pro', 40);
insert into public.customers (id, shop_id, user_id, full_name, email) values
  ('7bc00000-0000-0000-0000-000000000001', '7ba00000-0000-0000-0000-000000000001', '7b900000-0000-0000-0000-000000000004', 'Client', 't83-4@example.com');

create function pg_temp.as_user(who uuid) returns void language sql as $$
  select set_config('role', 'authenticated', true), set_config('request.jwt.claim.role', 'authenticated', true), set_config('request.jwt.claim.sub', who::text, true)
$$;
create function pg_temp.u(n integer) returns uuid language sql as $$ select ('7b900000-0000-0000-0000-00000000000' || n)::uuid $$;
-- Who passes the owner check of the first shop, asked as that user.
create function pg_temp.owns(who uuid) returns boolean language plpgsql as $$
declare
  answer boolean;
begin
  perform pg_temp.as_user(who);
  answer := public.is_shop_owner('7ba00000-0000-0000-0000-000000000001');
  perform set_config('role', 'postgres', true);
  return answer;
end;
$$;

------------------------------------------------------------------ the same answers as before
select results_eq(
  $$ select shop_id, user_id, role::text from public.shop_members where shop_id::text like '7ba%' order by shop_id $$,
  $$ values ('7ba00000-0000-0000-0000-000000000001'::uuid, pg_temp.u(1), 'partner'), ('7ba00000-0000-0000-0000-000000000002'::uuid, pg_temp.u(2), 'partner') $$,
  'a new shop has its owner as its one partner');
select is((select count(*)::int from public.shops s where not exists (select 1 from public.shop_members m where m.shop_id = s.id and m.user_id = s.owner_user_id)), 0,
  'and so does every shop that already existed');
select ok(pg_temp.owns(pg_temp.u(1)), 'the owner passes');
select ok(not pg_temp.owns(pg_temp.u(2)), 'another business''s owner does not');
select ok(not pg_temp.owns(pg_temp.u(3)), 'nor a professional');
select ok(not pg_temp.owns(pg_temp.u(4)), 'nor a customer');
select ok(not pg_temp.owns(pg_temp.u(5)), 'nor an account with no membership');
select set_config('role', 'anon', true), set_config('request.jwt.claim.sub', '', true), set_config('request.jwt.claim.role', 'anon', true);
select throws_ok($$ select public.is_shop_owner('7ba00000-0000-0000-0000-000000000001') $$, '42501', null, 'a visitor cannot even ask, as before');
reset role;

------------------------------------------------------------------ nobody left on the old rule
select is((select string_agg(proname, ', ') from pg_proc where pronamespace = 'public'::regnamespace and prosrc ~ 'owner_user_id\s*=\s*(auth\.uid|actor|current_user_id)'), null,
  'no function compares owner_user_id with the caller any more');
select is((select count(*)::int from pg_policies where schemaname = 'public' and coalesce(qual, '') || coalesce(with_check, '') ~ 'owner_user_id'), 0, 'nor any policy');

------------------------------------------------------------------ a second partner has the whole access
insert into public.shop_members (shop_id, user_id, invited_by) values ('7ba00000-0000-0000-0000-000000000001', pg_temp.u(5), pg_temp.u(1));
select ok(pg_temp.owns(pg_temp.u(5)), 'a second partner passes');
select ok(pg_temp.owns(pg_temp.u(1)), 'and the first still does');

create temporary table t83_report (who integer, report jsonb);
grant all on t83_report to authenticated;
select pg_temp.as_user(pg_temp.u(1));
insert into t83_report select 1, public.get_shop_report(current_date - 30, current_date);
select pg_temp.as_user(pg_temp.u(5));
insert into t83_report select 5, public.get_shop_report(current_date - 30, current_date);
select is((select report from t83_report where who = 5), (select report from t83_report where who = 1), 'both read the same report');
select results_eq($$ select shop_id from public.get_my_shop() $$, $$ values ('7ba00000-0000-0000-0000-000000000001'::uuid) $$, 'it is their business');
select lives_ok($$ update public.shops set name = 'T83 renamed' where id = '7ba00000-0000-0000-0000-000000000001' $$, 'they can save the business');
select is((select name from public.shops where id = '7ba00000-0000-0000-0000-000000000001'), 'T83 renamed', 'and it is saved');
select lives_ok($$ select public.set_shop_hours('[{"weekday": 1, "start": "09:00", "end": "18:00"}]'::jsonb) $$, 'and its hours');
update public.shops set name = 'not mine' where id = '7ba00000-0000-0000-0000-000000000002';
reset role;
select is((select name from public.shops where id = '7ba00000-0000-0000-0000-000000000002'), 'T83 other', 'never another business');
select is((select count(*)::int from public.shop_hours where shop_id = '7ba00000-0000-0000-0000-000000000001'), 1, 'the hours went to their own business');

------------------------------------------------------------------ the tables are closed to the app
select pg_temp.as_user(pg_temp.u(1));
select throws_ok($$ select * from public.shop_members $$, '42501', null, 'members are not readable');
select throws_ok($$ insert into public.shop_members (shop_id, user_id) values ('7ba00000-0000-0000-0000-000000000001', '7b900000-0000-0000-0000-000000000004') $$, '42501', null, 'nor writable');
select throws_ok($$ select * from public.shop_member_events $$, '42501', null, 'neither is the log');
select throws_ok($$ select public.shop_partner_ids('7ba00000-0000-0000-0000-000000000001') $$, '42501', null, 'the helpers are not callable');
select throws_ok($$ select public.has_shop_role('7ba00000-0000-0000-0000-000000000001', array['partner']::public.shop_member_role[]) $$, '42501', null, 'any of them');
reset role;

------------------------------------------------------------------ one business per account
select throws_ok($$ select public.create_shop('T83 third', 't83-c', '7b900000-0000-0000-0000-000000000005') $$, 'P0042', null, 'a partner cannot open another business');
select lives_ok($$ select public.create_shop('T83 third', 't83-c', '7b900000-0000-0000-0000-000000000006') $$, 'a free account can');
select is((select count(*)::int from public.shop_members where user_id = pg_temp.u(6)), 1, 'and becomes its partner');

------------------------------------------------------------------ their notices carry the business
insert into public.notifications (user_id, kind, params, event_key) values (pg_temp.u(5), 'payout_due', '{}', 't83-notice');
select is((select shop_id from public.notifications where event_key = 't83-notice'), '7ba00000-0000-0000-0000-000000000001'::uuid, 'a partner''s notice belongs to their business');

select * from finish();
rollback;
