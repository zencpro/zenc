begin;

create extension if not exists pgtap with schema extensions;

select no_plan();

-- typed by the business, the account's names, whether they join by number alone when nobody checked.
create temporary table name_case (typed text, account text, shares boolean) on commit drop;
insert into name_case values
  ('Mario', 'Samuel Neres', false),
  ('Marina Alves', 'Marina Alves', true),
  ('marina', 'MARINA ALVES', true),
  ('Alves Marina', 'Marina Alves', false),
  ('Mari', 'Marina Alves', true),
  ('Marina', 'Mari', true),
  ('João', 'Joao Pedro', true),
  ('Dona Maria', 'Maria das Dores', true),
  ('Dona Ana', 'Dona Rosa', false),
  ('Seu Zé', 'José Lima', false),
  ('Cliente', 'Cliente Silva', false),
  ('Cliente salão', 'Marina Alves', false),
  ('Maria da Silva', 'Ana de Souza', false),
  ('', 'Marina Alves', false),
  ('Samuel N.', 'Samuel Neres', true),
  ('S.', 'Samuel Neres', false),
  -- Nicknames that are not the start of the name: not joined (the safe side).
  ('Duda', 'Maria Eduarda', false),
  ('Beto', 'Roberto Lima', false),
  ('Chico', 'Francisco Alves', false),
  ('Zeca', 'José Carlos', false),
  ('Jo', 'Joana Prado', false),
  ('Lu', 'Luciana Prado', false),
  ('Gabi', 'Gabriela Santos', false),
  -- Doubtful joins the rule does make: a shared surname, and one name that starts another.
  ('José Silva', 'Marina Silva', false),
  ('Mari', 'Mario Souza', true),
  ('Maria', 'Mariana Costa', true),
  ('Ana', 'Anabela Reis', true),
  ('Rafa', 'Rafaela Dias', true),
  ('Rafinha', 'Rafaela Dias', false);

select is(public.first_names_match(typed, account, null), shares, coalesce(nullif(typed, ''), '(empty)') || ' / ' || account) from name_case;

