begin;

create extension if not exists pgtap with schema extensions;

select plan(43);

insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at)
values
  ('00000000-0000-0000-0000-000000000000', 'ca900000-0000-0000-0000-000000000001', 'authenticated', 'authenticated', 't80-owner@example.com', 'x', now()),
  ('00000000-0000-0000-0000-000000000000', 'ca900000-0000-0000-0000-000000000002', 'authenticated', 'authenticated', 't80-ana@example.com', 'x', now()),
  ('00000000-0000-0000-0000-000000000000', 'ca900000-0000-0000-0000-000000000003', 'authenticated', 'authenticated', 't80-other@example.com', 'x', now()),
  ('00000000-0000-0000-0000-000000000000', 'ca900000-0000-0000-0000-000000000004', 'authenticated', 'authenticated', 't80-customer@example.com', 'x', now());
update public.profiles set role = 'owner' where user_id in ('ca900000-0000-0000-0000-000000000001', 'ca900000-0000-0000-0000-000000000003');
update public.profiles set role = 'professional' where user_id = 'ca900000-0000-0000-0000-000000000002';
insert into public.shops (id, name, slug, owner_user_id) values
  ('caa00000-0000-0000-0000-000000000001', 'T80', 't80-a', 'ca900000-0000-0000-0000-000000000001'),
  ('caa00000-0000-0000-0000-000000000002', 'T80 other', 't80-b', 'ca900000-0000-0000-0000-000000000003');
insert into public.professionals (id, shop_id, name, user_id) values ('cab00000-0000-0000-0000-000000000001', 'caa00000-0000-0000-0000-000000000001', 'Ana', 'ca900000-0000-0000-0000-000000000002');
insert into public.services (id, shop_id, name, duration_minutes, price_cents) values ('cac00000-0000-0000-0000-000000000001', 'caa00000-0000-0000-0000-000000000001', 'Corte', 30, 4000);
insert into public.service_categories (id, shop_id, name) values ('cad00000-0000-0000-0000-000000000009', 'caa00000-0000-0000-0000-000000000002', 'Da outra');

set local role authenticated;
select set_config('request.jwt.claim.role', 'authenticated', true);
select set_config('request.jwt.claim.sub', 'ca900000-0000-0000-0000-000000000001', true);

select lives_ok($$ insert into public.service_categories (id, shop_id, name, position) values
  ('cad00000-0000-0000-0000-000000000001', 'caa00000-0000-0000-0000-000000000001', 'Cabelo', 1),
  ('cad00000-0000-0000-0000-000000000002', 'caa00000-0000-0000-0000-000000000001', 'Barba', 2),
  ('cad00000-0000-0000-0000-000000000003', 'caa00000-0000-0000-0000-000000000001', 'Da outra', 3) $$, 'the owner creates categories (a name another shop uses is fine)');
