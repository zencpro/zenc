-- Local-only second business (not part of seed.sql), to test one customer in two businesses. Recreate after `supabase db reset` with:
--   docker exec -i supabase_db_zenc psql -U postgres -d postgres < supabase/dev-second-shop.sql
-- Address: http://studio-norte.localhost:8081 (or ?shop=studio-norte). Login: owner2@teste.com / owner1234. Idempotent. With hours (every day 09-18), one professional and one service, so it can be booked.
begin;
insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
  confirmation_token, recovery_token, email_change, email_change_token_new, email_change_token_current, phone_change, phone_change_token, reauthentication_token)
values ('00000000-0000-0000-0000-000000000000', 'a0000000-0000-0000-0000-000000000020', 'authenticated', 'authenticated', 'owner2@teste.com',
  extensions.crypt('owner1234', extensions.gen_salt('bf')), now(), '{"provider":"email","providers":["email"]}', '{"full_name":"Dona Norte"}', now(), now(), '', '', '', '', '', '', '', '')
on conflict (id) do nothing;
insert into auth.identities (id, user_id, provider_id, provider, identity_data, last_sign_in_at, created_at, updated_at)
values (gen_random_uuid(), 'a0000000-0000-0000-0000-000000000020', 'a0000000-0000-0000-0000-000000000020', 'email',
  '{"sub":"a0000000-0000-0000-0000-000000000020","email":"owner2@teste.com","email_verified":true}', now(), now(), now())
on conflict (provider_id, provider) do nothing;
update public.profiles set role = 'owner', full_name = 'Dona Norte' where user_id = 'a0000000-0000-0000-0000-000000000020';
insert into public.shops (id, name, slug, owner_user_id, setup_completed_at)
values ('a1000000-0000-0000-0000-000000000002', 'Studio Norte', 'studio-norte', 'a0000000-0000-0000-0000-000000000020', null)
on conflict (id) do nothing;
update public.shops set whatsapp = '81999990000', address_cep = '50030230', address_street = 'Cais do Apolo', address_number = '10', address_district = 'Recife',
  address_city = 'Recife', address_state = 'PE', address_city_ibge = '2611606', setup_completed_at = coalesce(setup_completed_at, now())
where id = 'a1000000-0000-0000-0000-000000000002';
insert into public.shop_hours (shop_id, weekday, start_time, end_time)
select 'a1000000-0000-0000-0000-000000000002', d, '09:00', '18:00' from generate_series(1, 7) d
where not exists (select 1 from public.shop_hours h where h.shop_id = 'a1000000-0000-0000-0000-000000000002' and h.weekday = d);
insert into public.professionals (id, shop_id, name) values ('a2000000-0000-0000-0000-0000000000b1', 'a1000000-0000-0000-0000-000000000002', 'Bia Norte')
on conflict (id) do nothing;
insert into public.services (id, shop_id, name, duration_minutes, price_cents) values ('a3000000-0000-0000-0000-0000000000b1', 'a1000000-0000-0000-0000-000000000002', 'Manicure', 45, 4000)
on conflict (id) do nothing;
insert into public.professional_services (shop_id, professional_id, service_id)
select 'a1000000-0000-0000-0000-000000000002', 'a2000000-0000-0000-0000-0000000000b1', 'a3000000-0000-0000-0000-0000000000b1'
where not exists (select 1 from public.professional_services where professional_id = 'a2000000-0000-0000-0000-0000000000b1' and service_id = 'a3000000-0000-0000-0000-0000000000b1');
insert into public.working_periods (shop_id, professional_id, weekday, start_time, end_time)
select 'a1000000-0000-0000-0000-000000000002', 'a2000000-0000-0000-0000-0000000000b1', d, '09:00', '18:00' from generate_series(1, 7) d
where not exists (select 1 from public.working_periods w where w.professional_id = 'a2000000-0000-0000-0000-0000000000b1' and w.weekday = d);
commit;
