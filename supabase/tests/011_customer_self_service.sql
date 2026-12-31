begin;

create extension if not exists pgtap with schema extensions;

select plan(24);

insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, raw_user_meta_data)
values
  ('00000000-0000-0000-0000-000000000000', '70000000-0000-0000-0000-000000000001', 'authenticated', 'authenticated', 't11-owner@example.com', 'password-hash', now(), '{"full_name":"T11 Owner"}'),
  ('00000000-0000-0000-0000-000000000000', '70000000-0000-0000-0000-000000000002', 'authenticated', 'authenticated', 't11-customer@example.com', 'password-hash', now(), '{"full_name":"T11 Customer","phone":"+55 11 90000-1111","accepted_terms_version":"2026-09-23"}'),
  ('00000000-0000-0000-0000-000000000000', '70000000-0000-0000-0000-000000000003', 'authenticated', 'authenticated', 't11-other@example.com', 'password-hash', now(), '{"full_name":"T11 Other"}');

update public.profiles set role = 'owner' where user_id = '70000000-0000-0000-0000-000000000001';

insert into public.shops (id, name, owner_user_id)
values ('71000000-0000-0000-0000-000000000001', 'T11 Shop', '70000000-0000-0000-0000-000000000001');

select set_config('t11.shop', (select id::text from public.shops order by created_at, id limit 1), false);

insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, raw_user_meta_data)
values ('00000000-0000-0000-0000-000000000000', '70000000-0000-0000-0000-000000000004', 'authenticated', 'authenticated', 't11-owner-b@example.com', 'password-hash', now(), '{"full_name":"T11 Owner B"}');
update public.profiles set role = 'owner' where user_id = '70000000-0000-0000-0000-000000000004';
insert into public.shops (id, name, owner_user_id)
values ('71000000-0000-0000-0000-000000000002', 'T11 Shop B', '70000000-0000-0000-0000-000000000004');

insert into public.professionals (id, shop_id, name)
values ('72000000-0000-0000-0000-000000000001', current_setting('t11.shop')::uuid, 'T11 Professional');
insert into public.services (id, shop_id, name, duration_minutes, price_cents)
values ('73000000-0000-0000-0000-000000000001', current_setting('t11.shop')::uuid, 'T11 Cut', 30, 4000);
insert into public.professional_services (id, shop_id, professional_id, service_id)
values ('74000000-0000-0000-0000-000000000001', current_setting('t11.shop')::uuid, '72000000-0000-0000-0000-000000000001', '73000000-0000-0000-0000-000000000001');

-- customer
set local role authenticated;
select set_config('request.jwt.claim.sub', '70000000-0000-0000-0000-000000000002', true);
select set_config('request.jwt.claim.role', 'authenticated', true);

select is((select full_name from public.ensure_my_customer(current_setting('t11.shop')::uuid)), 'T11 Customer', 'ensure_my_customer creates the row from the profile name');
select is((select phone from public.ensure_my_customer(current_setting('t11.shop')::uuid)), '11900001111', 'phone comes from signup metadata, stored as national digits');
select is((select count(*)::int from public.customers where user_id = '70000000-0000-0000-0000-000000000002'), 1, 'ensure_my_customer is idempotent');
select is((select count(*)::int from public.consents where user_id = '70000000-0000-0000-0000-000000000002'), 2, 'terms and privacy consents recorded once each');

-- other customer cannot read consents
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub', '70000000-0000-0000-0000-000000000003', true);
select set_config('request.jwt.claim.role', 'authenticated', true);
select is((select count(*)::int from public.consents), 0, 'other users cannot read someone else''s consents');
select lives_ok($$ select public.update_my_profile('Nobody', null) $$, 'update_my_profile needs no customer row');

-- anon
reset role;
set local role anon;
select set_config('request.jwt.claim.sub', '', true);
select set_config('request.jwt.claim.role', 'anon', true);
select throws_ok($$ select public.ensure_my_customer(current_setting('t11.shop')::uuid) $$, '42501', null, 'anonymous callers cannot ensure a customer');
select throws_ok($$ select public.prepare_account_deletion() $$, '42501', null, 'anonymous callers cannot run account deletion');

-- owner
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub', '70000000-0000-0000-0000-000000000001', true);
select set_config('request.jwt.claim.role', 'authenticated', true);
select is((select user_id from public.ensure_my_customer(current_setting('t11.shop')::uuid)), '70000000-0000-0000-0000-000000000001'::uuid, 'owners can create a customer self row');
select throws_ok($$ select public.prepare_account_deletion() $$, '42501', null, 'owners cannot run account deletion');

