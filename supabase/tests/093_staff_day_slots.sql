begin;

create extension if not exists pgtap with schema extensions;

select no_plan();

create function pg_temp.u(n integer) returns uuid language sql as $$ select ('ab000000-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid $$;
create function pg_temp.as_user(who uuid) returns void language sql as $$
  select set_config('role', 'authenticated', true), set_config('request.jwt.claim.role', 'authenticated', true), set_config('request.jwt.claim.sub', who::text, true)
$$;
-- A Monday-based local time in the shop's zone: day offset from the Monday after next, 'HH:MM'.
create function pg_temp.t(d integer, hhmm text) returns timestamptz language sql as $$
  select ((date_trunc('week', now() + interval '10 days')::date + d) + hhmm::time) at time zone 'America/Sao_Paulo'
$$;
-- Books and answers 'ok' or 'SQLSTATE:MESSAGE:DETAIL'; a failed booking leaves nothing behind.
create function pg_temp.book(ps uuid, customer uuid, at timestamptz, src text, override boolean default false) returns text language plpgsql as $$
declare detail text;
begin
  perform * from public.book_appointment(ps, customer, at, src::public.appointment_source, null, null, null, override);
  return 'ok';
exception when others then
  get stacked diagnostics detail = pg_exception_detail;
  return sqlstate || ':' || sqlerrm || ':' || coalesce(detail, '');
end $$;
create function pg_temp.flag_at(at timestamptz) returns boolean language sql security definer as $$
  select overlap_allowed from public.appointments where starts_at = at and status = 'scheduled' order by created_at desc limit 1
$$;

-- 1 owner, 2 professional A, 3 professional B, 4 customer A, 5 customer B.
insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, last_sign_in_at, created_at, updated_at,
  confirmation_token, recovery_token, email_change, email_change_token_new, email_change_token_current, phone_change, phone_change_token, reauthentication_token)
select '00000000-0000-0000-0000-000000000000', pg_temp.u(n), 'authenticated', 'authenticated', 't93-' || n || '@example.com', 'x', now(), now(), now(), now(), '', '', '', '', '', '', '', ''
from generate_series(1, 5) n;
update public.profiles set role = 'owner' where user_id = pg_temp.u(1);
update public.profiles set role = 'professional' where user_id in (pg_temp.u(2), pg_temp.u(3));
insert into public.shops (id, name, slug, owner_user_id, timezone, setup_completed_at) values ('ab100000-0000-0000-0000-000000000001', 'T90', 't93', pg_temp.u(1), 'America/Sao_Paulo', now());
insert into public.professionals (id, shop_id, name, user_id) values
  ('ab200000-0000-0000-0000-000000000001', 'ab100000-0000-0000-0000-000000000001', 'Pro A', pg_temp.u(2)),
  ('ab200000-0000-0000-0000-000000000002', 'ab100000-0000-0000-0000-000000000001', 'Pro B', pg_temp.u(3));
insert into public.customers (id, shop_id, full_name, user_id) values
  ('ab300000-0000-0000-0000-000000000001', 'ab100000-0000-0000-0000-000000000001', 'Customer A', pg_temp.u(4)),
  ('ab300000-0000-0000-0000-000000000002', 'ab100000-0000-0000-0000-000000000001', 'Customer B', pg_temp.u(5)),
  ('ab300000-0000-0000-0000-000000000003', 'ab100000-0000-0000-0000-000000000001', 'Walk In', null);
insert into public.services (id, shop_id, name, duration_minutes, price_cents) values ('ab400000-0000-0000-0000-000000000001', 'ab100000-0000-0000-0000-000000000001', 'Cut', 30, 5000);
insert into public.professional_services (id, shop_id, professional_id, service_id) values
  ('ab500000-0000-0000-0000-000000000001', 'ab100000-0000-0000-0000-000000000001', 'ab200000-0000-0000-0000-000000000001', 'ab400000-0000-0000-0000-000000000001'),
  ('ab500000-0000-0000-0000-000000000002', 'ab100000-0000-0000-0000-000000000001', 'ab200000-0000-0000-0000-000000000002', 'ab400000-0000-0000-0000-000000000001');
delete from public.working_periods where shop_id = 'ab100000-0000-0000-0000-000000000001';
-- Mondays 09:00-12:00 and 13:00-17:00 (t(0), t(7), t(14): the next Mondays inside the booking window); t(-1) is a Sunday and closed.
insert into public.working_periods (shop_id, professional_id, weekday, start_time, end_time)
select 'ab100000-0000-0000-0000-000000000001', p, 1, s, e
from (values ('ab200000-0000-0000-0000-000000000001'::uuid), ('ab200000-0000-0000-0000-000000000002'::uuid)) pros(p),
     (values ('09:00'::time, '12:00'::time), ('13:00'::time, '17:00'::time)) h(s, e);
insert into public.schedule_overrides (shop_id, professional_id, local_date, kind, start_time, end_time)
values ('ab100000-0000-0000-0000-000000000001', 'ab200000-0000-0000-0000-000000000001', date_trunc('week', now() + interval '10 days')::date + 7, 'block', '10:00', '11:00');

create function pg_temp.slot(at timestamptz, who uuid, service uuid default 'ab500000-0000-0000-0000-000000000001') returns text language sql as $$
  select coalesce((select s.occupied::text || '/' || s.occupant_count || '/' || coalesce(s.occupant_first_name, '-')
    from public.list_staff_day_slots(who, (at at time zone 'America/Sao_Paulo')::date, service) s where s.starts_at = at), 'none')
