begin;

create extension if not exists pgtap with schema extensions;

select plan(35);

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


-- D1: a professional sees a whole phone only for their own customers; at most 5 matches, newest first.
reset role;
insert into public.customers (id, shop_id, full_name, phone, created_at)
select ('fec10000-0000-0000-0000-00000000000' || n)::uuid, 'fea00000-0000-0000-0000-000000000001', 'Maria Cap', '1198888000' || n, now() - (10 - n) * interval '1 hour'
from generate_series(1, 6) n;
set local role authenticated;
select set_config('request.jwt.claim.sub', 'fe900000-0000-0000-0000-000000000001', true);
select is((select count(*)::int from public.find_customers_by_name('maria cap')), 5, 'at most five matches');
select is((select string_agg(right(id::text, 1), ',') from public.find_customers_by_name('maria cap')), '6,5,4,3,2', 'the newest first');
select is((select phone from public.find_customers_by_name('maria cap') limit 1), '11988880006', 'the owner reads the whole phone');
select set_config('request.jwt.claim.sub', 'fe900000-0000-0000-0000-000000000002', true);
select is((select phone from public.find_customers_by_name('maria cap') limit 1), '•••• 0006', 'a professional reads only the end of a stranger''s phone');
reset role;
update public.customers set created_by_professional_id = 'feb00000-0000-0000-0000-000000000001' where id = 'fec10000-0000-0000-0000-000000000006';
set local role authenticated;
select is((select phone from public.find_customers_by_name('maria cap') limit 1), '11988880006', 'and the whole phone of a customer of theirs');

-- The owner's find-or-create: the same rules as the staff one, without a creating professional.
reset role;
insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at)
values ('00000000-0000-0000-0000-000000000000', 'fe900000-0000-0000-0000-000000000005', 'authenticated', 'authenticated', 't79-account@example.com', 'x', now());
set local role authenticated;
select set_config('request.jwt.claim.sub', 'fe900000-0000-0000-0000-000000000001', true);
select is((select full_name from public.owner_find_or_create_customer('fea00000-0000-0000-0000-000000000001', '  Dona Nome ')), 'Dona Nome', 'the owner creates a name-only customer');
select is((select id from public.owner_find_or_create_customer('fea00000-0000-0000-0000-000000000001', 'Outro nome', 'T79-J@Example.com')), 'fec00000-0000-0000-0000-000000000001'::uuid, 'an e-mail already in the shop is that customer');
select ok((select has_account from public.owner_find_or_create_customer('fea00000-0000-0000-0000-000000000001', 'Com Conta', 't79-account@example.com')), 'a confirmed account is linked by e-mail');
select throws_ok($$ select * from public.owner_find_or_create_customer('fea00000-0000-0000-0000-000000000001', 'X', 't79-arch@example.com') $$, 'P0007', 'CUSTOMER_UNAVAILABLE', 'an archived customer is not reused');
select throws_ok($$ select * from public.owner_find_or_create_customer('fea00000-0000-0000-0000-000000000001', '  ') $$, 'P0024', 'CUSTOMER_NAME_REQUIRED', 'the name is required');
select throws_ok($$ select * from public.owner_find_or_create_customer('fea00000-0000-0000-0000-000000000001', 'X', 'not-an-email') $$, 'P0025', 'CUSTOMER_EMAIL_INVALID', 'a bad e-mail is refused');
reset role;
select is((select count(*)::int from public.customers where shop_id = 'fea00000-0000-0000-0000-000000000001' and full_name = 'Dona Nome' and created_by_professional_id is null), 1, 'with no creating professional');

set local role authenticated;
select set_config('request.jwt.claim.sub', 'fe900000-0000-0000-0000-000000000003', true);
select throws_ok($$ select * from public.owner_find_or_create_customer('fea00000-0000-0000-0000-000000000001', 'X') $$, 'P0008', 'BOOKING_FORBIDDEN', 'another shop''s owner cannot');
select set_config('request.jwt.claim.sub', 'fe900000-0000-0000-0000-000000000002', true);
select throws_ok($$ select * from public.owner_find_or_create_customer('fea00000-0000-0000-0000-000000000001', 'X') $$, 'P0008', 'BOOKING_FORBIDDEN', 'nor a professional of the shop');
select set_config('request.jwt.claim.sub', 'fe900000-0000-0000-0000-000000000004', true);
select throws_ok($$ select * from public.owner_find_or_create_customer('fea00000-0000-0000-0000-000000000001', 'X') $$, 'P0008', 'BOOKING_FORBIDDEN', 'nor a customer account');
reset role;
set local role anon;
select throws_ok($$ select * from public.owner_find_or_create_customer('fea00000-0000-0000-0000-000000000001', 'X') $$, '42501', null, 'nor an anonymous caller');
reset role;
select ok(not has_function_privilege('authenticated', 'public.find_or_create_customer_internal(uuid, text, text, text, uuid)', 'execute'), 'the shared body is not callable from the app');

-- A name-only customer has no account: no reminder is ever queued for them.
insert into public.services (id, shop_id, name, duration_minutes, price_cents) values ('fed00000-0000-0000-0000-000000000001', 'fea00000-0000-0000-0000-000000000001', 'Corte', 30, 4000);
insert into public.professional_services (id, shop_id, professional_id, service_id) values ('fee00000-0000-0000-0000-000000000001', 'fea00000-0000-0000-0000-000000000001', 'feb00000-0000-0000-0000-000000000001', 'fed00000-0000-0000-0000-000000000001');
insert into public.appointments (id, shop_id, professional_id, customer_id, professional_service_id, service_id, starts_at, ends_at, occupied_until, service_name_snapshot, service_duration_minutes_snapshot, service_price_cents_snapshot, professional_buffer_minutes_snapshot)
values ('fef00000-0000-0000-0000-000000000001', 'fea00000-0000-0000-0000-000000000001', 'feb00000-0000-0000-0000-000000000001', 'fec10000-0000-0000-0000-000000000001', 'fee00000-0000-0000-0000-000000000001', 'fed00000-0000-0000-0000-000000000001',
  clock_timestamp() + interval '24 hours', clock_timestamp() + interval '24 hours 30 minutes', clock_timestamp() + interval '24 hours 30 minutes', 'Corte', 30, 4000, 0);
select public.enqueue_notification_reminders();
select is((select count(*)::int from public.notification_outbox where appointment_id = 'fef00000-0000-0000-0000-000000000001' and event_type like 'appointment.reminder%'), 0, 'no reminder for a name-only customer');

select ok(has_function_privilege('authenticated', 'public.find_customers_by_name(text)', 'execute'), 'authenticated may execute it');
select ok(not has_function_privilege('anon', 'public.find_customers_by_name(text)', 'execute'), 'anon may not');

select * from finish();
rollback;
