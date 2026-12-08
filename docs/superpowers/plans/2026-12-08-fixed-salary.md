# Fixed salary Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans, INLINE in the worker session, task by task, no subagents. Steps use checkbox (`- [ ]`) syntax. **Do not start before the orchestrator's go**; apply the user's answers to C1–C4 first.

**Goal:** A professional can be paid a fixed salary, optionally plus commission, with payouts, earnings and revenue following it, and no past number moving when pay changes.

**Architecture:** A new enum value, one history table of pay terms (written only when something changes) and the existing commission-rate history. What is owed is computed from the terms with `payout_due_dates`; each payment stores how much of it is salary. The existing payout functions keep their signatures and learn salary through `payout_earned_cents` / `payout_earned_between_cents`.

**Tech Stack:** Postgres 17/pgTAP (Supabase), Expo Router + React Native, react-query, i18next (pt/en/es), Jest + RNTL 14, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-08-fixed-salary-design.md`

## Global Constraints

- Branch `feat-fixed-salary`. Before Task 1: block B should be in main; `git rebase origin/main`.
- Migrations **0098** (enum value only) and **0099**; pgTAP **081**. Apply with `npx supabase migration up`, never `db reset`.
- One commit per task, red test first, no push. Test constants never contain "password".
- Existing pgTAP 013, 021, 023, 028, 042, 043, 044, 072, 078 are not edited. If one fails, the change is wrong (or the user must hear about it).
- New SQL functions: `security definer`, `set search_path = pg_catalog, public, pg_temp`, revoked from `public, anon, authenticated` unless the app calls them.
- When recreating an existing function, start from `pg_get_functiondef` of the local database, not from an old migration file.
- Money in cents; dates in the shop's time zone. Strings in pt, en, es; "estabelecimento"/"negócio".

---

### Task 0: Capture today's numbers

- [ ] On a scratch database built from `origin/main` (the recipe of block A's gates), load fixtures: one commission professional with a % change and two payouts, one chair-rent professional with a rent payment, completed appointments including a package visit. As their users, save `get_shop_report`, `get_my_professional_report`, `get_payout_overview`, `get_my_payout_summary` (and `list_owner_professionals`) as sorted JSON in the scratchpad. Keep the fixture file; Task 3 replays it.

---

### Task 1: The type and its history

**Files:**
- Create: `supabase/migrations/0098_salary_type.sql`, `supabase/migrations/0099_fixed_salary.sql`, `supabase/tests/081_fixed_salary.sql`

**Interfaces:**
- Produces: enum value `salary`; `professionals.salary_amount_cents`; table `professional_pay_terms`; `pay_type_at(uuid, timestamptz)`; `set_professional_compensation(target_professional_id, new_type, new_commission_percent, new_rental_amount_cents, new_rental_frequency, apply_retroactively, new_salary_amount_cents, new_schedule, new_day_1, new_day_2)` returning also `salary_amount_cents`.

- [ ] **Step 1: Failing assertions in 081:** a salaried professional needs amount > 0 and a weekly/biweekly/monthly schedule (`P0021` otherwise); biweekly needs two ordered days; commission % defaults to 0; salary params with another type raise `P0021`; commission → salary → commission keeps three terms and `pay_type_at` answers each period; the commission % before the switch still applies to an old appointment; a retroactive % change after a switch leaves the earlier periods alone; only the owner can call it (`42501`) and nobody can select the terms table.
- [ ] **Step 2:** `npx supabase test db supabase/tests/081_fixed_salary.sql` — fails.
- [ ] **Step 3:** `0098_salary_type.sql`:

```sql
-- Its own migration: a new enum value cannot be used in the transaction that adds it.
alter type public.professional_compensation_type add value if not exists 'salary';
```

  `0099_fixed_salary.sql`, first part:

```sql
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

