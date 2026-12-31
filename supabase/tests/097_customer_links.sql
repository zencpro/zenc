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

-- 10 has a phone; 11 has one but an unconfirmed e-mail; 12 has none.
select pg_temp.signup(10, '81911110010'), pg_temp.signup(11, '81911110011', false), pg_temp.signup(12), pg_temp.signup(13, '81911110013');
select pg_temp.walkin(1, 1, '(81) 91111-0010'), pg_temp.walkin(1, 2, null, 't97-12@example.com'), pg_temp.walkin(1, 3, '81911110011'),
  pg_temp.walkin(1, 4, '81911110013', 't97-12b@example.com'), pg_temp.walkin(2, 5, '81911110010');
select is((select count(*)::int from public.customers where shop_id in (pg_temp.id(1, 1), pg_temp.id(1, 2)) and user_id is not null), 0, 'nothing is joined until something happens');

select pg_temp.as_user(pg_temp.u(1));
select set_config('t97.a1', pg_temp.book(1, pg_temp.id(3, 1), 2)::text, true);
set constraints all immediate;
select is((pg_temp.of_appt(current_setting('t97.a1')::uuid)).user_id, pg_temp.u(10), 'a staff booking joins the record to the account with that phone');
select is((pg_temp.rec(pg_temp.id(3, 1))).full_name, 'Typed 1', 'the shop keeps what it typed');
select is((pg_temp.rec(pg_temp.id(3, 1))).confirmed_at, null, 'unconfirmed');
select is(pg_temp.links(pg_temp.id(3, 1)), 'phone', 'the link is written down');
reset role;
select is((select count(*)::int from public.notification_outbox where recipient_user_id = pg_temp.u(10)), 1, 'the customer is told once');
select pg_temp.as_user(pg_temp.u(1));
select pg_temp.book(1, pg_temp.id(3, 2), 3), pg_temp.book(1, pg_temp.id(3, 3), 4);
select is((pg_temp.rec(pg_temp.id(3, 2))).user_id, pg_temp.u(12), 'by confirmed e-mail too');
select is(pg_temp.links(pg_temp.id(3, 2)), 'email', 'as an e-mail link');
select is((pg_temp.rec(pg_temp.id(3, 3))).user_id, null, 'no phone join for an unconfirmed e-mail');
-- The walk-in has an e-mail of nobody and the phone of 13: the phone joins it.
select pg_temp.book(1, pg_temp.id(3, 4), 5);
select is((pg_temp.rec(pg_temp.id(3, 4))).user_id, pg_temp.u(13), 'an unknown e-mail does not stop the phone');

-- E-mail wins over a phone of another account.
reset role;
select set_config('request.jwt.claim.sub', '', true);
select pg_temp.signup(14, '81911110014'), pg_temp.signup(15);
select pg_temp.walkin(1, 6, '81911110014', 't97-15@example.com'), pg_temp.walkin(1, 7, '81911110016'), pg_temp.walkin(1, 8, '81911110017');
select pg_temp.signup(16, '81911110016'), pg_temp.signup(17, '81911110017');
select pg_temp.as_user(pg_temp.u(1));
select pg_temp.book(1, pg_temp.id(3, 6), 6);
select is((pg_temp.rec(pg_temp.id(3, 6))).user_id, pg_temp.u(15), 'the verified e-mail wins');

-- A sale and a plan join as a booking does.
select public.sell_package(pg_temp.id(3, 7), pg_temp.id(6, 1), pg_temp.id(5, 1), date_trunc('hour', now()) + interval '7 days', null, true);
select is((pg_temp.rec(pg_temp.id(3, 7))).user_id, pg_temp.u(16), 'a package sale joins');
select public.create_recurrence_for_customer(pg_temp.id(3, 8), pg_temp.id(5, 1), 1, current_date + 8, '09:00', true);
select is((pg_temp.rec(pg_temp.id(3, 8))).user_id, pg_temp.u(17), 'a plan joins');

-- At sign-in, in every business.
reset role;
select set_config('request.jwt.claim.sub', '', true);
select pg_temp.signup(18, '81911110018'), pg_temp.signup(19, '81911110019', false);
select pg_temp.walkin(1, 20, '81911110018'), pg_temp.walkin(1, 21, '81911110018'), pg_temp.walkin(2, 22, '81911110018'), pg_temp.walkin(1, 23, '81911110019');
select pg_temp.as_user(pg_temp.u(18));
select is(public.claim_my_records(), 2, 'sign-in joins one active record per business under 0119');
select is(public.claim_my_records(), 0, 'once');
reset role;
select is((select phone from public.customers where id = pg_temp.id(3, 21)), null, 'duplicate walk-in phone in same shop was cleared');
select is((select count(*)::int from public.customer_phone_history where customer_id = pg_temp.id(3, 21) and reason = 'phone_conflict' and old_value = '81911110018'), 1, 'dropped duplicate phone logged as phone_conflict');
select is((select count(*)::int from public.customers where user_id = pg_temp.u(18)), 2, 'one record per business');
select pg_temp.as_user(pg_temp.u(19));
select is(public.claim_my_records(), 0, 'no phone join without a confirmed e-mail');
reset role;

