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


create function pg_temp.save(name text, phone text) returns text language sql as $$
  select coalesce(public.update_my_profile(name, phone, 'Typed') ->> 'code', 'saved')
$$;
create function pg_temp.try_save(name text, phone text) returns text language plpgsql as $$
begin return pg_temp.save(name, phone); exception when others then return sqlstate; end $$;
create function pg_temp.refuse(appt uuid) returns text language sql as $$ select pg_temp.run(format('select public.refuse_item(%L)', appt)) $$;
create function pg_temp.staff_notices() returns integer language sql security definer as $$
  select count(*)::int from public.notifications where user_id in (pg_temp.u(1), pg_temp.u(2))
$$;
create function pg_temp.age_attempts(days integer) returns void language sql security definer as $$
  update public.phone_attempts set at = at - days * interval '1 day'
$$;

-- "Não reconheço" with nothing of its own at the business.
select pg_temp.signup(10, '81911110010');
select pg_temp.walkin(1, 1, '81911110010');
select set_config('t97.old', pg_temp.at(pg_temp.id(3, 1), interval '30 days', 'completed')::text, true);
select pg_temp.as_user(pg_temp.u(1));
select set_config('t97.a', pg_temp.book(1, pg_temp.id(3, 1), 2)::text, true);
select set_config('t97.n', pg_temp.staff_notices()::text, true);
select pg_temp.as_user(pg_temp.u(10));
select is(pg_temp.refuse(current_setting('t97.a')::uuid), 'ok:1', 'the account refuses the shop''s item');
select ok(not pg_temp.seen(current_setting('t97.a')::uuid), 'it leaves the account');
select is((pg_temp.rec(pg_temp.id(3, 1))).user_id, null, 'the record is unlinked');
select is((pg_temp.rec(pg_temp.id(3, 1))).full_name || '/' || (pg_temp.rec(pg_temp.id(3, 1))).phone, 'Typed 1/81911110010', 'with what the shop typed');
reset role;
select ok((select refused_at is not null and status <> 'cancelled' from public.appointments where id = current_setting('t97.a')::uuid), 'the booking stays on the agenda, marked');
select ok(not (select hidden_from_customer from public.appointments where id = current_setting('t97.old')::uuid), 'nothing stays hidden on an unlinked record');
select is(pg_temp.staff_notices()::text, current_setting('t97.n'), 'the business is not notified');
select is((select count(*)::int from public.notifications where user_id = pg_temp.u(10)), 0, 'the account''s notices about it go');
select is(pg_temp.links(pg_temp.id(3, 1)), 'phone:refused', 'the link records the refusal');
-- Nothing brings it back.
select pg_temp.as_user(pg_temp.u(10));
select is(public.claim_my_records(), 0, 'not a sign-in');
select pg_temp.as_user(pg_temp.u(1));
select pg_temp.book(1, pg_temp.id(3, 1), 3);
select is((pg_temp.rec(pg_temp.id(3, 1))).user_id, null, 'not a booking');
reset role;
update public.customers set email = 't97-10@example.com' where id = pg_temp.id(3, 1);
select pg_temp.as_user(pg_temp.u(10));
select is(public.claim_my_records(), 0, 'not an e-mail claim');
select isnt((select id from public.ensure_my_customer(pg_temp.id(1, 1))), pg_temp.id(3, 1), 'booking there themselves gives a new record');
reset role;
select is((pg_temp.rec(pg_temp.id(3, 1))).user_id, null, 'and no merge brings the refused one');
-- Another account with that number does not get the refused record either.
update public.profiles set phone = null where user_id = pg_temp.u(10);
select pg_temp.signup(11, '81911110010');
select pg_temp.as_user(pg_temp.u(11));
select is(public.claim_my_records(), 0, 'the refused number joins nobody to that record');

