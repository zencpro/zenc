-- A fixed salary, optionally plus commission. Pay changes apply from their date, so the type gets a history.

alter table public.professionals add column salary_amount_cents integer;
alter table public.professionals drop constraint professionals_compensation_matches_type;
alter table public.professionals add constraint professionals_compensation_matches_type check (
  (compensation_type = 'commission' and commission_percent between 0 and 100 and chair_rental_amount_cents is null and chair_rental_frequency is null and salary_amount_cents is null)
  or (compensation_type = 'chair_rental' and commission_percent = 0 and chair_rental_amount_cents is not null and chair_rental_amount_cents > 0 and chair_rental_frequency is not null and salary_amount_cents is null)
  or (compensation_type = 'salary' and commission_percent between 0 and 100 and chair_rental_amount_cents is null and chair_rental_frequency is null and salary_amount_cents is not null and salary_amount_cents > 0 and payout_schedule <> 'none')
);
alter table public.professionals drop constraint professionals_payout_needs_commission;
alter table public.professionals add constraint professionals_payout_needs_commission check (
  payout_schedule = 'none' or (compensation_type <> 'chair_rental' and payout_tracking_start is not null)
);

create table public.professional_pay_terms (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null,
  professional_id uuid not null,
  effective_from timestamptz not null,
  compensation_type public.professional_compensation_type not null,
  salary_amount_cents integer check (salary_amount_cents > 0),
  schedule public.payout_schedule not null default 'none',
  day_1 smallint,
  day_2 smallint,
  constraint professional_pay_terms_professional_fk foreign key (shop_id, professional_id) references public.professionals (shop_id, id) on delete cascade,
  constraint professional_pay_terms_unique unique (professional_id, effective_from)
);
alter table public.professional_pay_terms enable row level security;
revoke all on public.professional_pay_terms from public, anon, authenticated;

-- A professional with no rows never changed: the row itself speaks for all time.
create function public.pay_type_at(target uuid, at timestamptz)
returns public.professional_compensation_type
language sql stable security definer set search_path = pg_catalog, public, pg_temp
as $$
  select coalesce(
    (select t.compensation_type from public.professional_pay_terms t where t.professional_id = target and t.effective_from <= at order by t.effective_from desc limit 1),
    (select b.compensation_type from public.professionals b where b.id = target));
$$;

-- Before the first change: write what is being replaced as "from the beginning".
create function public.keep_pay_history(target uuid)
returns void
language sql security definer set search_path = pg_catalog, public, pg_temp
as $$
  insert into public.professional_pay_terms (shop_id, professional_id, effective_from, compensation_type, salary_amount_cents, schedule, day_1, day_2)
  select b.shop_id, b.id, 'epoch', b.compensation_type, b.salary_amount_cents, b.payout_schedule, b.payout_day_1, b.payout_day_2
  from public.professionals b
  where b.id = target and not exists (select 1 from public.professional_pay_terms t where t.professional_id = target);

  insert into public.professional_commission_rates (shop_id, professional_id, percent, effective_from)
  select b.shop_id, b.id, b.commission_percent, 'epoch'
  from public.professionals b
  where b.id = target and not exists (select 1 from public.professional_commission_rates r where r.professional_id = target);
$$;

-- The state of the row, from `at` on. An archived professional earns no salary.
create function public.write_pay_term(target uuid, at timestamptz default clock_timestamp())
returns void
language sql security definer set search_path = pg_catalog, public, pg_temp
as $$
  insert into public.professional_pay_terms (shop_id, professional_id, effective_from, compensation_type, salary_amount_cents, schedule, day_1, day_2)
  select b.shop_id, b.id, at, b.compensation_type, case when b.active then b.salary_amount_cents end, b.payout_schedule, b.payout_day_1, b.payout_day_2
  from public.professionals b where b.id = target
  on conflict (professional_id, effective_from) do update
  set compensation_type = excluded.compensation_type, salary_amount_cents = excluded.salary_amount_cents, schedule = excluded.schedule, day_1 = excluded.day_1, day_2 = excluded.day_2;
$$;

-- Archiving stops the salary, reactivating starts it again.
create function public.record_salary_on_active_change()
returns trigger
language plpgsql security definer set search_path = pg_catalog, public, pg_temp
as $$
begin
  if new.compensation_type = 'salary' and new.active is distinct from old.active then
    perform public.write_pay_term(new.id);
  end if;
  return null;
end;
$$;
create trigger professionals_salary_on_active after update of active on public.professionals
for each row execute function public.record_salary_on_active_change();

