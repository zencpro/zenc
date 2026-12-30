begin;

create extension if not exists pgtap with schema extensions;

select no_plan();

create function pg_temp.u(n integer) returns uuid language sql as $$
  select ('a1120000-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid
$$;
create function pg_temp.id(kind integer, n integer) returns uuid language sql as $$
  select ('a112' || kind || '000-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid
$$;
create function pg_temp.as_user(who uuid) returns void language sql as $$
  select set_config('role', 'authenticated', true),
    set_config('request.jwt.claim.role', 'authenticated', true),
    set_config('request.jwt.claim.sub', who::text, true)
$$;
create function pg_temp.as_anon() returns void language sql as $$
  select set_config('role', 'anon', true),
    set_config('request.jwt.claim.role', 'anon', true),
    set_config('request.jwt.claim.sub', '', true)
$$;
create function pg_temp.signup(n integer, name text, confirmed boolean default true) returns void language sql as $$
  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, last_sign_in_at, created_at, updated_at, raw_user_meta_data,
    confirmation_token, recovery_token, email_change, email_change_token_new, email_change_token_current, phone_change, phone_change_token, reauthentication_token)
  values ('00000000-0000-0000-0000-000000000000', pg_temp.u(n), 'authenticated', 'authenticated', 't112-' || n || '@example.com', 'x',
    case when confirmed then now() else null end, case when confirmed then now() else null end, now(), now(),
    jsonb_build_object('full_name', name), '', '', '', '', '', '', '', '')
$$;
create function pg_temp.run(sql text) returns text language plpgsql as $$
begin
  execute sql;
  return 'ok';
exception when others then
  return sqlstate;
end $$;

-- 1 owner A, 2 partner A, 3 removed partner A, 4 pro A1, 5 owner B,
-- 6 customer in BOTH A and B (confirmed), 7 customer in A (unconfirmed),
-- 8 customer in A (will be anonymized), 9 pro A2 (will be deleted),
-- 10 unconfirmed email auth account.
select
  pg_temp.signup(1, 'Owner A'),
  pg_temp.signup(2, 'Partner A'),
  pg_temp.signup(3, 'Ex Partner A'),
  pg_temp.signup(4, 'Pro A1'),
  pg_temp.signup(5, 'Owner B'),
  pg_temp.signup(6, 'Shared Customer'),
  pg_temp.signup(7, 'Real Secret Name'),
  pg_temp.signup(8, 'Soon Gone'),
  pg_temp.signup(9, 'Pro A2'),
  pg_temp.signup(10, 'Unconfirmed Account', false);

update public.profiles set role = 'owner' where user_id in (pg_temp.u(1), pg_temp.u(2), pg_temp.u(3), pg_temp.u(5));
update public.profiles set role = 'professional' where user_id in (pg_temp.u(4), pg_temp.u(9));
update public.profiles set avatar_path = 'avatars/shared.png', phone = '11911120006' where user_id = pg_temp.u(6);
update public.profiles set avatar_path = 'avatars/secret.png', phone = '11911120007' where user_id = pg_temp.u(7);

insert into public.shops (id, name, slug, owner_user_id, timezone, setup_completed_at) values
  (pg_temp.id(1, 1), 'Shop A', 't112-a', pg_temp.u(1), 'America/Sao_Paulo', now()),
  (pg_temp.id(1, 2), 'Shop B', 't112-b', pg_temp.u(5), 'America/Sao_Paulo', now());

insert into public.shop_members (shop_id, user_id, created_at) values
  (pg_temp.id(1, 1), pg_temp.u(2), now() + interval '1 second'),
  (pg_temp.id(1, 1), pg_temp.u(3), now() + interval '2 seconds');

-- Ex partner actually leaves the business.
select pg_temp.as_user(pg_temp.u(3));
select lives_ok($$ select public.leave_business() $$, 'ex-partner leaves shop A');
reset role;

insert into public.professionals (id, shop_id, user_id, name) values
  (pg_temp.id(2, 1), pg_temp.id(1, 1), pg_temp.u(4), 'Pro A1'),
  (pg_temp.id(2, 2), pg_temp.id(1, 1), pg_temp.u(9), 'Pro A2'),
  (pg_temp.id(2, 3), pg_temp.id(1, 2), null, 'Pro B1');

insert into public.services (id, shop_id, name, duration_minutes, price_cents) values
  (pg_temp.id(3, 1), pg_temp.id(1, 1), 'Cut', 30, 5000),
  (pg_temp.id(3, 2), pg_temp.id(1, 1), 'Trim', 20, 3000),
  (pg_temp.id(3, 3), pg_temp.id(1, 2), 'Style', 40, 8000);

delete from public.professional_services where shop_id in (pg_temp.id(1, 1), pg_temp.id(1, 2));
insert into public.professional_services (id, shop_id, professional_id, service_id) values
  (pg_temp.id(4, 1), pg_temp.id(1, 1), pg_temp.id(2, 1), pg_temp.id(3, 1)),
  (pg_temp.id(4, 2), pg_temp.id(1, 1), pg_temp.id(2, 1), pg_temp.id(3, 2)),
  (pg_temp.id(4, 3), pg_temp.id(1, 1), pg_temp.id(2, 2), pg_temp.id(3, 1)),
  (pg_temp.id(4, 4), pg_temp.id(1, 2), pg_temp.id(2, 3), pg_temp.id(3, 3));

-- Customers:
-- c1: confirmed customer in Shop A (user 6)
-- c2: SAME person (user 6) as customer in Shop B
-- c3: unconfirmed link in Shop A (user 7)
-- c4: archived (inactive, not anonymized) customer in Shop A with no appointments
-- c5: customer in Shop A who will be anonymized (user 8)
insert into public.customers (id, shop_id, user_id, full_name, email, phone, confirmed_at, active, archived_at, avatar_path) values
  (pg_temp.id(5, 1), pg_temp.id(1, 1), pg_temp.u(6), 'Shared Customer', 't112-6@example.com', '11911120006', now(), true, null, null),
  (pg_temp.id(5, 2), pg_temp.id(1, 2), pg_temp.u(6), 'Shared Customer', 't112-6@example.com', '11911120006', now(), true, null, null),
  (pg_temp.id(5, 3), pg_temp.id(1, 1), pg_temp.u(7), 'Typed Name', 't112-7@example.com', '11911120007', null, true, null, 'avatars/should-be-nulled.png'),
  (pg_temp.id(5, 4), pg_temp.id(1, 1), null, 'Archived Person', 'arch@example.com', '11911120004', null, false, now(), null),
  (pg_temp.id(5, 5), pg_temp.id(1, 1), pg_temp.u(8), 'Soon Gone', 't112-8@example.com', '11911120008', now(), true, null, null);

-- Private note from Pro A1 about c1 (must NEVER appear in get_owner_customer).
insert into public.professional_customer_notes (professional_id, customer_id, note) values
  (pg_temp.id(2, 1), pg_temp.id(5, 1), 'TOP SECRET PRO NOTE');

-- Appointments for c1 in Shop A across Pro A1 and Pro A2:
--   22 completed total (20 Cut + 2 Trim across both pros, including a timestamp tie)
--   1 cancelled, 1 no_show, 1 past scheduled (ignored by next_visit_at), 1 future confirmed
-- Plus 1 completed appointment in Shop B for c2 (same user_id) which must NOT leak into Shop A!
insert into public.appointments (
  id, shop_id, professional_id, customer_id, professional_service_id, service_id, starts_at, ends_at, occupied_until, status,
  service_name_snapshot, service_duration_minutes_snapshot, service_price_cents_snapshot, professional_buffer_minutes_snapshot)
select
  pg_temp.id(6, n), pg_temp.id(1, 1),
  case when n = 22 then pg_temp.id(2, 2) else pg_temp.id(2, 1) end,
  pg_temp.id(5, 1),
  case when n = 22 then pg_temp.id(4, 3) when n in (1, 2) then pg_temp.id(4, 2) else pg_temp.id(4, 1) end,
  case when n in (1, 2) then pg_temp.id(3, 2) else pg_temp.id(3, 1) end,
  case when n = 21 then '2026-06-01 12:00:00+00'::timestamptz
       when n = 22 then '2026-06-01 12:00:00+00'::timestamptz
       else '2026-05-01 12:00:00+00'::timestamptz + (n || ' days')::interval end,
  case when n = 21 then '2026-06-01 12:30:00+00'::timestamptz
       when n = 22 then '2026-06-01 12:30:00+00'::timestamptz
       else '2026-05-01 12:30:00+00'::timestamptz + (n || ' days')::interval end,
  case when n = 21 then '2026-06-01 12:30:00+00'::timestamptz
       when n = 22 then '2026-06-01 12:30:00+00'::timestamptz
       else '2026-05-01 12:30:00+00'::timestamptz + (n || ' days')::interval end,
  'completed',
  case when n in (1, 2) then 'Trim' else 'Cut' end,
  case when n in (1, 2) then 20 else 30 end,
  case when n in (1, 2) then 3000 else 5000 end,
  0
from generate_series(1, 22) n;

insert into public.appointments (
  id, shop_id, professional_id, customer_id, professional_service_id, service_id, starts_at, ends_at, occupied_until, status,
  service_name_snapshot, service_duration_minutes_snapshot, service_price_cents_snapshot, professional_buffer_minutes_snapshot)
values
  -- cancelled
  (pg_temp.id(6, 23), pg_temp.id(1, 1), pg_temp.id(2, 1), pg_temp.id(5, 1), pg_temp.id(4, 1), pg_temp.id(3, 1),
    '2026-06-02 12:00:00+00', '2026-06-02 12:30:00+00', '2026-06-02 12:30:00+00', 'cancelled', 'Cut', 30, 5000, 0),
  -- no_show
  (pg_temp.id(6, 24), pg_temp.id(1, 1), pg_temp.id(2, 2), pg_temp.id(5, 1), pg_temp.id(4, 3), pg_temp.id(3, 1),
    '2026-06-03 12:00:00+00', '2026-06-03 12:30:00+00', '2026-06-03 12:30:00+00', 'no_show', 'Cut', 30, 5000, 0),
  -- past scheduled (must NOT count as next_visit_at)
  (pg_temp.id(6, 25), pg_temp.id(1, 1), pg_temp.id(2, 1), pg_temp.id(5, 1), pg_temp.id(4, 1), pg_temp.id(3, 1),
    now() - interval '2 days', now() - interval '2 days' + interval '30 minutes', now() - interval '2 days' + interval '30 minutes', 'scheduled', 'Cut', 30, 5000, 0),
  -- future confirmed (earliest future appointment)
  (pg_temp.id(6, 26), pg_temp.id(1, 1), pg_temp.id(2, 1), pg_temp.id(5, 1), pg_temp.id(4, 1), pg_temp.id(3, 1),
    now() + interval '3 days', now() + interval '3 days' + interval '30 minutes', now() + interval '3 days' + interval '30 minutes', 'confirmed', 'Cut', 30, 5000, 0),
  -- Shop B appointment for same user_id (c2): must not appear in Shop A stats/history
  (pg_temp.id(6, 27), pg_temp.id(1, 2), pg_temp.id(2, 3), pg_temp.id(5, 2), pg_temp.id(4, 4), pg_temp.id(3, 3),
    now() - interval '1 day', now() - interval '1 day' + interval '40 minutes', now() - interval '1 day' + interval '40 minutes', 'completed', 'Style', 40, 8000, 0),
  -- Completed appointment for c5 (will be anonymized) served by Pro A2 (will be deleted)
  (pg_temp.id(6, 28), pg_temp.id(1, 1), pg_temp.id(2, 2), pg_temp.id(5, 5), pg_temp.id(4, 3), pg_temp.id(3, 1),
    '2026-05-10 12:00:00+00', '2026-05-10 12:30:00+00', '2026-05-10 12:30:00+00', 'completed', 'Cut', 30, 5000, 0);

-- Delete Pro A2 and Customer c5 accounts so we verify 'Profissional removido' and anonymized customer.
select pg_temp.as_user(pg_temp.u(9));
select lives_ok($$ select public.prepare_account_deletion() $$, 'pro A2 deletes account');
select pg_temp.as_user(pg_temp.u(8));
select lives_ok($$ select public.prepare_account_deletion() $$, 'customer c5 deletes account');
reset role;

------------------------------------------------------------------ catalog & grants
select is((select prosecdef from pg_proc where oid = 'public.get_owner_customer(uuid)'::regprocedure), true, 'get_owner_customer is security definer');
select is((select provolatile::text from pg_proc where oid = 'public.get_owner_customer(uuid)'::regprocedure), 's', 'get_owner_customer is stable');
select ok(exists (
  select 1 from pg_proc where oid = 'public.get_owner_customer(uuid)'::regprocedure
    and 'search_path=pg_catalog, public, pg_temp' = any (proconfig)
), 'get_owner_customer pins search_path');
select is(has_function_privilege('anon', 'public.get_owner_customer(uuid)', 'execute'), false, 'anon lacks execute');
select is(has_function_privilege('authenticated', 'public.get_owner_customer(uuid)', 'execute'), true, 'authenticated has execute');
-- The backfill of existing 'Barbeiro removido' rows is checked by hand by the orchestrator.

------------------------------------------------------------------ owner A & partner A
select pg_temp.as_user(pg_temp.u(1));
select is((public.get_owner_customer(pg_temp.id(5, 1)) ? 'note'), false, 'owner payload never has note key');
select is((public.get_owner_customer(pg_temp.id(5, 1))::text like '%TOP SECRET PRO NOTE%'), false, 'owner payload never leaks note text');
select is(
  array(select jsonb_object_keys(public.get_owner_customer(pg_temp.id(5, 1))) order by 1),
  array['customer', 'history', 'stats'],
  'top-level keys match contract exactly'
);
select is(
  array(select jsonb_object_keys(public.get_owner_customer(pg_temp.id(5, 1))->'customer') order by 1),
  array['active', 'anonymized_at', 'archived_at', 'avatar_path', 'confirmed_at', 'email', 'full_name', 'has_account', 'id', 'phone'],
  'customer keys match contract exactly'
);
select is(
  array(select jsonb_object_keys(public.get_owner_customer(pg_temp.id(5, 1))->'stats') order by 1),
  array['cancelled', 'favorite_service', 'last_visit_at', 'next_visit_at', 'no_show', 'visits'],
  'stats keys match contract exactly'
);
select is(
  array(select jsonb_object_keys(public.get_owner_customer(pg_temp.id(5, 1))->'history'->0) order by 1),
  array['id', 'professional_name', 'service_name', 'starts_at', 'status'],
  'history item keys match contract exactly'
);
select results_eq(
  $$ select (r->'customer'->>'id')::uuid, r->'customer'->>'full_name', r->'customer'->>'phone', r->'customer'->>'email',
            (r->'customer'->>'has_account')::bool, r->'customer'->>'avatar_path',
            (r->'customer'->>'active')::bool, r->'customer'->>'archived_at',
            (r->'customer'->>'confirmed_at') is not null, r->'customer'->>'anonymized_at'
     from (select public.get_owner_customer(pg_temp.id(5, 1)) as r) s $$,
  $$ values (pg_temp.id(5, 1), 'Shared Customer', '11911120006', 't112-6@example.com', true, 'avatars/shared.png', true, null::text, true, null::text) $$,
  'confirmed customer fields returned accurately'
);
select results_eq(
  $$ select (r->'stats'->>'visits')::int, (r->'stats'->>'cancelled')::int, (r->'stats'->>'no_show')::int,
            (r->'stats'->>'last_visit_at')::timestamptz, (r->'stats'->>'next_visit_at')::timestamptz,
            r->'stats'->>'favorite_service'
     from (select public.get_owner_customer(pg_temp.id(5, 1)) as r) s $$,
  $$ values (22, 1, 1, '2026-06-01 12:00:00+00'::timestamptz,
             now() + interval '3 days',
             'Cut') $$,
  'stats aggregate across all pros in shop A only (no Shop B leak, ignores past scheduled)'
);
select is(jsonb_array_length(public.get_owner_customer(pg_temp.id(5, 1))->'history'), 20, 'history capped at 20');
-- Checks the 20th cutoff item so dropping the inner ORDER BY before LIMIT 20 fails.
select is(
  (public.get_owner_customer(pg_temp.id(5, 1))->'history'->19->>'id')::uuid,
  pg_temp.id(6, 7),
  '20th history item is the 20th newest appointment'
);
select results_eq(
  $$ select (h->>'id')::uuid, h->>'professional_name'
     from jsonb_array_elements(public.get_owner_customer(pg_temp.id(5, 1))->'history') with ordinality t(h, ord)
     where ord in (1, 2, 3, 4, 5, 6)
     order by ord $$,
  $$ values
    (pg_temp.id(6, 26), 'Pro A1'),
    (pg_temp.id(6, 25), 'Pro A1'),
    (pg_temp.id(6, 24), 'Profissional removido'),
    (pg_temp.id(6, 23), 'Pro A1'),
    (pg_temp.id(6, 22), 'Profissional removido'),
    (pg_temp.id(6, 21), 'Pro A1') $$,
  'history ordered starts_at desc, id desc with deleted pro shown as Profissional removido'
);

-- Partner A gets the exact same payload and no note.
select pg_temp.as_user(pg_temp.u(2));
select is((public.get_owner_customer(pg_temp.id(5, 1)) ? 'note'), false, 'partner payload never has note key');
select is((public.get_owner_customer(pg_temp.id(5, 1))->'stats'->>'visits')::int, 22, 'partner sees all-pro stats');

------------------------------------------------------------------ privacy & lifecycle states
-- Unconfirmed link: never leaks profiles.full_name or avatar_path.
select results_eq(
  $$ select r->'customer'->>'full_name', (r->'customer'->>'has_account')::bool,
            r->'customer'->>'avatar_path', r->'customer'->>'confirmed_at', r->'history'
     from (select public.get_owner_customer(pg_temp.id(5, 3)) as r) s $$,
  $$ values ('Typed Name', true, null::text, null::text, '[]'::jsonb) $$,
  'unconfirmed customer never leaks real name or avatar, empty history is []'
);

-- Archived customer (no appointments): readable with flags and zero stats.
select results_eq(
  $$ select (r->'customer'->>'active')::bool, (r->'customer'->>'archived_at') is not null, r->'customer'->>'anonymized_at',
            (r->'stats'->>'visits')::int, (r->'stats'->>'cancelled')::int, (r->'stats'->>'no_show')::int,
            r->'stats'->>'last_visit_at', r->'stats'->>'next_visit_at', r->'stats'->>'favorite_service',
            r->'history'
     from (select public.get_owner_customer(pg_temp.id(5, 4)) as r) s $$,
  $$ values (false, true, null::text, 0, 0, 0, null::text, null::text, null::text, '[]'::jsonb) $$,
  'archived customer is readable with zero stats'
);

-- Anonymized customer: readable by owner with flags, wiped PII, preserved history with deleted pro label.
select results_eq(
  $$ select r->'customer'->>'full_name', r->'customer'->>'phone', r->'customer'->>'email',
            (r->'customer'->>'has_account')::bool, (r->'customer'->>'active')::bool,
            (r->'customer'->>'archived_at') is not null, (r->'customer'->>'anonymized_at') is not null,
            (r->'stats'->>'visits')::int, r->'history'->0->>'professional_name'
     from (select public.get_owner_customer(pg_temp.id(5, 5)) as r) s $$,
  $$ values ('Cliente removido', null::text, null::text, false, false, true, true, 1, 'Profissional removido') $$,
  'anonymized customer stays readable with history and deleted pro name'
);

------------------------------------------------------------------ same person in Shop B
select pg_temp.as_user(pg_temp.u(5));
select is((public.get_owner_customer(pg_temp.id(5, 2))->'stats'->>'visits')::int, 1, 'owner B sees only Shop B stats for shared person');
select is(public.get_owner_customer(pg_temp.id(5, 2))->'history'->0->>'service_name', 'Style', 'owner B sees only Shop B history');
select throws_ok($$ select public.get_owner_customer(pg_temp.id(5, 1)) $$, 'P0007', 'CUSTOMER_UNAVAILABLE', 'owner B cannot read Shop A row of same person');

------------------------------------------------------------------ attacker matrix
select pg_temp.as_user(pg_temp.u(1));
select throws_ok($$ select public.get_owner_customer(pg_temp.id(5, 2)) $$, 'P0007', 'CUSTOMER_UNAVAILABLE', 'owner A cannot read Shop B row of same person');
select throws_ok($$ select public.get_owner_customer(pg_temp.id(5, 99)) $$, 'P0007', 'CUSTOMER_UNAVAILABLE', 'missing customer id returns P0007');
select throws_ok($$ select public.get_owner_customer(null) $$, 'P0007', 'CUSTOMER_UNAVAILABLE', 'null customer id returns P0007');

select pg_temp.as_user(pg_temp.u(3));
select throws_ok($$ select public.get_owner_customer(pg_temp.id(5, 1)) $$, 'P0007', 'CUSTOMER_UNAVAILABLE', 'removed partner cannot read customer');

select pg_temp.as_user(pg_temp.u(4));
select throws_ok($$ select public.get_owner_customer(pg_temp.id(5, 1)) $$, 'P0007', 'CUSTOMER_UNAVAILABLE', 'professional of same shop cannot read via owner RPC');

select pg_temp.as_user(pg_temp.u(6));
select throws_ok($$ select public.get_owner_customer(pg_temp.id(5, 1)) $$, 'P0007', 'CUSTOMER_UNAVAILABLE', 'customer cannot call owner RPC on self');

select pg_temp.as_user(pg_temp.u(10));
select throws_ok($$ select public.get_owner_customer(pg_temp.id(5, 1)) $$, 'P0007', 'CUSTOMER_UNAVAILABLE', 'unconfirmed account cannot call owner RPC');

select pg_temp.as_anon();
select is(pg_temp.run(format('select public.get_owner_customer(%L)', pg_temp.id(5, 1))), '42501', 'anon is denied execute');

-- Authenticated role with missing sub claim (auth.uid() is null).
select set_config('role', 'authenticated', true), set_config('request.jwt.claim.role', 'authenticated', true), set_config('request.jwt.claim.sub', '', true);
select throws_ok($$ select public.get_owner_customer(pg_temp.id(5, 1)) $$, 'P0007', 'CUSTOMER_UNAVAILABLE', 'null auth.uid() returns P0007');

select * from finish();
rollback;
