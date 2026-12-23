begin;

create extension if not exists pgtap with schema extensions;

select no_plan();

create temporary table first_name_case (
  typed text,
  full_name text,
  nickname text,
  expected boolean,
  label text
) on commit drop;

insert into first_name_case (typed, full_name, nickname, expected, label) values
  ('Marina Alves', 'Marina Alves', null, true, 'exact first name'),
  ('Mari', 'Marina Alves', null, true, '3-letter prefix of account first name'),
  ('Marina', 'Mari Alves', null, true, 'account first name is 3-letter prefix'),
  ('Dona Maria Silva', 'Maria das Dores', null, true, 'generic title dropped before first name'),
  ('JOSÉ', 'Jose Silva', null, true, 'accents and case ignored'),
  ('Duda', 'Maria Eduarda', 'Duda', true, 'matches nickname word'),
  ('Dud', 'Maria Eduarda', 'Duda', true, '3-letter prefix of nickname'),
  ('Dona Neide', 'Maria Neide', 'Neide', true, 'matches nickname equal to second name'),
  ('Dona Neide', 'Maria Neide', null, false, 'second given name without nickname does not match'),
  ('José Silva', 'Marina Silva', null, false, 'shared surname alone does not match'),
  ('Alves Marina', 'Marina Alves', null, false, 'reversed word order does not match'),
  ('Lu', 'Luana Silva', null, false, '2-letter prefix does not match'),
  ('Lu', 'Lu Silva', null, true, 'exact 2-letter first name matches'),
  ('Dona', 'Dona Maria', null, false, 'generic word alone gives empty typed first name'),
  ('', 'Marina Alves', null, false, 'empty typed name'),
  (null, 'Marina Alves', null, false, 'null typed name'),
  ('Marina', null, null, false, 'null account name'),
  ('Bia', 'Ana Silva', 'Dona Bia Souza', true, 'matches non-generic word of nickname');

select is(public.first_names_match(typed, full_name, nickname), expected, label) from first_name_case;

