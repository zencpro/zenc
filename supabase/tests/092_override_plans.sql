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
select '00000000-0000-0000-0000-000000000000', pg_temp.u(n), 'authenticated', 'authenticated', 't92-' || n || '@example.com', 'x', now(), now(), now(), now(), '', '', '', '', '', '', '', ''
from generate_series(1, 5) n;
update public.profiles set role = 'owner' where user_id = pg_temp.u(1);
update public.profiles set role = 'professional' where user_id in (pg_temp.u(2), pg_temp.u(3));
insert into public.shops (id, name, slug, owner_user_id, timezone, setup_completed_at) values ('aa100000-0000-0000-0000-000000000001', 'T90', 't92', pg_temp.u(1), 'America/Sao_Paulo', now());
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

create function pg_temp.mkplan(ps uuid, customer uuid, at_day integer, hhmm text, override boolean default false) returns text language plpgsql as $$
declare detail text;
begin
  perform * from public.create_recurrence_for_customer(customer, ps, 1, (date_trunc('week', now() + interval '10 days')::date + at_day), hhmm::time, override);
  return 'ok';
exception when others then
  get stacked diagnostics detail = pg_exception_detail;
  return sqlstate || ':' || sqlerrm || ':' || coalesce(detail, '');
end $$;
create function pg_temp.series_of(customer uuid) returns uuid language sql security definer as $$ select id from public.recurrence_series where customer_id = customer order by created_at desc limit 1 $$;
create function pg_temp.conflicts_of(customer uuid) returns integer language sql security definer as $$
  select count(*)::int from public.recurrence_conflicts c join public.recurrence_series s on s.id = c.series_id where s.customer_id = customer
$$;
create function pg_temp.occ(customer uuid, day integer) returns text language sql security definer as $$
  select status::text || '/' || overlap_allowed::text from public.appointments a join public.recurrence_series s on s.id = a.recurrence_series_id
  where s.customer_id = customer and a.recurrence_occurrence_date = (date_trunc('week', now() + interval '10 days')::date + day)
$$;
create function pg_temp.allow_of(customer uuid) returns boolean language sql security definer as $$ select allow_overrides from public.recurrence_series where customer_id = customer $$;
create function pg_temp.conflict_of(customer uuid) returns uuid language sql security definer as $$
  select c.id from public.recurrence_conflicts c join public.recurrence_series s on s.id = c.series_id where s.customer_id = customer limit 1
$$;
create function pg_temp.resolve(conflict uuid, at timestamptz, override boolean default false) returns text language plpgsql as $$
declare detail text;
begin
  perform public.resolve_recurrence_conflict(conflict, at, override);
  return 'ok';
exception when others then
  get stacked diagnostics detail = pg_exception_detail;
  return sqlstate || ':' || sqlerrm || ':' || coalesce(detail, '');
end $$;

insert into public.customers (id, shop_id, full_name) select ('aa300000-0000-0000-0000-0000000001' || lpad(n::text, 2, '0'))::uuid, 'aa100000-0000-0000-0000-000000000001', 'Plan ' || n from generate_series(1, 6) n;
\set psA '''aa500000-0000-0000-0000-000000000001'''
\set psB '''aa500000-0000-0000-0000-000000000002'''
\set walk '''aa300000-0000-0000-0000-000000000003'''
\set c1 '''aa300000-0000-0000-0000-000000000101'''
\set c2 '''aa300000-0000-0000-0000-000000000102'''
\set c3 '''aa300000-0000-0000-0000-000000000103'''
\set c4 '''aa300000-0000-0000-0000-000000000104'''
\set c5 '''aa300000-0000-0000-0000-000000000105'''
\set c6 '''aa300000-0000-0000-0000-000000000106'''