revoke all on function public.pay_type_at(uuid, timestamptz) from public, anon, authenticated;
revoke all on function public.keep_pay_history(uuid) from public, anon, authenticated;
revoke all on function public.write_pay_term(uuid, timestamptz) from public, anon, authenticated;
revoke all on function public.record_salary_on_active_change() from public, anon, authenticated;

drop function public.set_professional_compensation(uuid, public.professional_compensation_type, numeric, integer, public.chair_rental_frequency, boolean);

create function public.set_professional_compensation(
  target_professional_id uuid,
  new_type public.professional_compensation_type,
  new_commission_percent numeric default null,
  new_rental_amount_cents integer default null,
  new_rental_frequency public.chair_rental_frequency default null,
  apply_retroactively boolean default false,
  new_salary_amount_cents integer default null,
  new_schedule public.payout_schedule default null,
  new_day_1 smallint default null,
  new_day_2 smallint default null
)
returns table (
  id uuid,
  compensation_type public.professional_compensation_type,
  commission_percent numeric,
  chair_rental_amount_cents integer,
  chair_rental_frequency public.chair_rental_frequency,
  salary_amount_cents integer
)
language plpgsql security definer set search_path = pg_catalog, public, pg_temp
as $$
declare
  target_shop uuid;
  old_type public.professional_compensation_type;
  old_percent numeric;
  new_percent numeric;
  shop_tz text;
  now_at timestamptz;
  segment_start timestamptz;
begin
  select b.shop_id, b.compensation_type, b.commission_percent
  into target_shop, old_type, old_percent
  from public.professionals b
  where b.id = target_professional_id
  for update;

  if target_shop is null or not public.is_shop_owner(target_shop) then
    raise exception using errcode = '42501', message = 'FORBIDDEN';
  end if;

  if new_type = 'commission' then
    if new_commission_percent is null or new_commission_percent not between 0 and 100
      or new_rental_amount_cents is not null or new_rental_frequency is not null
      or new_salary_amount_cents is not null or new_schedule is not null then
      raise exception using errcode = 'P0021', message = 'COMPENSATION_INVALID';
    end if;
  elsif new_type = 'chair_rental' then
    if new_rental_amount_cents is null or new_rental_amount_cents <= 0 or new_rental_frequency is null
      or new_commission_percent is not null
      or new_salary_amount_cents is not null or new_schedule is not null then
      raise exception using errcode = 'P0021', message = 'COMPENSATION_INVALID';
    end if;
  else
    -- The days are checked here for presence only: their range and order belong to the table's constraint, which lets a null through.
    if coalesce(new_commission_percent, 0) not between 0 and 100
      or new_salary_amount_cents is null or new_salary_amount_cents <= 0
      or new_schedule is null or new_schedule = 'none'
      or new_day_1 is null or (new_schedule = 'biweekly' and new_day_2 is null)
      or new_rental_amount_cents is not null or new_rental_frequency is not null then
      raise exception using errcode = 'P0021', message = 'COMPENSATION_INVALID';
    end if;
  end if;
  new_percent := case when new_type = 'chair_rental' then 0 else coalesce(new_commission_percent, 0) end;

  select s.timezone into shop_tz from public.shops s where s.id = target_shop;
  perform public.keep_pay_history(target_professional_id);
  -- One instant for the percent and the term, so a later "retroactive" finds both.
  now_at := clock_timestamp();

  if apply_retroactively and new_type = 'commission' and old_type = 'commission' and new_percent <> old_percent then
    -- Back to where the current type began, never past it.
    select min(t.effective_from) into segment_start from public.professional_pay_terms t
    where t.professional_id = target_professional_id
      and t.effective_from > coalesce(
        (select max(x.effective_from) from public.professional_pay_terms x where x.professional_id = target_professional_id and x.compensation_type <> old_type),
        '-infinity');
    delete from public.professional_commission_rates r where r.professional_id = target_professional_id and r.effective_from >= segment_start;
    insert into public.professional_commission_rates (shop_id, professional_id, percent, effective_from)
    values (target_shop, target_professional_id, new_percent, segment_start);
  elsif new_percent <> old_percent then
    insert into public.professional_commission_rates (shop_id, professional_id, percent, effective_from)
    values (target_shop, target_professional_id, new_percent, now_at)
    on conflict (professional_id, effective_from) do update set percent = excluded.percent;
  end if;

  begin
    return query
    update public.professionals p
    set
      compensation_type = new_type,
      commission_percent = new_percent,
      chair_rental_amount_cents = case when new_type = 'chair_rental' then new_rental_amount_cents end,
      chair_rental_frequency = case when new_type = 'chair_rental' then new_rental_frequency end,
      salary_amount_cents = case when new_type = 'salary' then new_salary_amount_cents end,
      payout_schedule = case new_type when 'chair_rental' then 'none'::public.payout_schedule when 'salary' then new_schedule else p.payout_schedule end,
      payout_day_1 = case new_type when 'chair_rental' then null when 'salary' then new_day_1 else p.payout_day_1 end,
      payout_day_2 = case new_type when 'chair_rental' then null when 'salary' then new_day_2 else p.payout_day_2 end,
      payout_tracking_start = case
        when new_type = old_type then coalesce(p.payout_tracking_start, case when new_type = 'salary' then (now_at at time zone shop_tz)::date end)
        when old_type = 'chair_rental' then coalesce(p.payout_tracking_start, (now_at at time zone shop_tz)::date)
        else coalesce(p.payout_tracking_start, (p.created_at at time zone shop_tz)::date)  -- the balance survives the switch
      end,
      updated_at = now_at
    where p.id = target_professional_id
    returning p.id, p.compensation_type, p.commission_percent, p.chair_rental_amount_cents, p.chair_rental_frequency, p.salary_amount_cents;
  exception when check_violation then
    raise exception using errcode = 'P0021', message = 'COMPENSATION_INVALID';
  end;

  perform public.write_pay_term(target_professional_id, now_at);
