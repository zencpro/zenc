begin;

create extension if not exists pgtap with schema extensions;

select no_plan();

create function pg_temp.u(n integer) returns uuid language sql as $$ select ('cc900000-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid $$;
create function pg_temp.as_user(who uuid) returns void language sql as $$
  select set_config('role', 'authenticated', true), set_config('request.jwt.claim.role', 'authenticated', true), set_config('request.jwt.claim.sub', who::text, true)
$$;

-- 1 owner, 2 second partner, 3 a customer who becomes staff, 4 another business's owner.
insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, last_sign_in_at, created_at, updated_at,
  confirmation_token, recovery_token, email_change, email_change_token_new, email_change_token_current, phone_change, phone_change_token, reauthentication_token)
select '00000000-0000-0000-0000-000000000000', pg_temp.u(n), 'authenticated', 'authenticated', 't88-' || n || '@example.com', 'x', now(), now(), now(), now(), '', '', '', '', '', '', '', ''
from generate_series(1, 4) n;
update public.profiles set role = 'owner' where user_id in (pg_temp.u(1), pg_temp.u(2), pg_temp.u(4));
insert into public.shops (id, name, slug, owner_user_id, timezone) values
  ('cca00000-0000-0000-0000-000000000001', 'T88 with hours', 't88-a', pg_temp.u(1), 'America/Sao_Paulo'),
  ('cca00000-0000-0000-0000-000000000002', 'T88 no hours', 't88-b', pg_temp.u(4), 'America/Sao_Paulo');
insert into public.shop_members (shop_id, user_id, created_at) values ('cca00000-0000-0000-0000-000000000001', pg_temp.u(2), now() + interval '1 second');
-- Monday is split in two, Tuesday to Friday are one block, Saturday a morning; Sunday is closed.
insert into public.shop_hours (shop_id, weekday, start_time, end_time) values
  ('cca00000-0000-0000-0000-000000000001', 1, '09:00', '12:00'), ('cca00000-0000-0000-0000-000000000001', 1, '14:00', '18:00'),
  ('cca00000-0000-0000-0000-000000000001', 2, '09:00', '18:00'), ('cca00000-0000-0000-0000-000000000001', 3, '09:00', '18:00'),
  ('cca00000-0000-0000-0000-000000000001', 4, '09:00', '18:00'), ('cca00000-0000-0000-0000-000000000001', 5, '09:00', '18:00'),
  ('cca00000-0000-0000-0000-000000000001', 6, '09:00', '13:00');

create function pg_temp.hours_of(pro uuid) returns text language sql security definer as $$
  select coalesce(string_agg(weekday || ' ' || to_char(start_time, 'HH24:MI') || '-' || to_char(end_time, 'HH24:MI'), ', ' order by weekday, start_time), 'none')
  from public.working_periods where professional_id = pro
$$;
create function pg_temp.shop_hours_text() returns text language sql security definer as $$
  select string_agg(weekday || ' ' || to_char(start_time, 'HH24:MI') || '-' || to_char(end_time, 'HH24:MI'), ', ' order by weekday, start_time)
  from public.shop_hours where shop_id = 'cca00000-0000-0000-0000-000000000001'
$$;

------------------------------------------------------------------ the owner adds a professional (the app inserts the row under RLS)
select pg_temp.as_user(pg_temp.u(1));
insert into public.professionals (id, shop_id, name) values ('ccb00000-0000-0000-0000-000000000001', 'cca00000-0000-0000-0000-000000000001', 'New by owner');
reset role;
select is(pg_temp.hours_of('ccb00000-0000-0000-0000-000000000001'), pg_temp.shop_hours_text(), 'a new professional works when the business is open, split days included');
select is((select count(*)::int from public.working_periods where professional_id = 'ccb00000-0000-0000-0000-000000000001' and shop_id <> 'cca00000-0000-0000-0000-000000000001'), 0, 'in the right business');

