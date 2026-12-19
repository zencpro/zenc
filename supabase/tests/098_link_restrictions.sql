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

-- 10 matches by phone only, 12 by e-mail.
select pg_temp.signup(10, '81911110010'), pg_temp.signup(12);
select pg_temp.walkin(1, 1, '81911110010', null), pg_temp.walkin(1, 2, '81922220000', 't97-12@example.com');
select set_config('t97.old', pg_temp.at(pg_temp.id(3, 1), interval '30 days', 'completed')::text, true),
  set_config('t97.gone', pg_temp.at(pg_temp.id(3, 1), interval '20 days', 'cancelled')::text, true),
  set_config('t97.mail_old', pg_temp.at(pg_temp.id(3, 2), interval '30 days', 'completed')::text, true);
-- A finished package of the walk-in, and one still open.
insert into public.customer_packages (id, shop_id, customer_id, package_id, name, price_cents, status, paid_at) values
  (pg_temp.id(7, 1), pg_temp.id(1, 1), pg_temp.id(3, 1), pg_temp.id(6, 1), 'Done', 5000, 'completed', now());

select pg_temp.as_user(pg_temp.u(1));
select set_config('t97.shop', pg_temp.book(1, pg_temp.id(3, 1), 2)::text, true);
select set_config('t97.shop2', pg_temp.book(1, pg_temp.id(3, 1), 3)::text, true);
select public.sell_package(pg_temp.id(3, 1), pg_temp.id(6, 1), pg_temp.id(5, 1), date_trunc('hour', now()) + interval '4 days', null, true);
select set_config('t97.series', (select id::text from public.create_recurrence_for_customer(pg_temp.id(3, 1), pg_temp.id(5, 1), 1, current_date + 8, '09:00', true)), true);
select set_config('t97.mail', pg_temp.book(1, pg_temp.id(3, 2), 5)::text, true);
reset role;
select set_config('t97.open', (select id::text from public.customer_packages where status = 'active' and customer_id = pg_temp.id(3, 1)), true);

-- The restricted account: sees what is ahead, not the past, and not what the shop typed.
select pg_temp.as_user(pg_temp.u(10));
select ok(pg_temp.seen(current_setting('t97.shop')::uuid), 'what is ahead shows');
select ok(not pg_temp.seen(current_setting('t97.old')::uuid), 'the older history stays with the shop');
select ok(not pg_temp.seen(current_setting('t97.gone')::uuid), 'cancelled ones too');
select is((select count(*)::int from public.customers), 0, 'the account does not read the shop''s typed record');
select is((select full_name from public.ensure_my_customer(pg_temp.id(1, 1))), 'Account 10 Surname', 'and gets its own name back from the visit call');
select is((select string_agg(name || '/' || customer_name, ',') from public.list_customer_packages()), 'Pack 1/Account 10 Surname', 'its packages: the open one, under its own name');
select is(pg_temp.run(format('select public.get_customer_package(%L)', pg_temp.id(7, 1))), 'P0048', 'a finished one of the old history does not open');
select is((select public.get_customer_package(current_setting('t97.open')::uuid) ->> 'customer_name'), 'Account 10 Surname', 'the open one shows its own name');
select ok((select public.export_my_data()::text !~ 'Typed 1'), 'the export has no typed name');
select ok((select public.export_my_data()::text !~ current_setting('t97.old')), 'nor the hidden history');
reset role;
select is((select string_agg(distinct params ->> 'customer_name', ',') from public.notifications where user_id = pg_temp.u(10)), 'Account 10 Surname', 'a notice to the customer carries its own name, never the typed one');
select ok(not exists (select 1 from public.notification_outbox where recipient_user_id = pg_temp.u(10) and payload::text ~ 'Typed'), 'nor any push');

-- What it cannot change, by call.
select pg_temp.as_user(pg_temp.u(10));
select is(pg_temp.run(format('select public.cancel_appointment(%L)', current_setting('t97.shop'))), 'P0068', 'cannot cancel the shop''s booking');
select is(pg_temp.run(format('select public.reschedule_appointment(%L, date_trunc(''hour'', now()) + interval ''9 days'')', current_setting('t97.shop'))), 'P0068', 'nor move it');
select is(pg_temp.run(format('select public.book_package_item(%L, %L, date_trunc(''hour'', now()) + interval ''9 days'')', current_setting('t97.open'), pg_temp.id(5, 1))), 'P0068', 'nor spend a session someone prepaid');
select is(pg_temp.run(format('select public.request_series_cancellation(%L)', current_setting('t97.series'))), 'P0068', 'nor cancel the plan');
select is(pg_temp.run(format('select public.request_recurrence(%L, 1, current_date + 9, ''10:00'', %L)', pg_temp.id(5, 1), current_setting('t97.series'))), 'P0068', 'nor replace it');
select is(pg_temp.run(format('delete from public.appointments where id = %L', current_setting('t97.shop'))), '42501', 'no direct writes');
select is(pg_temp.run(format('update public.customers set confirmed_at = now() where user_id = %L', pg_temp.u(10))), 'ok:0', 'and cannot confirm itself');