end;
$$;
revoke all on function public.set_professional_compensation(uuid, public.professional_compensation_type, numeric, integer, public.chair_rental_frequency, boolean, integer, public.payout_schedule, smallint, smallint) from public, anon;
grant execute on function public.set_professional_compensation(uuid, public.professional_compensation_type, numeric, integer, public.chair_rental_frequency, boolean, integer, public.payout_schedule, smallint, smallint) to authenticated;

create or replace function public.set_professional_payout_schedule(
  target_professional_id uuid,
  new_schedule public.payout_schedule,
  new_day_1 smallint default null,
  new_day_2 smallint default null,
  new_tracking_start date default null
)
returns void
language plpgsql security definer set search_path = pg_catalog, public, pg_temp
as $$
declare
  sh public.shops%rowtype;
  target public.professionals%rowtype;
begin
  select * into sh from public.shops where owner_user_id = auth.uid() order by created_at, id limit 1;
  if not found then
    raise exception using errcode = 'P0029', message = 'REPORT_FORBIDDEN';
  end if;

  select * into target from public.professionals where id = target_professional_id and shop_id = sh.id for update;
  if not found or target.compensation_type not in ('commission', 'salary')
    or (target.compensation_type = 'salary' and (new_schedule = 'none' or new_day_1 is null or (new_schedule = 'biweekly' and new_day_2 is null)))
  then
    raise exception using errcode = 'P0039', message = 'PAYOUT_SCHEDULE_INVALID';
  end if;

  begin
    update public.professionals
    set payout_schedule = new_schedule,
        payout_day_1 = new_day_1,
        payout_day_2 = new_day_2,
        payout_tracking_start = coalesce(new_tracking_start, target.payout_tracking_start, (clock_timestamp() at time zone sh.timezone)::date),
        updated_at = clock_timestamp()
    where id = target_professional_id;
  exception when check_violation then
    raise exception using errcode = 'P0039', message = 'PAYOUT_SCHEDULE_INVALID';
  end;

  -- A salary falls due on this schedule, so changing it is a pay change.
  if target.compensation_type = 'salary' then
    perform public.write_pay_term(target_professional_id);
  end if;
end;
$$;

------------------------------------------------------------------ what is owed, and paying it

-- How much of each payment was salary, decided when it is recorded so that it never moves later.
alter table public.professional_payouts add column salary_cents integer not null default 0;
alter table public.professional_payouts add constraint professional_payouts_salary_part check (salary_cents between 0 and amount_cents);

-- Computed, never stored: the full amount on every due date of each salaried period, from its first day to the day before the next change.
create function public.salary_due_cents(target uuid, from_date date, to_date date, tz text)
returns integer
language sql stable security definer set search_path = pg_catalog, public, pg_temp
as $$
  with terms as (
    select (t.effective_from at time zone tz)::date as since,
      lead((t.effective_from at time zone tz)::date) over (order by t.effective_from) as next_since,
      t.compensation_type, t.salary_amount_cents, t.schedule, t.day_1, t.day_2
    from public.professional_pay_terms t where t.professional_id = target
  )
  select coalesce(sum(t.salary_amount_cents), 0)::int
  from terms t
  cross join lateral public.payout_due_dates(t.schedule, t.day_1, t.day_2, greatest(t.since, from_date), least(coalesce(t.next_since - 1, to_date), to_date)) d
  where t.compensation_type = 'salary';