create function public.write_pay_term(target uuid)
returns void
language sql security definer set search_path = pg_catalog, public, pg_temp
as $$
  insert into public.professional_pay_terms (shop_id, professional_id, effective_from, compensation_type, salary_amount_cents, schedule, day_1, day_2)
  select b.shop_id, b.id, clock_timestamp(), b.compensation_type, case when b.active then b.salary_amount_cents end, b.payout_schedule, b.payout_day_1, b.payout_day_2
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
```
  Revoke all five from `public, anon, authenticated`.

  `set_professional_compensation`: drop the six-argument version; create it with the four new defaulted arguments and `salary_amount_cents` in the result. Keep today's checks and `42501`; then:

```sql
  if new_type = 'salary' then
    if coalesce(new_commission_percent, 0) not between 0 and 100 or new_salary_amount_cents is null or new_salary_amount_cents <= 0
      or new_schedule is null or new_schedule = 'none' or new_rental_amount_cents is not null or new_rental_frequency is not null then
      raise exception using errcode = 'P0021', message = 'COMPENSATION_INVALID';
    end if;
  elsif new_salary_amount_cents is not null or new_schedule is not null then
    raise exception using errcode = 'P0021', message = 'COMPENSATION_INVALID';
  end if;
  new_percent := case when new_type = 'chair_rental' then 0 else coalesce(new_commission_percent, 0) end;

  perform public.keep_pay_history(target_professional_id);
  -- Where the current type began: a retroactive percent never reaches past it.
  select min(t.effective_from) into segment_start from public.professional_pay_terms t
  where t.professional_id = target_professional_id
    and t.effective_from > coalesce((select max(x.effective_from) from public.professional_pay_terms x where x.professional_id = target_professional_id and x.compensation_type <> old_type), '-infinity');

  if apply_retroactively and new_type = 'commission' and old_type = 'commission' then
    delete from public.professional_commission_rates r where r.professional_id = target_professional_id and r.effective_from >= segment_start;
    insert into public.professional_commission_rates (shop_id, professional_id, percent, effective_from) values (target_shop, target_professional_id, new_percent, segment_start);
  elsif new_percent <> old_percent or new_type <> old_type then
    insert into public.professional_commission_rates (shop_id, professional_id, percent, effective_from)
    values (target_shop, target_professional_id, new_percent, clock_timestamp())
    on conflict (professional_id, effective_from) do update set percent = excluded.percent;
  end if;
```
  In the `update`: `salary_amount_cents = case when new_type = 'salary' then new_salary_amount_cents end`; `payout_schedule = case new_type when 'chair_rental' then 'none' when 'salary' then new_schedule else payout_schedule end` (days likewise); and

```sql
    payout_tracking_start = case
      when new_type = old_type then payout_tracking_start
      when old_type = 'chair_rental' then coalesce(payout_tracking_start, local_today)
      else coalesce(payout_tracking_start, (created_at at time zone shop_tz)::date)  -- the balance survives the switch
    end,
```
  then `perform public.write_pay_term(target_professional_id);` before returning the row.

  `set_professional_payout_schedule`: accept `salary` too; for salary, `new_schedule = 'none'` raises `P0039`; call `keep_pay_history` before and `write_pay_term` after the update when salaried.
- [ ] **Step 4:** `npx supabase migration up`; 081, 013, 042, 043 — PASS.
- [ ] **Step 5: Commit** — `feat(db): fixed salary type with a pay history`

---

### Task 2: What is owed, payments and the reminder

**Files:** Modify `0099_fixed_salary.sql` (apply the new parts with `psql`, since 0099 is recorded; say so), `081`.

**Interfaces:**
- Produces: `salary_due_cents(target uuid, from_date date, to_date date, tz text) → integer`; `payout_commission_cents(target, from_date, tz) → integer`; `professional_payouts.salary_cents`.

- [ ] **Step 1: Failing assertions:** monthly 2000 + 10% with one due date passed and one completed R$ 100 appointment → earned 201000; weekly and biweekly counts across a month end (days 29/31 in February); amount changed today: earlier due dates keep the old amount; a due date today counts and shows `due_today`; paying it all → balance 0, paying more → negative; chair-period appointments never enter commission; switching salary → chair with an open balance keeps the row in the overview and accepts a payment; archiving stops new dues; split — commission open 300, pay 2000 → `salary_cents` 170000, a second payment of 300 → 30000; a commission professional's payments have `salary_cents` 0; `payout_due_professionals` lists the salaried one on payday and not once paid; the professional's summary shows the same balance and never gross revenue.
- [ ] **Step 2: Run, fail.**
- [ ] **Step 3:**

```sql
alter table public.professional_payouts add column salary_cents integer not null default 0;
alter table public.professional_payouts add constraint professional_payouts_salary_part check (salary_cents between 0 and amount_cents);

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