-- With its own activity there, only the disputed item moves.
reset role;
select pg_temp.signup(12, '81911110012');
select pg_temp.walkin(2, 2, '81911110012');
select pg_temp.as_user(pg_temp.u(2));
select set_config('t97.shop', pg_temp.book(2, pg_temp.id(3, 2), 2)::text, true);
select set_config('t97.other', pg_temp.book(2, pg_temp.id(3, 2), 3)::text, true);
reset role;
select set_config('t97.mine', pg_temp.at(pg_temp.id(3, 2), interval '-10 days', 'scheduled', 'customer')::text, true);
select pg_temp.as_user(pg_temp.u(12));
select is(pg_temp.refuse(current_setting('t97.mine')::uuid), 'P0010', 'its own booking is not refused');
select is(pg_temp.refuse(current_setting('t97.shop')::uuid), 'ok:1', 'the shop''s one is');
select ok(not pg_temp.seen(current_setting('t97.shop')::uuid), 'gone from the account');
select ok(pg_temp.seen(current_setting('t97.other')::uuid) and pg_temp.seen(current_setting('t97.mine')::uuid), 'the rest stays');
select isnt((pg_temp.of_appt(current_setting('t97.shop')::uuid)).id, pg_temp.id(3, 2), 'it moved to another record');
select is((pg_temp.of_appt(current_setting('t97.shop')::uuid)).user_id, null, 'without account');
select is((pg_temp.of_appt(current_setting('t97.shop')::uuid)).full_name, 'Typed 2', 'under the typed name');
select is((pg_temp.rec(pg_temp.id(3, 2))).user_id, pg_temp.u(12), 'the link remains');
select is(public.claim_my_records(), 0, 'and the moved record does not come back');
-- Somebody else's item.
select pg_temp.as_user(pg_temp.u(11));
select is(pg_temp.refuse(current_setting('t97.other')::uuid), 'P0010', 'nobody refuses another''s item');

-- The shop corrects the number of an unconfirmed join: the join ends, no block.
reset role;
select pg_temp.signup(13, '81911110013');
select pg_temp.walkin(1, 3, '81911110013');
select pg_temp.as_user(pg_temp.u(1));
select set_config('t97.c', pg_temp.book(1, pg_temp.id(3, 3), 6)::text, true);
reset role;
select set_config('t97.cmine', pg_temp.at(pg_temp.id(3, 3), interval '-11 days', 'scheduled', 'customer')::text, true);
select pg_temp.as_user(pg_temp.u(1));
update public.customers set full_name = 'Typed again' where id = pg_temp.id(3, 3);
select is((pg_temp.rec(pg_temp.id(3, 3))).user_id, pg_temp.u(13), 'another field leaves the join');
select public.lookup_contact(pg_temp.id(1, 1), '81911119999');
update public.customers set phone = '81911119999' where id = pg_temp.id(3, 3);
select is((pg_temp.rec(pg_temp.id(3, 3))).user_id, null, 'correcting the matched number ends it');
select is((pg_temp.of_appt(current_setting('t97.cmine')::uuid)).user_id, pg_temp.u(13), 'what the account booked stays with it');
select is((pg_temp.of_appt(current_setting('t97.cmine')::uuid)).full_name, 'Account S.', 'and the shop sees only the partial name');
select is((pg_temp.of_appt(current_setting('t97.cmine')::uuid)).phone, null, 'no phone');
select is(pg_temp.links(pg_temp.id(3, 3)), 'phone:contact_corrected', 'written down');

