begin;

create extension if not exists pgtap with schema extensions;

select no_plan();

create function pg_temp.u(n integer) returns uuid language sql as $$ select ('96000000-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid $$;
create function pg_temp.id(kind integer, n integer) returns uuid language sql as $$ select ('96' || kind || '00000-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid $$;
create function pg_temp.as_user(who uuid) returns void language sql as $$
  select set_config('role', 'authenticated', true), set_config('request.jwt.claim.role', 'authenticated', true), set_config('request.jwt.claim.sub', who::text, true)
$$;
create function pg_temp.run(sql text) returns text language plpgsql as $$
declare n integer;
begin execute sql; get diagnostics n = row_count; return 'ok:' || n; exception when others then return sqlstate; end $$;
create function pg_temp.signup(n integer, meta jsonb default '{}') returns void language sql as $$
  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, last_sign_in_at, created_at, updated_at, raw_user_meta_data,
    confirmation_token, recovery_token, email_change, email_change_token_new, email_change_token_current, phone_change, phone_change_token, reauthentication_token)
  values ('00000000-0000-0000-0000-000000000000', pg_temp.u(n), 'authenticated', 'authenticated', 't96-' || n || '@example.com', 'x', now(), now(), now(), now(), meta, '', '', '', '', '', '', '', '')
$$;

-- 1, 2 owners; 4 has records in both shops, 5 has none.
select pg_temp.signup(1), pg_temp.signup(2), pg_temp.signup(4, '{"phone":"81 95555-0004"}'), pg_temp.signup(5);
update public.profiles set role = 'owner' where user_id in (pg_temp.u(1), pg_temp.u(2));
insert into public.shops (id, name, slug, owner_user_id, timezone, setup_completed_at)
select pg_temp.id(1, n), 'Shop ' || n, 't96-' || n, pg_temp.u(n), 'America/Sao_Paulo', now() from generate_series(1, 2) n;
insert into public.services (id, shop_id, name, duration_minutes, price_cents) select pg_temp.id(4, n), pg_temp.id(1, n), 'Cut', 30, 1000 from generate_series(1, 2) n;
insert into public.professionals (id, shop_id, name) select pg_temp.id(2, n), pg_temp.id(1, n), 'P' || n from generate_series(1, 2) n;
insert into public.professional_services (id, shop_id, professional_id, service_id) select pg_temp.id(5, n), pg_temp.id(1, n), pg_temp.id(2, n), pg_temp.id(4, n) from generate_series(1, 2) n;
insert into public.customers (id, shop_id, user_id, full_name) select pg_temp.id(3, n), pg_temp.id(1, n), pg_temp.u(4), 'C' from generate_series(1, 2) n;
insert into public.packages (id, shop_id, name, price_cents) select pg_temp.id(6, n), pg_temp.id(1, n), 'Pack ' || n, 5000 from generate_series(1, 2) n;
insert into public.package_items (package_id, shop_id, service_id, quantity) select pg_temp.id(6, n), pg_temp.id(1, n), pg_temp.id(4, n), 2 from generate_series(1, 2) n;
insert into public.customer_packages (shop_id, customer_id, package_id, name, price_cents, status, paid_at)
select pg_temp.id(1, n), pg_temp.id(3, n), pg_temp.id(6, n), 'Pack ' || n, 5000, 'active', now() from generate_series(1, 2) n;
insert into public.recurrence_requests (shop_id, customer_id, professional_id, professional_service_id, interval_weeks, local_start_date, local_start_time)
select pg_temp.id(1, n), pg_temp.id(3, n), pg_temp.id(2, n), pg_temp.id(5, n), 1, current_date + 7, '10:00' from generate_series(1, 2) n;

-- Signup with a number another account holds.
select pg_temp.signup(6, '{"phone":"81955550004"}');
select is((select phone_taken from public.profiles where user_id = pg_temp.u(6)), true, 'the second account is marked');
select is((select phone_taken from public.profiles where user_id = pg_temp.u(4)), false, 'the first is not');

select pg_temp.as_user(pg_temp.u(4));
select is((select string_agg(shop_name || '/' || shop_slug || '/' || coalesce(paid_at::text, '-'), ',' order by shop_name) from public.list_customer_packages()), 'Shop 1/t96-1/-,Shop 2/t96-2/-', 'the customer''s packages of every business, never the payment');
select is((select count(*)::int from public.list_customer_packages(pg_temp.id(1, 1))), 1, 'the old call for one business still answers');
select is((select public.get_customer_package((select id from public.list_customer_packages(pg_temp.id(1, 2)))) ->> 'shop_slug'), 't96-2', 'the package names its business');
select is((select public.get_customer_package((select id from public.list_customer_packages(pg_temp.id(1, 2)))) ->> 'shop_timezone'), 'America/Sao_Paulo', 'and its time zone');
select is((select string_agg(shop_name, ',' order by shop_name) from public.list_my_recurrence_requests()), 'Shop 1,Shop 2', 'plan requests of every business, named');
select is((select count(*)::int from public.list_my_recurrence_requests(pg_temp.id(1, 1))), 1, 'and of one, as before');

select pg_temp.as_user(pg_temp.u(5));
select is((select count(*)::int from public.list_customer_packages()), 0, 'another account sees none of them');
select is((select count(*)::int from public.list_my_recurrence_requests()), 0, 'nor the requests');
select is((select count(*)::int from public.list_active_packages(pg_temp.id(1, 1))), 1, 'someone with no record yet sees what a business offers');
select is((select count(*)::int from public.customers where user_id = pg_temp.u(5)), 0, 'and looking creates none');

select pg_temp.as_user(pg_temp.u(1));
select is((select count(*)::int from public.list_customer_packages(pg_temp.id(1, 1))), 1, 'the owner lists the business as before');
select is((select count(*)::int from public.list_customer_packages(pg_temp.id(1, 2))), 0, 'not another business');
select is((select count(*)::int from public.list_customer_packages()), 0, 'and no business means only one''s own records');

select pg_temp.as_user(pg_temp.u(6));
select is(pg_temp.run($$select public.update_my_profile('Seis', null)$$), 'ok:1', 'saving without a phone');
select is((select phone_taken from public.profiles where user_id = pg_temp.u(6)), true, 'keeps the notice');
select public.update_my_profile('Seis', '81955550006');
select is((select phone_taken from public.profiles where user_id = pg_temp.u(6)), false, 'saving a phone ends it');

reset role;
set local role anon;
select is(pg_temp.run('select * from public.list_customer_packages()'), '42501', 'a visitor lists no packages');
select is(pg_temp.run('select * from public.list_my_recurrence_requests()'), '42501', 'no requests');
select is(pg_temp.run(format('select * from public.list_active_packages(%L)', pg_temp.id(1, 1))), '42501', 'no catalogue through this call');

-- What the app's appointment query embeds: the customer must be able to read the business and the professional of their own items.
reset role;
insert into public.appointments (shop_id, customer_id, professional_id, professional_service_id, service_id, service_name_snapshot, service_price_cents_snapshot, service_duration_minutes_snapshot, professional_buffer_minutes_snapshot, starts_at, ends_at, occupied_until, status, source)
select pg_temp.id(1, n), pg_temp.id(3, n), pg_temp.id(2, n), pg_temp.id(5, n), pg_temp.id(4, n), 'Cut', 1000, 30, 0, now() + n * interval '1 day', now() + n * interval '1 day' + interval '30 minutes', now() + n * interval '1 day' + interval '30 minutes', 'scheduled', 'customer' from generate_series(1, 2) n;
select pg_temp.as_user(pg_temp.u(4));
select is((select string_agg(s.name || '/' || s.slug || '/' || s.timezone || '/' || s.self_booking_enabled || '/' || p.name, ',' order by s.name)
  from public.appointments a
  join (select id, name, slug, phone, whatsapp, self_booking_enabled, timezone, address_cep, address_street, address_number, address_complement, address_district, address_city, address_state, address_city_ibge from public.shops) s on s.id = a.shop_id
  join (select id, name from public.professionals) p on p.id = a.professional_id), 'Shop 1/t96-1/America/Sao_Paulo/true/P1,Shop 2/t96-2/America/Sao_Paulo/true/P2', 'the customer reads each item''s business and professional');

select * from finish();
rollback;
