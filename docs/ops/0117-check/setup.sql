create schema if not exists t117;
create extension if not exists pgtap with schema extensions;


create or replace function t117.u(n integer) returns uuid language sql as $$ select ('97000000-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid $$;
create or replace function t117.id(kind integer, n integer) returns uuid language sql as $$ select ('97' || kind || '00000-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid $$;
create or replace function t117.as_user(who uuid) returns void language sql as $$
  select set_config('role', 'authenticated', true), set_config('request.jwt.claim.role', 'authenticated', true), set_config('request.jwt.claim.sub', who::text, true)
$$;
create or replace function t117.run(sql text) returns text language plpgsql as $$
declare n integer;
begin execute sql; get diagnostics n = row_count; return 'ok:' || n; exception when others then return sqlstate; end $$;
create or replace function t117.signup(n integer, phone text default null, confirmed boolean default true) returns void language sql as $$
  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, last_sign_in_at, created_at, updated_at, raw_user_meta_data,
    confirmation_token, recovery_token, email_change, email_change_token_new, email_change_token_current, phone_change, phone_change_token, reauthentication_token)
  values ('00000000-0000-0000-0000-000000000000', t117.u(n), 'authenticated', 'authenticated', 't97-' || n || '@example.com', 'x', case when confirmed then now() end, now(), now(), now(),
    jsonb_strip_nulls(jsonb_build_object('phone', phone, 'full_name', 'Account ' || n || ' Surname', 'nickname', 'Typed')), '', '', '', '', '', '', '', '')
$$;
-- A record only the shop knows.
create or replace function t117.walkin(shop integer, n integer, phone text default null, email text default null) returns uuid language sql as $$
  insert into public.customers (id, shop_id, full_name, phone, email) values (t117.id(3, n), t117.id(1, shop), 'Typed ' || n, phone, email) returning id
$$;
-- A booking by the shop (any time on a 5-minute mark, confirmed over blockers).
create or replace function t117.book(shop integer, cust uuid, days integer, source public.appointment_source default 'owner') returns uuid language sql as $$
  select id from public.book_appointment(t117.id(5, shop), cust, date_trunc('hour', now()) + days * interval '1 day', source, null, null, null, source <> 'customer')
$$;
create or replace function t117.rec(cust uuid) returns public.customers language sql security definer as $$ select * from public.customers where id = cust $$;
create or replace function t117.of_appt(appt uuid) returns public.customers language sql security definer as $$ select c.* from public.customers c join public.appointments a on a.customer_id = c.id where a.id = appt $$;
create or replace function t117.links(cust uuid) returns text language sql security definer as $$
  select string_agg(matched_by || case when confirmed_at is null then '' else ':confirmed' end || coalesce(':' || ended_reason, ''), ',' order by id) from public.customer_links where customer_id = cust
$$;

update public.app_settings set email_claim_enabled = true;
insert into public.app_settings (email_claim_enabled) select true where not exists (select 1 from public.app_settings);

-- 1, 2 own the shops.
select t117.signup(1), t117.signup(2);
update public.profiles set role = 'owner' where user_id in (t117.u(1), t117.u(2));
insert into public.shops (id, name, slug, owner_user_id, timezone, setup_completed_at)
select t117.id(1, n), 'Shop ' || n, 't97-' || n, t117.u(n), 'America/Sao_Paulo', now() from generate_series(1, 2) n;
insert into public.services (id, shop_id, name, duration_minutes, price_cents) select t117.id(4, n), t117.id(1, n), 'Cut', 30, 1000 from generate_series(1, 2) n;
insert into public.professionals (id, shop_id, name) select t117.id(2, n), t117.id(1, n), 'P' || n from generate_series(1, 2) n;
insert into public.professional_services (id, shop_id, professional_id, service_id) select t117.id(5, n), t117.id(1, n), t117.id(2, n), t117.id(4, n) from generate_series(1, 2) n;
insert into public.packages (id, shop_id, name, price_cents) select t117.id(6, n), t117.id(1, n), 'Pack ' || n, 5000 from generate_series(1, 2) n;
insert into public.package_items (package_id, shop_id, service_id, quantity) select t117.id(6, n), t117.id(1, n), t117.id(4, n), 3 from generate_series(1, 2) n;
insert into public.recurrence_plans (shop_id, service_id, interval_weeks, name, price_cents) select t117.id(1, n), t117.id(4, n), 1, 'Weekly', 900 from generate_series(1, 2) n;

grant usage on schema t117 to authenticated;
-- 1: two bookings of one new walk-in. 2: a claim during a booking. 3: a booking during a merge. 4: two phone changes.
select t117.signup(10, '81911110010'), t117.signup(11, '81911110011'), t117.signup(12, '81911110012'), t117.signup(13);
select t117.walkin(1, 1, '81911110010'), t117.walkin(1, 2, '81911110011'), t117.walkin(1, 3, '81911110012');
insert into public.customers (id, shop_id, user_id, full_name, phone, confirmed_at) values (t117.id(3, 30), t117.id(1, 1), t117.u(12), 'Own', '81911110012', now());
insert into public.appointments (shop_id, professional_id, customer_id, professional_service_id, service_id, starts_at, ends_at, occupied_until, status, source, service_name_snapshot, service_duration_minutes_snapshot, service_price_cents_snapshot, professional_buffer_minutes_snapshot)
values (t117.id(1, 1), t117.id(2, 1), t117.id(3, 30), t117.id(5, 1), t117.id(4, 1), now() - interval '3 days', now() - interval '3 days' + interval '30 minutes', now() - interval '3 days' + interval '30 minutes', 'completed', 'customer', 'Cut', 30, 1000, 0);
