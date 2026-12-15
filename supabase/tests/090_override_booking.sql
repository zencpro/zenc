begin;

create extension if not exists pgtap with schema extensions;

select no_plan();

create function pg_temp.u(n integer) returns uuid language sql as $$ select ('a9000000-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid $$;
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
select '00000000-0000-0000-0000-000000000000', pg_temp.u(n), 'authenticated', 'authenticated', 't90-' || n || '@example.com', 'x', now(), now(), now(), now(), '', '', '', '', '', '', '', ''
from generate_series(1, 5) n;
update public.profiles set role = 'owner' where user_id = pg_temp.u(1);
update public.profiles set role = 'professional' where user_id in (pg_temp.u(2), pg_temp.u(3));
insert into public.shops (id, name, slug, owner_user_id, timezone, setup_completed_at) values ('a9100000-0000-0000-0000-000000000001', 'T90', 't90', pg_temp.u(1), 'America/Sao_Paulo', now());
insert into public.professionals (id, shop_id, name, user_id) values
  ('a9200000-0000-0000-0000-000000000001', 'a9100000-0000-0000-0000-000000000001', 'Pro A', pg_temp.u(2)),
  ('a9200000-0000-0000-0000-000000000002', 'a9100000-0000-0000-0000-000000000001', 'Pro B', pg_temp.u(3));
insert into public.customers (id, shop_id, full_name, user_id) values
  ('a9300000-0000-0000-0000-000000000001', 'a9100000-0000-0000-0000-000000000001', 'Customer A', pg_temp.u(4)),
  ('a9300000-0000-0000-0000-000000000002', 'a9100000-0000-0000-0000-000000000001', 'Customer B', pg_temp.u(5)),
  ('a9300000-0000-0000-0000-000000000003', 'a9100000-0000-0000-0000-000000000001', 'Walk In', null);
insert into public.services (id, shop_id, name, duration_minutes, price_cents) values ('a9400000-0000-0000-0000-000000000001', 'a9100000-0000-0000-0000-000000000001', 'Cut', 30, 5000);
insert into public.professional_services (id, shop_id, professional_id, service_id) values
  ('a9500000-0000-0000-0000-000000000001', 'a9100000-0000-0000-0000-000000000001', 'a9200000-0000-0000-0000-000000000001', 'a9400000-0000-0000-0000-000000000001'),
  ('a9500000-0000-0000-0000-000000000002', 'a9100000-0000-0000-0000-000000000001', 'a9200000-0000-0000-0000-000000000002', 'a9400000-0000-0000-0000-000000000001');
delete from public.working_periods where shop_id = 'a9100000-0000-0000-0000-000000000001';
-- Mondays 09:00-12:00 and 13:00-17:00 (t(0), t(7), t(14): the next Mondays inside the booking window); t(-1) is a Sunday and closed.
insert into public.working_periods (shop_id, professional_id, weekday, start_time, end_time)
select 'a9100000-0000-0000-0000-000000000001', p, 1, s, e
from (values ('a9200000-0000-0000-0000-000000000001'::uuid), ('a9200000-0000-0000-0000-000000000002'::uuid)) pros(p),
     (values ('09:00'::time, '12:00'::time), ('13:00'::time, '17:00'::time)) h(s, e);
insert into public.schedule_overrides (shop_id, professional_id, local_date, kind, start_time, end_time)
values ('a9100000-0000-0000-0000-000000000001', 'a9200000-0000-0000-0000-000000000001', date_trunc('week', now() + interval '10 days')::date + 7, 'block', '10:00', '11:00');

\set psA '''a9500000-0000-0000-0000-000000000001'''
\set psB '''a9500000-0000-0000-0000-000000000002'''
\set custA '''a9300000-0000-0000-0000-000000000001'''
\set custB '''a9300000-0000-0000-0000-000000000002'''
\set walk '''a9300000-0000-0000-0000-000000000003'''

------------------------------------------------------------------ the owner (any agenda)
select pg_temp.as_user(pg_temp.u(1));
select is(pg_temp.book(:psA, :walk, pg_temp.t(0, '09:00'), 'owner'), 'ok', 'a free slot books as before');
select is(pg_temp.flag_at(pg_temp.t(0, '09:00')), false, 'a normal booking is not flagged');

select is(pg_temp.book(:psA, :walk, pg_temp.t(0, '09:15'), 'owner'), 'P0065:BOOKING_NEEDS_CONFIRMATION:occupied', 'on top of an appointment: the reasons come back, nothing is booked');
select is(pg_temp.book(:psA, :walk, pg_temp.t(0, '09:15'), 'owner', true), 'ok', 'confirmed, it books on top');
select is(pg_temp.flag_at(pg_temp.t(0, '09:15')), true, 'a confirmed overlap is flagged');

select is(pg_temp.book(:psA, :walk, pg_temp.t(0, '07:00'), 'owner'), 'P0065:BOOKING_NEEDS_CONFIRMATION:outside_hours', 'before opening');
select is(pg_temp.book(:psA, :walk, pg_temp.t(0, '07:00'), 'owner', true), 'ok', 'confirmed before opening');
select is(pg_temp.flag_at(pg_temp.t(0, '07:00')), false, 'off-hours alone is not an overlap, so it stays in the constraint');
select is(pg_temp.book(:psA, :walk, pg_temp.t(0, '07:15'), 'owner'), 'P0065:BOOKING_NEEDS_CONFIRMATION:occupied,outside_hours', 'both reasons together');

select is(pg_temp.book(:psA, :walk, pg_temp.t(-1, '10:00'), 'owner'), 'P0065:BOOKING_NEEDS_CONFIRMATION:closed_day', 'a closed day');
select is(pg_temp.book(:psA, :walk, pg_temp.t(-1, '10:00'), 'owner', true), 'ok', 'confirmed on a closed day');
select is(pg_temp.book(:psA, :walk, pg_temp.t(7, '10:30'), 'owner'), 'P0065:BOOKING_NEEDS_CONFIRMATION:blocked', 'over a block');
select is(pg_temp.book(:psA, :walk, pg_temp.t(7, '10:30'), 'owner', true), 'ok', 'confirmed over a block');

select is(pg_temp.book(:psA, :walk, pg_temp.t(14, '07:35'), 'owner', true), 'ok', 'staff may start on any 5-minute mark');
select is(pg_temp.book(:psA, :walk, pg_temp.t(14, '07:33'), 'owner', true), 'P0009:INVALID_BOOKING_START:', 'but not between them, even confirmed');
select is(pg_temp.book(:psA, :walk, pg_temp.t(14, '09:20'), 'owner'), 'ok', 'a free 5-minute start off the 15-minute grid books without a confirmation');
select is(pg_temp.book(:psA, :walk, '2020-01-06 10:00:00-03', 'owner', true), 'P0009:INVALID_BOOKING_START:', 'the past stays refused, confirmed or not');

------------------------------------------------------------------ a professional: only their own agenda
select pg_temp.as_user(pg_temp.u(2));
select is(pg_temp.book(:psA, :walk, pg_temp.t(0, '09:20'), 'professional'), 'P0065:BOOKING_NEEDS_CONFIRMATION:occupied', 'the professional gets the reasons for their own agenda');
select is(pg_temp.book(:psA, :walk, pg_temp.t(0, '09:20'), 'professional', true), 'ok', 'and may confirm');
select pg_temp.as_user(pg_temp.u(3));
select is(pg_temp.book(:psA, :walk, pg_temp.t(0, '09:25'), 'professional', true), 'P0008:BOOKING_FORBIDDEN:', 'another professional cannot override someone else''s agenda');

------------------------------------------------------------------ customers: unchanged
select pg_temp.as_user(pg_temp.u(4));
select is(pg_temp.book(:psA, :custA, pg_temp.t(0, '09:15'), 'customer'), 'P0001:SLOT_UNAVAILABLE:', 'a customer on an occupied slot still gets SLOT_UNAVAILABLE');
select is(pg_temp.book(:psA, :custA, pg_temp.t(0, '07:00'), 'customer'), 'P0001:SLOT_UNAVAILABLE:', 'and off hours');
select is(pg_temp.book(:psA, :custA, pg_temp.t(0, '13:00'), 'customer', true), 'P0008:BOOKING_FORBIDDEN:', 'a customer cannot send the override');
select is(pg_temp.book(:psA, :custA, pg_temp.t(0, '13:07'), 'customer'), 'P0001:SLOT_UNAVAILABLE:', 'a customer keeps the 15-minute grid');
select is(pg_temp.book(:psA, :custA, pg_temp.t(0, '13:00'), 'customer'), 'ok', 'a free slot books');
select pg_temp.as_user(pg_temp.u(5));
select is(pg_temp.book(:psA, :custB, pg_temp.t(0, '13:00'), 'customer'), 'P0001:SLOT_UNAVAILABLE:', 'a second customer on the same slot is refused');
select is(pg_temp.book(:psA, :custB, pg_temp.t(0, '11:00'), 'customer'), 'ok', 'a customer still books a slot that is really free');
select is(pg_temp.book(:psA, :custB, pg_temp.t(7, '10:30'), 'customer'), 'P0001:SLOT_UNAVAILABLE:', 'a block still hides the slot from customers');

select * from finish();
rollback;