-- Phone changes: the first is free, then one a day and three in thirty days.
reset role;
select set_config('request.jwt.claim.sub', '', true);
select pg_temp.signup(20), pg_temp.signup(21, '81933330021');
select pg_temp.walkin(1, 30, '81933330001');
select pg_temp.as_user(pg_temp.u(20));
select is(pg_temp.try_save('A', '81933330001'), 'saved', 'the first number is free');
select is((pg_temp.rec(pg_temp.id(3, 30))).user_id, pg_temp.u(20), 'and saving it joins its records');
select is(pg_temp.try_save('A B', '81933330001'), 'saved', 'the same number is no change');
select is(pg_temp.try_save('A', '81933330002'), 'saved', 'one change');
select is(pg_temp.try_save('A', '81933330003'), 'P0069', 'not two in a day');
select is(pg_temp.try_save('A', null), 'saved', 'clearing is allowed');
select is(pg_temp.try_save('A', '81933330003'), 'P0069', 'setting after clearing counts');
select pg_temp.age_attempts(2);
select is(pg_temp.try_save('A', '81933330021'), 'P0066', 'a taken number is refused');
select is(pg_temp.try_save('A', '81933330021'), 'P0066', 'twice');
select is(pg_temp.try_save('A', '81933330003'), 'saved', 'two refusals leave room for the right number; second change in thirty days');
select pg_temp.age_attempts(2);
select is(pg_temp.try_save('A', '81933330021'), 'P0066', 'refusals do not use the thirty days');
select is(pg_temp.try_save('A', '81933330005'), 'saved', 'third change in thirty days');
select pg_temp.age_attempts(2);
select is(pg_temp.try_save('A', '81933330004'), 'P0069', 'no fourth');
select is(pg_temp.run(format('select public.lift_phone_limit(%L)', pg_temp.u(20))), '42501', 'nobody lifts their own limit');
select is(pg_temp.run($$select public.release_phone('81933330021')$$), '42501', 'nor releases a number');
select is(pg_temp.run('delete from public.phone_attempts'), '42501', 'nor erases the log');
reset role;
set local role service_role;
select public.lift_phone_limit(pg_temp.u(20));
select public.release_phone('(81) 93333-0021');
reset role;
select is((select phone from public.profiles where user_id = pg_temp.u(21)), null, 'support releases a number');
select is((select old_value from public.customer_phone_history where reason = 'release'), '81933330021', 'and it is logged');
select pg_temp.as_user(pg_temp.u(20));
select is(pg_temp.try_save('A', '81933330021'), 'saved', 'after support lifts');
-- A new account probing: three refused numbers a day, then nothing that could tell free from taken.
reset role;
select pg_temp.signup(22);
select pg_temp.as_user(pg_temp.u(22));
select is(pg_temp.try_save('B', '81933330021'), 'P0066', 'probe 1');
select is(pg_temp.try_save('B', '81933330021'), 'P0066', 'probe 2');
select is(pg_temp.try_save('B', '81933330021'), 'P0066', 'probe 3');
select is(pg_temp.try_save('B', '81933330021'), 'P0069', 'no fourth');
select is(pg_temp.try_save('B', '81933330099'), 'P0069', 'free or taken answer the same');
select is(pg_temp.try_save('B name', null), 'saved', 'the rest of the profile still saves');
select pg_temp.age_attempts(2);
select is(pg_temp.try_save('B', '81933330099'), 'saved', 'the next day, the first number, still free');

-- Account deletion with an unconfirmed number-only join.
reset role;
select pg_temp.signup(40, '81944440040');
select pg_temp.walkin(2, 40, '81944440040');
select pg_temp.at(pg_temp.id(3, 40), interval '30 days', 'completed');
select pg_temp.as_user(pg_temp.u(2));
select set_config('t97.d', pg_temp.book(2, pg_temp.id(3, 40), 8)::text, true);
reset role;
select set_config('t97.dmine', pg_temp.at(pg_temp.id(3, 40), interval '-12 days', 'scheduled', 'customer')::text, true);
select pg_temp.as_user(pg_temp.u(40));
select is(pg_temp.run('select public.prepare_account_deletion()'), 'P0018', 'its own future booking blocks');
select public.cancel_appointment(current_setting('t97.dmine')::uuid);
select is(pg_temp.run('select public.prepare_account_deletion()'), 'ok:1', 'the shop''s future bookings do not');
reset role;
select is((pg_temp.rec(pg_temp.id(3, 40))).full_name || '/' || (pg_temp.rec(pg_temp.id(3, 40))).phone, 'Typed 40/81944440040', 'the shop keeps its record');
select is((pg_temp.rec(pg_temp.id(3, 40))).user_id, null, 'unlinked');
select is((pg_temp.of_appt(current_setting('t97.d')::uuid)).id, pg_temp.id(3, 40), 'its booking stays there');
select is((pg_temp.of_appt(current_setting('t97.dmine')::uuid)).full_name, 'Cliente removido', 'what the account booked goes anonymous');
-- Created again with the same number: joined again, still restricted, history still hidden.
delete from auth.users where id = pg_temp.u(40);
select pg_temp.signup(41, '81944440040');
select pg_temp.as_user(pg_temp.u(41));
select is(public.claim_my_records(), 1, 'a new account with the number joins the shop''s record');
select is(pg_temp.run(format('select public.cancel_appointment(%L)', current_setting('t97.d'))), 'P0068', 'restricted again');
select is((select count(*)::int from public.appointments), 1, 'only what is ahead');

select * from finish();
rollback;