$$;

-- Commission on completed work, leaving out the periods in which they paid rent instead.
create function public.payout_commission_cents(target_professional uuid, from_date date, tz text)
returns integer
language sql stable security definer set search_path = pg_catalog, public, pg_temp
as $$
  select round(coalesce(sum(a.service_price_cents_snapshot * public.commission_percent_at(a.professional_id, a.starts_at)), 0) / 100)::int
  from public.appointments a
  where a.professional_id = target_professional and a.status = 'completed'
    and a.starts_at >= from_date::timestamp at time zone tz
    and public.pay_type_at(a.professional_id, a.starts_at) <> 'chair_rental';
$$;
revoke all on function public.salary_due_cents(uuid, date, date, text) from public, anon, authenticated;
revoke all on function public.payout_commission_cents(uuid, date, text) from public, anon, authenticated;

create or replace function public.payout_earned_cents(target_professional uuid, from_date date, tz text)
returns integer
language sql stable security definer set search_path = pg_catalog, public, pg_temp
as $$
  select public.payout_commission_cents(target_professional, from_date, tz)
    + public.salary_due_cents(target_professional, from_date, (clock_timestamp() at time zone tz)::date, tz);
$$;

-- The salary falling due on the closing date is already closed.
create or replace function public.payout_earned_between_cents(target_professional uuid, from_date date, before_date date, tz text)
returns integer
language sql stable security definer set search_path = pg_catalog, public, pg_temp
as $$
  select (
    select round(coalesce(sum(a.service_price_cents_snapshot * public.commission_percent_at(a.professional_id, a.starts_at)), 0) / 100)::int
    from public.appointments a
    where a.professional_id = target_professional and a.status = 'completed'
      and a.starts_at >= from_date::timestamp at time zone tz
      and a.starts_at < before_date::timestamp at time zone tz
      and public.pay_type_at(a.professional_id, a.starts_at) <> 'chair_rental'
  ) + public.salary_due_cents(target_professional, from_date, before_date, tz);
$$;

create or replace function public.record_professional_payout(
  target_professional_id uuid,
  payout_amount_cents integer,
  payout_paid_on date,
  payout_note text default null
)
returns public.professional_payouts
language plpgsql security definer set search_path = pg_catalog, public, pg_temp
as $$
declare
  sh public.shops%rowtype;
  target public.professionals%rowtype;
  result public.professional_payouts;
  clean_note text := nullif(btrim(payout_note), '');
  inbox_key text;
  start_date date;
  commission_open integer;
  salary_part integer := 0;
  salary_paid integer;
  salary_owed integer;
  today date;
begin
  select * into sh from public.shops where owner_user_id = auth.uid() order by created_at, id limit 1;
  if not found then
    raise exception using errcode = 'P0029', message = 'REPORT_FORBIDDEN';
  end if;

  -- Locked: two payments at once must not both count the same open commission.
  select * into target from public.professionals b where b.id = target_professional_id and b.shop_id = sh.id for update;
  if not found or payout_amount_cents is null or payout_amount_cents <= 0 or payout_paid_on is null
    or (clean_note is not null and char_length(clean_note) > 200)
    -- Chair rent has payouts only while something from before the switch is being tracked.
    or (target.compensation_type = 'chair_rental' and target.payout_tracking_start is null)
  then
    raise exception using errcode = 'P0040', message = 'PAYOUT_INVALID';
  end if;

  if exists (select 1 from public.professional_pay_terms t where t.professional_id = target.id and t.compensation_type = 'salary') then
    start_date := coalesce(target.payout_tracking_start, (target.created_at at time zone sh.timezone)::date);
    -- The commission still open is covered first; the rest is salary.
    commission_open := greatest(public.payout_commission_cents(target.id, start_date, sh.timezone)
      - (select coalesce(sum(p.amount_cents - p.salary_cents), 0)::int from public.professional_payouts p where p.professional_id = target.id and p.paid_on >= start_date), 0);
    salary_part := greatest(payout_amount_cents - commission_open, 0);

    -- Never more salary than is owed. With a commission, money above it is commission paid ahead: Revenue counts that when the work
    -- is done, so calling it salary here would charge it twice. Without a commission there is nothing to count it again.
    if target.compensation_type <> 'salary' or target.commission_percent > 0 then
      today := (clock_timestamp() at time zone sh.timezone)::date;
      select coalesce(sum(p.salary_cents), 0)::int into salary_paid from public.professional_payouts p
      where p.professional_id = target.id and p.paid_on >= start_date;
      salary_owed := public.salary_due_cents(target.id, start_date, today, sh.timezone) - salary_paid;
      -- Nothing overdue and still salaried: this may be the next salary, paid early.
      if salary_owed <= 0 and target.compensation_type = 'salary' then
        salary_owed := public.salary_due_cents(target.id, start_date, (
          select min(d) from public.payout_due_dates(target.payout_schedule, target.payout_day_1, target.payout_day_2, today + 1, today + 62) d
        ), sh.timezone) - salary_paid;
      end if;
      salary_part := least(salary_part, greatest(salary_owed, 0));
    end if;
  end if;

  insert into public.professional_payouts (shop_id, professional_id, amount_cents, paid_on, note, salary_cents)
  values (sh.id, target_professional_id, payout_amount_cents, payout_paid_on, clean_note, salary_part)
  returning * into result;

  if target.user_id is not null and target.user_id is distinct from auth.uid() then
    inbox_key := 'payout_paid:' || result.id;

    insert into public.notifications (user_id, kind, params, event_key)
    values (target.user_id, 'payout_paid', jsonb_build_object('amount_cents', result.amount_cents, 'paid_on', result.paid_on), inbox_key)
    on conflict (event_key) do nothing;

    insert into public.notification_outbox (event_key, event_type, recipient_user_id, payload)
    values ('push:' || inbox_key, 'payout.paid', target.user_id, jsonb_build_object('amount_cents', result.amount_cents, 'paid_on', result.paid_on))
    on conflict (event_key) do nothing;
  end if;

  return result;