select throws_ok($$ insert into public.service_categories (shop_id, name) values ('caa00000-0000-0000-0000-000000000001', '  cabelo ') $$, '23505', null, 'a name is unique in the shop, whatever its case and spaces');
select throws_ok($$ insert into public.service_categories (shop_id, name) values ('caa00000-0000-0000-0000-000000000001', '   ') $$, '23514', null, 'a blank name is refused');
select throws_ok($$ insert into public.service_categories (shop_id, name) values ('caa00000-0000-0000-0000-000000000001', repeat('a', 41)) $$, '23514', null, 'so is one over 40 characters');
select lives_ok($$ update public.service_categories set name = 'Cabelos' where id = 'cad00000-0000-0000-0000-000000000001' $$, 'the owner renames');
select throws_ok($$ insert into public.service_categories (shop_id, name) values ('caa00000-0000-0000-0000-000000000002', 'Intrusa') $$, '42501', null, 'but cannot add to another shop');
select lives_ok($$ select public.set_service_categories('cac00000-0000-0000-0000-000000000001', array['cad00000-0000-0000-0000-000000000001', 'cad00000-0000-0000-0000-000000000002']::uuid[]) $$, 'a service takes several categories of its shop');
select is((select count(*)::int from public.service_category_links where service_id = 'cac00000-0000-0000-0000-000000000001'), 2, 'one link each');
select lives_ok($$ select public.set_service_categories('cac00000-0000-0000-0000-000000000001', array['cad00000-0000-0000-0000-000000000002', 'cad00000-0000-0000-0000-000000000003']::uuid[]) $$, 'setting them again replaces the list');
select is((select string_agg(category_id::text, ',' order by category_id) from public.service_category_links where service_id = 'cac00000-0000-0000-0000-000000000001'), 'cad00000-0000-0000-0000-000000000002,cad00000-0000-0000-0000-000000000003', 'exactly the new ones');
select throws_ok($$ select public.set_service_categories('cac00000-0000-0000-0000-000000000001', array['cad00000-0000-0000-0000-000000000009']::uuid[]) $$, '23503', null, 'never a category of another shop');
select is((select count(*)::int from public.service_category_links where service_id = 'cac00000-0000-0000-0000-000000000001'), 2, 'and the failed call changed nothing');
select throws_ok($$ insert into public.service_category_links (shop_id, service_id, category_id) values ('caa00000-0000-0000-0000-000000000001', 'cac00000-0000-0000-0000-000000000001', 'cad00000-0000-0000-0000-000000000002') $$, '23505', null, 'a pair exists once');
select throws_ok($$ insert into public.service_category_links (shop_id, service_id, category_id) values ('caa00000-0000-0000-0000-000000000002', 'cac00000-0000-0000-0000-000000000001', 'cad00000-0000-0000-0000-000000000009') $$, '42501', null, 'the owner cannot link inside another shop');
select lives_ok($$ select public.reorder_service_categories('caa00000-0000-0000-0000-000000000001', array['cad00000-0000-0000-0000-000000000003', 'cad00000-0000-0000-0000-000000000001', 'cad00000-0000-0000-0000-000000000002']::uuid[]) $$, 'the owner reorders');
select is((select string_agg(name, ',' order by position) from public.service_categories where shop_id = 'caa00000-0000-0000-0000-000000000001'), 'Da outra,Cabelos,Barba', 'in the order given');

select set_config('request.jwt.claim.sub', 'ca900000-0000-0000-0000-000000000003', true);
select lives_ok($$ select public.reorder_service_categories('caa00000-0000-0000-0000-000000000001', array['cad00000-0000-0000-0000-000000000002', 'cad00000-0000-0000-0000-000000000001']::uuid[]) $$, 'another owner''s call is not an error');
select is((select string_agg(name, ',' order by position) from public.service_categories where shop_id = 'caa00000-0000-0000-0000-000000000001'), 'Da outra,Cabelos,Barba', 'but changes nothing');
update public.service_categories set name = 'Tomada' where shop_id = 'caa00000-0000-0000-0000-000000000001';
delete from public.service_categories where shop_id = 'caa00000-0000-0000-0000-000000000001';
select is((select string_agg(name, ',' order by position) from public.service_categories where shop_id = 'caa00000-0000-0000-0000-000000000001'), 'Da outra,Cabelos,Barba', 'nor can they rename or delete');
select lives_ok($$ select public.set_service_categories('cac00000-0000-0000-0000-000000000001', array[]::uuid[]) $$, 'clearing another shop''s service is not an error');
select is((select count(*)::int from public.service_category_links where service_id = 'cac00000-0000-0000-0000-000000000001'), 2, 'but removes nothing');
select throws_ok($$ select public.set_service_categories('cac00000-0000-0000-0000-000000000001', array['cad00000-0000-0000-0000-000000000001']::uuid[]) $$, '42501', null, 'and they cannot add a link there');

