begin;

create extension if not exists pgtap with schema extensions;

select no_plan();

insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at)
select '00000000-0000-0000-0000-000000000000', ('8b900000-0000-0000-0000-00000000000' || n)::uuid, 'authenticated', 'authenticated', 't84-' || n || '@example.com', 'x', now()
from generate_series(1, 4) n;
-- 1 owner, 2 a professional who is also a customer elsewhere, 3 a plain professional who sold a package, 4 a plain customer.
update public.profiles set role = 'owner' where user_id = '8b900000-0000-0000-0000-000000000001';
update public.profiles set role = 'professional' where user_id in ('8b900000-0000-0000-0000-000000000002', '8b900000-0000-0000-0000-000000000003');
insert into public.shops (id, name, slug, owner_user_id, timezone) values
  ('8ba00000-0000-0000-0000-000000000001', 'T84', 't84-a', '8b900000-0000-0000-0000-000000000001', 'America/Sao_Paulo');
insert into public.professionals (id, shop_id, user_id, name) values
  ('8bb00000-0000-0000-0000-000000000002', '8ba00000-0000-0000-0000-000000000001', '8b900000-0000-0000-0000-000000000002', 'Both'),
  ('8bb00000-0000-0000-0000-000000000003', '8ba00000-0000-0000-0000-000000000001', '8b900000-0000-0000-0000-000000000003', 'Seller');
insert into public.customers (id, shop_id, user_id, full_name, email, phone) values
  ('8bc00000-0000-0000-0000-000000000002', '8ba00000-0000-0000-0000-000000000001', '8b900000-0000-0000-0000-000000000002', 'Both Client', 't84-2@example.com', '11999990000'),
  ('8bc00000-0000-0000-0000-000000000004', '8ba00000-0000-0000-0000-000000000001', '8b900000-0000-0000-0000-000000000004', 'Plain Client', 't84-4@example.com', null);
insert into public.services (id, shop_id, name, duration_minutes, price_cents) values ('8bd00000-0000-0000-0000-000000000001', '8ba00000-0000-0000-0000-000000000001', 'Cut', 30, 10000);
delete from public.professional_services where shop_id = '8ba00000-0000-0000-0000-000000000001';
insert into public.professional_services (id, shop_id, professional_id, service_id) values ('8be00000-0000-0000-0000-000000000003', '8ba00000-0000-0000-0000-000000000001', '8bb00000-0000-0000-0000-000000000003', '8bd00000-0000-0000-0000-000000000001');
-- The professional-and-customer has a visit booked as a customer.
insert into public.appointments (
  id, shop_id, professional_id, customer_id, professional_service_id, service_id, starts_at, ends_at, occupied_until, status,
  service_name_snapshot, service_duration_minutes_snapshot, service_price_cents_snapshot, professional_buffer_minutes_snapshot)
values ('8bf00000-0000-0000-0000-000000000001', '8ba00000-0000-0000-0000-000000000001', '8bb00000-0000-0000-0000-000000000003', '8bc00000-0000-0000-0000-000000000002',
  '8be00000-0000-0000-0000-000000000003', '8bd00000-0000-0000-0000-000000000001', now() + interval '5 days', now() + interval '5 days 30 minutes', now() + interval '5 days 30 minutes', 'scheduled', 'Cut', 30, 10000, 0);

create function pg_temp.as_user(who uuid) returns void language sql as $$
  select set_config('role', 'authenticated', true), set_config('request.jwt.claim.role', 'authenticated', true), set_config('request.jwt.claim.sub', who::text, true)
$$;

select pg_temp.as_user('8b900000-0000-0000-0000-000000000001');
select throws_ok($$ select public.prepare_account_deletion() $$, '42501', null, 'an owner still cannot delete the account');
select pg_temp.as_user('8b900000-0000-0000-0000-000000000002');
select throws_ok($$ select public.prepare_account_deletion() $$, 'P0018', null, 'a professional with a visit booked as a customer is told first');
reset role;
select is((select active from public.professionals where id = '8bb00000-0000-0000-0000-000000000002'), true, 'and nothing was touched');

update public.appointments set status = 'cancelled' where id = '8bf00000-0000-0000-0000-000000000001';
select pg_temp.as_user('8b900000-0000-0000-0000-000000000002');
select lives_ok($$ select public.prepare_account_deletion() $$, 'with nothing ahead they can');
reset role;
select results_eq($$ select name, user_id, active from public.professionals where id = '8bb00000-0000-0000-0000-000000000002' $$,
  $$ values ('Profissional removido', null::uuid, false) $$, 'the professional side is released');
select results_eq($$ select full_name, email, phone, user_id, active from public.customers where id = '8bc00000-0000-0000-0000-000000000002' $$,
  $$ values ('Cliente removido', null::text, null::text, null::uuid, false) $$, 'and the customer side is anonymised');

select pg_temp.as_user('8b900000-0000-0000-0000-000000000004');
select lives_ok($$ select public.prepare_account_deletion() $$, 'a plain customer, as before');
reset role;
select is((select full_name from public.customers where id = '8bc00000-0000-0000-0000-000000000004'), 'Cliente removido', 'anonymised');

-- Someone who sold or closed a package can still be deleted: the package stays, without their name.
insert into public.customer_packages (id, shop_id, customer_id, name, price_cents, sold_by_user_id, ended_by, ended_at)
values ('8b100000-0000-0000-0000-000000000001', '8ba00000-0000-0000-0000-000000000001', '8bc00000-0000-0000-0000-000000000004', 'Pack', 5000,
  '8b900000-0000-0000-0000-000000000003', '8b900000-0000-0000-0000-000000000003', now());
select pg_temp.as_user('8b900000-0000-0000-0000-000000000003');
select lives_ok($$ select public.prepare_account_deletion() $$, 'the seller prepares');
reset role;
select lives_ok($$ delete from auth.users where id = '8b900000-0000-0000-0000-000000000003' $$, 'and the account is deleted');
select results_eq($$ select sold_by_user_id, ended_by from public.customer_packages where id = '8b100000-0000-0000-0000-000000000001' $$,
  $$ values (null::uuid, null::uuid) $$, 'the package stays');

select * from finish();
rollback;
