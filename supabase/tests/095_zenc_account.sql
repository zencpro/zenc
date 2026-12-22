begin;

create extension if not exists pgtap with schema extensions;

select no_plan();

create function pg_temp.u(n integer) returns uuid language sql as $$ select ('95000000-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid $$;
create function pg_temp.id(kind integer, n integer) returns uuid language sql as $$ select ('95' || kind || '00000-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid $$;
create function pg_temp.as_user(who uuid) returns void language sql as $$
  select set_config('role', 'authenticated', true), set_config('request.jwt.claim.role', 'authenticated', true), set_config('request.jwt.claim.sub', who::text, true)
$$;
create function pg_temp.run(sql text) returns text language plpgsql as $$
declare n integer;
begin execute sql; get diagnostics n = row_count; return 'ok:' || n; exception when others then return sqlstate; end $$;
create function pg_temp.signup(n integer, meta jsonb default '{}') returns void language sql as $$
  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, last_sign_in_at, created_at, updated_at, raw_user_meta_data,
    confirmation_token, recovery_token, email_change, email_change_token_new, email_change_token_current, phone_change, phone_change_token, reauthentication_token)
  values ('00000000-0000-0000-0000-000000000000', pg_temp.u(n), 'authenticated', 'authenticated', 't95-' || n || '@example.com', 'x', now(), now(), now(), now(), meta, '', '', '', '', '', '', '', '')
$$;
-- "name|phone|confirmed" of one record.
create function pg_temp.rec(n integer) returns text language sql security definer as $$
  select full_name || '|' || coalesce(phone, '-') || '|' || case when confirmed_at is null then 'no' else 'yes' end from public.customers where id = pg_temp.id(3, n)
$$;
-- A booking written straight into the table (shop 1 unless said), as a staff or customer action would leave it.
create function pg_temp.visit(customer integer, source text, days integer, status text default 'scheduled', shop integer default 1) returns uuid language sql security definer as $$
  insert into public.appointments (shop_id, professional_id, customer_id, professional_service_id, service_id, starts_at, ends_at, occupied_until, status, source,
    service_name_snapshot, service_duration_minutes_snapshot, service_price_cents_snapshot, professional_buffer_minutes_snapshot)
  values (pg_temp.id(1, shop), pg_temp.id(2, shop), pg_temp.id(3, customer), pg_temp.id(5, shop), pg_temp.id(4, shop),
    date_trunc('hour', now()) + days * interval '1 day' + customer * interval '1 hour', date_trunc('hour', now()) + days * interval '1 day' + customer * interval '1 hour' + interval '30 minutes',
    date_trunc('hour', now()) + days * interval '1 day' + customer * interval '1 hour' + interval '30 minutes', status::public.appointment_status, source::public.appointment_source, 'Cut', 30, 1000, 0)
  returning id
$$;

-- 1 and 2 owners, 3 professional, 4..7 customers.
select pg_temp.signup(n) from generate_series(1, 3) n;
select pg_temp.signup(4, '{"full_name":"Marina Alves"}');
select pg_temp.signup(5, '{"full_name":"Bia"}');
update public.profiles set role = 'owner' where user_id in (pg_temp.u(1), pg_temp.u(2));
update public.profiles set role = 'professional' where user_id = pg_temp.u(3);
insert into public.app_settings (email_claim_enabled) values (true) on conflict (singleton) do update set email_claim_enabled = true;
insert into public.shops (id, name, slug, owner_user_id, timezone, setup_completed_at)
select pg_temp.id(1, n), 'Shop ' || n, 't95-' || n, pg_temp.u(n), 'America/Sao_Paulo', now() from generate_series(1, 2) n;
insert into public.professionals (id, shop_id, name, user_id) values (pg_temp.id(2, 1), pg_temp.id(1, 1), 'Pro', pg_temp.u(3)), (pg_temp.id(2, 2), pg_temp.id(1, 2), 'Other', null);
insert into public.services (id, shop_id, name, duration_minutes, price_cents) select pg_temp.id(4, n), pg_temp.id(1, n), 'Cut', 30, 1000 from generate_series(1, 2) n;
insert into public.professional_services (id, shop_id, professional_id, service_id) select pg_temp.id(5, n), pg_temp.id(1, n), pg_temp.id(2, n), pg_temp.id(4, n) from generate_series(1, 2) n;

-- Normalisation.
select is(public.normalize_br_phone(i), e, 'normalises ' || coalesce(i, 'null')) from (values
  ('(81) 99999-1234', '81999991234'), ('+55 81 99999-1234', '81999991234'), ('5581999991234', '81999991234'), ('081999991234', '81999991234'),
  ('0 21 81 99999-1234', '81999991234'), ('8199991234', '81999991234'), ('8133334444', '8133334444'), ('55 81 3333-4444', '8133334444'),
  ('55999991234', '55999991234'), ('999991234', null), ('+1 415 555 0100', null), ('0199991234', null), ('', null), (null, null)) as t(i, e);

-- Records: 1 = Marina at shop 1 (typed by staff), 2 = Marina at shop 2, 3 = walk-in.
insert into public.customers (id, shop_id, user_id, full_name, phone) values
  (pg_temp.id(3, 1), pg_temp.id(1, 1), pg_temp.u(4), 'Marina (loja)', '8133334444'),
  (pg_temp.id(3, 2), pg_temp.id(1, 2), pg_temp.u(4), 'Mari', null),
  (pg_temp.id(3, 3), pg_temp.id(1, 1), null, 'Balcao', '(81) 98888-0000');
select is(pg_temp.rec(1), 'Marina (loja)|8133334444|no', 'a record linked without the customer doing anything keeps what was typed');

-- Privacy: changing the account touches no unconfirmed record.
select pg_temp.as_user(pg_temp.u(4));
select is(pg_temp.run($$select public.update_my_profile('Marina Alves', '81 99999-1234', 'Mari')$$), 'ok:1', 'the customer saves the profile');
reset role;
select is((select phone from public.profiles where user_id = pg_temp.u(4)), '81999991234', 'the phone lives on the account, normalised');
select is(pg_temp.rec(1), 'Marina (loja)|8133334444|no', 'and no unconfirmed record changes');
select pg_temp.as_user(pg_temp.u(1));
select is((select full_name || '|' || phone from public.customers where id = pg_temp.id(3, 1)), 'Marina (loja)|8133334444', 'the owner sees nothing new');
select is((select count(*)::int from public.profiles where user_id = pg_temp.u(4)), 0, 'the owner cannot read the account');
select is(pg_temp.run('select * from public.customer_phone_history'), '42501', 'nor the history');
select is(pg_temp.run(format('update public.customers set confirmed_at = now() where id = %L', pg_temp.id(3, 1))), 'ok:1', 'a write that tries to confirm a record');
reset role;
select is(pg_temp.rec(1), 'Marina (loja)|8133334444|no', 'does not confirm it');
select pg_temp.as_user(pg_temp.u(2));
select is((select count(*)::int from public.customers where id = pg_temp.id(3, 1)), 0, 'another owner does not see the record');
select pg_temp.as_user(pg_temp.u(3));
select is((select count(*)::int from public.profiles where user_id = pg_temp.u(4)), 0, 'the professional cannot read the account');
reset role;
set local role anon;
select is(pg_temp.run('select phone from public.profiles'), '42501', 'a visitor reads no account');
select is(pg_temp.run('select public.claim_my_records()'), '42501', 'and claims nothing');
reset role;

-- Confirmation: not by the shop's booking, nor by a visit marked completed before it happens.
select pg_temp.visit(1, 'owner', 2);
select is(pg_temp.rec(1), 'Marina (loja)|8133334444|no', 'a booking the shop made does not confirm');
update public.appointments set status = 'completed' where customer_id = pg_temp.id(3, 1);
select is(pg_temp.rec(1), 'Marina (loja)|8133334444|no', 'nor one completed before it starts');
select pg_temp.visit(1, 'owner', -2);
update public.appointments set status = 'completed' where customer_id = pg_temp.id(3, 1) and starts_at < now();
select is(pg_temp.rec(1), 'Marina Alves|81999991234|yes', 'a completed visit confirms and brings the account''s name and phone');
select ok(exists (select 1 from public.customer_phone_history where customer_id = pg_temp.id(3, 1) and field = 'phone' and old_value = '8133334444'), 'the replaced phone is kept');
select ok(exists (select 1 from public.customer_phone_history where customer_id = pg_temp.id(3, 1) and field = 'full_name' and old_value = 'Marina (loja)'), 'and the replaced name');
select pg_temp.visit(2, 'customer', 3, 'scheduled', 2);
select is(pg_temp.rec(2), 'Marina Alves|81999991234|yes', 'a booking the customer makes confirms at once');

-- Sync and the owner's save.
select pg_temp.as_user(pg_temp.u(4));
select public.update_my_profile('Marina A. Alves', '81 97777-6666');
reset role;
select is(pg_temp.rec(1), 'Marina A. Alves|81977776666|yes', 'the change reaches shop 1');
select is(pg_temp.rec(2), 'Marina A. Alves|81977776666|yes', 'and shop 2');
select pg_temp.as_user(pg_temp.u(1));
select is(pg_temp.run(format($$update public.customers set full_name = ' marina a. alves ', phone = '+55 (81) 97777-6666', email = null where id = %L$$, pg_temp.id(3, 1))), 'ok:1', 'a save that means the same passes');
select is(pg_temp.rec(1), 'Marina A. Alves|81977776666|yes', 'and keeps the stored values');
select is(pg_temp.run(format($$update public.customers set phone = '81911112222' where id = %L$$, pg_temp.id(3, 1))), 'P0067', 'another phone is refused');
select is(pg_temp.run(format($$update public.customers set full_name = 'Outra' where id = %L$$, pg_temp.id(3, 1))), 'P0067', 'another name too');
select is(pg_temp.run(format($$update public.customers set active = false, archived_at = now() where id = %L$$, pg_temp.id(3, 1))), 'ok:1', 'archiving still works');
select is(pg_temp.run(format($$update public.customers set full_name = 'Balcao Silva', phone = '81900001111' where id = %L$$, pg_temp.id(3, 3))), 'P0070', 'changing a record phone without prior lookup is refused');
select public.lookup_contact(pg_temp.id(1, 1), '81900001111');
select is(pg_temp.run(format($$update public.customers set full_name = 'Balcao Silva', phone = '81900001111' where id = %L$$, pg_temp.id(3, 3))), 'ok:1', 'a record without account is edited freely after lookup');
reset role;
select set_config('request.jwt.claim.sub', '', true);
update public.customers set active = true, archived_at = null where id = pg_temp.id(3, 1);

-- A number the account takes over from one shop's record replaces another shop's: what that shop had is kept.
select pg_temp.signup(9, '{"full_name":"Duda"}');
insert into public.customers (id, shop_id, user_id, full_name, phone, confirmed_at) values (pg_temp.id(3, 21), pg_temp.id(1, 2), pg_temp.u(9), 'Duda', null, now());
update public.customers set phone = '81933332222' where id = pg_temp.id(3, 21);
insert into public.customers (id, shop_id, user_id, full_name, phone) values (pg_temp.id(3, 22), pg_temp.id(1, 1), pg_temp.u(9), 'Duda', '81944443333');
select pg_temp.visit(22, 'customer', 9);
select is(pg_temp.rec(21), 'Duda|81944443333|yes', 'the account took the number and it reached the other confirmed record');
select ok(exists (select 1 from public.customer_phone_history where customer_id = pg_temp.id(3, 21) and reason = 'sync' and old_value = '81933332222'), 'and the replaced one is kept');

-- The confirmation never makes the booking fail.
update public.customers set user_id = pg_temp.u(5), confirmed_at = null where id = pg_temp.id(3, 3);
update public.customers set user_id = null where id = pg_temp.id(3, 3);
create function pg_temp.boom() returns trigger language plpgsql as $$ begin raise exception 'sync broke'; end $$;
insert into public.customers (id, shop_id, user_id, full_name) values (pg_temp.id(3, 4), pg_temp.id(1, 1), pg_temp.u(5), 'Bia (loja)');
create trigger t95_boom before update on public.customers for each row when (new.id = '95300000-0000-0000-0000-000000000004') execute function pg_temp.boom();
select lives_ok($$select pg_temp.visit(4, 'customer', 4)$$, 'a booking succeeds even when confirming its record fails');
drop trigger t95_boom on public.customers;

-- The profile without any record; phones that are taken, unchanged or invalid.
select pg_temp.signup(6, '{"full_name":"Nova","phone":"81 96666-5555"}');
select is((select phone from public.profiles where user_id = pg_temp.u(6)), '81966665555', 'the signup phone goes to the account');
select lives_ok($$select pg_temp.signup(7, '{"full_name":"Dup","phone":"81966665555"}')$$, 'a taken phone does not break the signup');
select is((select phone from public.profiles where user_id = pg_temp.u(7)), null, 'the second account has none');
select pg_temp.as_user(pg_temp.u(7));
select is(public.update_my_profile('Dup', '81 96666-5555') ->> 'code', 'P0066', 'saving a taken phone says so');
-- The refusal counts towards the change limit (099); these cases are about something else.
reset role;
delete from public.phone_attempts;
set local role authenticated;
select is(pg_temp.run($$select public.update_my_profile('Dup', '+1 415 555 0100')$$), 'P0017', 'a new foreign number is refused');
reset role;
insert into public.customers (id, shop_id, user_id, full_name) values (pg_temp.id(3, 6), pg_temp.id(1, 1), pg_temp.u(7), 'Sem telefone');
select pg_temp.as_user(pg_temp.u(7));
select is(pg_temp.run($$select public.update_my_profile('Dup', 'abc')$$), 'P0017', 'text is not a phone, even with a record that has none');
reset role;
select set_config('role', 'service_role', true);
select is(pg_temp.run(format($$update public.profiles set role = 'customer' where user_id = %L$$, pg_temp.u(7))), 'ok:1', 'the service role still writes profiles (the phone check runs for it)');
reset role;
delete from public.customers where id = pg_temp.id(3, 6);
select pg_temp.as_user(pg_temp.u(7));
select is(pg_temp.run($$select public.update_my_profile('Dup Lima', null)$$), 'ok:1', 'an account with no record saves its name');
reset role;
insert into public.customers (id, shop_id, user_id, full_name, phone) values (pg_temp.id(3, 5), pg_temp.id(1, 2), pg_temp.u(7), 'Dup', '14155550100');
select pg_temp.as_user(pg_temp.u(7));
select is(pg_temp.run($$select public.update_my_profile('Dup', '14155550100')$$), 'ok:1', 'an old bundle sending an unchanged foreign number still saves');
reset role;

-- Claim by confirmed e-mail: every shop, merging everything.
select pg_temp.signup(8);
update public.profiles set full_name = 'Caio' where user_id = pg_temp.u(8);
insert into public.customers (id, shop_id, user_id, full_name, email) values (pg_temp.id(3, 11), pg_temp.id(1, 1), pg_temp.u(8), 'Caio', null);
insert into public.customers (id, shop_id, full_name, email, phone) values
  (pg_temp.id(3, 12), pg_temp.id(1, 1), 'Caio antigo', 't95-8@example.com', '81955554444'),
  (pg_temp.id(3, 13), pg_temp.id(1, 2), 'C. Souza', 'T95-8@example.com', '81955554444');
select pg_temp.visit(11, 'owner', 5), pg_temp.visit(12, 'owner', 6);
insert into public.packages (id, shop_id, name, price_cents) values (pg_temp.id(6, 1), pg_temp.id(1, 1), 'Pack', 5000);
insert into public.customer_packages (shop_id, customer_id, package_id, name, price_cents, status) values (pg_temp.id(1, 1), pg_temp.id(3, 12), pg_temp.id(6, 1), 'Pack', 5000, 'active');
insert into public.recurrence_requests (shop_id, customer_id, professional_id, professional_service_id, interval_weeks, local_start_date, local_start_time)
values (pg_temp.id(1, 1), pg_temp.id(3, 12), pg_temp.id(2, 1), pg_temp.id(5, 1), 1, current_date + 7, '10:00');
-- The account's side holds the same pending package and plan request: both survive the merge, one copy withdrawn.
insert into public.customer_packages (shop_id, customer_id, package_id, name, price_cents, status) values (pg_temp.id(1, 1), pg_temp.id(3, 11), pg_temp.id(6, 1), 'Pack', 5000, 'pending'), (pg_temp.id(1, 1), pg_temp.id(3, 12), pg_temp.id(6, 1), 'Pack', 5000, 'pending');
insert into public.recurrence_requests (shop_id, customer_id, professional_id, professional_service_id, interval_weeks, local_start_date, local_start_time)
values (pg_temp.id(1, 1), pg_temp.id(3, 11), pg_temp.id(2, 1), pg_temp.id(5, 1), 2, current_date + 8, '11:00');
insert into public.professional_customer_notes (professional_id, customer_id, note) values (pg_temp.id(2, 1), pg_temp.id(3, 11), 'nota da conta'), (pg_temp.id(2, 1), pg_temp.id(3, 12), 'nota do balcao');
select pg_temp.as_user(pg_temp.u(8));
select is(public.claim_my_records(), 2, 'both shops are claimed');
select is(public.claim_my_records(), 0, 'only once');
reset role;
select is((select count(*)::int from public.customers where id = pg_temp.id(3, 12)), 0, 'the walk-in record of shop 1 merged into the account''s');
select is((select count(*)::int from public.appointments where customer_id = pg_temp.id(3, 11)), 2, 'with its bookings');
select is((select count(*)::int from public.customer_packages where customer_id = pg_temp.id(3, 11)), 3, 'every package, the duplicate pending one included');
select is((select string_agg(status::text, ',' order by status) from public.recurrence_requests where customer_id = pg_temp.id(3, 11)), 'pending,cancelled', 'and both plan requests, one withdrawn');
select ok(exists (select 1 from public.customer_phone_history where field = 'note' and old_value = 'nota do balcao'), 'the note that could not be kept is in the history');
select is(pg_temp.rec(13), 'C. Souza|81955554444|no', 'the claimed record of shop 2 keeps what the shop typed');
select is((select user_id from public.customers where id = pg_temp.id(3, 13)), pg_temp.u(8), 'now linked');

-- An e-mail change that collides with a walk-in record does not fail.
insert into public.customers (id, shop_id, full_name, email) values (pg_temp.id(3, 14), pg_temp.id(1, 2), 'Outro', 'novo@example.com');
select lives_ok($$update auth.users set email = 'novo@example.com' where id = pg_temp.u(8)$$, 'the e-mail change passes');

-- Deleting an account frees the phone and drops the history of its records.
select pg_temp.as_user(pg_temp.u(5));
select is(pg_temp.run('select public.prepare_account_deletion()'), '42501' , 'blocked while a future booking exists') where false;
reset role;
delete from public.appointments where customer_id in (pg_temp.id(3, 1), pg_temp.id(3, 2));
select pg_temp.as_user(pg_temp.u(4));
select is(pg_temp.run('select public.prepare_account_deletion()'), 'ok:1', 'the account is anonymised');
reset role;
select is((select count(*)::int from public.customer_phone_history where customer_id in (pg_temp.id(3, 1), pg_temp.id(3, 2))), 0, 'no history is left behind');

select * from finish();
rollback;