create function pg_temp.u(n integer) returns uuid language sql as $$ select ('a1080000-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid $$;
create function pg_temp.id(kind integer, n integer) returns uuid language sql as $$ select ('a108' || kind || '000-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid $$;
create function pg_temp.as_user(who uuid) returns void language sql as $$
  select set_config('role', 'authenticated', true), set_config('request.jwt.claim.role', 'authenticated', true), set_config('request.jwt.claim.sub', who::text, true)
$$;
create function pg_temp.signup(n integer, name text, phone text, nickname text default null) returns void language sql as $$
  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, last_sign_in_at, created_at, updated_at, raw_user_meta_data,
    confirmation_token, recovery_token, email_change, email_change_token_new, email_change_token_current, phone_change, phone_change_token, reauthentication_token)
  values ('00000000-0000-0000-0000-000000000000', pg_temp.u(n), 'authenticated', 'authenticated', 't108-' || n || '@example.com', 'x', now(), now(), now(), now(),
    jsonb_strip_nulls(jsonb_build_object('phone', phone, 'full_name', name, 'nickname', nickname)), '', '', '', '', '', '', '', '')
$$;
create function pg_temp.walkin(n integer, name text, phone text, email text default null) returns uuid language sql as $$
  insert into public.customers (id, shop_id, full_name, phone, email) values (pg_temp.id(3, n), pg_temp.id(1, 1), name, phone, email) returning id
$$;
create function pg_temp.book(cust uuid, days integer) returns uuid language sql as $$
  select id from public.book_appointment(pg_temp.id(5, 1), cust, date_trunc('hour', now()) + days * interval '1 day', 'owner', null, null, null, true)
$$;
create function pg_temp.owner_of(cust uuid) returns uuid language sql security definer as $$ select user_id from public.customers where id = cust $$;

update public.app_settings set email_claim_enabled = true;
select pg_temp.signup(1, 'Owner', null);
update public.profiles set role = 'owner' where user_id = pg_temp.u(1);
insert into public.shops (id, name, slug, owner_user_id, timezone, setup_completed_at) values (pg_temp.id(1, 1), 'Shop', 't108', pg_temp.u(1), 'America/Sao_Paulo', now());
insert into public.services (id, shop_id, name, duration_minutes, price_cents) values (pg_temp.id(4, 1), pg_temp.id(1, 1), 'Cut', 30, 1000);
insert into public.professionals (id, shop_id, name) values (pg_temp.id(2, 1), pg_temp.id(1, 1), 'P');
insert into public.professional_services (id, shop_id, professional_id, service_id) values (pg_temp.id(5, 1), pg_temp.id(1, 1), pg_temp.id(2, 1), pg_temp.id(4, 1));

-- Surname-only match: refused on staff booking, sign-in, and phone change; allowed when checked or by e-mail.
select pg_temp.signup(10, 'Marina Silva', '81911108010');
select pg_temp.signup(11, 'Marina Silva', '81911108011');
select pg_temp.signup(12, 'Marina Silva', '81911108012');
select pg_temp.walkin(1, 'José Silva', '81911108010');
select pg_temp.walkin(2, 'José Silva', '81911108011', 't108-11@example.com');
select pg_temp.walkin(3, 'José Silva', '81911108012');

select pg_temp.as_user(pg_temp.u(1));
select pg_temp.book(pg_temp.id(3, 1), 2);
select is(pg_temp.owner_of(pg_temp.id(3, 1)), null, 'surname-only booking does not join');
select pg_temp.book(pg_temp.id(3, 2), 3);
select is(pg_temp.owner_of(pg_temp.id(3, 2)), pg_temp.u(11), 'confirmed e-mail joins despite different first name');
select public.preview_record(pg_temp.id(3, 3));
select pg_temp.book(pg_temp.id(3, 3), 4);
select is(pg_temp.owner_of(pg_temp.id(3, 3)), pg_temp.u(12), 'checked join succeeds despite different first name');

reset role;
select pg_temp.as_user(pg_temp.u(10));
select is(public.claim_my_records(), 0, 'surname-only sign-in does not join');
select public.update_my_profile('Marina Silva', null);
reset role;
delete from public.phone_attempts;
select pg_temp.as_user(pg_temp.u(10));
select public.update_my_profile('Marina Silva', '81911108010');
select is(pg_temp.owner_of(pg_temp.id(3, 1)), null, 'surname-only phone change does not join');

-- Undo: ends only unconfirmed, unchecked phone links failing first_names_match, moves own items, leaves confirmed/checked alone.
reset role;
select pg_temp.signup(20, 'Marina Silva', '81911108020');
select pg_temp.signup(21, 'Marina Silva', '81911108021');
select pg_temp.signup(22, 'Marina Silva', '81911108022');
select pg_temp.walkin(20, 'José Silva', '81911108020');
select pg_temp.walkin(21, 'José Silva', '81911108021');
select pg_temp.walkin(22, 'José Silva', '81911108022');
insert into public.appointments (shop_id, professional_id, customer_id, professional_service_id, service_id, starts_at, ends_at, occupied_until, status, source, service_name_snapshot, service_duration_minutes_snapshot, service_price_cents_snapshot, professional_buffer_minutes_snapshot)
values
  (pg_temp.id(1, 1), pg_temp.id(2, 1), pg_temp.id(3, 20), pg_temp.id(5, 1), pg_temp.id(4, 1), now() + interval '5 days', now() + interval '5 days' + interval '30 minutes', now() + interval '5 days' + interval '30 minutes', 'scheduled', 'owner', 'Cut', 30, 1000, 0),
  (pg_temp.id(1, 1), pg_temp.id(2, 1), pg_temp.id(3, 20), pg_temp.id(5, 1), pg_temp.id(4, 1), now() + interval '6 days', now() + interval '6 days' + interval '30 minutes', now() + interval '6 days' + interval '30 minutes', 'scheduled', 'customer', 'Cut', 30, 1000, 0);
update public.customers set user_id = pg_temp.u(20) where id = pg_temp.id(3, 20);
update public.customers set user_id = pg_temp.u(21), confirmed_at = now() where id = pg_temp.id(3, 21);
update public.customers set user_id = pg_temp.u(22) where id = pg_temp.id(3, 22);
insert into public.customer_links (shop_id, customer_id, user_id, matched_by, checked, typed_name, typed_phone, confirmed_at) values
  (pg_temp.id(1, 1), pg_temp.id(3, 20), pg_temp.u(20), 'phone', false, 'José Silva', '81911108020', null),
  (pg_temp.id(1, 1), pg_temp.id(3, 21), pg_temp.u(21), 'phone', false, 'José Silva', '81911108021', now()),
  (pg_temp.id(1, 1), pg_temp.id(3, 22), pg_temp.u(22), 'phone', true, 'José Silva', '81911108022', null);

select is(public.undo_mismatched_joins(), 1, 'undo ends only the unconfirmed unchecked mismatch');
select is(pg_temp.owner_of(pg_temp.id(3, 20)), null, 'mismatched record returned to shop');
select is((select ended_reason from public.customer_links where customer_id = pg_temp.id(3, 20)), 'name_mismatch', 'ended_reason recorded');
select is((select count(*)::int from public.appointments a join public.customers c on c.id = a.customer_id where c.user_id = pg_temp.u(20) and a.source = 'customer'), 1, 'account own booking moved to its own record');
select is(pg_temp.owner_of(pg_temp.id(3, 21)), pg_temp.u(21), 'confirmed link kept');
select is(pg_temp.owner_of(pg_temp.id(3, 22)), pg_temp.u(22), 'checked link kept');

select * from finish();
rollback;
