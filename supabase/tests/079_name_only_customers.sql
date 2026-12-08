begin;

create extension if not exists pgtap with schema extensions;

select plan(17);

-- Two shops, each with a "João da Silva": a name is only ever looked up inside the caller's own shop.
insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at)
values
  ('00000000-0000-0000-0000-000000000000', 'fe900000-0000-0000-0000-000000000001', 'authenticated', 'authenticated', 't79-owner@example.com', 'x', now()),
  ('00000000-0000-0000-0000-000000000000', 'fe900000-0000-0000-0000-000000000002', 'authenticated', 'authenticated', 't79-ana@example.com', 'x', now()),
  ('00000000-0000-0000-0000-000000000000', 'fe900000-0000-0000-0000-000000000003', 'authenticated', 'authenticated', 't79-other-owner@example.com', 'x', now()),
  ('00000000-0000-0000-0000-000000000000', 'fe900000-0000-0000-0000-000000000004', 'authenticated', 'authenticated', 't79-customer@example.com', 'x', now());
update public.profiles set role = 'owner' where user_id in ('fe900000-0000-0000-0000-000000000001', 'fe900000-0000-0000-0000-000000000003');
update public.profiles set role = 'professional' where user_id = 'fe900000-0000-0000-0000-000000000002';
insert into public.shops (id, name, slug, owner_user_id) values
  ('fea00000-0000-0000-0000-000000000001', 'T79', 't79-a', 'fe900000-0000-0000-0000-000000000001'),
  ('fea00000-0000-0000-0000-000000000002', 'T79 other', 't79-b', 'fe900000-0000-0000-0000-000000000003');
insert into public.professionals (id, shop_id, name, user_id) values ('feb00000-0000-0000-0000-000000000001', 'fea00000-0000-0000-0000-000000000001', 'Ana', 'fe900000-0000-0000-0000-000000000002');
insert into public.customers (id, shop_id, full_name, email, phone) values
  ('fec00000-0000-0000-0000-000000000001', 'fea00000-0000-0000-0000-000000000001', 'João da Silva', 't79-j@example.com', '11999990001'),
  ('fec00000-0000-0000-0000-000000000003', 'fea00000-0000-0000-0000-000000000002', 'João da Silva', 't79-j2@example.com', '11999990003');
insert into public.customers (id, shop_id, full_name, email, active, archived_at) values
  ('fec00000-0000-0000-0000-000000000004', 'fea00000-0000-0000-0000-000000000001', 'Joao da Silva', 't79-arch@example.com', false, now());

set local role authenticated;
select set_config('request.jwt.claim.role', 'authenticated', true);
select set_config('request.jwt.claim.sub', 'fe900000-0000-0000-0000-000000000001', true);

select lives_ok($$ insert into public.customers (shop_id, full_name) values ('fea00000-0000-0000-0000-000000000001', 'Só Nome') $$, 'the owner creates a customer with only a name');
select lives_ok($$ insert into public.customers (shop_id, full_name) values ('fea00000-0000-0000-0000-000000000001', '  JOAO   da silva ') $$, 'a second João without contact is allowed ("Criar outro mesmo assim")');
select throws_ok($$ insert into public.customers (shop_id, full_name, email) values ('fea00000-0000-0000-0000-000000000001', 'Outro', 'T79-J@example.com') $$, '23505', null, 'e-mail stays unique per shop, whatever its case');
select throws_ok($$ insert into public.customers (shop_id, full_name) values ('fea00000-0000-0000-0000-000000000001', '   ') $$, '23514', null, 'a blank name is still rejected');

select is((select count(*)::int from public.find_customers_by_name('joao DA  Silva')), 2, 'case, accents and spaces are ignored: both live Joãos of this shop');
select is((select string_agg(coalesce(phone, '-'), ',' order by phone nulls last) from public.find_customers_by_name('João da Silva')), '11999990001,-', 'with their phone, when they have one');
select is((select count(*)::int from public.find_customers_by_name('João da Silva') where id = 'fec00000-0000-0000-0000-000000000004'), 0, 'an archived customer is not offered');
select is((select count(*)::int from public.find_customers_by_name('João da Silva') where id = 'fec00000-0000-0000-0000-000000000003'), 0, 'nor one of another shop');
select is((select count(*)::int from public.find_customers_by_name('João')), 0, 'only the whole name matches');
select is((select count(*)::int from public.find_customers_by_name('   ')), 0, 'a blank name matches nothing');

select set_config('request.jwt.claim.sub', 'fe900000-0000-0000-0000-000000000002', true);
select is((select count(*)::int from public.find_customers_by_name('João da Silva')), 2, 'a professional looks up their own shop');
select is((select full_name from public.professional_find_or_create_customer('Cliente Só Nome')), 'Cliente Só Nome', 'and still creates a name-only customer');

select set_config('request.jwt.claim.sub', 'fe900000-0000-0000-0000-000000000003', true);
select is((select string_agg(id::text, ',') from public.find_customers_by_name('João da Silva')), 'fec00000-0000-0000-0000-000000000003', 'the other shop''s owner sees only theirs');

select set_config('request.jwt.claim.sub', 'fe900000-0000-0000-0000-000000000004', true);
select throws_ok($$ select * from public.find_customers_by_name('João da Silva') $$, 'P0008', 'BOOKING_FORBIDDEN', 'a customer account cannot look names up');
reset role;

set local role anon;
select throws_ok($$ select * from public.find_customers_by_name('João da Silva') $$, '42501', null, 'nor an anonymous caller');
reset role;

select ok(has_function_privilege('authenticated', 'public.find_customers_by_name(text)', 'execute'), 'authenticated may execute it');
select ok(not has_function_privilege('anon', 'public.find_customers_by_name(text)', 'execute'), 'anon may not');

select * from finish();
rollback;
