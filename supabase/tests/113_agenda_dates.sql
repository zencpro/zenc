begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

create function pg_temp.u(n integer) returns uuid language sql as $$ select ('a1130000-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid $$;
create function pg_temp.id(kind integer, n integer) returns uuid language sql as $$ select ('a113' || kind || '000-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid $$;
create function pg_temp.as_user(who uuid) returns void language sql as $$
  select set_config('role', 'authenticated', true), set_config('request.jwt.claim.role', 'authenticated', true), set_config('request.jwt.claim.sub', who::text, true)
$$;
create function pg_temp.as_anon() returns void language sql as $$
  select set_config('role', 'anon', true), set_config('request.jwt.claim.role', 'anon', true), set_config('request.jwt.claim.sub', '', true)
$$;
create function pg_temp.run(sql text) returns text language plpgsql as $$
begin execute sql; return 'ok'; exception when others then return sqlstate; end $$;
create function pg_temp.signup(n integer, name text) returns void language sql as $$
  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, last_sign_in_at, created_at, updated_at, raw_user_meta_data,
    confirmation_token, recovery_token, email_change, email_change_token_new, email_change_token_current, phone_change, phone_change_token, reauthentication_token)
  values ('00000000-0000-0000-0000-000000000000', pg_temp.u(n), 'authenticated', 'authenticated', 't113-' || n || '@example.com', 'x', now(), now(), now(), now(),
    jsonb_build_object('full_name', name), '', '', '', '', '', '', '', '')
$$;

-- 1 owner A, 2 partner A, 3 ex-partner A, 4 pro A1 (active), 5 pro A2 (inactive), 6 owner B, 7 customer
select pg_temp.signup(1, 'Owner A'), pg_temp.signup(2, 'Partner A'), pg_temp.signup(3, 'Ex Partner'),
  pg_temp.signup(4, 'Pro A1'), pg_temp.signup(5, 'Pro A2'), pg_temp.signup(6, 'Owner B'), pg_temp.signup(7, 'Cust');
update public.profiles set role = 'owner' where user_id in (pg_temp.u(1), pg_temp.u(2), pg_temp.u(3), pg_temp.u(6));
update public.profiles set role = 'professional' where user_id in (pg_temp.u(4), pg_temp.u(5));

insert into public.shops (id, name, slug, owner_user_id, timezone, setup_completed_at) values
  (pg_temp.id(1, 1), 'Shop A', 't113-a', pg_temp.u(1), 'America/Sao_Paulo', now()),
  (pg_temp.id(1, 2), 'Shop B', 't113-b', pg_temp.u(6), 'America/Sao_Paulo', now());
insert into public.shop_members (shop_id, user_id, created_at) values
  (pg_temp.id(1, 1), pg_temp.u(2), now() + interval '1 second'),
  (pg_temp.id(1, 1), pg_temp.u(3), now() + interval '2 seconds');
select pg_temp.as_user(pg_temp.u(3));
select lives_ok($$ select public.leave_business() $$, 'ex-partner leaves shop A');
reset role;
select set_config('request.jwt.claim.role', '', true), set_config('request.jwt.claim.sub', '', true);

insert into public.professionals (id, shop_id, user_id, name, active, archived_at) values
  (pg_temp.id(2, 1), pg_temp.id(1, 1), pg_temp.u(4), 'Pro A1', true, null),
  (pg_temp.id(2, 2), pg_temp.id(1, 1), pg_temp.u(5), 'Pro A2', false, now()),
  (pg_temp.id(2, 3), pg_temp.id(1, 2), null, 'Pro B1', true, null);
insert into public.services (id, shop_id, name, duration_minutes, price_cents) values
  (pg_temp.id(3, 1), pg_temp.id(1, 1), 'Cut', 30, 5000),
  (pg_temp.id(3, 2), pg_temp.id(1, 2), 'Style', 30, 5000);
delete from public.professional_services where shop_id in (pg_temp.id(1, 1), pg_temp.id(1, 2));
insert into public.professional_services (id, shop_id, professional_id, service_id) values
  (pg_temp.id(4, 1), pg_temp.id(1, 1), pg_temp.id(2, 1), pg_temp.id(3, 1)),
  (pg_temp.id(4, 2), pg_temp.id(1, 1), pg_temp.id(2, 2), pg_temp.id(3, 1)),
  (pg_temp.id(4, 3), pg_temp.id(1, 2), pg_temp.id(2, 3), pg_temp.id(3, 2));
insert into public.customers (id, shop_id, user_id, full_name) values
  (pg_temp.id(5, 1), pg_temp.id(1, 1), pg_temp.u(7), 'Cust A'),
  (pg_temp.id(5, 2), pg_temp.id(1, 2), null, 'Cust B');

-- Pro A1: 2026-03-01 (2x non-cancelled -> dedup), 2026-03-02 (cancelled -> excluded), 2026-03-03 (01:00 UTC = 2026-03-02 local Sao Paulo!), 2027-02-10 (next year).
-- Pro A2 (inactive): 2026-04-10 (visible to owner A, NOT to inactive pro A2).
-- Shop B: 2026-05-01 (never visible to Shop A).
insert into public.appointments (
  id, shop_id, professional_id, customer_id, professional_service_id, service_id, starts_at, ends_at, occupied_until, status,
  service_name_snapshot, service_duration_minutes_snapshot, service_price_cents_snapshot, professional_buffer_minutes_snapshot)
values
  (pg_temp.id(6, 1), pg_temp.id(1, 1), pg_temp.id(2, 1), pg_temp.id(5, 1), pg_temp.id(4, 1), pg_temp.id(3, 1), '2026-03-01 13:00+00', '2026-03-01 13:30+00', '2026-03-01 13:30+00', 'completed', 'Cut', 30, 5000, 0),
  (pg_temp.id(6, 2), pg_temp.id(1, 1), pg_temp.id(2, 1), pg_temp.id(5, 1), pg_temp.id(4, 1), pg_temp.id(3, 1), '2026-03-01 15:00+00', '2026-03-01 15:30+00', '2026-03-01 15:30+00', 'no_show', 'Cut', 30, 5000, 0),
  (pg_temp.id(6, 3), pg_temp.id(1, 1), pg_temp.id(2, 1), pg_temp.id(5, 1), pg_temp.id(4, 1), pg_temp.id(3, 1), '2026-03-02 15:00+00', '2026-03-02 15:30+00', '2026-03-02 15:30+00', 'cancelled', 'Cut', 30, 5000, 0),
  (pg_temp.id(6, 4), pg_temp.id(1, 1), pg_temp.id(2, 1), pg_temp.id(5, 1), pg_temp.id(4, 1), pg_temp.id(3, 1), '2026-03-03 01:00+00', '2026-03-03 01:30+00', '2026-03-03 01:30+00', 'scheduled', 'Cut', 30, 5000, 0),
  (pg_temp.id(6, 5), pg_temp.id(1, 1), pg_temp.id(2, 1), pg_temp.id(5, 1), pg_temp.id(4, 1), pg_temp.id(3, 1), '2027-02-10 13:00+00', '2027-02-10 13:30+00', '2027-02-10 13:30+00', 'confirmed', 'Cut', 30, 5000, 0),
  (pg_temp.id(6, 6), pg_temp.id(1, 1), pg_temp.id(2, 2), pg_temp.id(5, 1), pg_temp.id(4, 2), pg_temp.id(3, 1), '2026-04-10 13:00+00', '2026-04-10 13:30+00', '2026-04-10 13:30+00', 'confirmed', 'Cut', 30, 5000, 0),
  (pg_temp.id(6, 7), pg_temp.id(1, 2), pg_temp.id(2, 3), pg_temp.id(5, 2), pg_temp.id(4, 3), pg_temp.id(3, 2), '2026-05-01 13:00+00', '2026-05-01 13:30+00', '2026-05-01 13:30+00', 'confirmed', 'Style', 30, 5000, 0);

-- catalog & grants
select is((select prosecdef from pg_proc where oid = 'public.list_agenda_dates(uuid,date,date)'::regprocedure), true, 'security definer');
select is((select provolatile::text from pg_proc where oid = 'public.list_agenda_dates(uuid,date,date)'::regprocedure), 's', 'stable');
select ok(exists (select 1 from pg_proc where oid = 'public.list_agenda_dates(uuid,date,date)'::regprocedure and 'search_path=pg_catalog, public, pg_temp' = any (proconfig)), 'pins search_path');
select is(has_function_privilege('anon', 'public.list_agenda_dates(uuid,date,date)', 'execute'), false, 'anon denied');
select is(has_function_privilege('authenticated', 'public.list_agenda_dates(uuid,date,date)', 'execute'), true, 'authenticated granted');

-- owner & partner see all pros in shop A, local dates, deduped, no cancelled, no Shop B
select pg_temp.as_user(pg_temp.u(1));
select results_eq($$ select * from public.list_agenda_dates(pg_temp.id(1, 1), '2026-01-01', '2026-12-31') $$,
  $$ values ('2026-03-01'::date), ('2026-03-02'::date), ('2026-04-10'::date) $$, 'owner gets shop A local dates');
select lives_ok($$ select * from public.list_agenda_dates(pg_temp.id(1, 1), '2024-01-01', '2024-12-31') $$, 'leap year 366 days allowed');
select throws_ok($$ select * from public.list_agenda_dates(pg_temp.id(1, 1), '2024-01-01', '2025-01-01') $$, 'P0014', 'AGENDA_INVALID_RANGE', '367 days rejected');
select throws_ok($$ select * from public.list_agenda_dates(pg_temp.id(1, 1), '2026-05-02', '2026-05-01') $$, 'P0014', 'AGENDA_INVALID_RANGE', 'reversed range rejected');
select throws_ok($$ select * from public.list_agenda_dates(pg_temp.id(1, 2), '2026-01-01', '2026-12-31') $$, 'P0010', 'APPOINTMENT_FORBIDDEN', 'owner A cannot read shop B');
select pg_temp.as_user(pg_temp.u(2));
select results_eq($$ select * from public.list_agenda_dates(pg_temp.id(1, 1), '2026-01-01', '2026-12-31') $$,
  $$ values ('2026-03-01'::date), ('2026-03-02'::date), ('2026-04-10'::date) $$, 'partner gets same shop A dates');

-- active pro sees only own; inactive pro and ex-partner get nothing (or forbidden for shop)
select pg_temp.as_user(pg_temp.u(4));
select results_eq($$ select * from public.list_agenda_dates(null, '2026-01-01', '2026-12-31') $$,
  $$ values ('2026-03-01'::date), ('2026-03-02'::date) $$, 'active pro sees own 2026 dates only');
select results_eq($$ select * from public.list_agenda_dates(null, '2027-01-01', '2027-12-31') $$,
  $$ values ('2027-02-10'::date) $$, 'active pro sees next year dates');
select throws_ok($$ select * from public.list_agenda_dates(pg_temp.id(1, 1), '2026-01-01', '2026-12-31') $$, 'P0010', 'APPOINTMENT_FORBIDDEN', 'pro cannot query whole shop');
select pg_temp.as_user(pg_temp.u(5));
select is((select count(*)::int from public.list_agenda_dates(null, '2026-01-01', '2026-12-31')), 0, 'inactive pro gets nothing');
select pg_temp.as_user(pg_temp.u(3));
select throws_ok($$ select * from public.list_agenda_dates(pg_temp.id(1, 1), '2026-01-01', '2026-12-31') $$, 'P0010', 'APPOINTMENT_FORBIDDEN', 'ex-partner forbidden');
select pg_temp.as_user(pg_temp.u(7));
select is((select count(*)::int from public.list_agenda_dates(null, '2026-01-01', '2026-12-31')), 0, 'customer gets nothing for null shop');
select throws_ok($$ select * from public.list_agenda_dates(pg_temp.id(1, 1), '2026-01-01', '2026-12-31') $$, 'P0010', 'APPOINTMENT_FORBIDDEN', 'customer forbidden for shop');
select pg_temp.as_anon();
select is(pg_temp.run($$ select * from public.list_agenda_dates(null, '2026-01-01', '2026-12-31') $$), '42501', 'anon denied');
select set_config('role', 'authenticated', true), set_config('request.jwt.claim.role', 'authenticated', true), set_config('request.jwt.claim.sub', '', true);
select throws_ok($$ select * from public.list_agenda_dates(null, '2026-01-01', '2026-12-31') $$, 'P0010', 'APPOINTMENT_FORBIDDEN', 'null uid forbidden');

select * from finish();
rollback;