select set_config('request.jwt.claim.sub', 'ca900000-0000-0000-0000-000000000002', true);
select is((select count(*)::int from public.service_categories where shop_id = 'caa00000-0000-0000-0000-000000000001'), 3, 'a professional reads them');
select is((select count(*)::int from public.service_category_links where service_id = 'cac00000-0000-0000-0000-000000000001'), 2, 'and the links');
delete from public.service_category_links where service_id = 'cac00000-0000-0000-0000-000000000001';
select is((select count(*)::int from public.service_category_links where service_id = 'cac00000-0000-0000-0000-000000000001'), 2, 'but cannot remove a link');
select throws_ok($$ insert into public.service_categories (shop_id, name) values ('caa00000-0000-0000-0000-000000000001', 'Nova') $$, '42501', null, 'and cannot add');
delete from public.service_categories where shop_id = 'caa00000-0000-0000-0000-000000000001';
select is((select count(*)::int from public.service_categories where shop_id = 'caa00000-0000-0000-0000-000000000001'), 3, 'nor delete');

select set_config('request.jwt.claim.sub', 'ca900000-0000-0000-0000-000000000004', true);
select is((select count(*)::int from public.service_categories where shop_id = 'caa00000-0000-0000-0000-000000000001'), 3, 'a customer reads them');
select throws_ok($$ insert into public.service_category_links (shop_id, service_id, category_id) values ('caa00000-0000-0000-0000-000000000001', 'cac00000-0000-0000-0000-000000000001', 'cad00000-0000-0000-0000-000000000001') $$, '42501', null, 'and cannot link');
select throws_ok($$ insert into public.service_categories (shop_id, name) values ('caa00000-0000-0000-0000-000000000001', 'Nova') $$, '42501', null, 'and cannot add');
update public.service_categories set name = 'Tomada' where shop_id = 'caa00000-0000-0000-0000-000000000001';
select is((select count(*)::int from public.service_categories where name = 'Tomada'), 0, 'nor rename');
reset role;

set local role anon;
select set_config('request.jwt.claim.role', 'anon', true);
select set_config('request.jwt.claim.sub', '', true);
select is((select count(*)::int from public.service_categories where shop_id = 'caa00000-0000-0000-0000-000000000001'), 3, 'anyone reads them, as they read services');
select is((select count(*)::int from public.service_category_links where service_id = 'cac00000-0000-0000-0000-000000000001'), 2, 'and the links');
select throws_ok($$ delete from public.service_category_links $$, '42501', null, 'anon cannot remove links');
select throws_ok($$ select public.set_service_categories('cac00000-0000-0000-0000-000000000001', array[]::uuid[]) $$, '42501', null, 'nor set them');
select throws_ok($$ insert into public.service_categories (shop_id, name) values ('caa00000-0000-0000-0000-000000000001', 'Nova') $$, '42501', null, 'anon cannot add');
select throws_ok($$ select public.reorder_service_categories('caa00000-0000-0000-0000-000000000001', array[]::uuid[]) $$, '42501', null, 'nor reorder');
reset role;

set local role authenticated;
select set_config('request.jwt.claim.role', 'authenticated', true);
select set_config('request.jwt.claim.sub', 'ca900000-0000-0000-0000-000000000001', true);
select lives_ok($$ delete from public.service_categories where id = 'cad00000-0000-0000-0000-000000000002' $$, 'the owner deletes a category that is in use');
select is((select string_agg(category_id::text, ',') from public.service_category_links where service_id = 'cac00000-0000-0000-0000-000000000001'), 'cad00000-0000-0000-0000-000000000003', 'only its link goes: the service keeps the other category');
select is((select count(*)::int from public.services where id = 'cac00000-0000-0000-0000-000000000001'), 1, 'and the service stays');
reset role;
delete from public.services where id = 'cac00000-0000-0000-0000-000000000001';
select is((select count(*)::int from public.service_category_links where service_id = 'cac00000-0000-0000-0000-000000000001'), 0, 'deleting a service removes its links');
select is((select count(*)::int from public.service_categories where id = 'cad00000-0000-0000-0000-000000000003'), 1, 'and keeps the category');
set local role authenticated;
reset role;
select is((select count(*)::int from public.service_categories where shop_id = 'caa00000-0000-0000-0000-000000000002'), 1, 'the other shop was never touched');

select * from finish();
rollback;
