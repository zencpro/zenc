begin;

create extension if not exists pgtap with schema extensions;

select no_plan();

create function pg_temp.u(n integer) returns uuid language sql as $$ select ('b1100000-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid $$;
create function pg_temp.id(kind integer, n integer) returns uuid language sql as $$ select ('b110' || kind || '000-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid $$;
create function pg_temp.as_user(who uuid) returns void language sql as $$
  select set_config('role', 'authenticated', true), set_config('request.jwt.claim.role', 'authenticated', true), set_config('request.jwt.claim.sub', who::text, true)
$$;

-- 1. Exact anon-executable public function list (list_my_recent_shops MUST NOT appear).
select is(
  (
    select array_agg(p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' order by p.proname, pg_get_function_identity_arguments(p.oid))
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.prorettype <> 'trigger'::regtype
      and has_function_privilege('anon', p.oid, 'EXECUTE')
  ),
  array[
    'get_available_slots(professional_id uuid, local_date date, professional_service_id uuid, p_duration_minutes integer, p_exclude_appointment_id uuid)',
    'list_hub_shops()',
    'list_unavailable_dates(professional_id uuid, from_date date, to_date date)',
    'resolve_effective_service(target_professional_service_id uuid)',
    'signup_phone_available(p_phone text)'
  ],
  'anon can execute exactly the five intended public functions (list_my_recent_shops is closed to anon)'
);

-- Fixtures: 6 owners, 2 customers.
insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at)
select '00000000-0000-0000-0000-000000000000', pg_temp.u(n), 'authenticated', 'authenticated', 't110-' || n || '@example.com', 'x', now()
from generate_series(1, 8) as n;
update public.profiles set role = 'owner' where user_id in (pg_temp.u(1), pg_temp.u(2), pg_temp.u(3), pg_temp.u(4), pg_temp.u(5), pg_temp.u(6));

-- Shops:
-- 1: listed with thumb
-- 2: listed without thumb (falls back to cover_path)
-- 3: unlisted (setup_completed_at null)
-- 4: unlisted (hub_visible false)
-- 5: unlisted (no cover_path)
-- 6: unlisted (no categories)
insert into public.shops (
  id, name, slug, owner_user_id, timezone, setup_completed_at, hub_visible, categories,
  cover_path, cover_thumb_path, address_district, address_city, address_state, address_street, phone, whatsapp, description
) values
  (pg_temp.id(1, 1), 'Listed One', 't110-one', pg_temp.u(1), 'America/Sao_Paulo', now(), true, '{salon,makeup}',
   pg_temp.id(1, 1)::text || '/cover-1.jpg', pg_temp.id(1, 1)::text || '/cover-thumb-1.jpg', 'Boa Viagem', 'Recife', 'PE', 'Secret St', '8130000000', '81999990000', 'Hidden desc'),
  (pg_temp.id(1, 2), 'Listed Two', 't110-two', pg_temp.u(2), 'America/Sao_Paulo', now(), true, '{barber}',
   pg_temp.id(1, 2)::text || '/cover-1.jpg', null, 'Casa Forte', 'Recife', 'PE', null, null, null, null),
  (pg_temp.id(1, 3), 'Unfinished', 't110-unfinished', pg_temp.u(3), 'America/Sao_Paulo', null, true, '{barber}',
   pg_temp.id(1, 3)::text || '/cover-1.jpg', null, 'Centro', 'Recife', 'PE', null, null, null, null),
  (pg_temp.id(1, 4), 'Hidden Flag', 't110-hidden', pg_temp.u(4), 'America/Sao_Paulo', now(), false, '{barber}',
   pg_temp.id(1, 4)::text || '/cover-1.jpg', null, 'Centro', 'Recife', 'PE', null, null, null, null),
  (pg_temp.id(1, 5), 'No Cover', 't110-nocover', pg_temp.u(5), 'America/Sao_Paulo', now(), true, '{barber}',
   null, null, 'Centro', 'Recife', 'PE', null, null, null, null),
  (pg_temp.id(1, 6), 'No Category', 't110-nocat', pg_temp.u(6), 'America/Sao_Paulo', now(), true, '{}',
   pg_temp.id(1, 6)::text || '/cover-1.jpg', null, 'Centro', 'Recife', 'PE', null, null, null, null);

-- Professionals on shop 1: pro 1 active, pro 2 active, pro 3 inactive. Pro 4 on shop 2 active. Pro 5 on shop 4 (unlisted).
insert into public.professionals (id, shop_id, name, active, archived_at) values
  (pg_temp.id(2, 1), pg_temp.id(1, 1), 'Pro A', true, null),
  (pg_temp.id(2, 2), pg_temp.id(1, 1), 'Pro B', true, null),
  (pg_temp.id(2, 3), pg_temp.id(1, 1), 'Pro Off', false, now()),
  (pg_temp.id(2, 4), pg_temp.id(1, 2), 'Pro Two', true, null),
  (pg_temp.id(2, 5), pg_temp.id(1, 4), 'Pro Hidden', true, null);

-- Services on shop 1:
-- 1: Fixed 4000 (single price across two active pros)
-- 2: Differing (base 5000, pro 2 override 3500) -> price_cents 3500, from true
-- 3: Price on request -> price_cents null, from false, price_on_request true
-- 4: Inactive service -> excluded
-- 5: Offered only by inactive pro 3 -> excluded
-- 6: Offered only via inactive professional_services -> excluded
-- 7: Active service on shop 2
insert into public.services (id, shop_id, name, duration_minutes, price_cents, price_on_request, active, archived_at) values
  (pg_temp.id(3, 1), pg_temp.id(1, 1), 'Escova', 30, 4000, false, true, null),
  (pg_temp.id(3, 2), pg_temp.id(1, 1), 'Progressiva', 90, 5000, false, true, null),
  (pg_temp.id(3, 3), pg_temp.id(1, 1), 'Dia da Noiva', 120, null, true, true, null),
  (pg_temp.id(3, 4), pg_temp.id(1, 1), 'Inactive Svc', 30, 2000, false, false, now()),
  (pg_temp.id(3, 5), pg_temp.id(1, 1), 'Only Off Pro', 30, 2000, false, true, null),
  (pg_temp.id(3, 6), pg_temp.id(1, 1), 'Off Link', 30, 2000, false, true, null),
  (pg_temp.id(3, 7), pg_temp.id(1, 2), 'Corte', 30, 4500, false, true, null);

insert into public.professional_services (id, shop_id, professional_id, service_id, price_override_cents, active, archived_at) values
  (pg_temp.id(4, 1), pg_temp.id(1, 1), pg_temp.id(2, 1), pg_temp.id(3, 1), null, true, null),
  (pg_temp.id(4, 2), pg_temp.id(1, 1), pg_temp.id(2, 2), pg_temp.id(3, 1), 4000, true, null),
  (pg_temp.id(4, 3), pg_temp.id(1, 1), pg_temp.id(2, 1), pg_temp.id(3, 2), null, true, null),
  (pg_temp.id(4, 4), pg_temp.id(1, 1), pg_temp.id(2, 2), pg_temp.id(3, 2), 3500, true, null),
  (pg_temp.id(4, 5), pg_temp.id(1, 1), pg_temp.id(2, 1), pg_temp.id(3, 3), null, true, null),
  (pg_temp.id(4, 6), pg_temp.id(1, 1), pg_temp.id(2, 1), pg_temp.id(3, 4), null, true, null),
  (pg_temp.id(4, 7), pg_temp.id(1, 1), pg_temp.id(2, 3), pg_temp.id(3, 5), null, true, null),
  (pg_temp.id(4, 8), pg_temp.id(1, 1), pg_temp.id(2, 1), pg_temp.id(3, 6), null, false, now()),
  (pg_temp.id(4, 9), pg_temp.id(1, 2), pg_temp.id(2, 4), pg_temp.id(3, 7), null, true, null);

-- Customers for recents test: u(7) has visible appt at shop 2 (older), shop 1 (newer), hidden appt at shop 1 (even newer ignored), appt at unlisted shop 4.
-- u(8) has appt only at shop 2.
insert into public.customers (id, shop_id, user_id, full_name, email) values
  (pg_temp.id(5, 1), pg_temp.id(1, 1), pg_temp.u(7), 'Cust 7', 't110-7@example.com'),
  (pg_temp.id(5, 2), pg_temp.id(1, 2), pg_temp.u(7), 'Cust 7', 't110-7@example.com'),
  (pg_temp.id(5, 3), pg_temp.id(1, 4), pg_temp.u(7), 'Cust 7', 't110-7@example.com'),
  (pg_temp.id(5, 4), pg_temp.id(1, 2), pg_temp.u(8), 'Cust 8', 't110-8@example.com');

insert into public.services (id, shop_id, name, duration_minutes, price_cents) values
  (pg_temp.id(3, 8), pg_temp.id(1, 4), 'Hidden Cut', 30, 3000);
insert into public.professional_services (id, shop_id, professional_id, service_id) values
  (pg_temp.id(4, 10), pg_temp.id(1, 4), pg_temp.id(2, 5), pg_temp.id(3, 8));

insert into public.appointments (
  id, shop_id, professional_id, customer_id, professional_service_id, service_id,
  starts_at, ends_at, occupied_until, status, source, hidden_from_customer,
  service_name_snapshot, service_duration_minutes_snapshot, service_price_cents_snapshot, professional_buffer_minutes_snapshot
) values
  (pg_temp.id(6, 1), pg_temp.id(1, 2), pg_temp.id(2, 4), pg_temp.id(5, 2), pg_temp.id(4, 9), pg_temp.id(3, 7),
   '2026-10-01 12:00:00+00', '2026-10-01 12:30:00+00', '2026-10-01 12:30:00+00', 'completed', 'customer', false, 'Corte', 30, 4500, 0),
  (pg_temp.id(6, 2), pg_temp.id(1, 1), pg_temp.id(2, 1), pg_temp.id(5, 1), pg_temp.id(4, 1), pg_temp.id(3, 1),
   '2026-10-05 12:00:00+00', '2026-10-05 12:30:00+00', '2026-10-05 12:30:00+00', 'completed', 'customer', false, 'Escova', 30, 4000, 0),
  (pg_temp.id(6, 3), pg_temp.id(1, 1), pg_temp.id(2, 1), pg_temp.id(5, 1), pg_temp.id(4, 1), pg_temp.id(3, 1),
   '2026-10-10 12:00:00+00', '2026-10-10 12:30:00+00', '2026-10-10 12:30:00+00', 'completed', 'customer', true, 'Escova', 30, 4000, 0),
  (pg_temp.id(6, 4), pg_temp.id(1, 4), pg_temp.id(2, 5), pg_temp.id(5, 3), pg_temp.id(4, 10), pg_temp.id(3, 8),
   '2026-10-12 12:00:00+00', '2026-10-12 12:30:00+00', '2026-10-12 12:30:00+00', 'completed', 'customer', false, 'Hidden Cut', 30, 3000, 0),
  (pg_temp.id(6, 5), pg_temp.id(1, 2), pg_temp.id(2, 4), pg_temp.id(5, 4), pg_temp.id(4, 9), pg_temp.id(3, 7),
   '2026-10-02 12:00:00+00', '2026-10-02 12:30:00+00', '2026-10-02 12:30:00+00', 'completed', 'customer', false, 'Corte', 30, 4500, 0);

-- Test as anon.
set local role anon;

select throws_ok($$ select * from public.list_my_recent_shops() $$, '42501', null, 'anon cannot call list_my_recent_shops');

select is(
  (select array_agg((el->>'slug') order by (el->>'slug'))
   from jsonb_array_elements(public.list_hub_shops()) el
   where (el->>'slug') like 't110-%'),
  array['t110-one', 't110-two'],
  'list_hub_shops returns only listed shops'
);

-- Exact shop keys (no extra columns leaked).
select is(
  (select array_agg(k order by k)
   from jsonb_array_elements(public.list_hub_shops()) el,
        jsonb_object_keys(el) as k
   where el->>'slug' = 't110-one'),
  array['categories', 'city', 'district', 'id', 'name', 'services', 'slug', 'state', 'thumb_path'],
  'shop object exposes exactly the 9 whitelisted keys'
);

-- Exact service keys (no extra columns leaked).
select is(
  (select array_agg(k order by k)
   from jsonb_array_elements(public.list_hub_shops()) el,
        jsonb_array_elements(el->'services') sv,
        jsonb_object_keys(sv) as k
   where el->>'slug' = 't110-one' and sv->>'name' = 'Escova'),
  array['from', 'id', 'name', 'price_cents', 'price_on_request'],
  'service object exposes exactly the 5 whitelisted keys'
);

-- Thumbnail prefers cover_thumb_path and falls back to cover_path.
select is(
  (select el->>'thumb_path' from jsonb_array_elements(public.list_hub_shops()) el where el->>'slug' = 't110-one'),
  pg_temp.id(1, 1)::text || '/cover-thumb-1.jpg',
  'thumb_path prefers cover_thumb_path'
);
select is(
  (select el->>'thumb_path' from jsonb_array_elements(public.list_hub_shops()) el where el->>'slug' = 't110-two'),
  pg_temp.id(1, 2)::text || '/cover-1.jpg',
  'thumb_path falls back to cover_path when thumbnail is null'
);

-- Bookable services only, ordered by name.
select is(
  (select array_agg(sv->>'name' order by sv->>'name')
   from jsonb_array_elements(public.list_hub_shops()) el,
        jsonb_array_elements(el->'services') sv
   where el->>'slug' = 't110-one'),
  array['Dia da Noiva', 'Escova', 'Progressiva'],
  'only bookable services (active service, active offering, active professional) are returned'
);

-- Price aggregation: fixed, from, and price_on_request.
select is(
  (select jsonb_build_object('price_cents', sv->'price_cents', 'from', sv->'from', 'price_on_request', sv->'price_on_request')
   from jsonb_array_elements(public.list_hub_shops()) el,
        jsonb_array_elements(el->'services') sv
   where el->>'slug' = 't110-one' and sv->>'name' = 'Escova'),
  '{"from": false, "price_cents": 4000, "price_on_request": false}'::jsonb,
  'equal prices across pros return from=false'
);
select is(
  (select jsonb_build_object('price_cents', sv->'price_cents', 'from', sv->'from', 'price_on_request', sv->'price_on_request')
   from jsonb_array_elements(public.list_hub_shops()) el,
        jsonb_array_elements(el->'services') sv
   where el->>'slug' = 't110-one' and sv->>'name' = 'Progressiva'),
  '{"from": true, "price_cents": 3500, "price_on_request": false}'::jsonb,
  'differing prices return lowest price_cents and from=true'
);
select is(
  (select jsonb_build_object('price_cents', sv->'price_cents', 'from', sv->'from', 'price_on_request', sv->'price_on_request')
   from jsonb_array_elements(public.list_hub_shops()) el,
        jsonb_array_elements(el->'services') sv
   where el->>'slug' = 't110-one' and sv->>'name' = 'Dia da Noiva'),
  '{"from": false, "price_cents": null, "price_on_request": true}'::jsonb,
  'price_on_request returns null price_cents, from=false, price_on_request=true'
);

-- Test list_my_recent_shops as customer 7.
reset role;
select pg_temp.as_user(pg_temp.u(7));
select is(
  (select array_agg(shop_id) from public.list_my_recent_shops() as shop_id),
  array[pg_temp.id(1, 1), pg_temp.id(1, 2)],
  'list_my_recent_shops returns caller listed shops newest first, excluding unlisted and hidden'
);

-- Customer 8 sees only their own shop.
reset role;
select pg_temp.as_user(pg_temp.u(8));
select is(
  (select array_agg(shop_id) from public.list_my_recent_shops() as shop_id),
  array[pg_temp.id(1, 2)],
  'list_my_recent_shops never leaks another customer''s shops'
);

select * from finish();
rollback;