-- A phone record never merges into an own record that proved nothing there.
-- Seeded without violating 0119: own record has no phone, walk-in holds the number, then the account sets that phone.
select pg_temp.signup(24);
insert into public.customers (id, shop_id, user_id, full_name, phone, confirmed_at) values (pg_temp.id(3, 24), pg_temp.id(1, 1), pg_temp.u(24), 'Own', null, now());
select pg_temp.walkin(1, 25, '81911110024');
select pg_temp.as_user(pg_temp.u(24));
select public.update_my_profile('Account 24 Surname', '81911110024', 'Typed');
select is(public.claim_my_records(), 0, 'at sign-in it stays apart');
select pg_temp.as_user(pg_temp.u(1));
select pg_temp.book(1, pg_temp.id(3, 25), 9);
select is((pg_temp.rec(pg_temp.id(3, 25))).user_id, null, 'at a booking too, and the booking is made');
reset role;
-- With a visit the account booked and the shop completed, it merges.
insert into public.appointments (shop_id, professional_id, customer_id, professional_service_id, service_id, starts_at, ends_at, occupied_until, status, source, service_name_snapshot, service_duration_minutes_snapshot, service_price_cents_snapshot, professional_buffer_minutes_snapshot)
values (pg_temp.id(1, 1), pg_temp.id(2, 1), pg_temp.id(3, 24), pg_temp.id(5, 1), pg_temp.id(4, 1), now() - interval '3 days', now() - interval '3 days' + interval '30 minutes', now() - interval '3 days' + interval '30 minutes', 'completed', 'customer', 'Cut', 30, 1000, 0);
select pg_temp.as_user(pg_temp.u(24));
select is(public.claim_my_records(), 1, 'proven: it merges');
reset role;
select is((select count(*)::int from public.customers where id = pg_temp.id(3, 25)), 0, 'the walk-in record is gone');
select is(pg_temp.links(pg_temp.id(3, 24)), 'phone:confirmed', 'and needs no further proof');

-- Staff registering an e-mail goes through the same function.
select pg_temp.signup(26);
select pg_temp.as_user(pg_temp.u(1));
select * from public.owner_find_or_create_customer(pg_temp.id(1, 1), 'New person', 't97-26@example.com', null);
select set_config('t97.c26', (select id::text from public.customers where email = 't97-26@example.com'), true);
select is(pg_temp.links(current_setting('t97.c26')::uuid), 'email', 'registering an account e-mail writes the link');

-- A failure to join never fails the booking.
reset role;
select set_config('request.jwt.claim.sub', '', true);
select pg_temp.signup(27, '81911110027');
select pg_temp.walkin(1, 27, '81911110027');
create function pg_temp.boom() returns trigger language plpgsql as $$ begin raise exception 'boom'; end $$;
create trigger t97_boom before insert on public.customer_links for each row execute function pg_temp.boom();
select pg_temp.as_user(pg_temp.u(1));
select is(pg_temp.run($$select pg_temp.book(1, pg_temp.id(3, 27), 10)$$), 'ok:1', 'the booking is made');
select is((pg_temp.rec(pg_temp.id(3, 27))).user_id, null, 'without the link');
reset role;
drop trigger t97_boom on public.customer_links;

-- The linking functions are not callable; the table is closed.
select pg_temp.as_user(pg_temp.u(2));
select is(pg_temp.run(format('select public.link_for_staff(%L)', pg_temp.id(3, 27))), '42501', 'link_for_staff is internal');
select is(pg_temp.run(format('select public.link_record(%L, %L, ''email'')', pg_temp.id(3, 27), pg_temp.u(2))), '42501', 'so is link_record');
select is(pg_temp.run('select * from public.customer_links'), '42501', 'nobody reads the links');
-- Another business's owner cannot make a join happen.
select is(pg_temp.run(format('select pg_temp.book(1, %L, 11)', pg_temp.id(3, 27))), 'P0008', 'a stranger books nothing');
select is((pg_temp.rec(pg_temp.id(3, 27))).user_id, null, 'and joins nothing');

-- A confirmed staff account from Shop B is linked by link_for_staff in Shop A (by email and by phone).
reset role;
select set_config('request.jwt.claim.sub', '', true);
select pg_temp.signup(29, '81911110029');
update public.profiles set role = 'professional' where user_id = pg_temp.u(29);
insert into public.professionals (id, shop_id, user_id, name) values (pg_temp.id(2, 29), pg_temp.id(1, 2), pg_temp.u(29), 'Pro B');
select pg_temp.walkin(1, 28, null, 't97-2@example.com'), pg_temp.walkin(1, 29, '81911110029');
select pg_temp.as_user(pg_temp.u(1));
select pg_temp.book(1, pg_temp.id(3, 28), 12), pg_temp.book(1, pg_temp.id(3, 29), 13);
select is((pg_temp.rec(pg_temp.id(3, 28))).user_id, pg_temp.u(2), 'staff booking links a Shop B owner by confirmed email');
select is(pg_temp.links(pg_temp.id(3, 28)), 'email', 'as an email link');
select is((pg_temp.rec(pg_temp.id(3, 29))).user_id, pg_temp.u(29), 'staff booking links a Shop B professional by phone');
select is(pg_temp.links(pg_temp.id(3, 29)), 'phone', 'as a phone link');
reset role;

select * from finish();
rollback;
