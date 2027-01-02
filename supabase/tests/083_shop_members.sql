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

------------------------------------------------------------------ their notices without a shop stay unscoped
insert into public.notifications (user_id, kind, params, event_key) values (pg_temp.u(5), 'payout_due', '{}', 't83-notice');
select is((select shop_id from public.notifications where event_key = 't83-notice'), null::uuid, 'a partner''s notice without a shop stays unscoped');
select is((select audience from public.notifications where event_key = 't83-notice'), 'work', 'and is classified as work');

------------------------------------------------------------------ what goes to "the owner" goes to every partner
insert into public.services (id, shop_id, name, duration_minutes, price_cents) values ('7bd00000-0000-0000-0000-000000000001', '7ba00000-0000-0000-0000-000000000001', 'Cut', 30, 10000);
delete from public.professional_services where professional_id = '7bb00000-0000-0000-0000-000000000001';
insert into public.professional_services (id, shop_id, professional_id, service_id) values ('7be00000-0000-0000-0000-000000000001', '7ba00000-0000-0000-0000-000000000001', '7bb00000-0000-0000-0000-000000000001', '7bd00000-0000-0000-0000-000000000001');
insert into public.working_periods (shop_id, professional_id, weekday, start_time, end_time)
select '7ba00000-0000-0000-0000-000000000001', '7bb00000-0000-0000-0000-000000000001', d, '09:00', '18:00' from generate_series(1, 7) d;
-- The hours set above are Mondays only; the business is open every day here.
delete from public.shop_hours where shop_id = '7ba00000-0000-0000-0000-000000000001';

create function pg_temp.today() returns date language sql as $$ select (now() at time zone 'America/Sao_Paulo')::date $$;
create function pg_temp.appt(id uuid, days integer, state public.appointment_status) returns void language sql as $$
  insert into public.appointments (
    id, shop_id, professional_id, customer_id, professional_service_id, service_id, starts_at, ends_at, occupied_until, status, source,
    service_name_snapshot, service_duration_minutes_snapshot, service_price_cents_snapshot, professional_buffer_minutes_snapshot)
  values (id, '7ba00000-0000-0000-0000-000000000001', '7bb00000-0000-0000-0000-000000000001', '7bc00000-0000-0000-0000-000000000001',
    '7be00000-0000-0000-0000-000000000001', '7bd00000-0000-0000-0000-000000000001',
    (pg_temp.today() + days + time '16:00') at time zone 'America/Sao_Paulo', (pg_temp.today() + days + time '16:30') at time zone 'America/Sao_Paulo',
    (pg_temp.today() + days + time '16:30') at time zone 'America/Sao_Paulo', state, 'customer', 'Cut', 30, 10000, 0)
$$;
-- Who got a notice of a kind, as the inbox and as the push queue.
create function pg_temp.told(what text) returns uuid[] language sql as $$
  select array_agg(user_id order by user_id) from public.notifications where kind = what and shop_id = '7ba00000-0000-0000-0000-000000000001' and event_key <> 't83-notice'
$$;
create function pg_temp.pushed(what text) returns uuid[] language sql as $$
  select array_agg(recipient_user_id order by recipient_user_id) from public.notification_outbox where event_type = what and recipient_user_id::text like '7b9%'
$$;
create function pg_temp.users(variadic n integer[]) returns uuid[] language sql as $$ select array_agg(pg_temp.u(x) order by x) from unnest(n) x $$;

-- Nobody signed in: whoever acts is never told about their own action.
select set_config('request.jwt.claim.sub', '', true);
select pg_temp.appt('7bf00000-0000-0000-0000-000000000001', 3, 'scheduled');
select is(pg_temp.told('appointment_awaiting_confirmation'), pg_temp.users(1, 3, 5), 'a customer booking: the professional and both partners');
select is(pg_temp.pushed('staff.awaiting_confirmation'), pg_temp.users(1, 3, 5), 'and their phones');

select pg_temp.as_user(pg_temp.u(1));
select public.save_recurrence_plan(null, '7bd00000-0000-0000-0000-000000000001', 1, 9000, 'Mensal', true);
select pg_temp.as_user(pg_temp.u(4));
select count(*) from public.request_recurrence('7be00000-0000-0000-0000-000000000001', 1, pg_temp.today() + 7, '10:00');
reset role;
select is(pg_temp.told('recurrence_requested'), pg_temp.users(1, 3, 5), 'a plan request: the same three');

select pg_temp.as_user(pg_temp.u(3));
select count(*) from public.decide_recurrence_request((select id from public.list_recurrence_requests('7ba00000-0000-0000-0000-000000000001') limit 1), true);
reset role;
create temporary table t83_series as select id from public.recurrence_series where shop_id = '7ba00000-0000-0000-0000-000000000001';
grant select on t83_series to authenticated;
select pg_temp.as_user(pg_temp.u(4));
select public.request_series_cancellation((select id from t83_series));
reset role;
select is(pg_temp.told('recurrence_cancel_requested'), pg_temp.users(1, 3, 5), 'asking to end a plan: the same three');

insert into public.recurrence_conflicts (id, series_id, occurrence_date, reason)
select '7bf00000-0000-0000-0000-000000000009', id, pg_temp.today() + 60, 'SLOT_UNAVAILABLE' from public.recurrence_series where shop_id = '7ba00000-0000-0000-0000-000000000001' limit 1;
set constraints all immediate;
select is(pg_temp.pushed('recurrence.conflict'), pg_temp.users(1, 5), 'a plan conflict: both partners');
select results_eq(
  $$ select recipient_user_id, event_key from public.notification_outbox where recurrence_conflict_id = '7bf00000-0000-0000-0000-000000000009' order by recipient_user_id $$,
  $$ values (pg_temp.u(1), 'recurrence-conflict:7bf00000-0000-0000-0000-000000000009'), (pg_temp.u(5), 'recurrence-conflict:7bf00000-0000-0000-0000-000000000009:7b900000-0000-0000-0000-000000000005') $$,
  'the primary partner keeps the key a one-owner business had');

select set_config('request.jwt.claim.sub', '', true);
select pg_temp.appt('7bf00000-0000-0000-0000-000000000002', -2, 'completed');
update public.professionals set payout_schedule = 'monthly', payout_day_1 = extract(day from pg_temp.today())::smallint, payout_tracking_start = pg_temp.today() - 30
where id = '7bb00000-0000-0000-0000-000000000001';
select public.enqueue_payout_due_notifications((pg_temp.today() + time '12:00') at time zone 'America/Sao_Paulo');
select is(pg_temp.told('payout_due'), pg_temp.users(1, 5), 'payday: both partners');
select is((select count(*)::int from public.notifications where event_key = 'payout_due:' || pg_temp.u(1) || ':' || pg_temp.today()), 1, 'with the same key per person as before');
select public.enqueue_payout_due_notifications((pg_temp.today() + time '13:00') at time zone 'America/Sao_Paulo');
select is(pg_temp.pushed('payout.due'), pg_temp.users(1, 5), 'once a day each');

select * from finish();
rollback;
