begin;

create extension if not exists pgtap with schema extensions;

select no_plan();

create function pg_temp.u(n integer) returns uuid language sql as $$ select ('a1040000-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid $$;
create function pg_temp.id(kind integer, n integer) returns uuid language sql as $$ select ('a104' || kind || '000-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid $$;
create function pg_temp.as_user(who uuid) returns void language sql as $$
  select set_config('role', 'authenticated', true), set_config('request.jwt.claim.role', 'authenticated', true), set_config('request.jwt.claim.sub', who::text, true)
$$;
create function pg_temp.run(sql text) returns text language plpgsql as $$
declare n integer;
begin execute sql; get diagnostics n = row_count; return 'ok:' || n; exception when others then return sqlstate; end $$;
create function pg_temp.signup(n integer, name text, phone text, confirmed boolean default true) returns void language sql as $$
  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, last_sign_in_at, created_at, updated_at, raw_user_meta_data,
    confirmation_token, recovery_token, email_change, email_change_token_new, email_change_token_current, phone_change, phone_change_token, reauthentication_token)
  values ('00000000-0000-0000-0000-000000000000', pg_temp.u(n), 'authenticated', 'authenticated', 't104-' || n || '@example.com', 'x', case when confirmed then now() end, now(), now(), now(),
    jsonb_strip_nulls(jsonb_build_object('phone', phone, 'full_name', name)), '', '', '', '', '', '', '', '')
$$;
create function pg_temp.walkin(n integer, name text, phone text, shop integer default 1) returns uuid language sql as $$
  insert into public.customers (id, shop_id, full_name, phone) values (pg_temp.id(3, n), pg_temp.id(1, shop), name, phone) returning id
$$;
create function pg_temp.book(cust uuid, days integer, pro integer default 1, source public.appointment_source default 'owner') returns uuid language sql as $$
  select id from public.book_appointment(pg_temp.id(5, pro), cust, date_trunc('hour', now()) + days * interval '1 day', source, null, null, null, true)
$$;
create function pg_temp.rec(cust uuid) returns public.customers language sql security definer as $$ select * from public.customers where id = cust $$;
create function pg_temp.look(term text, shop integer default 1) returns jsonb language sql as $$ select public.lookup_contact(case when shop is null then null else pg_temp.id(1, shop) end, term) $$;
create function pg_temp.found(term text, shop integer default 1) returns text language sql as $$
  select concat_ws('|', r ->> 'status', r -> 'record' ->> 'name', r ->> 'account_name') from (select pg_temp.look(term, shop) r) x
$$;
create function pg_temp.names(term text default null, shop integer default 1) returns text language sql as $$
  select coalesce(string_agg(full_name, ',' order by full_name), '') from public.search_shop_customers(case when shop is null then null else pg_temp.id(1, shop) end, term)
$$;
create function pg_temp.lookups() returns integer language sql security definer as $$ select count(*)::int from public.zenc_lookups where shop_id = pg_temp.id(1, 1) $$;
create function pg_temp.age(hours integer) returns void language sql security definer as $$ update public.zenc_lookups set at = at - hours * interval '1 hour' $$;

update public.app_settings set email_claim_enabled = true;
-- 1, 2 own the businesses; 3 is a professional of the first.
select pg_temp.signup(1, 'Owner', null), pg_temp.signup(2, 'Other', null), pg_temp.signup(3, 'Pro', null);
update public.profiles set role = 'owner' where user_id in (pg_temp.u(1), pg_temp.u(2));
update public.profiles set role = 'professional' where user_id = pg_temp.u(3);
insert into public.shops (id, name, slug, owner_user_id, timezone, setup_completed_at)
select pg_temp.id(1, n), 'Shop ' || n, 't104-' || n, pg_temp.u(n), 'America/Sao_Paulo', now() from generate_series(1, 2) n;
insert into public.services (id, shop_id, name, duration_minutes, price_cents) values (pg_temp.id(4, 1), pg_temp.id(1, 1), 'Cut', 30, 1000);
insert into public.professionals (id, shop_id, name, user_id) values (pg_temp.id(2, 1), pg_temp.id(1, 1), 'Pro', pg_temp.u(3)), (pg_temp.id(2, 2), pg_temp.id(1, 1), 'Colleague', null);
insert into public.professional_services (id, shop_id, professional_id, service_id) select pg_temp.id(5, n), pg_temp.id(1, 1), pg_temp.id(2, n), pg_temp.id(4, 1) from generate_series(1, 2) n;

select pg_temp.signup(10, 'Samuel Neres', '81911104010'), pg_temp.signup(11, 'Marina Alves', '81911104011'), pg_temp.signup(12, 'Nao Confirmado', '81911104012', false);
select pg_temp.walkin(1, 'Mario', '81911104010'), pg_temp.walkin(2, 'Joana Lima', '81911104002'), pg_temp.walkin(3, 'Álvaro Dias', '81911104003');

-- The shop's own customers.
select pg_temp.as_user(pg_temp.u(1));
select pg_temp.book(pg_temp.id(3, 3), 2, 2);
select is(pg_temp.names(), 'Álvaro Dias,Joana Lima,Mario', 'empty: the recent customers');
select is((select full_name from public.search_shop_customers(pg_temp.id(1, 1)) limit 1), 'Álvaro Dias', 'the one seen last comes first');
select is(pg_temp.names('alvaro'), 'Álvaro Dias', 'part of a name, accents apart');
select is(pg_temp.names('04002'), 'Joana Lima', 'part of a number');
select is(pg_temp.names('(81) 91110-4002'), 'Joana Lima', 'a whole number however written');
select is(pg_temp.lookups(), 0, 'searching the business''s own customers asks Zenc nothing');
select pg_temp.as_user(pg_temp.u(3));
select is(pg_temp.names(null, null), '', 'a professional sees only their own clients');
select pg_temp.as_user(pg_temp.u(2));
select is(pg_temp.names(null, 2), '', 'another business sees none of them in its own');
select is(pg_temp.run(format('select * from public.search_shop_customers(%L)', pg_temp.id(1, 1))), 'P0008', 'nor can ask for this one');
select is(pg_temp.run(format('select public.lookup_contact(%L, ''81911104010'')', pg_temp.id(1, 1))), 'P0008', 'and cannot look up in this one');
select pg_temp.as_user(pg_temp.u(10));
select is(pg_temp.run(format('select * from public.search_shop_customers(%L)', pg_temp.id(1, 1))), 'P0008', 'a customer searches nothing');
select is(pg_temp.run(format('select public.lookup_contact(%L, ''81911104011'')', pg_temp.id(1, 1))), 'P0008', 'nor looks up');

-- Looking a whole number or e-mail up.
select pg_temp.as_user(pg_temp.u(1));
select is(pg_temp.found('81911104011'), 'account|Marina A.', 'nothing in the business: the partial name, and that there is an account');
select is(pg_temp.found('t104-11@example.com'), 'account|Marina A.', 'by e-mail too');
select is(pg_temp.found('81911104099'), 'none', 'nobody');
select is(pg_temp.found('81911104012'), 'none', 'an account with an unconfirmed e-mail is nobody');
select is(pg_temp.found('81911104010'), 'record|Mario|Samuel N.', 'the business''s own record with that number, and whose number it is');
select is(pg_temp.found('81911104002'), 'record|Joana Lima', 'its own record with no account');
select is(pg_temp.found('8191110'), 'invalid', 'not a whole number');
select is(pg_temp.found('marina'), 'invalid', 'a name is never looked up across businesses');
select ok((select pg_temp.look('81911104011')::text !~ 'Alves|phone|a1040000'), 'nothing else of the account: no surname, number or id');
select is(pg_temp.lookups(), 6, 'each different one counted once, repeats not');
select pg_temp.as_user(pg_temp.u(3));
select is(pg_temp.found('81911104003', null), 'record|Álvaro Dias', 'a colleague''s client is found by the whole number');

-- Picking the Zenc match, and the booking that follows.
select pg_temp.as_user(pg_temp.u(1));
select is(pg_temp.run(format('select public.pick_zenc_match(%L, ''81911104088'')', pg_temp.id(1, 1))), 'P0070', 'no pick without the name having been shown');
select set_config('t104.p', public.pick_zenc_match(pg_temp.id(1, 1), '81911104011') ->> 'id', true);
select is((pg_temp.rec(current_setting('t104.p')::uuid)).full_name || '/' || (pg_temp.rec(current_setting('t104.p')::uuid)).phone, 'Marina A./81911104011', 'the record holds the partial name and the typed number');
select is((pg_temp.rec(current_setting('t104.p')::uuid)).user_id, null, 'not joined before there is something to join');
select is(public.pick_zenc_match(pg_temp.id(1, 1), '81911104011') ->> 'id', current_setting('t104.p'), 'picking again gives the same record');
select pg_temp.book(current_setting('t104.p')::uuid, 4);
select is((pg_temp.rec(current_setting('t104.p')::uuid)).user_id, pg_temp.u(11), 'the booking joins it');
reset role;
select ok((select checked from public.customer_links where customer_id = current_setting('t104.p')::uuid), 'as checked by staff');
select ok(not public.link_restricted(current_setting('t104.p')::uuid), 'so nothing is restricted');

-- "Mario" with Samuel's number: whoever saw the name may book it; whoever did not, joins nothing.
select pg_temp.as_user(pg_temp.u(3));
select pg_temp.book(pg_temp.id(3, 1), 5, 1, 'professional');
select is((pg_temp.rec(pg_temp.id(3, 1))).user_id, null, 'a staff member who was not shown the name: different names, no join');
select pg_temp.as_user(pg_temp.u(1));
select is(public.preview_record(pg_temp.id(3, 1)) ->> 'account_name', 'Samuel N.', 'picking the record shows whose number it is');
select pg_temp.book(pg_temp.id(3, 1), 6);
select is((pg_temp.rec(pg_temp.id(3, 1))).user_id, pg_temp.u(10), 'shown, then booked: joined');
reset role;
select ok((select checked from public.customer_links where customer_id = pg_temp.id(3, 1) and ended_at is null), 'checked');

-- "Checked" needs the name to have been shown for that record, with that number.
select pg_temp.signup(13, 'Pedro Prado', '81911104013'), pg_temp.signup(14, 'Carla Reis', '81911104014');
select pg_temp.walkin(4, 'Outro', '81911104099');
select pg_temp.as_user(pg_temp.u(1));
select pg_temp.look('81911104013'); -- shown for no record
reset role;
select set_config('request.jwt.claim.sub', '', true);
select pg_temp.walkin(5, 'Nada', '81911104013');
select pg_temp.as_user(pg_temp.u(1));
select pg_temp.book(pg_temp.id(3, 5), 7);
select is((pg_temp.rec(pg_temp.id(3, 5))).user_id, null, 'a name seen for a search does not check a record typed afterwards');
select public.preview_record(pg_temp.id(3, 4));
reset role;
select set_config('request.jwt.claim.sub', '', true);
update public.customers set phone = '81911104014' where id = pg_temp.id(3, 4);
select pg_temp.as_user(pg_temp.u(1));
select pg_temp.book(pg_temp.id(3, 4), 8);
select is((pg_temp.rec(pg_temp.id(3, 4))).user_id, null, 'nor does a preview of another number');
select is(pg_temp.run(format('insert into public.zenc_shown (shop_id, actor, customer_id, account_id, contact_hash) values (%L, %L, %L, %L, ''x'')', pg_temp.id(1, 1), pg_temp.u(1), pg_temp.id(3, 4), pg_temp.u(14))), '42501', 'nobody writes it by hand');
select is(pg_temp.run('select * from public.zenc_lookups'), '42501', 'nor reads the log');
select is(pg_temp.run(format('select public.was_shown(%L, %L)', pg_temp.id(3, 4), pg_temp.u(14))), '42501', 'nor asks it');
select pg_temp.as_user(pg_temp.u(2));
select is(pg_temp.run(format('select public.preview_record(%L)', pg_temp.id(3, 4))), 'P0008', 'another business previews nothing here');

-- 30 an hour and 100 a day for the business, all staff together.
reset role;
delete from public.zenc_lookups;
select pg_temp.as_user(pg_temp.u(1));
select pg_temp.look('8191234' || lpad(n::text, 4, '0')) from generate_series(1, 29) n;
select pg_temp.as_user(pg_temp.u(3));
select is(pg_temp.found('81912340030', null), 'none', 'the thirtieth, by another staff member');
select is(pg_temp.found('81911104011', null), 'record|Marina A.|Marina A.', 'what needs no Zenc question still answers');
select is(pg_temp.found('81912340031', null), 'limited', 'the thirty-first is refused to everyone');
select pg_temp.as_user(pg_temp.u(1));
select is(pg_temp.found('81911104014'), 'limited|Outro', 'past the limit: its own record, and not whether there is an account');
select is(pg_temp.found('81912340001'), 'none', 'one already asked this hour is not asked again');
select is(public.preview_record(pg_temp.id(3, 4)) ->> 'account_name', null, 'no preview past the limit');
select is((public.preview_record(pg_temp.id(3, 4)) ->> 'limited')::boolean, true, 'it says so');
select pg_temp.age(2);
select is(pg_temp.found('81911104014'), 'record|Outro|Carla R.', 'an hour later it answers');
select pg_temp.age(2);
select pg_temp.look('8192345' || lpad(n::text, 4, '0')) from generate_series(1, 30) n;
select pg_temp.age(2);
select pg_temp.look('8193456' || lpad(n::text, 4, '0')) from generate_series(1, 30) n;
select pg_temp.age(2);
select pg_temp.look('8194567' || lpad(n::text, 4, '0')) from generate_series(1, 30) n;
select is(pg_temp.lookups(), 100, 'a hundred in the day, and no more');
select pg_temp.age(2);
select is(pg_temp.found('81912349999'), 'limited', 'the day''s limit');

-- Registering with an e-mail answers "has an account": the same limit.
select is((select has_account from public.owner_find_or_create_customer(pg_temp.id(1, 1), 'Novo', 't104-14@example.com', null)), false, 'past the limit nothing is said');
select is((select user_id from public.customers where email = 't104-14@example.com'), null, 'and nothing joined');
reset role;
delete from public.zenc_lookups;
select pg_temp.signup(15, 'Rui Sales', null);
select pg_temp.as_user(pg_temp.u(1));
select is((select has_account from public.owner_find_or_create_customer(pg_temp.id(1, 1), 'Rui', 't104-15@example.com', null)), true, 'within it, as before');
select is(pg_temp.lookups(), 1, 'and counted');

-- Old entries go, whichever business asks next: lookups after 30 days, shown names after one.
reset role;
insert into public.zenc_lookups (shop_id, actor, term_hash, found, at) values (pg_temp.id(1, 2), pg_temp.u(2), '\x01', false, now() - interval '31 days');
update public.zenc_shown set shown_at = shown_at - interval '2 days';
select pg_temp.as_user(pg_temp.u(1));
select pg_temp.look('81912398765');
reset role;
select is((select count(*)::int from public.zenc_lookups where at < now() - interval '30 days'), 0, 'another business''s old lookups are gone too');
select is((select count(*)::int from public.zenc_shown where shown_at < now() - interval '1 day'), 0, 'and old shown names');

-- And by themselves once a day, with nobody asking: the periods the privacy policy states.
insert into public.zenc_lookups (shop_id, actor, term_hash, found, at) values (pg_temp.id(1, 2), pg_temp.u(2), '\x02', false, now() - interval '31 days');
insert into public.signup_phone_checks (window_start, source, checks) values (date_trunc('hour', now() - interval '8 days'), '\x02', 1);
select public.purge_contact_logs();
select is((select count(*)::int from public.zenc_lookups where at < now() - interval '30 days'), 0, 'lookups past 30 days');
select is((select count(*)::int from public.signup_phone_checks where window_start < now() - interval '7 days'), 0, 'signup counts past 7 days');
select pg_temp.as_user(pg_temp.u(1));
select is(pg_temp.run('select public.purge_contact_logs()'), '42501', 'nobody calls it by hand');

select * from finish();
rollback;