-- The old payout_earned_cents, minus the periods in which they paid rent instead.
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

create or replace function public.payout_earned_cents(target_professional uuid, from_date date, tz text)
returns integer
language sql stable security definer set search_path = pg_catalog, public, pg_temp
as $$
  select public.payout_commission_cents(target_professional, from_date, tz)
    + public.salary_due_cents(target_professional, from_date, (clock_timestamp() at time zone tz)::date, tz);
$$;
```
  `payout_earned_between_cents`: today's body plus the `pay_type_at(...) <> 'chair_rental'` line, plus `+ public.salary_due_cents(target_professional, from_date, before_date, tz)` (the salary of the closing date is already closed).
  `record_professional_payout`: eligible when `compensation_type <> 'chair_rental' or payout_tracking_start is not null`; before the insert:

```sql
  start_date := coalesce(target.payout_tracking_start, (target.created_at at time zone sh.timezone)::date);
  if exists (select 1 from public.professional_pay_terms t where t.professional_id = target.id and t.compensation_type = 'salary') then
    commission_open := greatest(public.payout_commission_cents(target.id, start_date, sh.timezone)
      - (select coalesce(sum(p.amount_cents - p.salary_cents), 0) from public.professional_payouts p where p.professional_id = target.id and p.paid_on >= start_date), 0);
    salary_part := greatest(payout_amount_cents - commission_open, 0);
  end if;
```
  and insert `salary_cents = salary_part` (0 by default).
  `get_payout_overview` (same signature): base `br.compensation_type <> 'chair_rental' or br.payout_tracking_start is not null`; last filter `(s.active and s.compensation_type <> 'chair_rental') or s.earned - s.paid <> 0`.
  `get_my_payout_summary`: return null for chair rent only when there is no tracking start or the balance is 0.
  `payout_due_professionals`: `b.compensation_type in ('commission', 'salary')`.
- [ ] **Step 4:** 081, 043, 044 — PASS.
- [ ] **Step 5: Commit** — `feat(db): salary in payouts, balance and payday reminder`

---

### Task 3: Reports and the professional lists

**Files:** `0099` (as above), `081`.

**Interfaces:**
- Produces: `get_shop_report` professionals gain `salary_paid_cents`; `get_my_professional_report` gains `salary_cents`; `list_owner_professionals` gains `salary_amount_cents`; `get_my_professional_profile` gains `salary_amount_cents`, `payout_schedule`.

- [ ] **Step 1: Failing assertions:** salaried share = commission only; `salary_paid_cents` counts by `paid_on` inside the period and not outside; an archived salaried professional with a salary payment and no appointment is listed; after commission → salary the old period's report is identical to the one read before the switch (store it in a temp table); the professional report returns the salary due inside the period up to today.
- [ ] **Step 2: Run, fail.**
- [ ] **Step 3:** In both reports the factor becomes `case when public.pay_type_at(<professional>, a.starts_at) = 'chair_rental' then 100 else public.commission_percent_at(<professional>, a.starts_at) end` (share, package share, daily earnings). `get_shop_report`: add

```sql
          coalesce((select sum(p.salary_cents) from public.professional_payouts p
            where p.professional_id = br.id and p.paid_on between period_start and period_end), 0)::int as salary_paid_cents
