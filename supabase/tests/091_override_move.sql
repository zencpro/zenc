begin;

create extension if not exists pgtap with schema extensions;

select no_plan();

create function pg_temp.u(n integer) returns uuid language sql as $$ select ('aa000000-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid $$;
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
select '00000000-0000-0000-0000-000000000000', pg_temp.u(n), 'authenticated', 'authenticated', 't91-' || n || '@example.com', 'x', now(), now(), now(), now(), '', '', '', '', '', '', '', ''
from generate_series(1, 5) n;
update public.profiles set role = 'owner' where user_id = pg_temp.u(1);
update public.profiles set role = 'professional' where user_id in (pg_temp.u(2), pg_temp.u(3));
insert into public.shops (id, name, slug, owner_user_id, timezone, setup_completed_at) values ('aa100000-0000-0000-0000-000000000001', 'T90', 't91', pg_temp.u(1), 'America/Sao_Paulo', now());
insert into public.professionals (id, shop_id, name, user_id) values
  ('aa200000-0000-0000-0000-000000000001', 'aa100000-0000-0000-0000-000000000001', 'Pro A', pg_temp.u(2)),
  ('aa200000-0000-0000-0000-000000000002', 'aa100000-0000-0000-0000-000000000001', 'Pro B', pg_temp.u(3));
insert into public.customers (id, shop_id, full_name, user_id) values
  ('aa300000-0000-0000-0000-000000000001', 'aa100000-0000-0000-0000-000000000001', 'Customer A', pg_temp.u(4)),
  ('aa300000-0000-0000-0000-000000000002', 'aa100000-0000-0000-0000-000000000001', 'Customer B', pg_temp.u(5)),
  ('aa300000-0000-0000-0000-000000000003', 'aa100000-0000-0000-0000-000000000001', 'Walk In', null);
insert into public.services (id, shop_id, name, duration_minutes, price_cents) values ('aa400000-0000-0000-0000-000000000001', 'aa100000-0000-0000-0000-000000000001', 'Cut', 30, 5000);
insert into public.professional_services (id, shop_id, professional_id, service_id) values
  ('aa500000-0000-0000-0000-000000000001', 'aa100000-0000-0000-0000-000000000001', 'aa200000-0000-0000-0000-000000000001', 'aa400000-0000-0000-0000-000000000001'),
  ('aa500000-0000-0000-0000-000000000002', 'aa100000-0000-0000-0000-000000000001', 'aa200000-0000-0000-0000-000000000002', 'aa400000-0000-0000-0000-000000000001');
delete from public.working_periods where shop_id = 'aa100000-0000-0000-0000-000000000001';
-- Mondays 09:00-12:00 and 13:00-17:00 (t(0), t(7), t(14): the next Mondays inside the booking window); t(-1) is a Sunday and closed.
insert into public.working_periods (shop_id, professional_id, weekday, start_time, end_time)
select 'aa100000-0000-0000-0000-000000000001', p, 1, s, e
from (values ('aa200000-0000-0000-0000-000000000001'::uuid), ('aa200000-0000-0000-0000-000000000002'::uuid)) pros(p),
     (values ('09:00'::time, '12:00'::time), ('13:00'::time, '17:00'::time)) h(s, e);
insert into public.schedule_overrides (shop_id, professional_id, local_date, kind, start_time, end_time)
values ('aa100000-0000-0000-0000-000000000001', 'aa200000-0000-0000-0000-000000000001', date_trunc('week', now() + interval '10 days')::date + 7, 'block', '10:00', '11:00');

-- a price-on-request service for the extension cases
insert into public.services (id, shop_id, name, duration_minutes, price_cents, price_on_request) values ('aa400000-0000-0000-0000-000000000002', 'aa100000-0000-0000-0000-000000000001', 'Quote', 30, 0, true);
insert into public.professional_services (id, shop_id, professional_id, service_id) values ('aa500000-0000-0000-0000-000000000003', 'aa100000-0000-0000-0000-000000000001', 'aa200000-0000-0000-0000-000000000001', 'aa400000-0000-0000-0000-000000000002');

create function pg_temp.mv(id uuid, at timestamptz, override boolean default false) returns text language plpgsql as $$
declare detail text;
begin
  perform * from public.reschedule_appointment(id, at, override);
  return 'ok';
exception when others then
  get stacked diagnostics detail = pg_exception_detail;
  return sqlstate || ':' || sqlerrm || ':' || coalesce(detail, '');
end $$;
create function pg_temp.grow(id uuid, minutes integer, override boolean default false) returns text language plpgsql as $$
declare detail text;
begin
  perform * from public.set_appointment_price(id, 7000, minutes, false, override);
  return 'ok';
exception when others then
  get stacked diagnostics detail = pg_exception_detail;
  return sqlstate || ':' || sqlerrm || ':' || coalesce(detail, '');
end $$;
create function pg_temp.id_at(at timestamptz) returns uuid language sql security definer as $$
  select id from public.appointments where starts_at = at and status = 'scheduled' order by created_at desc limit 1
$$;
create function pg_temp.flag_of(id uuid) returns boolean language sql security definer as $$ select overlap_allowed from public.appointments where id = $1 $$;
create function pg_temp.status_of(id uuid) returns text language sql security definer as $$ select status::text from public.appointments where id = $1 $$;

\set psA '''aa500000-0000-0000-0000-000000000001'''
\set psQ '''aa500000-0000-0000-0000-000000000003'''
\set custA '''aa300000-0000-0000-0000-000000000001'''
\set walk '''aa300000-0000-0000-0000-000000000003'''

select pg_temp.as_user(pg_temp.u(1));
select is(pg_temp.book(:psA, :walk, pg_temp.t(0, '10:00'), 'owner'), 'ok', 'setup: an appointment at 10:00');
select is(pg_temp.book(:psA, :walk, pg_temp.t(0, '14:00'), 'owner'), 'ok', 'setup: an appointment at 14:00');

------------------------------------------------------------------ moves
select is(pg_temp.mv(pg_temp.id_at(pg_temp.t(0, '14:00')), pg_temp.t(0, '10:15')), 'P0065:BOOKING_NEEDS_CONFIRMATION:occupied', 'moving onto an occupied slot asks for confirmation');
select is(pg_temp.status_of(pg_temp.id_at(pg_temp.t(0, '14:00'))), 'scheduled', 'and the appointment stays where it was');
select is(pg_temp.mv(pg_temp.id_at(pg_temp.t(0, '14:00')), pg_temp.t(0, '10:15'), true), 'ok', 'confirmed, the move overlaps');
select is(pg_temp.flag_of(pg_temp.id_at(pg_temp.t(0, '10:15'))), true, 'and is flagged');
select is(pg_temp.mv(pg_temp.id_at(pg_temp.t(0, '10:15')), pg_temp.t(0, '15:00')), 'ok', 'moving it to a free slot needs nothing');
select is(pg_temp.flag_of(pg_temp.id_at(pg_temp.t(0, '15:00'))), false, 'and puts it back under the occupancy constraint');
select is(pg_temp.mv(pg_temp.id_at(pg_temp.t(0, '15:00')), pg_temp.t(0, '07:00')), 'P0065:BOOKING_NEEDS_CONFIRMATION:outside_hours', 'before opening asks for confirmation');
select is(pg_temp.mv(pg_temp.id_at(pg_temp.t(0, '15:00')), pg_temp.t(0, '07:00'), true), 'ok', 'confirmed before opening');
select is(pg_temp.mv(pg_temp.id_at(pg_temp.t(0, '07:00')), pg_temp.t(0, '07:03'), true), 'P0009:INVALID_BOOKING_START:', 'a staff move keeps the 5-minute grid');
select is(pg_temp.mv(pg_temp.id_at(pg_temp.t(0, '07:00')), pg_temp.t(0, '09:20')), 'ok', 'a free 5-minute start off the 15-minute grid moves without a confirmation');

select pg_temp.as_user(pg_temp.u(3));
select is(pg_temp.mv(pg_temp.id_at(pg_temp.t(0, '10:00')), pg_temp.t(0, '16:00'), true), 'P0010:APPOINTMENT_FORBIDDEN:', 'another professional cannot move it');

select pg_temp.as_user(pg_temp.u(4));
select is(pg_temp.book(:psA, :custA, pg_temp.t(7, '09:00'), 'customer'), 'ok', 'setup: the customer books their own');
select is(pg_temp.mv(pg_temp.id_at(pg_temp.t(7, '09:00')), pg_temp.t(0, '10:15')), 'P0001:SLOT_UNAVAILABLE:', 'a customer moving onto an occupied slot is refused as before');
select is(pg_temp.mv(pg_temp.id_at(pg_temp.t(7, '09:00')), pg_temp.t(7, '11:30'), true), 'P0008:BOOKING_FORBIDDEN:', 'a customer cannot send the override');
select is(pg_temp.mv(pg_temp.id_at(pg_temp.t(7, '09:00')), pg_temp.t(7, '11:30')), 'ok', 'a free slot still moves');

------------------------------------------------------------------ extending a price-on-request appointment into the next one
select pg_temp.as_user(pg_temp.u(1));
select is((select count(*)::int from public.book_appointment(:psQ, :walk, pg_temp.t(14, '11:00'), 'owner'::public.appointment_source, null, 7000, null, false)), 1, 'setup: a quote at 11:00');
select is(pg_temp.book(:psA, :walk, pg_temp.t(14, '11:30'), 'owner'), 'ok', 'setup: an appointment at 11:30');
select is(pg_temp.grow(pg_temp.id_at(pg_temp.t(14, '11:00')), 60), 'P0065:BOOKING_NEEDS_CONFIRMATION:occupied', 'growing into the next appointment asks for confirmation');
select is(pg_temp.grow(pg_temp.id_at(pg_temp.t(14, '11:00')), 60, true), 'ok', 'confirmed, it grows into it');
select is(pg_temp.flag_of(pg_temp.id_at(pg_temp.t(14, '11:00'))), true, 'and is flagged');
select is(pg_temp.grow(pg_temp.id_at(pg_temp.t(14, '11:00')), 30), 'ok', 'shrinking it back needs nothing');
select is(pg_temp.flag_of(pg_temp.id_at(pg_temp.t(14, '11:00'))), false, 'and the flag is recomputed');
select is(pg_temp.grow(pg_temp.id_at(pg_temp.t(14, '11:00')), 30), 'ok', 'an unchanged duration is not checked');
select pg_temp.as_user(pg_temp.u(4));
select is(pg_temp.grow(pg_temp.id_at(pg_temp.t(14, '11:00')), 60, true), 'P0010:APPOINTMENT_FORBIDDEN:', 'a customer cannot extend anything');

select * from finish();
rollback;
