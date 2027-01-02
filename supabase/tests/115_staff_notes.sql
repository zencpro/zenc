begin;

create extension if not exists pgtap with schema extensions;

select no_plan();

create function pg_temp.u(n integer) returns uuid language sql as $$
  select ('a1150000-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid
$$;
create function pg_temp.id(kind integer, n integer) returns uuid language sql as $$
  select ('a115' || kind || '000-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid
$$;
create function pg_temp.as_user(who uuid) returns void language sql as $$
  select set_config('role', 'authenticated', true),
    set_config('request.jwt.claim.role', 'authenticated', true),
    set_config('request.jwt.claim.sub', who::text, true)
$$;
create function pg_temp.as_anon() returns void language sql as $$
  select set_config('role', 'anon', true),
    set_config('request.jwt.claim.role', 'anon', true),
    set_config('request.jwt.claim.sub', '', true)
$$;
create function pg_temp.run(sql text) returns text language plpgsql as $$
begin
  execute sql;
  return 'ok';
exception when others then
  return sqlstate;
end $$;
create function pg_temp.run_count(sql text) returns text language plpgsql as $$
declare
  n integer;
begin
  execute sql;
  get diagnostics n = row_count;
  return 'ok:' || n;
exception when others then
  return sqlstate;
end $$;
create function pg_temp.signup(n integer, name text, phone text default null) returns void language sql as $$
  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, last_sign_in_at, created_at, updated_at, raw_user_meta_data,
    confirmation_token, recovery_token, email_change, email_change_token_new, email_change_token_current, phone_change, phone_change_token, reauthentication_token)
  values ('00000000-0000-0000-0000-000000000000', pg_temp.u(n), 'authenticated', 'authenticated', 't115-' || n || '@example.com', 'x',
    now(), now(), now(), now(),
    jsonb_strip_nulls(jsonb_build_object('full_name', name, 'phone', phone)), '', '', '', '', '', '', '', '')
$$;
create function pg_temp.today() returns date language sql as $$
  select (now() at time zone 'America/Sao_Paulo')::date
$$;
create function pg_temp.local_ts(day_offset integer, h integer, m integer) returns timestamptz language sql as $$
  select ((pg_temp.today() + day_offset)::timestamp + make_interval(hours => h, mins => m)) at time zone 'America/Sao_Paulo'
$$;
create function pg_temp.open_slot(p_pro uuid, p_day date, p_ps uuid) returns timestamptz language sql security definer as $$
  select s.starts_at from public.get_available_slots(p_pro, p_day, p_ps) s order by s.starts_at limit 1
$$;

-- 1 owner A, 2 partner A, 3 pro A2, 4 owner B, 5 plain customer.
select
  pg_temp.signup(1, 'Owner A', '11911500001'),
  pg_temp.signup(2, 'Partner A', '11911500002'),
  pg_temp.signup(3, 'Pro A2', '11911500003'),
  pg_temp.signup(4, 'Owner B', '11911500004'),
  pg_temp.signup(5, 'Plain Cust', '11911500005'),
  pg_temp.signup(6, 'Staff B', '11911500006'),
  pg_temp.signup(7, 'Staff B3', '11911500007');

update public.profiles set role = 'owner' where user_id in (pg_temp.u(1), pg_temp.u(2), pg_temp.u(4));
update public.profiles set role = 'professional' where user_id in (pg_temp.u(3), pg_temp.u(6), pg_temp.u(7));

insert into public.shops (id, name, slug, owner_user_id, timezone, self_booking_enabled, booking_window_days, setup_completed_at) values
  (pg_temp.id(1, 1), 'Shop A', 't115-a', pg_temp.u(1), 'America/Sao_Paulo', true, 30, now()),
  (pg_temp.id(1, 2), 'Shop B', 't115-b', pg_temp.u(4), 'America/Sao_Paulo', true, 30, now());

insert into public.shop_members (shop_id, user_id, created_at) values
  (pg_temp.id(1, 1), pg_temp.u(2), now() + interval '1 second');

insert into public.professionals (id, shop_id, user_id, name, active, archived_at, commission_percent, payout_schedule, payout_day_1, payout_tracking_start) values
  (pg_temp.id(2, 1), pg_temp.id(1, 1), pg_temp.u(1), 'Pro A1', true, null, 50, 'none', null, null),
  (pg_temp.id(2, 2), pg_temp.id(1, 1), pg_temp.u(3), 'Pro A2', true, null, 50, 'weekly', extract(dow from pg_temp.today())::smallint, pg_temp.today() - 20),
  (pg_temp.id(2, 3), pg_temp.id(1, 2), pg_temp.u(4), 'Pro B1', true, null, 50, 'none', null, null),
  (pg_temp.id(2, 4), pg_temp.id(1, 2), pg_temp.u(6), 'Pro B2', true, null, 50, 'none', null, null),
  (pg_temp.id(2, 5), pg_temp.id(1, 2), pg_temp.u(7), 'Pro B3', true, null, 50, 'none', null, null);

insert into public.working_periods (shop_id, professional_id, weekday, start_time, end_time)
select p.shop_id, p.id, d, '09:00', '18:00'
from public.professionals p, generate_series(1, 7) d
where p.shop_id in (pg_temp.id(1, 1), pg_temp.id(1, 2));

insert into public.services (id, shop_id, name, duration_minutes, price_cents, price_on_request) values
  (pg_temp.id(3, 1), pg_temp.id(1, 1), 'Cut', 30, 5000, false),
  (pg_temp.id(3, 2), pg_temp.id(1, 1), 'Quote', 30, 0, true),
  (pg_temp.id(3, 3), pg_temp.id(1, 2), 'Style', 30, 6000, false);

delete from public.professional_services where shop_id in (pg_temp.id(1, 1), pg_temp.id(1, 2));
insert into public.professional_services (id, shop_id, professional_id, service_id) values
  (pg_temp.id(4, 1), pg_temp.id(1, 1), pg_temp.id(2, 1), pg_temp.id(3, 1)),
  (pg_temp.id(4, 2), pg_temp.id(1, 1), pg_temp.id(2, 2), pg_temp.id(3, 1)),
  (pg_temp.id(4, 3), pg_temp.id(1, 1), pg_temp.id(2, 1), pg_temp.id(3, 2)),
  (pg_temp.id(4, 4), pg_temp.id(1, 1), pg_temp.id(2, 2), pg_temp.id(3, 2)),
  (pg_temp.id(4, 5), pg_temp.id(1, 2), pg_temp.id(2, 3), pg_temp.id(3, 3));

insert into public.packages (id, shop_id, name, price_cents, active) values
  (pg_temp.id(7, 1), pg_temp.id(1, 1), 'Pkg A', 5000, true);
insert into public.package_items (package_id, shop_id, service_id, quantity) values
  (pg_temp.id(7, 1), pg_temp.id(1, 1), pg_temp.id(3, 1), 3);
insert into public.recurrence_plans (id, shop_id, service_id, interval_weeks, name, price_cents, active) values
  (pg_temp.id(9, 1), pg_temp.id(1, 1), pg_temp.id(3, 1), 1, 'Weekly', 4500, true);

insert into public.customers (id, shop_id, user_id, full_name, email, phone, confirmed_at) values
  (pg_temp.id(5, 1), pg_temp.id(1, 1), pg_temp.u(1), 'Owner A', 't115-1@example.com', '11911500001', now()),
  (pg_temp.id(5, 2), pg_temp.id(1, 1), pg_temp.u(3), 'Pro A2', 't115-3@example.com', '11911500003', now()),
  (pg_temp.id(5, 3), pg_temp.id(1, 1), pg_temp.u(5), 'Plain Cust', 't115-5@example.com', '11911500005', now()),
  (pg_temp.id(5, 4), pg_temp.id(1, 1), pg_temp.u(6), 'Staff B', 't115-6@example.com', '11911500006', now()),
  (pg_temp.id(5, 5), pg_temp.id(1, 2), pg_temp.u(5), 'Plain Cust', 't115-5@example.com', '11911500005', now()),
  (pg_temp.id(5, 7), pg_temp.id(1, 2), pg_temp.u(3), 'Pro A2', 't115-3@example.com', '11911500003', now());

-- Active package owned by owner A so test 5 can call book_package_item directly.
insert into public.customer_packages (id, shop_id, customer_id, package_id, name, price_cents, status, sold_by_user_id) values
  (pg_temp.id(8, 1), pg_temp.id(1, 1), pg_temp.id(5, 1), pg_temp.id(7, 1), 'Pkg A', 5000, 'active', pg_temp.u(2));
insert into public.customer_package_items (customer_package_id, shop_id, service_id, quantity, item_total_cents, unit_share_cents) values
  (pg_temp.id(8, 1), pg_temp.id(1, 1), pg_temp.id(3, 1), 3, 5000, 1667);

create temp table made (how text primary key, id uuid);
grant all on made to authenticated, anon;
create function pg_temp.slot(day_offset integer, ps integer, pro integer) returns timestamptz language sql as $$
  select pg_temp.open_slot(pg_temp.id(2, pro), pg_temp.today() + day_offset, pg_temp.id(4, ps))
$$;
create function pg_temp.agenda(how text) returns text language sql as $$
  select a.notes from public.list_owner_agenda(pg_temp.id(1, 1), pg_temp.today(), pg_temp.today() + 25) a join made m using (id) where m.how = agenda.how
$$;
update public.customer_packages set customer_id = pg_temp.id(5, 3) where id = pg_temp.id(8, 1);

-- 1. Every way staff book: the note never comes back in the row, and the agenda has it.
select pg_temp.as_user(pg_temp.u(1));
insert into made select 'owner', id from public.book_appointment(pg_temp.id(4, 2), pg_temp.id(5, 3), pg_temp.slot(3, 2, 2), 'owner', '  always late  ');
insert into made select 'package item', id from public.book_package_item(pg_temp.id(8, 1), pg_temp.id(4, 2), pg_temp.slot(4, 2, 2), 'package note');
do $$ begin perform public.sell_package(pg_temp.id(5, 3), pg_temp.id(7, 1), pg_temp.id(4, 2), pg_temp.slot(5, 2, 2), 'sold note'); end $$;
reset role;
insert into made select 'package sold', a.id from public.appointments a join public.customer_package_items i on i.id = a.customer_package_item_id
  where i.customer_package_id <> pg_temp.id(8, 1) and a.shop_id = pg_temp.id(1, 1);
select pg_temp.as_user(pg_temp.u(3));
insert into made select 'professional', id from public.book_appointment(pg_temp.id(4, 2), pg_temp.id(5, 3), pg_temp.slot(6, 2, 2), 'professional', 'pro note');
insert into made select 'new customer', id from public.professional_book_new_customer(pg_temp.id(4, 2), pg_temp.slot(7, 2, 2), 'Walk In', null, null, 'walk-in note');
insert into made select 'blank', id from public.book_appointment(pg_temp.id(4, 2), pg_temp.id(5, 3), pg_temp.slot(8, 2, 2), 'professional', '   ');
select pg_temp.as_user(pg_temp.u(5));
insert into made select 'customer', id from public.book_appointment(pg_temp.id(4, 2), pg_temp.id(5, 3), pg_temp.slot(9, 2, 2), 'customer', 'mine');
reset role;
select is((select count(*)::int from made), 7, 'seven bookings were made');
select is((select array_agg(m.how order by m.how) from made m join public.appointments a using (id) where a.notes is not null), array['customer'], 'only the note of the customer is in the booking');

select pg_temp.as_user(pg_temp.u(1));
select is(pg_temp.agenda('owner'), 'always late', 'owner: the agenda shows the note of the owner, trimmed');
select is(pg_temp.agenda('package item'), 'package note', 'owner: of a package item');
select is(pg_temp.agenda('package sold'), 'sold note', 'owner: of a sold package');
select is(pg_temp.agenda('professional'), 'pro note', 'owner: of the professional');
select is(pg_temp.agenda('new customer'), 'walk-in note', 'owner: of a new customer');
select is(pg_temp.agenda('blank'), null, 'owner: a blank note is no note');
select is(pg_temp.agenda('customer'), 'mine', 'owner: and what the customer wrote');
select pg_temp.as_user(pg_temp.u(3));
select is((select array_agg(a.notes order by a.notes) from public.list_my_professional_agenda(pg_temp.today(), pg_temp.today() + 25) a where a.notes is not null),
  array['always late', 'mine', 'package note', 'pro note', 'sold note', 'walk-in note'], 'professional: the agenda shows all of them');

select throws_ok($$ select * from public.book_appointment(pg_temp.id(4, 2), pg_temp.id(5, 3), pg_temp.slot(10, 2, 2), 'professional', repeat('x', 501)) $$, '23514', null, 'a note of the staff is capped at 500, as before');
select lives_ok($$ select * from public.book_appointment(pg_temp.id(4, 2), pg_temp.id(5, 3), pg_temp.slot(10, 2, 2), 'professional', repeat('x', 500)) $$, '500 is fine');

-- 2. The customer: reading, exporting, moving and cancelling.
select pg_temp.as_user(pg_temp.u(5));
select cmp_ok((select count(*)::int from public.appointments a join made m using (id)), '>=', 5, 'the customer reads their bookings');
select is((select array_agg(a.notes) from public.appointments a where a.notes is not null), array['mine'], 'and finds only the note they wrote');
select is(public.export_my_data()::text ~ 'always late|package note|sold note|pro note', false, 'the export has no note of the staff');
select is(public.export_my_data()::text ~ '"mine"', true, 'and has theirs');
select is((select row_to_json(r)::text ~ 'always late' from public.reschedule_appointment((select id from made where how = 'owner'), pg_temp.slot(12, 2, 2)) r), false, 'moving does not give it back');
select is((select row_to_json(r)::text ~ 'always late' from public.cancel_appointment((select id from made where how = 'owner')) r), false, 'nor does cancelling');
select pg_temp.as_user(pg_temp.u(1));
select is(pg_temp.agenda('owner'), 'always late', 'moved and cancelled, the staff still have it');

-- 3. Nobody reaches the table: customer, staff, another business, anon.
select pg_temp.as_user(pg_temp.u(5));
select throws_ok('select * from public.appointment_staff_notes', '42501', null, 'a customer cannot read the table');
select throws_ok($$ insert into public.appointment_staff_notes (appointment_id, note) select id, 'x' from made where how = 'blank' $$, '42501', null, 'nor write');
select throws_ok($$ update public.appointment_staff_notes set note = 'x' $$, '42501', null, 'nor change');
select throws_ok('delete from public.appointment_staff_notes', '42501', null, 'nor delete');
select pg_temp.as_user(pg_temp.u(4));
select throws_ok('select * from public.appointment_staff_notes', '42501', null, 'another business cannot');
select throws_ok($$ select * from public.list_owner_agenda(pg_temp.id(1, 1), pg_temp.today(), pg_temp.today() + 25) $$, 'P0010', null, 'nor through the agenda');
select pg_temp.as_anon();
select throws_ok('select * from public.appointment_staff_notes', '42501', null, 'nor anon');
reset role;
select is((select relrowsecurity from pg_class where oid = to_regclass('public.appointment_staff_notes')), true, 'row level security is on');

-- 4. The note goes away with the booking, and the grants are as before.
delete from public.appointments where id = (select id from made where how = 'professional');
select is((select count(*)::int from public.appointment_staff_notes n join made m on m.id = n.appointment_id where m.how = 'professional'), 0, 'a deleted booking takes its note');
select is(has_function_privilege('authenticated', 'public.book_appointment_internal(uuid, uuid, timestamptz, public.appointment_source, text, integer, uuid, date, uuid, integer, integer, integer, boolean)', 'execute'), false, 'the internal writer stays internal');
select is(has_function_privilege('anon', 'public.list_owner_agenda(uuid, date, date, integer, integer)', 'execute'), false, 'anon still cannot list the agenda');
select is(has_function_privilege('authenticated', 'public.list_owner_agenda(uuid, date, date, integer, integer)', 'execute'), true, 'the owner still can');
select is(has_function_privilege('authenticated', 'public.list_my_professional_agenda(date, date, integer, integer)', 'execute'), true, 'and the professional');

select * from finish();
rollback;
