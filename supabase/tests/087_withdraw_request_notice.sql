begin;

create extension if not exists pgtap with schema extensions;

select no_plan();

create function pg_temp.u(n integer) returns uuid language sql as $$ select ('bb900000-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid $$;
create function pg_temp.as_user(who uuid) returns void language sql as $$
  select set_config('role', 'authenticated', true), set_config('request.jwt.claim.role', 'authenticated', true), set_config('request.jwt.claim.sub', who::text, true)
$$;

-- 1 owner, 2 second partner, 3 professional, 4 customer.
insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, last_sign_in_at, created_at, updated_at,
  confirmation_token, recovery_token, email_change, email_change_token_new, email_change_token_current, phone_change, phone_change_token, reauthentication_token)
select '00000000-0000-0000-0000-000000000000', pg_temp.u(n), 'authenticated', 'authenticated', 't87-' || n || '@example.com', 'x', now(), now(), now(), now(), '', '', '', '', '', '', '', ''
from generate_series(1, 4) n;
update public.profiles set role = 'owner' where user_id in (pg_temp.u(1), pg_temp.u(2));
update public.profiles set role = 'professional' where user_id = pg_temp.u(3);
insert into public.shops (id, name, slug, owner_user_id, timezone) values ('bba00000-0000-0000-0000-000000000001', 'T87', 't87-a', pg_temp.u(1), 'America/Sao_Paulo');
insert into public.shop_members (shop_id, user_id, created_at) values ('bba00000-0000-0000-0000-000000000001', pg_temp.u(2), now() + interval '1 second');
insert into public.professionals (id, shop_id, user_id, name) values ('bbb00000-0000-0000-0000-000000000003', 'bba00000-0000-0000-0000-000000000001', pg_temp.u(3), 'Pro');
insert into public.customers (id, shop_id, user_id, full_name, email) values ('bbc00000-0000-0000-0000-000000000004', 'bba00000-0000-0000-0000-000000000001', pg_temp.u(4), 'Customer', 't87-4@example.com');
insert into public.services (id, shop_id, name, duration_minutes, price_cents) values ('bbd00000-0000-0000-0000-000000000001', 'bba00000-0000-0000-0000-000000000001', 'Cut', 30, 1000);
delete from public.professional_services where professional_id = 'bbb00000-0000-0000-0000-000000000003';
insert into public.professional_services (id, shop_id, professional_id, service_id) values ('bbe00000-0000-0000-0000-000000000001', 'bba00000-0000-0000-0000-000000000001', 'bbb00000-0000-0000-0000-000000000003', 'bbd00000-0000-0000-0000-000000000001');
delete from public.working_periods where professional_id = 'bbb00000-0000-0000-0000-000000000003';
insert into public.working_periods (shop_id, professional_id, weekday, start_time, end_time) select 'bba00000-0000-0000-0000-000000000001', 'bbb00000-0000-0000-0000-000000000003', d, '09:00', '18:00' from generate_series(1, 7) d;

create function pg_temp.notices(request uuid) returns integer language sql security definer as $$
  select count(*)::int from public.notifications where event_key like 'recreq:' || request || ':%'
$$;
create function pg_temp.pushes(request uuid) returns integer language sql security definer as $$
  select count(*)::int from public.notification_outbox where event_key like 'push:recreq:' || request || ':%'
$$;
create function pg_temp.ask(day integer) returns uuid language sql security definer as $$
  select id from public.request_recurrence('bbe00000-0000-0000-0000-000000000001', 1, current_date + day, '10:00') limit 1
$$;
create temporary table t87_ids (name text primary key, id uuid);
grant all on t87_ids to authenticated;