-- the same person is also a customer of shop B (superuser: a direct insert by `authenticated` is refused by guard_account_link)
reset role;
insert into public.customers (id, shop_id, user_id, full_name, email)
values ('77000000-0000-0000-0000-000000000001', '71000000-0000-0000-0000-000000000002', '70000000-0000-0000-0000-000000000002', 'T11 Customer', 't11-customer@b.example');

-- profile update
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub', '70000000-0000-0000-0000-000000000002', true);
select set_config('request.jwt.claim.role', 'authenticated', true);
select lives_ok($$ select public.update_my_profile('T11 Renamed', '+55 11 91111-2222') $$, 'update_my_profile runs');
select is(
  (select pg_get_function_result('public.update_my_profile(text, text, text)'::regprocedure)),
  'json', 'update_my_profile answers only errors it must not raise (null on success)'
);
select is((select count(*)::int from public.customers where id = '77000000-0000-0000-0000-000000000001' and full_name = 'T11 Customer' and phone is null), 1, 'untouched');
select is((select count(*)::int from public.customers where user_id = '70000000-0000-0000-0000-000000000002' and full_name = 'T11 Renamed' and phone = '11911112222'), 1,
  'the record the person created follows the account; one they never acted on (inserted by someone else) keeps what it has');
select is((select full_name from public.profiles where user_id = '70000000-0000-0000-0000-000000000002'), 'T11 Renamed', 'update_my_profile updates the profile');
select throws_ok($$ select public.update_my_profile('T11 Renamed', 'abc') $$, 'P0017', null, 'invalid phone rejected');
select throws_ok($$ select public.update_my_profile('   ', null) $$, 'P0017', null, 'blank name rejected');

-- appointment fixture (superuser)
reset role;
insert into public.appointments (
  id, shop_id, professional_id, customer_id, professional_service_id, service_id,
  starts_at, ends_at, occupied_until, service_name_snapshot,
  service_duration_minutes_snapshot, service_price_cents_snapshot, professional_buffer_minutes_snapshot
)
select '75000000-0000-0000-0000-000000000001', shop_id, '72000000-0000-0000-0000-000000000001', id,
  '74000000-0000-0000-0000-000000000001', '73000000-0000-0000-0000-000000000001',
  now() + interval '3 days', now() + interval '3 days 30 minutes', now() + interval '3 days 30 minutes',
  'T11 Cut', 30, 4000, 0
from public.customers where user_id = '70000000-0000-0000-0000-000000000002' and shop_id = current_setting('t11.shop')::uuid;

set local role authenticated;
select set_config('request.jwt.claim.sub', '70000000-0000-0000-0000-000000000002', true);
select set_config('request.jwt.claim.role', 'authenticated', true);
select is(jsonb_array_length(public.export_my_data() -> 'appointments'), 1, 'export includes the caller''s appointments');
select throws_ok($$ select public.prepare_account_deletion() $$, 'P0018', null, 'deletion blocked while an upcoming appointment exists');

reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub', '70000000-0000-0000-0000-000000000003', true);
select set_config('request.jwt.claim.role', 'authenticated', true);
select is(jsonb_array_length(public.export_my_data() -> 'appointments'), 0, 'export never includes another user''s appointments');

-- deletion after cancelling
reset role;
update public.appointments set status = 'cancelled' where id = '75000000-0000-0000-0000-000000000001';
insert into public.recurrence_series (id, shop_id, customer_id, professional_service_id, local_start_date, local_start_time, interval_weeks)
select '76000000-0000-0000-0000-000000000001', shop_id, id, '74000000-0000-0000-0000-000000000001', current_date + 7, '10:00', 1
from public.customers where user_id = '70000000-0000-0000-0000-000000000002' and shop_id = current_setting('t11.shop')::uuid;
set local role authenticated;
select set_config('request.jwt.claim.sub', '70000000-0000-0000-0000-000000000002', true);
select set_config('request.jwt.claim.role', 'authenticated', true);
select throws_ok($$ select public.prepare_account_deletion() $$, 'P0018', null, 'deletion blocked while a recurrence series is active');

reset role;
delete from public.recurrence_series where id = '76000000-0000-0000-0000-000000000001';
set local role authenticated;
select set_config('request.jwt.claim.sub', '70000000-0000-0000-0000-000000000002', true);
select set_config('request.jwt.claim.role', 'authenticated', true);
select lives_ok($$ select public.prepare_account_deletion() $$, 'deletion allowed once nothing upcoming remains');

reset role;
select is((select full_name from public.customers where id = (select customer_id from public.appointments where id = '75000000-0000-0000-0000-000000000001')), 'Cliente removido', 'customer row anonymized');
select is((select count(*)::int from public.appointments where id = '75000000-0000-0000-0000-000000000001'), 1, 'appointment history retained');

select * from finish();
rollback;
