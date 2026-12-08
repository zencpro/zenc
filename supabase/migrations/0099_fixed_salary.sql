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