$$;
create function pg_temp.why(at timestamptz, who uuid, service uuid default 'ab500000-0000-0000-0000-000000000001') returns text language sql as $$
  select array_to_string(public.check_staff_booking(who, at, service), ',')
$$;
create function pg_temp.denied(sql text) returns text language plpgsql as $$
begin execute sql; return 'ok'; exception when others then return sqlstate; end $$;
\set proA '''ab200000-0000-0000-0000-000000000001'''
\set psA '''ab500000-0000-0000-0000-000000000001'''
\set walk '''ab300000-0000-0000-0000-000000000003'''
update public.customers set full_name = 'Ana Souza' where id = 'ab300000-0000-0000-0000-000000000003';
insert into public.customers (id, shop_id, full_name) values ('ab300000-0000-0000-0000-000000000009', 'ab100000-0000-0000-0000-000000000001', 'Bruno Lima');

select pg_temp.as_user(pg_temp.u(1));
select is(pg_temp.book(:psA, :walk, pg_temp.t(0, '10:00'), 'owner'), 'ok', 'setup: Ana at 10:00');
select is(pg_temp.book(:psA, 'ab300000-0000-0000-0000-000000000009', pg_temp.t(0, '10:15'), 'owner', true), 'ok', 'setup: Bruno overlapping at 10:15');

select is(pg_temp.slot(pg_temp.t(0, '09:00'), :proA), 'false/0/-', 'a free slot is listed, not occupied');
select is(pg_temp.slot(pg_temp.t(0, '10:00'), :proA), 'true/1/Ana', 'an occupied slot is listed with the occupant whose appointment holds the start');
select is(pg_temp.slot(pg_temp.t(0, '10:15'), :proA), 'true/2/Ana', 'a start held by two appointments counts both and names the first');
select is(pg_temp.slot(pg_temp.t(0, '10:30'), :proA), 'true/1/Bruno', 'a slot touched by one appointment names it');
select is(pg_temp.slot(pg_temp.t(0, '12:00'), :proA), 'none', 'a time outside the openings is not a candidate');
select is(pg_temp.slot(pg_temp.t(7, '10:30'), :proA), 'none', 'blocked time is not offered');
-- Start free but the service (30 min) would run into Ana at 10:00: not occupied, and touches_at says where; an occupied start has none.
select is((select (not s.occupied)::text || '/' || s.occupant_count || '/' || (s.touches_at = pg_temp.t(0, '10:00'))::text from public.list_staff_day_slots(:proA, (pg_temp.t(0, '00:00') at time zone 'America/Sao_Paulo')::date, :psA) s where s.starts_at = pg_temp.t(0, '09:45')), 'true/0/true', 'a start that only runs into the next appointment is not occupied and names where it touches');
select is((select s.touches_at is null from public.list_staff_day_slots(:proA, (pg_temp.t(0, '00:00') at time zone 'America/Sao_Paulo')::date, :psA) s where s.starts_at = pg_temp.t(0, '10:00')), true, 'a start inside an appointment has no touches_at');
select is((select s.touches_at is null from public.list_staff_day_slots(:proA, (pg_temp.t(0, '00:00') at time zone 'America/Sao_Paulo')::date, :psA) s where s.starts_at = pg_temp.t(0, '09:00')), true, 'a clear start has no touches_at');
select is((select count(*)::int from public.list_staff_day_slots(:proA, (pg_temp.t(0, '00:00') at time zone 'America/Sao_Paulo')::date, :psA) where not occupied and touches_at is null),
          (select count(*)::int from public.get_available_slots(:proA, (pg_temp.t(0, '00:00') at time zone 'America/Sao_Paulo')::date, :psA)), 'the free rows are exactly the customer slots');

select is(pg_temp.why(pg_temp.t(0, '09:00'), :proA), '', 'check: free');
select is(pg_temp.why(pg_temp.t(0, '10:20'), :proA), 'occupied', 'check: occupied');
select is(pg_temp.why(pg_temp.t(0, '07:35'), :proA), 'outside_hours', 'check: outside hours on a 5-minute mark');
select is(pg_temp.denied('select public.check_staff_booking(''ab200000-0000-0000-0000-000000000001'', ''' || pg_temp.t(0, '07:33') || ''', ''ab500000-0000-0000-0000-000000000001'')'), 'P0009', 'check: off the 5-minute grid');

reset role;
update public.appointments set status = 'cancelled' where starts_at = pg_temp.t(0, '10:15');
select pg_temp.as_user(pg_temp.u(1));
select is(pg_temp.slot(pg_temp.t(0, '10:30'), :proA), 'false/0/-', 'a cancelled appointment frees the slot');

select pg_temp.as_user(pg_temp.u(2));
select is(pg_temp.slot(pg_temp.t(0, '10:00'), :proA), 'true/1/Ana', 'the professional reads their own agenda');
select pg_temp.as_user(pg_temp.u(3));
select is(pg_temp.denied('select * from public.list_staff_day_slots(''ab200000-0000-0000-0000-000000000001'', current_date + 14, ''ab500000-0000-0000-0000-000000000001'')'), '42501', 'another professional cannot read it');
select is(pg_temp.denied('select public.check_staff_booking(''ab200000-0000-0000-0000-000000000001'', now() + interval ''1 day'', ''ab500000-0000-0000-0000-000000000001'')'), '42501', 'nor check it');
select pg_temp.as_user(pg_temp.u(4));
select is(pg_temp.denied('select * from public.list_staff_day_slots(''ab200000-0000-0000-0000-000000000001'', current_date + 14, ''ab500000-0000-0000-0000-000000000001'')'), '42501', 'a customer cannot read it');

select * from finish();
rollback;