select pg_temp.as_user(pg_temp.u(1));
select public.save_recurrence_plan(null, 'aa400000-0000-0000-0000-000000000001', 1, 2500, 'Weekly', true);
-- an occupant of the second week at 10:00 on both professionals
select is(pg_temp.book(:psA, :walk, pg_temp.t(7, '11:00'), 'owner'), 'ok', 'setup: pro A busy at 11:00 of week 2');
select is(pg_temp.book(:psB, :walk, pg_temp.t(7, '11:00'), 'owner'), 'ok', 'setup: pro B busy at 11:00 of week 2');

------------------------------------------------------------------ without the flag: today's behavior (conflicts)
select is(pg_temp.mkplan(:psA, :c1, 0, '11:00'), 'ok', 'a plan on a free first slot is created without a confirmation');
select is(pg_temp.allow_of(:c1), false, 'its series is not marked');
select is(pg_temp.conflicts_of(:c1), 1, 'the occurrence on top of the other appointment becomes a conflict');
select is(pg_temp.occ(:c1, 0), 'scheduled/false', 'the free first occurrence is booked');

------------------------------------------------------------------ with the flag: occurrences are materialized, no conflicts
select is(pg_temp.mkplan(:psB, :c2, 0, '11:00', true), 'ok', 'a confirmed plan is created');
select is(pg_temp.allow_of(:c2), true, 'its series is marked');
select is(pg_temp.conflicts_of(:c2), 0, 'nothing becomes a conflict');
select is(pg_temp.occ(:c2, 7), 'scheduled/true', 'the occurrence over another appointment is booked and flagged');
select is(pg_temp.occ(:c2, 0), 'scheduled/false', 'a free occurrence is not flagged');
select is(pg_temp.mkplan(:psB, :c3, 0, '07:35', true), 'ok', 'a confirmed plan outside the hours');
select is(pg_temp.conflicts_of(:c3), 0, 'every off-hours occurrence is booked');
select is(pg_temp.occ(:c3, 7), 'scheduled/false', 'off hours alone is not an overlap');
select is(pg_temp.mkplan(:psA, :c4, 0, '07:35'), 'ok', 'the same plan without the confirmation is created too');
select is((pg_temp.conflicts_of(:c4) > 0), true, 'and its occurrences are conflicts, as today');

------------------------------------------------------------------ who may mark a series
select pg_temp.as_user(pg_temp.u(3));
select is(pg_temp.mkplan(:psA, :c5, 0, '16:00', true), 'P0010:APPOINTMENT_FORBIDDEN:', 'another professional cannot create (or mark) a plan on this agenda');
select pg_temp.as_user(pg_temp.u(2));
select is(pg_temp.mkplan(:psA, :c5, 0, '16:00', true), 'ok', 'the professional marks a plan on their own agenda');

------------------------------------------------------------------ resolving a conflict
select pg_temp.as_user(pg_temp.u(1));
select is(pg_temp.resolve(pg_temp.conflict_of(:c1), pg_temp.t(7, '11:15')), 'P0065:BOOKING_NEEDS_CONFIRMATION:occupied', 'resolving onto an occupied slot asks for confirmation');
select is(pg_temp.resolve(pg_temp.conflict_of(:c1), pg_temp.t(7, '11:15'), true), 'ok', 'and books it once confirmed');

------------------------------------------------------------------ reactivating never restores on top of an overlap
select is(pg_temp.mkplan(:psA, :c6, 0, '14:00'), 'ok', 'setup: a plan at 14:00');
select public.end_recurrence_series(pg_temp.series_of(:c6));
select is(pg_temp.book(:psA, :walk, pg_temp.t(7, '14:10'), 'owner', true), 'ok', 'setup: an override appointment lands on a cancelled occurrence');
select public.reactivate_recurrence_series(pg_temp.series_of(:c6));
select is(pg_temp.occ(:c6, 0), 'scheduled/false', 'a free cancelled occurrence is restored');
select is(pg_temp.occ(:c6, 7), null, 'the one under the overlap is not restored: it leaves the series as cancelled history, like any collision');
select is(pg_temp.conflicts_of(:c6), 1, 'and opens a conflict');

select * from finish();
rollback;