-- The plan must exist first. A customer has one pending request at a time, so the cases go one after the other.
select pg_temp.as_user(pg_temp.u(1));
select public.save_recurrence_plan(null, 'bbd00000-0000-0000-0000-000000000001', 1, 900, 'Mensal', true);
select pg_temp.as_user(pg_temp.u(4));
insert into t87_ids select 'a', pg_temp.ask(7);
reset role;
select is(pg_temp.notices((select id from t87_ids where name = 'a')), 3, 'a request notified the professional and both partners');
select is(pg_temp.pushes((select id from t87_ids where name = 'a')), 3, 'and queued their pushes');

------------------------------------------------------------------ the customer takes it back
select pg_temp.as_user(pg_temp.u(4));
select lives_ok(format('select public.cancel_my_recurrence_request(%L)', (select id from t87_ids where name = 'a')), 'a customer cancels a pending request');
reset role;
select is(pg_temp.notices((select id from t87_ids where name = 'a')), 0, 'the notices of it are withdrawn, from the professional and every partner');
select is(pg_temp.pushes((select id from t87_ids where name = 'a')), 0, 'and the pushes not sent yet');

------------------------------------------------------------------ a push already sent stays (it cannot be recalled)
select pg_temp.as_user(pg_temp.u(4));
insert into t87_ids select 'b', pg_temp.ask(8);
reset role;
update public.notification_outbox set status = 'sent', sent_at = now() where event_key like 'push:recreq:' || (select id from t87_ids where name = 'b') || ':%' and recipient_user_id = pg_temp.u(3);
select pg_temp.as_user(pg_temp.u(4));
select lives_ok(format('select public.cancel_my_recurrence_request(%L)', (select id from t87_ids where name = 'b')), 'cancelling another one');
reset role;
select is(pg_temp.notices((select id from t87_ids where name = 'b')), 0, 'the inbox rows go');
select is(pg_temp.pushes((select id from t87_ids where name = 'b')), 1, 'the push already sent stays as the record it is');

------------------------------------------------------------------ a request answered keeps its notices
select pg_temp.as_user(pg_temp.u(4));
insert into t87_ids select 'c', pg_temp.ask(9);
select pg_temp.as_user(pg_temp.u(3));
select count(*) from public.decide_recurrence_request((select id from t87_ids where name = 'c'), false);
reset role;
select is(pg_temp.notices((select id from t87_ids where name = 'c')), 3, 'a request the professional rejected keeps its notices');

------------------------------------------------------------------ changing a pending request replaces it
select pg_temp.as_user(pg_temp.u(4));
insert into t87_ids select 'd', pg_temp.ask(10);
reset role;
select is(pg_temp.notices((select id from t87_ids where name = 'd')), 3, 'a new request');
select pg_temp.as_user(pg_temp.u(4));
select count(*) from public.request_recurrence('bbe00000-0000-0000-0000-000000000001', 1, current_date + 11, '10:00', null, (select id from t87_ids where name = 'd'));
reset role;
select is(pg_temp.notices((select id from t87_ids where name = 'd')), 0, 'replacing it withdraws the old notices');
select is((select count(*)::int from public.notifications where event_key like 'recreq:%' and shop_id = 'bba00000-0000-0000-0000-000000000001' and user_id = pg_temp.u(3)), 2, 'and the replacement and the rejected one are still there');

------------------------------------------------------------------ the one-off cleanup of requests cancelled before this
-- A cancelled request whose notice was left behind, as it was before the trigger existed.
insert into public.notifications (user_id, shop_id, kind, params, event_key)
select pg_temp.u(3), 'bba00000-0000-0000-0000-000000000001', 'recurrence_requested', '{}', 'recreq:' || (select id from t87_ids where name = 'a') || ':' || pg_temp.u(3);
select is(pg_temp.notices((select id from t87_ids where name = 'a')), 1, 'a leftover notice of a cancelled request');
select is(public.withdraw_cancelled_request_notices(), 1, 'the cleanup the migration runs finds and removes it');
select is(pg_temp.notices((select id from t87_ids where name = 'a')), 0, 'it is gone');
select is(public.withdraw_cancelled_request_notices(), 0, 'and there is nothing more');

select * from finish();
rollback;
