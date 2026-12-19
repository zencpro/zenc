begin;

create extension if not exists pgtap with schema extensions;

select no_plan();

create function pg_temp.u(n integer) returns uuid language sql as $$ select ('97000000-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid $$;
create function pg_temp.id(kind integer, n integer) returns uuid language sql as $$ select ('97' || kind || '00000-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid $$;
create function pg_temp.as_user(who uuid) returns void language sql as $$
  select set_config('role', 'authenticated', true), set_config('request.jwt.claim.role', 'authenticated', true), set_config('request.jwt.claim.sub', who::text, true)
$$;
create function pg_temp.run(sql text) returns text language plpgsql as $$
declare n integer;
begin execute sql; get diagnostics n = row_count; return 'ok:' || n; exception when others then return sqlstate; end $$;
-- The nickname is a name of the account, so the records typed "Typed N" pass the name guard (tested in 103).
create function pg_temp.signup(n integer, phone text default null, confirmed boolean default true) returns void language sql as $$
  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, last_sign_in_at, created_at, updated_at, raw_user_meta_data,
    confirmation_token, recovery_token, email_change, email_change_token_new, email_change_token_current, phone_change, phone_change_token, reauthentication_token)
  values ('00000000-0000-0000-0000-000000000000', pg_temp.u(n), 'authenticated', 'authenticated', 't97-' || n || '@example.com', 'x', case when confirmed then now() end, now(), now(), now(),
    jsonb_strip_nulls(jsonb_build_object('phone', phone, 'full_name', 'Account ' || n || ' Surname', 'nickname', 'Typed')), '', '', '', '', '', '', '', '')
$$;
-- A record only the shop knows.
create function pg_temp.walkin(shop integer, n integer, phone text default null, email text default null) returns uuid language sql as $$
  insert into public.customers (id, shop_id, full_name, phone, email) values (pg_temp.id(3, n), pg_temp.id(1, shop), 'Typed ' || n, phone, email) returning id
$$;
-- A booking by the shop (any time on a 5-minute mark, confirmed over blockers).
create function pg_temp.book(shop integer, cust uuid, days integer, source public.appointment_source default 'owner') returns uuid language sql as $$
  select id from public.book_appointment(pg_temp.id(5, shop), cust, date_trunc('hour', now()) + days * interval '1 day', source, null, null, null, source <> 'customer')
$$;
create function pg_temp.rec(cust uuid) returns public.customers language sql security definer as $$ select * from public.customers where id = cust $$;
create function pg_temp.of_appt(appt uuid) returns public.customers language sql security definer as $$ select c.* from public.customers c join public.appointments a on a.customer_id = c.id where a.id = appt $$;
create function pg_temp.links(cust uuid) returns text language sql security definer as $$
  select string_agg(matched_by || case when confirmed_at is null then '' else ':confirmed' end || coalesce(':' || ended_reason, ''), ',' order by id) from public.customer_links where customer_id = cust
$$;

update public.app_settings set email_claim_enabled = true;
insert into public.app_settings (email_claim_enabled) select true where not exists (select 1 from public.app_settings);

-- 1, 2 own the shops.
select pg_temp.signup(1), pg_temp.signup(2);
update public.profiles set role = 'owner' where user_id in (pg_temp.u(1), pg_temp.u(2));
insert into public.shops (id, name, slug, owner_user_id, timezone, setup_completed_at)
select pg_temp.id(1, n), 'Shop ' || n, 't97-' || n, pg_temp.u(n), 'America/Sao_Paulo', now() from generate_series(1, 2) n;
insert into public.services (id, shop_id, name, duration_minutes, price_cents) select pg_temp.id(4, n), pg_temp.id(1, n), 'Cut', 30, 1000 from generate_series(1, 2) n;
insert into public.professionals (id, shop_id, name) select pg_temp.id(2, n), pg_temp.id(1, n), 'P' || n from generate_series(1, 2) n;
insert into public.professional_services (id, shop_id, professional_id, service_id) select pg_temp.id(5, n), pg_temp.id(1, n), pg_temp.id(2, n), pg_temp.id(4, n) from generate_series(1, 2) n;
insert into public.packages (id, shop_id, name, price_cents) select pg_temp.id(6, n), pg_temp.id(1, n), 'Pack ' || n, 5000 from generate_series(1, 2) n;
insert into public.package_items (package_id, shop_id, service_id, quantity) select pg_temp.id(6, n), pg_temp.id(1, n), pg_temp.id(4, n), 3 from generate_series(1, 2) n;
insert into public.recurrence_plans (shop_id, service_id, interval_weeks, name, price_cents) select pg_temp.id(1, n), pg_temp.id(4, n), 1, 'Weekly', 900 from generate_series(1, 2) n;

create function pg_temp.at(cust uuid, ago interval, status text, source public.appointment_source default 'owner') returns uuid language sql security definer as $$
  insert into public.appointments (shop_id, professional_id, customer_id, professional_service_id, service_id, starts_at, ends_at, occupied_until, status, source, service_name_snapshot, service_duration_minutes_snapshot, service_price_cents_snapshot, professional_buffer_minutes_snapshot)
  select c.shop_id, p.professional_id, c.id, p.id, p.service_id, now() - ago, now() - ago + interval '30 minutes', now() - ago + interval '30 minutes', status::public.appointment_status, source, 'Cut', 30, 1000, 0
  from public.customers c join public.professional_services p on p.shop_id = c.shop_id where c.id = cust returning id
$$;
create function pg_temp.finish(appt uuid, to_status text default 'completed') returns void language sql security definer as $$
  update public.appointments set status = to_status::public.appointment_status where id = appt
$$;
create function pg_temp.seen(appt uuid) returns boolean language sql as $$ select exists (select 1 from public.appointments where id = appt) $$;


create function pg_temp.notices(who integer) returns text language sql security definer as $$
  select coalesce(string_agg(kind, ',' order by kind), '') from public.notifications where user_id = pg_temp.u(who)
$$;
create function pg_temp.pushes(who integer) returns text language sql security definer as $$
  select coalesce(string_agg(event_type, ',' order by event_type), '') from public.notification_outbox where recipient_user_id = pg_temp.u(who)
$$;
create function pg_temp.flags(appt uuid) returns text language sql as $$
  select public.locked_for_account(a)::text || '/' || public.refusable_by_account(a)::text from public.appointments a where a.id = appt
$$;
create function pg_temp.marks() returns text language sql as $$
  select coalesce(string_agg(coalesce(c.full_name, '?') || ':' || case when m.appointment_id is null then 'record' else 'appointment' end || ':' || coalesce(m.account_name, '-') || ':' || coalesce(m.refused_by, '-'), ',' order by 1), '')
  from public.staff_link_marks() m left join public.customers c on c.id = m.customer_id
$$;
update public.shops set whatsapp = '81988887777' where id = pg_temp.id(1, 1);

-- The booking that joins tells the customer once.
select pg_temp.signup(10, '81911110010'), pg_temp.signup(11, '81911110011'), pg_temp.signup(12, '81911110012');
select pg_temp.walkin(1, 1, '81911110010'), pg_temp.walkin(1, 2, '81911110011'), pg_temp.walkin(1, 3, '81911110012');
select pg_temp.as_user(pg_temp.u(1));
select set_config('t97.a', pg_temp.book(1, pg_temp.id(3, 1), 2)::text, true);
set constraints all immediate;
set constraints all deferred;
select is(pg_temp.notices(10), 'appointment_booked_for_you', 'one notice in the app');
select is(pg_temp.pushes(10), 'appointment.booked_for_you', 'and one push');
reset role;
select set_config('zenc.linked', '', true);
select pg_temp.as_user(pg_temp.u(1));
select pg_temp.book(1, pg_temp.id(3, 1), 3);
set constraints all immediate;
set constraints all deferred;
select is(pg_temp.pushes(10), 'appointment.booked,appointment.booked_for_you', 'the next booking is an ordinary one');
reset role;
select set_config('zenc.linked', '', true);
select pg_temp.as_user(pg_temp.u(1));
select public.sell_package(pg_temp.id(3, 2), pg_temp.id(6, 1), pg_temp.id(5, 1), date_trunc('hour', now()) + interval '4 days', null, true);
set constraints all immediate;
set constraints all deferred;
select is(pg_temp.notices(11), 'appointment_booked_for_you', 'a sale that joins: one notice, not the package one too');
reset role;
select set_config('zenc.linked', '', true);
select pg_temp.as_user(pg_temp.u(1));
select public.create_recurrence_for_customer(pg_temp.id(3, 3), pg_temp.id(5, 1), 1, current_date + 8, '09:00', true);
set constraints all immediate;
set constraints all deferred;
select is(pg_temp.notices(12), 'appointment_booked_for_you', 'a plan that joins: the same');
select is(pg_temp.pushes(12), 'appointment.booked_for_you', 'one push for all its dates');

-- What the customer's screens ask.
select pg_temp.as_user(pg_temp.u(10));
select is(pg_temp.flags(current_setting('t97.a')::uuid), 'true/true', 'a shop item on a number-only join: locked, refusable');
reset role;
select set_config('t97.mine', pg_temp.at(pg_temp.id(3, 1), interval '-10 days', 'scheduled', 'customer')::text, true);
select pg_temp.as_user(pg_temp.u(10));
select is(pg_temp.flags(current_setting('t97.mine')::uuid), 'false/false', 'its own booking: neither');
select pg_temp.as_user(pg_temp.u(11));
select is((select public.get_customer_package(id) ->> 'locked' from public.list_customer_packages()), 'true', 'a sold package is locked');
select is((select public.get_customer_package(id) ->> 'refusable' from public.list_customer_packages()), 'true', 'and refusable');
select is((select public.get_customer_package(id) -> 'shop_contact' ->> 'whatsapp' from public.list_customer_packages()), '81988887777', 'with how to reach the business');
select is((select public.locked_for_account(a)::text from public.appointments a limit 1), 'true', 'its booked session too');

-- "Encontramos agendamentos": once, after a join at sign-in that brought something.
reset role;
select pg_temp.signup(20, '81922220020'), pg_temp.signup(21, '81922220021');
select pg_temp.walkin(1, 20, '81922220020'), pg_temp.walkin(2, 21, '81922220020'), pg_temp.walkin(1, 22, '81922220021');
select pg_temp.at(pg_temp.id(3, 20), interval '-5 days', 'scheduled'), pg_temp.at(pg_temp.id(3, 21), interval '-6 days', 'scheduled'), pg_temp.at(pg_temp.id(3, 22), interval '30 days', 'completed');
delete from public.notifications where user_id in (pg_temp.u(20), pg_temp.u(21));
select pg_temp.as_user(pg_temp.u(20));
select public.claim_my_records();
select public.claim_my_records();
select is(pg_temp.notices(20), 'records_found', 'one notice for every business, once');
select pg_temp.as_user(pg_temp.u(21));
select public.claim_my_records();
select is(pg_temp.notices(21), '', 'nothing visible was found, nothing is said');

-- What the business sees.
select pg_temp.as_user(pg_temp.u(1));
select ok(pg_temp.marks() like '%Typed 1:record:Account S.:-%', 'the partial name on an unconfirmed record');
select ok(pg_temp.marks() like '%Typed 1:appointment:Account S.:-%', 'and on what the account booked itself');
reset role;
select ok((select params ->> 'booked_by_account' = 'Account S.' from public.notifications where appointment_id = current_setting('t97.mine')::uuid and user_id = pg_temp.u(1)) is not false, 'staff notices say who booked');
select pg_temp.as_user(pg_temp.u(10));
select public.cancel_appointment(current_setting('t97.mine')::uuid);
reset role;
select is((select params ->> 'booked_by_account' from public.notifications where appointment_id = current_setting('t97.mine')::uuid and user_id = pg_temp.u(1) and kind = 'appointment_cancelled'), 'Account S.', 'a cancellation by the account too');
select is((select params ->> 'customer_name' from public.notifications where user_id = pg_temp.u(1) and kind = 'appointment_cancelled'), 'Typed 1', 'next to the typed name');
select pg_temp.as_user(pg_temp.u(10));
select public.refuse_item(current_setting('t97.a')::uuid);
select pg_temp.as_user(pg_temp.u(1));
select ok(pg_temp.marks() like '%:-:phone%', 'the refusal mark, by number');
select pg_temp.as_user(pg_temp.u(2));
select is(pg_temp.marks(), 'Typed 21:record:Account S.:-', 'another business sees its own marks only');
select pg_temp.as_user(pg_temp.u(10));
select is(pg_temp.marks(), '', 'nor does a customer');

select * from finish();
rollback;
