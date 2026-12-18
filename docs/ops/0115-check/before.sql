-- Data shaped like production, loaded into a scratch database at migration 0114, BEFORE 0115. See run.sh.
set session_replication_role = replica;  -- write rows as they would already exist, without triggers

insert into public.app_settings (email_claim_enabled) values (true) on conflict (singleton) do nothing;
create function public.f(kind int, n int) returns uuid language sql as $$ select ('f' || kind || '000000-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid $$;

-- Accounts 1..9. Signup metadata: 6 gave a phone there only.
insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at, raw_user_meta_data)
select '00000000-0000-0000-0000-000000000000', public.f(0, n), 'authenticated', 'authenticated', 'm' || n || '@example.com', 'x', now(), now(), now(),
  case when n = 6 then '{"phone":"81 96666-0006"}'::jsonb else '{}' end
from generate_series(1, 9) n;
insert into public.profiles (user_id, role, full_name) select public.f(0, n), 'customer', 'Conta ' || n from generate_series(1, 9) n;
insert into public.profiles (user_id, role, full_name) select gen_random_uuid(), 'owner', 'x' from generate_series(1, 0);
insert into auth.users (instance_id, id, aud, role, email, encrypted_password, created_at, updated_at) select '00000000-0000-0000-0000-000000000000', public.f(9, n), 'authenticated', 'authenticated', 'o' || n || '@example.com', 'x', now(), now() from generate_series(1, 3) n;
insert into public.profiles (user_id, role, full_name) select public.f(9, n), 'owner', 'Dono ' || n from generate_series(1, 3) n;
insert into public.shops (id, name, slug, owner_user_id, timezone) select public.f(1, n), 'Loja ' || n, 'm-' || n || '-loja', public.f(9, n), 'America/Sao_Paulo' from generate_series(1, 3) n;
insert into public.professionals (id, shop_id, name) select public.f(2, n), public.f(1, n), 'P' || n from generate_series(1, 3) n;
insert into public.services (id, shop_id, name, duration_minutes, price_cents) select public.f(4, n), public.f(1, n), 'Corte', 30, 1000 from generate_series(1, 3) n;
insert into public.professional_services (id, shop_id, professional_id, service_id) select public.f(5, n), public.f(1, n), public.f(2, n), public.f(4, n) from generate_series(1, 3) n;

-- (row, shop, account or null, name, phone, updated days ago)
insert into public.customers (id, shop_id, user_id, full_name, phone, email, active, archived_at, anonymized_at, updated_at)
select public.f(3, r), public.f(1, s), case when a > 0 then public.f(0, a) end, nm, ph, em, act, case when not act then now() end, case when nm = 'Cliente removido' then now() end, now() - d * interval '1 day'
from (values
  -- account 1 in three shops with three phones: the newest confirmed one wins
  (1, 1, 1, 'Um na loja 1', '81911110001', null, true, 5),
  (2, 2, 1, 'Um na loja 2', '81911110002', null, true, 1),
  (3, 3, 1, 'Um na loja 3', '81911110003', null, true, 0),
  -- accounts 2 and 3 with the same phone
  (4, 1, 2, 'Dois', '81922220000', null, true, 2),
  (5, 2, 3, 'Tres', '(81) 92222-0000', null, true, 2),
  -- foreign, short, +55, before the 9th digit
  (6, 1, 4, 'Quatro', '14155550100', null, true, 1),
  (7, 1, 5, 'Cinco', '9999', null, true, 1),
  (8, 2, 7, 'Sete', '+55 81 97777-0007', null, true, 1),
  (9, 3, 8, 'Oito', '8188880008', null, true, 1),
  -- walk-ins with and without e-mail, archived, anonymised, and account 6 whose phone is only in the signup
  (10, 1, 0, 'Balcao com email', '(81) 93333-0010', 'm9@example.com', true, 1),
  (11, 2, 0, 'Balcao sem email', '81 3333-0011', null, true, 1),
  (12, 3, 9, 'Nove arquivado', '81944440009', null, false, 1),
  (13, 1, 0, 'Cliente removido', null, null, false, 1),
  (14, 2, 6, 'Seis', null, null, true, 1),
  -- account 5: its only valid number was typed by a shop the customer never acted at; neither the account nor the confirmed record of shop 1 takes it
  (15, 2, 5, 'Cinco na loja 2', '81955550005', null, true, 1)
) as t(r, s, a, nm, ph, em, act, d);

-- Confirmed by the data: records 1, 2 (customer booking), 4, 5, 6, 7, 8, 9, 12 (completed). Record 3 is not (only a staff booking), nor 14.
insert into public.appointments (shop_id, professional_id, customer_id, professional_service_id, service_id, starts_at, ends_at, occupied_until, status, source,
  service_name_snapshot, service_duration_minutes_snapshot, service_price_cents_snapshot, professional_buffer_minutes_snapshot)
select c.shop_id, p.id, c.id, ps.id, ps.service_id, now() - (row_number() over ()) * interval '1 day', now() - (row_number() over ()) * interval '1 day' + interval '30 min',
  now() - (row_number() over ()) * interval '1 day' + interval '30 min', case when c.id in (public.f(3, 1), public.f(3, 2), public.f(3, 3)) then 'scheduled' else 'completed' end::public.appointment_status,
  case when c.id in (public.f(3, 1), public.f(3, 2)) then 'customer' else 'owner' end::public.appointment_source, 'Corte', 30, 1000, 0
from public.customers c
join public.professionals p on p.shop_id = c.shop_id and p.id in (public.f(2, 1), public.f(2, 2), public.f(2, 3))
join public.professional_services ps on ps.professional_id = p.id
where c.id in (public.f(3, 1), public.f(3, 2), public.f(3, 3), public.f(3, 4), public.f(3, 5), public.f(3, 6), public.f(3, 7), public.f(3, 8), public.f(3, 9), public.f(3, 12));

set session_replication_role = origin;

create table public.before_customers as select id, full_name, phone, email, user_id from public.customers;
create table public.before_counts as
  select (select count(*) from public.customers) customers, (select count(*) from public.appointments) appointments, (select count(*) from public.profiles) profiles;