-- The guard at work.
create function pg_temp.u(n integer) returns uuid language sql as $$ select ('a1030000-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid $$;
create function pg_temp.id(kind integer, n integer) returns uuid language sql as $$ select ('a103' || kind || '000-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid $$;
create function pg_temp.as_user(who uuid) returns void language sql as $$
  select set_config('role', 'authenticated', true), set_config('request.jwt.claim.role', 'authenticated', true), set_config('request.jwt.claim.sub', who::text, true)
$$;
create function pg_temp.signup(n integer, name text, phone text, nickname text default null) returns void language sql as $$
  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, last_sign_in_at, created_at, updated_at, raw_user_meta_data,
    confirmation_token, recovery_token, email_change, email_change_token_new, email_change_token_current, phone_change, phone_change_token, reauthentication_token)
  values ('00000000-0000-0000-0000-000000000000', pg_temp.u(n), 'authenticated', 'authenticated', 't103-' || n || '@example.com', 'x', now(), now(), now(), now(),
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
insert into public.shops (id, name, slug, owner_user_id, timezone, setup_completed_at) values (pg_temp.id(1, 1), 'Shop', 't103', pg_temp.u(1), 'America/Sao_Paulo', now());
insert into public.services (id, shop_id, name, duration_minutes, price_cents) values (pg_temp.id(4, 1), pg_temp.id(1, 1), 'Cut', 30, 1000);
insert into public.professionals (id, shop_id, name) values (pg_temp.id(2, 1), pg_temp.id(1, 1), 'P');
insert into public.professional_services (id, shop_id, professional_id, service_id) values (pg_temp.id(5, 1), pg_temp.id(1, 1), pg_temp.id(2, 1), pg_temp.id(4, 1));

-- The user's case: "Mario" registered with Samuel's number.
select pg_temp.signup(10, 'Samuel Neres', '81911103010'), pg_temp.signup(11, 'Marina Alves', '81911103011'), pg_temp.signup(12, 'Maria Eduarda', '81911103012', 'Duda'), pg_temp.signup(13, 'Samuel Neres', '81911103013');
select pg_temp.walkin(1, 'Mario', '81911103010'), pg_temp.walkin(2, 'Mari', '81911103011'), pg_temp.walkin(3, 'Duda', '81911103012'), pg_temp.walkin(4, 'Mario', '81911103013', 't103-13@example.com');
select pg_temp.as_user(pg_temp.u(1));
select pg_temp.book(pg_temp.id(3, 1), 2), pg_temp.book(pg_temp.id(3, 2), 3), pg_temp.book(pg_temp.id(3, 3), 4), pg_temp.book(pg_temp.id(3, 4), 5);
select is(pg_temp.owner_of(pg_temp.id(3, 1)), null, 'different names: the booking does not join, and is made');
select is(pg_temp.owner_of(pg_temp.id(3, 2)), pg_temp.u(11), 'a short form joins');
select is(pg_temp.owner_of(pg_temp.id(3, 3)), pg_temp.u(12), 'the account''s nickname is one of its names');
select is(pg_temp.owner_of(pg_temp.id(3, 4)), pg_temp.u(13), 'a confirmed e-mail joins whatever the name');
reset role;
select is((select count(*)::int from public.notifications where user_id = pg_temp.u(10)), 0, 'no notice to the account that was not joined');
select pg_temp.as_user(pg_temp.u(10));
select is(public.claim_my_records(), 0, 'not at sign-in either');
select public.update_my_profile('Samuel Neres', null);
reset role;
delete from public.phone_attempts;
select pg_temp.as_user(pg_temp.u(10));
select public.update_my_profile('Samuel Neres', '81911103010');
select is((select count(*)::int from public.appointments), 0, 'nor on a phone change');
reset role;
select is((select count(*)::int from public.customer_links where user_id = pg_temp.u(10)), 0, 'nothing is written');

-- Joins 0117 had already made between such names are undone, without blocking.
reset role;
select pg_temp.signup(20, 'Samuel Neres', '81911103020'), pg_temp.signup(21, 'Marina Alves', '81911103021');
select pg_temp.walkin(20, 'Mario', '81911103020'), pg_temp.walkin(21, 'Marina', '81911103021');
insert into public.appointments (shop_id, professional_id, customer_id, professional_service_id, service_id, starts_at, ends_at, occupied_until, status, source, service_name_snapshot, service_duration_minutes_snapshot, service_price_cents_snapshot, professional_buffer_minutes_snapshot)
select pg_temp.id(1, 1), pg_temp.id(2, 1), pg_temp.id(3, n), pg_temp.id(5, 1), pg_temp.id(4, 1), now() + n * interval '1 day', now() + n * interval '1 day' + interval '30 minutes', now() + n * interval '1 day' + interval '30 minutes', 'scheduled', 'owner', 'Cut', 30, 1000, 0 from generate_series(20, 21) n;
update public.customers set user_id = pg_temp.u(20) where id = pg_temp.id(3, 20);
update public.customers set user_id = pg_temp.u(21) where id = pg_temp.id(3, 21);
insert into public.customer_links (shop_id, customer_id, user_id, matched_by, typed_name, typed_phone)
select pg_temp.id(1, 1), pg_temp.id(3, n), pg_temp.u(n), 'phone', c.full_name, c.phone from generate_series(20, 21) n join public.customers c on c.id = pg_temp.id(3, n);
select is(public.undo_mismatched_joins(), 1, 'only the one between different names');
select is(pg_temp.owner_of(pg_temp.id(3, 20)), null, 'it is the shop''s record again');
select is((select ended_reason from public.customer_links where customer_id = pg_temp.id(3, 20)), 'name_mismatch', 'written down');
select is(pg_temp.owner_of(pg_temp.id(3, 21)), pg_temp.u(21), 'the other stays');
select pg_temp.as_user(pg_temp.u(20));
select is((select count(*)::int from public.appointments), 0, 'the account no longer sees it');

select * from finish();
rollback;
