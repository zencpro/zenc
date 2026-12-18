begin;

create extension if not exists pgtap with schema extensions;

select no_plan();
-- The storage service deletes with this set; without it a trigger refuses every direct delete and the policies would never be reached.
set local storage.allow_delete_query = 'true';

create function pg_temp.u(n integer) returns uuid language sql as $$ select ('94000000-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid $$;
create function pg_temp.as_user(who uuid) returns void language sql as $$
  select set_config('role', 'authenticated', true), set_config('request.jwt.claim.role', 'authenticated', true), set_config('request.jwt.claim.sub', who::text, true)
$$;
-- Runs as the current role; answers 'ok:<rows>' or the SQLSTATE.
create function pg_temp.run(sql text) returns text language plpgsql as $$
declare n integer;
begin execute sql; get diagnostics n = row_count; return 'ok:' || n; exception when others then return sqlstate; end $$;

-- 1 owner, 2 partner, 3 professional, 4 customer, 5 owner of another shop.
insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, last_sign_in_at, created_at, updated_at,
  confirmation_token, recovery_token, email_change, email_change_token_new, email_change_token_current, phone_change, phone_change_token, reauthentication_token)
select '00000000-0000-0000-0000-000000000000', pg_temp.u(n), 'authenticated', 'authenticated', 't94-' || n || '@example.com', 'x', now(), now(), now(), now(), '', '', '', '', '', '', '', ''
from generate_series(1, 5) n;
update public.profiles set role = 'owner' where user_id in (pg_temp.u(1), pg_temp.u(2), pg_temp.u(5));
update public.profiles set role = 'professional' where user_id = pg_temp.u(3);
insert into public.shops (id, name, slug, owner_user_id, timezone, setup_completed_at) values
  ('94100000-0000-0000-0000-000000000001', 'Shop A', 't94-a', pg_temp.u(1), 'America/Sao_Paulo', now()),
  ('94100000-0000-0000-0000-000000000002', 'Shop B', 't94-b', pg_temp.u(5), 'America/Sao_Paulo', now());
insert into public.shop_members (shop_id, user_id, role) values ('94100000-0000-0000-0000-000000000001', pg_temp.u(2), 'partner') on conflict do nothing;

\set mine '''94100000-0000-0000-0000-000000000001'''
\set other '''94100000-0000-0000-0000-000000000002'''
create function pg_temp.patch(set_clause text, shop uuid default '94100000-0000-0000-0000-000000000001') returns text language sql as $$
  select pg_temp.run(format('update public.shops set %s where id = %L', set_clause, shop))
$$;
create function pg_temp.upload(path text) returns text language sql as $$
  select pg_temp.run(format('insert into storage.objects (bucket_id, name) values (%L, %L)', 'shop-photos', path))
$$;
create function pg_temp.touch(what text) returns text language sql as $$
  select pg_temp.run(case what
    when 'update' then $q$update storage.objects set name = name where bucket_id = 'shop-photos' and name = '94100000-0000-0000-0000-000000000001/cover-1.jpg'$q$
    else $q$delete from storage.objects where bucket_id = 'shop-photos' and name = '94100000-0000-0000-0000-000000000001/cover-1.jpg'$q$ end)
$$;
create function pg_temp.listed(shop uuid) returns boolean language sql security definer as $$ select public.is_shop_listed(s) from public.shops s where s.id = shop $$;

select is((select public from storage.buckets where id = 'shop-photos'), true, 'the bucket is public');
select is((select file_size_limit::int from storage.buckets where id = 'shop-photos'), 2097152, 'with a 2 MB limit');
select is((select array_to_string(allowed_mime_types, ',') from storage.buckets where id = 'shop-photos'), 'image/jpeg,image/png,image/webp', 'for images only');
select is((select hub_visible from public.shops where id = :mine), true, 'shops are visible in the hub by default');