end;
$$;

CREATE OR REPLACE FUNCTION public.get_payout_overview()
 RETURNS TABLE(professional_id uuid, professional_name text, payout_schedule payout_schedule, payout_day_1 smallint, payout_day_2 smallint, tracking_start date, earned_cents integer, paid_cents integer, balance_cents integer, last_due_date date, next_due_date date, status text, period_start date, prior_open_cents integer, current_open_cents integer)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
#variable_conflict use_column
declare
  sh public.shops%rowtype;
  today date;
begin
  select * into sh from public.shops where owner_user_id = auth.uid() order by created_at, id limit 1;
  if not found then
    raise exception using errcode = 'P0029', message = 'REPORT_FORBIDDEN';
  end if;
  today := (clock_timestamp() at time zone sh.timezone)::date;

  return query
  with base as (
    select
      br.id,
      br.name,
      br.active,
      br.compensation_type,
      br.payout_schedule,
      br.payout_day_1,
      br.payout_day_2,
      coalesce(br.payout_tracking_start, (br.created_at at time zone sh.timezone)::date) as start_date
    from public.professionals br
    where br.shop_id = sh.id and (br.compensation_type <> 'chair_rental' or br.payout_tracking_start is not null)
  ), money as (
    select
      b.*,
      public.payout_earned_cents(b.id, b.start_date, sh.timezone) as earned,
      public.payout_paid_cents(b.id, b.start_date) as paid
    from base b
  ), due as (
    select
      m.*,
      (select max(x) from public.payout_due_dates(m.payout_schedule, m.payout_day_1, m.payout_day_2, m.start_date, today) x) as last_due,
      (select min(x) from public.payout_due_dates(m.payout_schedule, m.payout_day_1, m.payout_day_2, today, today + 62) x) as next_due
    from money m
  ), split as (
    select d.*, public.payout_prior_open_cents(d.id, d.start_date, d.last_due, sh.timezone) as prior_open
    from due d
  )
  select
    s.id,
    s.name,
    s.payout_schedule,
    s.payout_day_1,
    s.payout_day_2,
    s.start_date,
    s.earned,
    s.paid,
    s.earned - s.paid,
    s.last_due,
    s.next_due,
    case
      when s.payout_schedule = 'none' then 'no_schedule'
      when s.prior_open = 0 then 'ok'
      when s.last_due = today then 'due_today'
      else 'pending'
    end,
    case when s.payout_schedule = 'none' then null else coalesce(s.last_due, s.start_date) end,
    s.prior_open,
    s.earned - s.paid - s.prior_open
  from split s
  -- Chair rent stays listed only while something from before the switch is open.
  where (s.active and s.compensation_type <> 'chair_rental') or s.earned - s.paid <> 0
  order by s.name;
end;
$function$;

CREATE OR REPLACE FUNCTION public.get_my_payout_summary()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
declare
  me public.professionals%rowtype;
  tz text;
  today date;
  start_date date;