------------------------------------------------------------------ the other creation paths
-- The owner's own "também atendo": a row linked to their account.
select pg_temp.as_user(pg_temp.u(1));
insert into public.professionals (id, shop_id, user_id, name) values ('ccb00000-0000-0000-0000-000000000002', 'cca00000-0000-0000-0000-000000000001', pg_temp.u(1), 'Owner attends');
reset role;
select is(pg_temp.hours_of('ccb00000-0000-0000-0000-000000000002'), pg_temp.shop_hours_text(), 'the owner who also attends gets them');
-- Another partner adds one.
select pg_temp.as_user(pg_temp.u(2));
insert into public.professionals (id, shop_id, name) values ('ccb00000-0000-0000-0000-000000000003', 'cca00000-0000-0000-0000-000000000001', 'New by partner');
reset role;
select is(pg_temp.hours_of('ccb00000-0000-0000-0000-000000000003'), pg_temp.shop_hours_text(), 'so does one a partner adds');
-- A partner who steps down becomes a professional (a function creates the row).
select pg_temp.as_user(pg_temp.u(1));
select public.demote_partner(pg_temp.u(2));
reset role;
select is(pg_temp.hours_of((select id from public.professionals where user_id = pg_temp.u(2))), pg_temp.shop_hours_text(), 'and one made from a partner who stepped down');

------------------------------------------------------------------ what it does not do
select is(pg_temp.hours_of('ccb00000-0000-0000-0000-000000000001'), pg_temp.shop_hours_text(), 'before the business changes its hours');
update public.shop_hours set end_time = '17:00' where shop_id = 'cca00000-0000-0000-0000-000000000001' and weekday = 2;
delete from public.shop_hours where shop_id = 'cca00000-0000-0000-0000-000000000001' and weekday = 6;
select isnt(pg_temp.hours_of('ccb00000-0000-0000-0000-000000000001'), pg_temp.shop_hours_text(), 'later changes of the business hours do not reach professionals that exist');
select ok(pg_temp.hours_of('ccb00000-0000-0000-0000-000000000001') like '%2 09:00-18:00%', 'they keep what they had');
insert into public.professionals (id, shop_id, name) values ('ccb00000-0000-0000-0000-000000000004', 'cca00000-0000-0000-0000-000000000001', 'After the change');
select is(pg_temp.hours_of('ccb00000-0000-0000-0000-000000000004'), pg_temp.shop_hours_text(), 'but one created afterwards gets the new hours');

insert into public.professionals (id, shop_id, name) values ('ccb00000-0000-0000-0000-000000000005', 'cca00000-0000-0000-0000-000000000002', 'In a business with no hours');
select is(pg_temp.hours_of('ccb00000-0000-0000-0000-000000000005'), 'none', 'a business with no hours copies nothing');

------------------------------------------------------------------ the backfill
-- Professionals that existed before the trigger had none; one of them had set their own.
delete from public.working_periods where professional_id in ('ccb00000-0000-0000-0000-000000000001', 'ccb00000-0000-0000-0000-000000000002', 'ccb00000-0000-0000-0000-000000000005');
delete from public.working_periods where professional_id = 'ccb00000-0000-0000-0000-000000000003';
insert into public.working_periods (shop_id, professional_id, weekday, start_time, end_time) values ('cca00000-0000-0000-0000-000000000001', 'ccb00000-0000-0000-0000-000000000003', 3, '10:00', '11:00');
create temporary table t88_before as select professional_id, count(*) n from public.working_periods where professional_id in ('ccb00000-0000-0000-0000-000000000004', 'ccb00000-0000-0000-0000-000000000003') group by 1;
select ok((select public.backfill_professional_default_hours()) >= 2, 'the backfill reports who it gave hours to');
select is(pg_temp.hours_of('ccb00000-0000-0000-0000-000000000001'), pg_temp.shop_hours_text(), 'a professional with none gets the business hours');
select is(pg_temp.hours_of('ccb00000-0000-0000-0000-000000000002'), pg_temp.shop_hours_text(), 'archived or not, linked or not');
select is(pg_temp.hours_of('ccb00000-0000-0000-0000-000000000003'), '3 10:00-11:00', 'one who already had hours is left alone');
select is((select n::int from t88_before where professional_id = 'ccb00000-0000-0000-0000-000000000004'), (select count(*)::int from public.working_periods where professional_id = 'ccb00000-0000-0000-0000-000000000004'), 'and so is the one that got them from the trigger');
select is(pg_temp.hours_of('ccb00000-0000-0000-0000-000000000005'), 'none', 'a business with no hours still has nothing to copy');
select is((select public.backfill_professional_default_hours()), 0, 'run again it has nothing left to do');

select * from finish();
rollback;