select pg_temp.as_user(pg_temp.u(1));
select is(pg_temp.patch($$name = 'New name', description = 'About us', categories = '{barber,nails}', hub_visible = false$$), 'ok:1', 'the owner edits the profile');
select is(pg_temp.patch($$cover_path = '94100000-0000-0000-0000-000000000001/cover-1.jpg', cover_thumb_path = '94100000-0000-0000-0000-000000000001/cover-thumb-1.jpg', logo_path = '94100000-0000-0000-0000-000000000001/logo-1.jpg'$$), 'ok:1', 'and its photos');
select is(pg_temp.patch($$description = repeat('a', 301)$$), '23514', 'a description over 300 characters is refused');
select is(pg_temp.patch($$categories = '{barber,pets}'$$), '23514', 'an unknown category is refused');
select is(pg_temp.patch($$name = repeat('a', 81)$$), '23514', 'a name over 80 characters is refused');
select is(pg_temp.patch($$cover_path = '94100000-0000-0000-0000-000000000002/cover-1.jpg'$$), '23514', 'a photo of another shop is refused');
select is(pg_temp.patch($$slug = 'other-slug'$$), '42501', 'the slug cannot be changed');
select is(pg_temp.patch($$name = 'x'$$, :other), 'ok:0', 'another shop is out of reach');
select is(pg_temp.upload('94100000-0000-0000-0000-000000000001/cover-1.jpg'), 'ok:1', 'the owner uploads into their folder');
select is(pg_temp.upload('94100000-0000-0000-0000-000000000002/cover-1.jpg'), '42501', 'not into another shop''s folder');
select is(pg_temp.upload('not-a-uuid/cover-1.jpg'), '42501', 'nor into a folder that is no shop');

select pg_temp.as_user(pg_temp.u(2));
select is(pg_temp.patch($$description = 'By the partner', categories = '{spa}'$$), 'ok:1', 'a partner edits too');
select is(pg_temp.upload('94100000-0000-0000-0000-000000000001/logo-2.jpg'), 'ok:1', 'and uploads');

select pg_temp.as_user(pg_temp.u(3));
select is(pg_temp.patch($$description = 'x'$$), 'ok:0', 'a professional cannot edit');
select is(pg_temp.upload('94100000-0000-0000-0000-000000000001/cover-9.jpg'), '42501', 'nor upload');
select is(pg_temp.touch('update'), 'ok:0', 'nor replace a file');
select is(pg_temp.touch('delete'), 'ok:0', 'nor delete one');
select pg_temp.as_user(pg_temp.u(1));
select is(pg_temp.touch('update'), 'ok:1', 'the owner replaces a file');
select is(pg_temp.touch('delete'), 'ok:1', 'and deletes it');
reset role;
set local role anon;
select is(pg_temp.upload('94100000-0000-0000-0000-000000000001/cover-8.jpg'), '42501', 'visitors cannot upload');
reset role;
select pg_temp.as_user(pg_temp.u(4));
select is(pg_temp.patch($$description = 'x'$$), 'ok:0', 'a customer cannot edit');
select is(pg_temp.upload('94100000-0000-0000-0000-000000000001/cover-9.jpg'), '42501', 'nor upload');

reset role;
set local role anon;
select is((select description from public.shops where id = :mine), 'By the partner', 'visitors read the profile');
select is(pg_temp.patch($$description = 'x'$$), '42501', 'visitors cannot edit');
reset role;

-- Listed: setup done, a cover, a category and the switch on.
update public.shops set hub_visible = true, categories = '{barber}', cover_path = id::text || '/cover-1.jpg' where id = :mine;
select is(pg_temp.listed(:mine), true, 'listed when everything is there');
update public.shops set hub_visible = false where id = :mine;
select is(pg_temp.listed(:mine), false, 'not with the switch off');
update public.shops set hub_visible = true, cover_path = null where id = :mine;
select is(pg_temp.listed(:mine), false, 'not without a cover');
update public.shops set cover_path = id::text || '/cover-1.jpg', categories = '{}' where id = :mine;
select is(pg_temp.listed(:mine), false, 'not without a category');
update public.shops set categories = '{barber}', setup_completed_at = null where id = :mine;
select is(pg_temp.listed(:mine), false, 'not before the setup is finished');

select * from finish();
rollback;