begin
  select * into me from public.professionals where user_id = auth.uid() and active;
  if not found then
    raise exception using errcode = 'P0019', message = 'PROFESSIONAL_NOT_LINKED';
  end if;
  select s.timezone into tz from public.shops s where s.id = me.shop_id;
  today := (clock_timestamp() at time zone tz)::date;
  start_date := coalesce(me.payout_tracking_start, (me.created_at at time zone tz)::date);

  -- Chair rent: nothing to show unless something from before the switch is open.
  if me.compensation_type = 'chair_rental'
    and (me.payout_tracking_start is null or public.payout_earned_cents(me.id, start_date, tz) = public.payout_paid_cents(me.id, start_date)) then
    return null;
  end if;

  -- Never returns gross revenue: only what is left to receive, the schedule and the professional's own payouts.
  return jsonb_build_object(
    'schedule', me.payout_schedule,
    'day_1', me.payout_day_1,
    'day_2', me.payout_day_2,
    'tracking_start', start_date,
    'balance_cents', public.payout_earned_cents(me.id, start_date, tz) - public.payout_paid_cents(me.id, start_date),
    'next_due_date', (select min(x) from public.payout_due_dates(me.payout_schedule, me.payout_day_1, me.payout_day_2, today, today + 62) x),
    'past_unmarked_count', (
      select count(*)::int from public.appointments a
      where a.professional_id = me.id and a.status in ('scheduled', 'confirmed')
        and a.starts_at >= start_date::timestamp at time zone tz and a.starts_at < clock_timestamp()
    ),
    'payouts', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'paid_on', p.paid_on, 'amount_cents', p.amount_cents, 'note', p.note) order by p.paid_on desc, p.created_at desc)
      from (
        select * from public.professional_payouts p0 where p0.professional_id = me.id order by p0.paid_on desc, p0.created_at desc limit 50
      ) p
    ), '[]'::jsonb)
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.payout_due_professionals(target_shop uuid, local_date date)
 RETURNS TABLE(professional_id uuid, professional_name text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
  select b.id, b.name
  from public.professionals b
  join public.shops s on s.id = b.shop_id
  where b.shop_id = target_shop
    and b.active
    and b.compensation_type in ('commission', 'salary')
    and b.payout_schedule <> 'none'
    and b.payout_tracking_start <= local_date
    and exists (select 1 from public.payout_due_dates(b.payout_schedule, b.payout_day_1, b.payout_day_2, local_date, local_date))
    and public.payout_prior_open_cents(b.id, b.payout_tracking_start, local_date, s.timezone) > 0
  order by b.name;
$function$;

------------------------------------------------------------------ reports and lists

CREATE OR REPLACE FUNCTION public.get_shop_report(period_start date, period_end date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
declare
  sh public.shops%rowtype;
  range_start timestamptz;
  range_end timestamptz;
  period_days integer;
begin
  select * into sh from public.shops where owner_user_id = auth.uid() order by created_at, id limit 1;
  if not found then
    raise exception using errcode = 'P0029', message = 'REPORT_FORBIDDEN';
  end if;
  if period_end < period_start or period_end - period_start > 91 then
    raise exception using errcode = 'P0022', message = 'EARNINGS_INVALID_RANGE';
  end if;

  period_days := period_end - period_start + 1;
  range_start := period_start::timestamp at time zone sh.timezone;
  range_end := (period_end + 1)::timestamp at time zone sh.timezone;

  return jsonb_build_object(
    'days', coalesce((
      select jsonb_agg(to_jsonb(d) order by d."date")
      from (
        select
          (a.starts_at at time zone sh.timezone)::date as "date",
          (count(*) filter (where a.status = 'completed'))::int as completed,
          -- Package appointments are not service revenue: the package total counts on its paid date (the "packages" key below).
          coalesce(sum(a.service_price_cents_snapshot) filter (where a.status = 'completed' and a.customer_package_item_id is null), 0)::int as gross_cents,
          coalesce(sum(a.service_price_cents_snapshot) filter (where a.status = 'completed' and a.customer_package_item_id is null and a.source <> 'recurrence'), 0)::int as single_cents,
          coalesce(sum(a.service_price_cents_snapshot) filter (where a.status = 'completed' and a.customer_package_item_id is null and a.source = 'recurrence'), 0)::int as plan_cents,
          (count(*) filter (where a.status = 'completed' and a.customer_package_item_id is null and a.source <> 'recurrence'))::int as single_completed,
          (count(*) filter (where a.status = 'completed' and a.customer_package_item_id is null and a.source = 'recurrence'))::int as plan_completed,
          (count(*) filter (where a.status = 'cancelled'))::int as cancelled,
          (count(*) filter (where a.status = 'no_show'))::int as no_show,
          (count(*) filter (where a.status in ('scheduled', 'confirmed')))::int as upcoming
        from public.appointments a
        where a.shop_id = sh.id and a.starts_at >= range_start and a.starts_at < range_end
        group by 1
      ) d
    ), '[]'::jsonb),
    'professionals', coalesce((
      select jsonb_agg(to_jsonb(b) order by b.gross_cents desc, b.name)
      from (
        select
          br.id as professional_id,
          br.name,
          br.compensation_type::text as compensation_type,
          (count(a.id) filter (where a.status = 'completed'))::int as completed,
          coalesce(sum(a.service_price_cents_snapshot) filter (where a.status = 'completed'), 0)::int as gross_cents,
          round(coalesce(sum(a.service_price_cents_snapshot * (case when public.pay_type_at(br.id, a.starts_at) = 'chair_rental' then 100 else public.commission_percent_at(br.id, a.starts_at) end)) filter (where a.status = 'completed'), 0) / 100)::int as professional_share_cents,
          -- The part of that share that comes from package visits: a package is revenue on its paid date, but each visit is paid out when it happens.
          round(coalesce(sum(a.service_price_cents_snapshot * (case when public.pay_type_at(br.id, a.starts_at) = 'chair_rental' then 100 else public.commission_percent_at(br.id, a.starts_at) end)) filter (where a.status = 'completed' and a.customer_package_item_id is not null), 0) / 100)::int as package_share_cents,
          (case
            when br.compensation_type = 'chair_rental'
              then round(br.chair_rental_amount_cents::numeric * period_days / (case when br.chair_rental_frequency = 'weekly' then 7 else 30 end))
            else 0
          end)::int as rent_estimate_cents,
          coalesce((
            select sum(p.amount_cents) from public.chair_rent_payments p
            where p.professional_id = br.id and p.paid_on between period_start and period_end
          ), 0)::int as rent_paid_cents,
          -- The fixed part of the payments is a cost on the day it was paid.
          coalesce((
            select sum(p.salary_cents) from public.professional_payouts p
            where p.professional_id = br.id and p.paid_on between period_start and period_end
          ), 0)::int as salary_paid_cents
        from public.professionals br
        left join public.appointments a
          on a.professional_id = br.id and a.starts_at >= range_start and a.starts_at < range_end
        where br.shop_id = sh.id
        group by br.id
        having br.active or count(a.id) > 0
          or exists (select 1 from public.professional_payouts p where p.professional_id = br.id and p.salary_cents > 0 and p.paid_on between period_start and period_end)
      ) b
    ), '[]'::jsonb),
    'services', coalesce((
      select jsonb_agg(to_jsonb(s) order by s.gross_cents desc, s.name)
      from (
        select
          a.service_id,
          a.service_name_snapshot as name,
          count(*)::int as completed,
          sum(a.service_price_cents_snapshot)::int as gross_cents
        from public.appointments a
        where a.shop_id = sh.id and a.status = 'completed' and a.customer_package_item_id is null and a.starts_at >= range_start and a.starts_at < range_end
        group by a.service_id, a.service_name_snapshot
      ) s
    ), '[]'::jsonb),
    'packages', (
      select jsonb_build_object(
        'count', count(*)::int,
        'paid_cents', coalesce(sum(cp.price_cents), 0)::int,
        'items', coalesce(jsonb_agg(jsonb_build_object('id', cp.id, 'name', cp.name, 'customer_name', c.full_name, 'price_cents', cp.price_cents, 'paid_at', cp.paid_at, 'paid_on', (cp.paid_at at time zone sh.timezone)::date) order by cp.paid_at, cp.id), '[]'::jsonb)
      )
      from public.customer_packages cp
      join public.customers c on c.id = cp.customer_id and c.shop_id = cp.shop_id
      where cp.shop_id = sh.id and cp.paid_at is not null
        and (cp.paid_at at time zone sh.timezone)::date between period_start and period_end
    )
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.get_my_professional_report(period_start date, period_end date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
declare
  me public.professionals%rowtype;
  tz text;
  range_start timestamptz;
  range_end timestamptz;
begin
  select * into me from public.professionals where user_id = auth.uid() and active;
  if not found then
    raise exception using errcode = 'P0019', message = 'PROFESSIONAL_NOT_LINKED';
  end if;
  if period_end < period_start or period_end - period_start > 91 then
    raise exception using errcode = 'P0022', message = 'EARNINGS_INVALID_RANGE';
  end if;

  select s.timezone into tz from public.shops s where s.id = me.shop_id;
  range_start := period_start::timestamp at time zone tz;
  range_end := (period_end + 1)::timestamp at time zone tz;
  -- The professional's own share per appointment: the commission percent in force then, or the whole amount for chair rental. Gross is never returned.

  return jsonb_build_object(
    -- What fell due in the period, up to today. The days below are the commission only: a salary is not the work of one day.
    'salary_cents', public.salary_due_cents(me.id, greatest(period_start, coalesce(me.payout_tracking_start, period_start)), least(period_end, (clock_timestamp() at time zone tz)::date), tz),
    'days', coalesce((
      select jsonb_agg(to_jsonb(d) order by d."date")
      from (
        select
          (a.starts_at at time zone tz)::date as "date",
          (count(*) filter (where a.status = 'completed'))::int as completed,
          round(coalesce(sum(a.service_price_cents_snapshot * (case when public.pay_type_at(me.id, a.starts_at) = 'chair_rental' then 100 else public.commission_percent_at(me.id, a.starts_at) end)) filter (where a.status = 'completed'), 0) / 100)::int as earnings_cents,
          (count(*) filter (where a.status = 'cancelled'))::int as cancelled,
          (count(*) filter (where a.status = 'no_show'))::int as no_show,
          (count(*) filter (where a.status in ('scheduled', 'confirmed')))::int as upcoming
        from public.appointments a
        where a.professional_id = me.id and a.starts_at >= range_start and a.starts_at < range_end
        group by 1
      ) d
    ), '[]'::jsonb),
    'services', coalesce((
      select jsonb_agg(to_jsonb(s) order by s.completed desc, s.name)
      from (
        select a.service_id, a.service_name_snapshot as name, count(*)::int as completed
        from public.appointments a
        where a.professional_id = me.id and a.status = 'completed' and a.starts_at >= range_start and a.starts_at < range_end
        group by a.service_id, a.service_name_snapshot
      ) s
    ), '[]'::jsonb)
  );
end;
$function$;

drop function public.list_owner_professionals(uuid);
CREATE FUNCTION public.list_owner_professionals(target_shop_id uuid)
 RETURNS TABLE(id uuid, shop_id uuid, user_id uuid, name text, active boolean, archived_at timestamp with time zone, bio text, avatar_url text, compensation_type professional_compensation_type, commission_percent numeric, chair_rental_amount_cents integer, chair_rental_frequency chair_rental_frequency, invited_at timestamp with time zone, payout_schedule payout_schedule, payout_day_1 smallint, payout_day_2 smallint, payout_tracking_start date, salary_amount_cents integer)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'auth', 'pg_temp'
AS $function$
begin
  if not public.is_shop_owner(target_shop_id) then
    return;
  end if;

  return query
  select
    professionals.id,
    professionals.shop_id,
    professionals.user_id,
    professionals.name,
    professionals.active,
    professionals.archived_at,
    professionals.bio,
    professionals.avatar_url,
    professionals.compensation_type,
    professionals.commission_percent,
    professionals.chair_rental_amount_cents,
    professionals.chair_rental_frequency,
    professionals.invited_at,
    professionals.payout_schedule,
    professionals.payout_day_1,
    professionals.payout_day_2,
    professionals.payout_tracking_start,
    professionals.salary_amount_cents
  from public.professionals
  where professionals.shop_id = target_shop_id
  order by professionals.name asc;
end;
$function$;
revoke all on function public.list_owner_professionals(uuid) from public, anon;
grant execute on function public.list_owner_professionals(uuid) to authenticated;

drop function public.get_my_professional_profile();
CREATE FUNCTION public.get_my_professional_profile()
 RETURNS TABLE(id uuid, shop_id uuid, name text, bio text, avatar_url text, compensation_type professional_compensation_type, commission_percent numeric, chair_rental_amount_cents integer, chair_rental_frequency chair_rental_frequency, salary_amount_cents integer, payout_schedule payout_schedule)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
begin
  if auth.uid() is null then
    raise exception using errcode = '42501', message = 'PROFESSIONAL_NOT_LINKED';
  end if;

  return query
  select
    professionals.id,
    professionals.shop_id,
    professionals.name,
    professionals.bio,
    professionals.avatar_url,
    professionals.compensation_type,
    professionals.commission_percent,
    professionals.chair_rental_amount_cents,
    professionals.chair_rental_frequency,
    professionals.salary_amount_cents,
    professionals.payout_schedule
  from public.professionals
  where professionals.user_id = auth.uid()
    and professionals.active;

  if not found then
    raise exception using errcode = 'P0019', message = 'PROFESSIONAL_NOT_LINKED';
  end if;
end;
$function$;
revoke all on function public.get_my_professional_profile() from public, anon;
grant execute on function public.get_my_professional_profile() to authenticated;