-- Its own bookings are its own; booking alone proves nothing.
reset role;
select set_config('t97.mine', pg_temp.at(pg_temp.id(3, 1), interval '-10 days', 'scheduled', 'customer')::text, true);
select is((pg_temp.rec(pg_temp.id(3, 1))).confirmed_at, null, 'its own booking does not confirm a number-only join');
select pg_temp.as_user(pg_temp.u(10));
select is(pg_temp.run(format('select public.cancel_appointment(%L)', current_setting('t97.mine'))), 'ok:1', 'what it booked it may cancel');
reset role;
-- The shop's own visit, completed, proves nothing either; nor no_show; nor a future start.
select pg_temp.finish(pg_temp.at(pg_temp.id(3, 1), interval '1 day', 'confirmed'));
select pg_temp.finish(pg_temp.at(pg_temp.id(3, 1), interval '2 days', 'confirmed', 'customer'), 'no_show');
select pg_temp.finish(pg_temp.at(pg_temp.id(3, 1), interval '-20 days', 'confirmed', 'customer'));
select is((pg_temp.rec(pg_temp.id(3, 1))).confirmed_at, null, 'still unconfirmed');
select is((pg_temp.rec(pg_temp.id(3, 1))).full_name, 'Typed 1', 'the shop learned nothing');
select pg_temp.finish(pg_temp.at(pg_temp.id(3, 1), interval '3 days', 'confirmed', 'customer'));
select isnt((pg_temp.rec(pg_temp.id(3, 1))).confirmed_at, null, 'a completed visit it booked confirms');
select is((pg_temp.rec(pg_temp.id(3, 1))).full_name, 'Account 10 Surname', 'and the account''s name reaches the shop');
select is(pg_temp.links(pg_temp.id(3, 1)), 'phone:confirmed', 'the link says so');
select pg_temp.as_user(pg_temp.u(10));
select is(pg_temp.run(format('select public.cancel_appointment(%L)', current_setting('t97.shop'))), 'ok:1', 'the restriction is gone');
select is((select count(*)::int from public.customers), 1, 'and the record is readable');
select ok(not pg_temp.seen(current_setting('t97.old')::uuid), 'the older history stays hidden');

-- An e-mail join: everything, no restriction, confirmed by the shop's completed visit.
select pg_temp.as_user(pg_temp.u(12));
select ok(pg_temp.seen(current_setting('t97.mail_old')::uuid), 'all the history');
select is((select count(*)::int from public.customers), 0, 'still not the typed record');
select is(pg_temp.run(format('select public.reschedule_appointment(%L, (select slot.starts_at from public.get_available_slots(%L, current_date + 12, %L) slot limit 1))', current_setting('t97.mail'), pg_temp.id(2, 1), pg_temp.id(5, 1))) <> 'P0068', true, 'not restricted');
select is(pg_temp.run(format('select public.cancel_appointment(%L)', current_setting('t97.mail'))), 'ok:1', 'cancels the shop''s booking');
reset role;
select pg_temp.finish(pg_temp.at(pg_temp.id(3, 2), interval '2 days', 'confirmed'));
select isnt((pg_temp.rec(pg_temp.id(3, 2))).confirmed_at, null, 'a completed visit confirms an e-mail join');
select is(pg_temp.links(pg_temp.id(3, 2)), 'email:confirmed', 'link confirmed');

-- History completed before the join never confirms; an own booking confirms an e-mail join.
select pg_temp.signup(13);
select pg_temp.walkin(1, 3, null, 't97-13@example.com');
select pg_temp.at(pg_temp.id(3, 3), interval '40 days', 'completed');
select pg_temp.as_user(pg_temp.u(13));
select public.claim_my_records();
select is((pg_temp.rec(pg_temp.id(3, 3))).confirmed_at, null, 'old history proves nothing');
reset role;
select pg_temp.at(pg_temp.id(3, 3), interval '-5 days', 'scheduled', 'customer');
select isnt((pg_temp.rec(pg_temp.id(3, 3))).confirmed_at, null, 'its own booking does, by e-mail');

-- A rows of the account that it created is confirmed and readable as before.
select pg_temp.signup(14);
select pg_temp.as_user(pg_temp.u(14));
select isnt((select confirmed_at from public.ensure_my_customer(pg_temp.id(1, 2))), null, 'an own record is confirmed from the start');
select is((select count(*)::int from public.customers), 1, 'and readable');

select * from finish();
rollback;