```
  and `having br.active or count(a.id) > 0 or exists (select 1 from public.professional_payouts p where p.professional_id = br.id and p.salary_cents > 0 and p.paid_on between period_start and period_end)`.
  `get_my_professional_report`: `'salary_cents', public.salary_due_cents(me.id, greatest(period_start, coalesce(me.payout_tracking_start, period_start)), least(period_end, (clock_timestamp() at time zone tz)::date), tz)`.
  Recreate the two listing functions with the new columns (same grants).
- [ ] **Step 4:** 081, 021, 023, 028, 072, 078 — PASS. Replay Task 0's fixtures on a scratch database with 0098 and 0099: the JSON must match, apart from the new zero `salary_*` keys and null columns.
- [ ] **Step 5: Commit** — `feat(db): salary in revenue and earnings reports`

---

### Task 4: Client types and calls

**Files:** `src/features/professionals/{types,validation,api}.ts`, `src/features/owner-reports/{api,build}.ts`, `src/features/reports/` (professional report mapping); tests `tests/unit/salary-compensation.test.ts`, extend the professionals and owner-reports API tests.

**Interfaces:**
- Produces:
  - `ProfessionalCompensation` gains `{ type: "salary"; amountCents: number; commissionPercent: number; config: PayoutScheduleConfig }`
  - `ShopProfessional.salaryPaidCents: number`, `compensationType` includes `"salary"`; `ShopTotals.salaryPaidCents`; `ProfessionalReport.salaryCents: number`

- [ ] **Step 1: Failing tests:** `toCompensation` maps a salary row; `parseCompensationInput` rejects amount 0, schedule `none`, unordered biweekly days; `setProfessionalCompensation` sends `new_salary_amount_cents`, `new_schedule`, `new_day_1`, `new_day_2`, `new_commission_percent` for salary and sends none of the salary keys for the other types; `sumShopReport`: `shopIncomeCents = gross − share + rentPaid − salaryPaid`, `averageTicketCents` and `breakdown` unchanged by salary; `professionalRows` likewise.
- [ ] **Step 2: Run, fail. Step 3: Implement** (schema branch: `z.object({ amountCents: z.number().int().positive(), commissionPercent: z.number().min(0).max(100), config: z.custom<PayoutScheduleConfig>((c) => isValidSchedule(c as PayoutScheduleConfig) && (c as PayoutScheduleConfig).schedule !== "none"), type: z.literal("salary") })`). **Step 4: PASS.** `npx tsc --noEmit` lists every place that assumed two types; those are Tasks 5–7.
- [ ] **Step 5: Commit** — `feat(compensation): salary in the client types`

---

### Task 5: Setting the salary

**Files:** `src/features/professionals/owner/CompensationEditor.tsx`, `src/features/payouts/owner/ScheduleEditor.tsx`, new `src/features/payouts/owner/ScheduleFields.tsx`, `app/(owner)/professionals.tsx`, locales (`owner.professionals.salaryTab` "Salário fixo"; `salaryAmountLabel` "Salário fixo (R$)"; `salaryCommissionLabel` "Comissão além do salário (%)"; `summarySalary` "Salário fixo {{amount}} · {{schedule}}"; `summarySalaryCommission` "Salário fixo {{amount}} + {{percent}}% · {{schedule}}"; `COMPENSATION_INVALID` "Informe uma comissão, um aluguel de cadeira ou um salário válidos."); test `tests/unit/compensation-editor-salary.test.ts`.

**Interfaces:**
- Produces: `ScheduleFields({ allowNone, onChange, value }: { allowNone: boolean; onChange: (next: { day1: string; day2: string; schedule: PayoutSchedule }) => void; value: { day1: string; day2: string; schedule: PayoutSchedule } })`, with today's testIDs.

- [ ] **Step 1: Failing tests:** the third tab shows amount, % (empty means 0) and the period without "Sem agenda fixa"; save is disabled until amount and days are valid; saving sends the salary; a salaried professional's % change asks no "retroativo" question; the payout schedule block under the card is not shown for salary (the form is the one place); the list summary reads the salary.
- [ ] **Step 2: Run, fail. Step 3: Implement:** move the schedule buttons and day inputs of `ScheduleEditor` into `ScheduleFields` (editor passes `allowNone`); default period for a new salary is monthly. **Step 4: PASS** including the existing schedule and professional-profile tests.
- [ ] **Step 5: Commit** — `feat(owner): set a fixed salary`

---

### Task 6: Receita

**Files:** `app/(owner)/revenue.tsx`, `src/features/reports/csv.ts`, `use-csv-labels.ts`, locales (`owner.revenue.salaryPaid` "Salário pago"; `csv.salaryPaid`); tests extend `tests/unit/owner-revenue-screen.test.ts` and the CSV test.

- [ ] **Step 1: Failing tests:** a salaried row shows "Salário pago", "Repasses pagos" and the balance lines; the shop income tile subtracts the salary; a row that switched away from rent still shows "Aluguel pago" when `rentPaidCents > 0`; the CSV has the column only when someone has salary (byte-identical otherwise).
- [ ] **Step 2: Run, fail. Step 3: Implement:** conditions become `row.compensationType !== "chair_rental"` for payouts (or an overview item exists), `row.compensationType === "salary" || row.salaryPaidCents > 0` for the salary line. Invalidate `["owner-report"]` after recording a payout in `app/(owner)/payouts.tsx` (the salary part is revenue data now). **Step 4: PASS.**
- [ ] **Step 5: Commit** — `feat(revenue): salary as a cost on the day it is paid`

---

### Task 7: The professional's screens

**Files:** `app/(professional)/earnings.tsx`, `app/(professional)/my-profile/compensation.tsx`, `src/features/reports/csv.ts`, locales (`professional.reports.salary` "Salário fixo"; `professional.profile.salary` "Salário fixo: {{amount}} ({{schedule}})."; `professional.profile.salaryCommission` "Mais {{percent}}% de cada serviço concluído."); test `tests/unit/earnings-salary.test.ts`.

- [ ] **Step 1: Failing tests:** salaried: "Ganho no período" = commission + salary, a "Salário fixo" tile, the payments card (`MyPayoutSection`) in Ganhos (C4), the CSV line; commission and chair-rent screens render exactly as before (no tile, no card); the empty state does not hide a salary with no appointments; Remuneração shows the salary sentence(s).
- [ ] **Step 2: Run, fail. Step 3: Implement. Step 4: PASS.**
- [ ] **Step 5: Commit** — `feat(professional): salary in earnings and pay`

---

### Task 8: Playwright

**Files:** `tests/e2e/owner-payouts.web.spec.ts`, `owner-revenue.web.spec.ts`, `professional-payouts.web.spec.ts`.

- [ ] **Step 1:** The owner sets a professional to salary (RPC payload checked), records a payment in Repasse, and sees "Salário pago" and the business income in Receita; the professional sees the salary and the balance.
- [ ] **Step 2:** Full suite (Gates); fix only specs that assert the old behaviour.
- [ ] **Step 3: Commit** — `test(e2e): a salaried professional`

---

## Gates (after the last commit)

```bash
npx tsc --noEmit
npx eslint .
npx jest
```
- `npm run test:db` compared exactly with main's test files on the same database; only 081 is new. Clean scratch database: only the known 014, 019, 050, 065, 070.
- Task 0 / Task 3 equivalence replay, with the diff shown in the report.
- Playwright via static export, `.env.local` moved aside and restored; delete `.e2e-dist`.

## Self-review

- Spec coverage: §1 T1, T5; §2 T1; §3 T2; §4 T2; §5 T3, T4, T6; §6 T3, T7; §7 T0, T1, T3.
- Names: `professional_pay_terms`, `pay_type_at`, `keep_pay_history`, `write_pay_term`, `salary_due_cents`, `payout_commission_cents`, `salary_cents`, `salary_paid_cents`, `salaryPaidCents`, `salaryCents`, `ScheduleFields`.
- C1 changes only the split block of T2; C2 (if only salary switches) restricts T1's tracking and history rules and is the one answer that would need a spec revision before starting; C3 is the date bounds in `salary_due_cents`; C4 is one render condition in T7.
