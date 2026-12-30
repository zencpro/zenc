begin;

create extension if not exists pgtap with schema extensions;

select no_plan();

create function pg_temp.u(n integer) returns uuid language sql as $$
  select ('a1110000-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid
$$;
create function pg_temp.id(kind integer, n integer) returns uuid language sql as $$
  select ('a111' || kind || '000-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid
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
create function pg_temp.signup(n integer, name text) returns void language sql as $$
  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, last_sign_in_at, created_at, updated_at, raw_user_meta_data,
    confirmation_token, recovery_token, email_change, email_change_token_new, email_change_token_current, phone_change, phone_change_token, reauthentication_token)
  values ('00000000-0000-0000-0000-000000000000', pg_temp.u(n), 'authenticated', 'authenticated', 't111-' || n || '@example.com', 'x', now(), now(), now(), now(),
    jsonb_build_object('full_name', name), '', '', '', '', '', '', '', '')
$$;
create function pg_temp.run(sql text) returns text language plpgsql as $$
begin
  execute sql;
  return 'ok';
exception when others then
  return sqlstate;
end $$;

-- Shared table of cases — mirrored verbatim in tests/unit/people-search.test.ts.
create temporary table people_search_case (
  seq integer generated always as identity primary key,
  term text not null,
  full_name text not null,
  email text,
  phone text,
  expected boolean not null,
  label text not null
);

insert into people_search_case (term, full_name, email, phone, expected, label) values
  ('', 'José Filho', null, '81911104002', true, 'empty term matches'),
  ('   ', 'José Filho', null, '81911104002', true, 'spaces-only term matches'),
  ('jose filho', 'Filho José', null, null, true, 'ignores accents and word order'),
  ('JOSÉ', 'jose silva', null, null, true, 'ignores case and accents both ways'),
  ('jose maria', 'José Filho', null, null, false, 'every typed word must match'),
  ('ana', 'Mariana', null, null, true, 'multi-letter substring matches inside word'),
  ('ana s', 'Ana Souza', null, null, true, 'one-letter word matches start of second word'),
  ('ana s', 'Mariana Silva', null, null, true, 'one-letter word matches start of surname'),
  ('ana o', 'Mariana Souza', null, null, false, 'one-letter word must start a word of the name'),
  ('ana s', 'Ana Santana', null, null, true, 'one-letter word matches second word even if it contains first token'),
  ('s ana', 'Ana Souza', null, null, true, 'reversed one-letter word matches'),
  ('s', 'Ana Souza', null, null, true, 'single one-letter query matches start of later word'),
  ('s', 'Susana', null, null, true, 'single one-letter query matches start of first word'),
  ('s', 'Josy', null, null, false, 'single one-letter query does not match middle of word'),
  ('mario', 'Maria', null, null, false, 'no typo tolerance'),
  ('jean-luc', 'Jean-Luc', null, null, true, 'hyphenated term matches hyphenated name'),
  ('jean luc', 'Jean-Luc', null, null, true, 'spaced term matches hyphenated name'),
  ('luc jean', 'Jean-Luc', null, null, true, 'reversed words match hyphenated name'),
  ('d''angelo', 'D''Angelo', null, null, true, 'apostrophe term matches apostrophe name'),
  ('d angelo', 'D''Angelo', null, null, true, 'spaced term matches apostrophe name'),
  ('joao 2', 'João 2', null, null, true, 'digits kept in name tokens'),
  ('2 joao', 'João 2', null, null, true, 'reversed digits in name'),
  ('maria99@x.com', 'Ana Souza', null, '11999990000', false, 'letter/@ guard stops matching phone digits in email'),
  ('joao 99', 'Ana Souza', null, '11999990000', false, 'letter guard stops matching phone digits in mixed term'),
  ('ana.silva-2', 'Ana Souza', 'ana.silva-2@x.com', null, true, 'email with dots and hyphens is not split'),
  ('ana.silva-2@x.com', 'Ana Souza', 'ana.silva-2@x.com', null, true, 'full email matches'),
  ('@x.com', 'Ana Souza', 'ana.silva-2@x.com', null, true, 'email domain matches'),
  ('(81) 91110-4002', 'Ana Souza', null, '81911104002', true, 'masked phone matches unmasked stored phone'),
  ('+55 81 91110-4002', 'Ana Souza', null, '81911104002', true, '+55 phone matches stored phone'),
  ('8181104002', 'Ana Souza', null, '81981104002', true, 'old 10-digit mobile matches 11-digit stored mobile'),
  ('04002', 'Ana Souza', null, '81911104002', true, 'partial phone digits match'),
  ('12', 'Ana Souza', null, '81912120000', false, 'fewer than 3 digits does not match phone'),
  ('%', 'Ana Souza', null, null, false, 'percent wildcard is literal'),
  ('_', 'Ana Souza', null, null, false, 'underscore wildcard is literal'),
  ('\', 'Ana Souza', null, null, false, 'backslash wildcard is literal'),
  ('de', 'Ana De Luca', null, null, true, 'linking word de is not stripped'),
  ('dona', 'Dona Neide', null, null, true, 'title dona is not stripped');

-- Helper normalization and volatility checks.
select is(public.normalize_search_text('  Salão de Beleza!! — São Paulo  '), 'salao de beleza sao paulo', 'normalize_search_text matches JS normalizeText');
select is((select provolatile::text from pg_proc where oid = 'public.normalize_search_text(text)'::regprocedure), 's', 'normalize_search_text is stable');
select is((select provolatile::text from pg_proc where oid = 'public.people_search_patterns(text)'::regprocedure), 's', 'people_search_patterns is stable');

-- Setup shop, owner, professional, customer.
select pg_temp.signup(1, 'Owner'), pg_temp.signup(2, 'Pro'), pg_temp.signup(3, 'Customer');
update public.profiles set role = 'owner' where user_id = pg_temp.u(1);
update public.profiles set role = 'professional' where user_id = pg_temp.u(2);
insert into public.shops (id, name, slug, owner_user_id, timezone, setup_completed_at)
values (pg_temp.id(1, 1), 'T111 Shop', 't111-shop', pg_temp.u(1), 'America/Sao_Paulo', now());
insert into public.professionals (id, shop_id, name, user_id)
values (pg_temp.id(2, 1), pg_temp.id(1, 1), 'Pro', pg_temp.u(2));
insert into public.customers (id, shop_id, full_name, created_by_professional_id)
values (pg_temp.id(3, 1), pg_temp.id(1, 1), 'Initial', pg_temp.id(2, 1));

-- Verify search_shop_customers and list_my_customers agree on every shared case.
do $$
declare
  c record;
  got_shop boolean;
  got_pro boolean;
begin
  for c in select * from people_search_case order by seq loop
    reset role;
    perform set_config('request.jwt.claim.role', '', true), set_config('request.jwt.claim.sub', '', true);
    update public.customers
    set full_name = c.full_name, email = c.email, phone = c.phone
    where id = pg_temp.id(3, 1);

    perform pg_temp.as_user(pg_temp.u(1));
    got_shop := exists (
      select 1 from public.search_shop_customers(pg_temp.id(1, 1), c.term) where id = pg_temp.id(3, 1)
    );

    perform pg_temp.as_user(pg_temp.u(2));
    got_pro := exists (
      select 1 from public.list_my_customers(search => c.term) where customer_id = pg_temp.id(3, 1)
    );

    if got_shop is distinct from c.expected then
      raise exception 'search_shop_customers failed case % (%): got %, want %', c.seq, c.label, got_shop, c.expected;
    end if;
    if got_pro is distinct from c.expected then
      raise exception 'list_my_customers failed case % (%): got %, want %', c.seq, c.label, got_pro, c.expected;
    end if;
  end loop;
end;
$$;
select pass('search_shop_customers and list_my_customers match every shared cases');

-- Helper grants: internal only.
select pg_temp.as_anon();
select is(pg_temp.run('select public.normalize_search_text(''a'')'), '42501', 'anon cannot call normalize_search_text');
select is(pg_temp.run('select public.people_search_patterns(''a'')'), '42501', 'anon cannot call people_search_patterns');
select pg_temp.as_user(pg_temp.u(1));
select is(pg_temp.run('select public.normalize_search_text(''a'')'), '42501', 'authenticated cannot call normalize_search_text');
select is(pg_temp.run('select public.people_search_patterns(''a'')'), '42501', 'authenticated cannot call people_search_patterns');

-- Existing role guards still hold.
select pg_temp.as_user(pg_temp.u(3));
select is(pg_temp.run(format('select * from public.search_shop_customers(%L)', pg_temp.id(1, 1))), 'P0008', 'customer cannot call search_shop_customers');
select is(pg_temp.run('select * from public.list_my_customers()'), 'P0019', 'customer cannot call list_my_customers');

select * from finish();
rollback;
