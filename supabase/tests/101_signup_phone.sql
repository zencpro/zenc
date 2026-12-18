begin;

create extension if not exists pgtap with schema extensions;

select no_plan();

create function pg_temp.signup(n integer, phone text) returns void language sql as $$
  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, last_sign_in_at, created_at, updated_at, raw_user_meta_data,
    confirmation_token, recovery_token, email_change, email_change_token_new, email_change_token_current, phone_change, phone_change_token, reauthentication_token)
  values ('00000000-0000-0000-0000-000000000000', ('a1010000-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'authenticated', 'authenticated', 't101-' || n || '@example.com', 'x', now(), now(), now(), now(),
    jsonb_build_object('phone', phone), '', '', '', '', '', '', '', '')
$$;
create function pg_temp.run(sql text) returns text language plpgsql as $$
declare n integer;
begin execute sql; get diagnostics n = row_count; return 'ok:' || n; exception when others then return sqlstate; end $$;
create function pg_temp.from_ip(ip text, header text default 'x-forwarded-for') returns void language sql as $$
  select set_config('request.headers', json_build_object(header, ip)::text, true)
$$;
create function pg_temp.ask(phone text, times integer default 1) returns text language sql as $$
  select string_agg(distinct public.signup_phone_available(phone)::text, ',') from generate_series(1, times)
$$;
create function pg_temp.counts() returns text language sql security definer as $$
  select coalesce(sum(checks), 0) || '/' || coalesce(sum(taken), 0) || '/' || coalesce(sum(limited), 0) from public.signup_phone_checks
$$;

delete from public.signup_phone_checks;
-- A schema-only copy of the database has no rows: the migration's key is put there if missing.
insert into public.phone_check_key (key) values (extensions.gen_random_bytes(32)) on conflict do nothing;
select pg_temp.signup(1, '81911101001'), pg_temp.signup(2, '81911101002');
update public.profiles set role = 'owner' where user_id = 'a1010000-0000-0000-0000-000000000002';

set local role anon;
select pg_temp.from_ip('10.0.0.1');
select is(pg_temp.ask('(81) 91110-1001'), 'false', 'a number a customer holds, however typed');
select is(pg_temp.ask('81911101002'), 'false', 'a number a business holds: the same answer');
select is(pg_temp.ask('81911101099'), 'true', 'a free one');
select is(pg_temp.ask(''), 'true', 'nothing typed');
select is(pg_temp.ask('abc'), 'true', 'not a number: the signup decides');
select is(pg_temp.ask(null), 'true', 'no number');
select is(pg_temp.counts(), '3/2/0', 'only real numbers are counted, with how many were taken');
select is(pg_temp.run('select * from public.signup_phone_checks'), '42501', 'a visitor reads no log');
select is(pg_temp.run('delete from public.signup_phone_checks'), '42501', 'nor erases it');
select is(pg_temp.run('select * from public.phone_check_key'), '42501', 'nor the key');
select is((select pg_get_function_arguments('public.signup_phone_available(text)'::regprocedure)), 'p_phone text', 'it takes a phone and no e-mail');
select is((select pg_get_function_result('public.signup_phone_available(text)'::regprocedure)), 'boolean', 'and answers yes or no');

-- 20 an hour from one address; after that it says "available" and lets the signup go on.
select pg_temp.ask('81911101099', 17);
select is(pg_temp.ask('81911101001'), 'true', 'the 21st from one address is not checked');
select is(pg_temp.counts(), '20/2/1', 'and is counted as limited');
select pg_temp.from_ip('10.0.0.2');
select is(pg_temp.ask('81911101001'), 'false', 'another address is checked');
select pg_temp.from_ip('10.0.0.3', 'cf-connecting-ip');
select is(pg_temp.ask('81911101001', 20), 'false', 'the address set by the edge is used when there is one');
select is(pg_temp.ask('81911101001'), 'true', 'and limited by itself');

-- 100 an hour in all, however many addresses are claimed.
reset role;
select count(*) from (select pg_temp.from_ip('10.1.0.' || n), pg_temp.ask('81911101099') from generate_series(1, 100) n) x;
set local role anon;
select pg_temp.from_ip('10.9.9.9');
select is(pg_temp.ask('81911101001'), 'true', 'past the global cap nothing is checked');
reset role;
select is((select sum(checks)::int from public.signup_phone_checks), 100, 'a hundred answers an hour, no more');
select ok((select count(*) from public.signup_phone_checks) <= 100, 'a flood of addresses past the cap adds one row, not one each');
select ok((select bool_and(length(source) in (0, 32)) and not bool_or(encode(source, 'escape') like '%10.0.0%') from public.signup_phone_checks), 'no address and no number is stored');

-- Old rows go.
insert into public.signup_phone_checks (window_start, source, checks) values (now() - interval '8 days', '\x01', 1);
select pg_temp.from_ip('10.0.0.4'), pg_temp.ask('81911101099');
select is((select count(*)::int from public.signup_phone_checks where window_start < now() - interval '7 days'), 0, 'week-old counts are deleted');

select * from finish();
rollback;
