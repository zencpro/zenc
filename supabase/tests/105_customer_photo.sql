begin;

create extension if not exists pgtap with schema extensions;

select no_plan();

create function pg_temp.u(n integer) returns uuid language sql as $$ select ('a1050000-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid $$;
create function pg_temp.id(kind integer, n integer) returns uuid language sql as $$ select ('a105' || kind || '000-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid $$;
create function pg_temp.as_user(who uuid) returns void language sql as $$
  select set_config('role', 'authenticated', true), set_config('request.jwt.claim.role', 'authenticated', true), set_config('request.jwt.claim.sub', who::text, true)
$$;
create function pg_temp.signup(n integer) returns void language sql as $$
  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, last_sign_in_at, created_at, updated_at, raw_user_meta_data,
    confirmation_token, recovery_token, email_change, email_change_token_new, email_change_token_current, phone_change, phone_change_token, reauthentication_token)
  values ('00000000-0000-0000-0000-000000000000', pg_temp.u(n), 'authenticated', 'authenticated', 't105-' || n || '@example.com', 'x', now(), now(), now(), now(), '{"full_name":"Marina Alves"}', '', '', '', '', '', '', '', '')
$$;
create function pg_temp.photo(cust uuid) returns text language sql security definer as $$ select coalesce(avatar_path, '-') from public.customers where id = cust $$;

select pg_temp.signup(1), pg_temp.signup(10);
update public.profiles set role = 'owner' where user_id = pg_temp.u(1);
update public.profiles set avatar_path = 'one.jpg' where user_id = pg_temp.u(10);
insert into public.shops (id, name, slug, owner_user_id, timezone) values (pg_temp.id(1, 1), 'Shop', 't105', pg_temp.u(1), 'America/Sao_Paulo');
insert into public.customers (id, shop_id, user_id, full_name) values (pg_temp.id(3, 1), pg_temp.id(1, 1), pg_temp.u(10), 'Typed');

select is(pg_temp.photo(pg_temp.id(3, 1)), '-', 'no photo while unconfirmed');
update public.profiles set avatar_path = 'two.jpg' where user_id = pg_temp.u(10);
select is(pg_temp.photo(pg_temp.id(3, 1)), '-', 'a new photo does not reach it either');
update public.customers set confirmed_at = now() where id = pg_temp.id(3, 1);
select is(pg_temp.photo(pg_temp.id(3, 1)), 'two.jpg', 'confirmed: the account''s photo');
update public.profiles set avatar_path = 'three.jpg' where user_id = pg_temp.u(10);
select is(pg_temp.photo(pg_temp.id(3, 1)), 'three.jpg', 'and follows it');
select pg_temp.as_user(pg_temp.u(1));
update public.customers set avatar_path = 'mine.jpg' where id = pg_temp.id(3, 1);
select is(pg_temp.photo(pg_temp.id(3, 1)), 'three.jpg', 'the business cannot set it');
reset role;
update public.profiles set avatar_path = null where user_id = pg_temp.u(10);
select is(pg_temp.photo(pg_temp.id(3, 1)), '-', 'a removed photo leaves');
update public.profiles set avatar_path = 'four.jpg' where user_id = pg_temp.u(10);
update public.customers set user_id = null where id = pg_temp.id(3, 1);
select is(pg_temp.photo(pg_temp.id(3, 1)), '-', 'unlinked: no photo');

select * from finish();
rollback;
