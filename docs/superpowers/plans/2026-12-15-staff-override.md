# Agenda livre para a equipe (staff override) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans (inline). Steps use checkbox (`- [ ]`) syntax. Strict TDD: a failing test first, run it red, then the code.

**Goal:** owner, partners and professionals can book (also package, move, plan) on top of an existing appointment or outside working hours / on closed or blocked days, after an explicit confirmation; customers are unchanged.

**Architecture:** one new column `appointments.overlap_allowed` makes the exclusion constraint partial (customers stay race-safe); one trailing `target_override boolean default false` on the staff-reachable RPCs; without it the server answers `P0065 BOOKING_NEEDS_CONFIRMATION` with the reasons; a shared SQL helper computes the reasons and `get_available_slots` is rebuilt on it; two staff read RPCs feed the time step; the shared `DateStep`/`TimeStep` get a `staff` mode used by the staff flows only.

**Tech Stack:** Postgres (plpgsql, GiST exclusion, security definer RPCs), pgTAP, Expo/React Native + expo-router, @tanstack/react-query, i18next (pt/en/es), Jest + RNTL, Playwright (static export, mocked REST).

**Spec:** `docs/superpowers/specs/2026-12-15-staff-override-design.md` (read it first; its OPEN section needs the answers noted in "Before starting").

## Global Constraints

- No `db reset`; apply migrations to the local DB with `npx supabase migration up`; never `--no-backup`.
- Migration `0109` recreates the occupancy constraint under an `ACCESS EXCLUSIVE` lock (fine with 3 businesses in prod; say so in the PR).
- Migrations: next number is `0109`; pgTAP next is `089`; error code `P0065 BOOKING_NEEDS_CONFIRMATION` (last used is `P0064`).
- Old function signatures are **dropped in the same migration** that adds the parameter (no PostgREST overloads).
- Customer behavior must not change: `SLOT_UNAVAILABLE` P0001 (P0055 for a custom duration) for customers, same race protection.
- Copy in pt (default), en, es, all typed keys; say "estabelecimento/negócio", never "barbearia".
- Pop-ups are centered floating cards (X top-right, tap outside closes), like `AppointmentSheet`.
- Test constants never contain the word "password". Commit trailer: `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`.
- pgTAP: run on a clean scratch DB and compare the exact failures with main (010/016/063 are known; compare, do not dismiss).
- Gates before the report: `npx tsc --noEmit`, `npx eslint .`, `npx jest`, Playwright (static export, `.env.local` moved aside), pgTAP vs main.

## Decisions already answered (see the spec, "Decisions")

Plans flag only when confirmed at creation; agenda groups overlaps in two columns; duration extension included (Task 3); staff 5-minute grid validated on the server; `reactivate_recurrence_series` opens a conflict; `professional_book_new_customer` untouched.

## File structure

- Create `supabase/migrations/0109_staff_override.sql` (column, constraint, helpers, `get_available_slots` rebuild, error doc), `0110_staff_override_rpcs.sql` (booking/package/move/conflict/plan RPCs), `0111_staff_day_slots.sql` (read RPCs).
- Create `supabase/tests/089_override_helpers.sql`, `090_override_booking.sql`, `091_override_move.sql`, `092_override_plans.sql`, `093_staff_day_slots.sql`.
- Create `src/features/availability/staff-api.ts` (`listStaffDaySlots`, `checkStaffBooking`), `src/features/availability/OverrideDialog.tsx`, `OtherTimeField.tsx`, `staff-slots.ts` (view model: badge text, merge).
- Modify `src/features/availability/steps.tsx` (`staff` mode), `AvailabilityCalendar.tsx` + `use-availability-selection.ts` (marker, never blocked), `src/features/appointments/api.ts`, `owner-api.ts`, `professional-booking.ts`, `packages/api.ts`, `recurrence/requests-api.ts` (send `target_override`), `src/i18n/errors.ts` (+ `BOOKING_NEEDS_CONFIRMATION` carrying reasons), locales pt/en/es.
- Modify flows: `app/(owner)/appointment-form.tsx`, `ProfessionalBookFlow.tsx`, `packages/BookingSteps.tsx` + `PackageSellFlow.tsx`, `RescheduleFlow.tsx` (+ `move-appointment.tsx`, `conflict-reschedule.tsx`), `recurrence/ManualRecurrenceFlow.tsx`.
- Modify agenda: `src/features/appointments/day-slots.ts` (+ `overlap-groups.ts`), `ProfessionalAgenda.tsx`, `app/(owner)/agenda.tsx`.

---

### Task 1: Column, partial constraint, shared helpers, `get_available_slots` rebuilt

**Files:** Create `supabase/migrations/0109_staff_override.sql`, `supabase/tests/089_override_helpers.sql`.

**Interfaces — Produces:** `appointments.overlap_allowed boolean not null default false`; `professional_open_ranges(p_professional_id uuid, p_local_date date) returns tsmultirange` (effective openings: merged openings minus blocks); `professional_block_ranges(uuid, date) returns tsmultirange` (blocks + lunch); `booking_blockers(p_professional_id uuid, p_starts_at timestamptz, p_ends_at timestamptz, p_occupied_until timestamptz, p_exclude_appointment_id uuid default null) returns text[]` — internal, `revoke all from public/anon/authenticated`.

- [ ] **Step 1: Write the pgTAP test (red).** In `089_override_helpers.sql` (fixtures like `088`): a professional with Mon 09-12 and 14-18, lunch 12-13, a full-day block on one date, an opening override on a Sunday, one appointment 10:00-10:30 (+5 buffer). Assert `booking_blockers`: free 09:00 -> `{}`; 10:15 -> `{occupied}`; 08:00 -> `{outside_hours}`; 12:15 -> `{blocked}`; Sunday without override -> `{closed_day}`; the full-day block date -> `{blocked}`; 17:45 with a 30-min service ending 18:15 -> `{outside_hours}`; `exclude_appointment_id` of the 10:00 row -> `{}` for 10:00; combined 10:15 on a day ... (occupied + outside_hours when an appointment sits at 08:00). Also assert the equivalence guard: for 5 sample days, every row of `get_available_slots` gives `booking_blockers = {}` and every candidate it omits inside openings gives a non-empty result. Plus the constraint: inserting two overlapping active rows (flag false) raises 23P01; the second with `overlap_allowed = true` succeeds; two flagged rows overlapping each other also succeed; flipping the flag to false on an overlapping row raises 23P01.
- [ ] **Step 2: Run it red.** `npx supabase test db supabase/tests/089_override_helpers.sql` (against a scratch DB built from the dev schema, never the dev DB) -> fails (column and functions missing).
- [ ] **Step 3: Write the migration.**

```sql
alter table public.appointments add column overlap_allowed boolean not null default false;

alter table public.appointments drop constraint appointments_active_professional_occupancy;
alter table public.appointments add constraint appointments_active_professional_occupancy
  exclude using gist (professional_id with =, tstzrange(starts_at, occupied_until, '[)') with &&)
  where (status in ('scheduled', 'confirmed') and not overlap_allowed);
```

Then the two range helpers (lift the `raw_openings` / `merged_openings` / `raw_blocks` CTEs of `get_available_slots` verbatim into SQL functions returning `tsmultirange`, `language sql stable security definer set search_path = pg_catalog, public, pg_temp`), `booking_blockers` (spec D3: `occupied` from `appointments` overlap on `tstzrange(p_starts_at, p_occupied_until)`, `blocked` when the window `[local start, local end + buffer)` intersects `professional_block_ranges`, `closed_day` when no `working_periods` row for the weekday and no `opening` override and no full-day block, `outside_hours` when openings exist and `tsrange(local start, local end + buffer)` is not contained in `professional_open_ranges + blocks` union of raw openings), and rewrite `get_available_slots` so `opening_bounds` come from `unnest(professional_open_ranges(...))` (keep the grid, the buffer and the final `not exists` over appointments byte-identical). `revoke all on function ... from public, anon, authenticated` for the helpers.
- [ ] **Step 4: Apply and run green.** `npx supabase migration up`, rerun 089, then `004_availability`, `005_booking`, `008_recurrence`, `038_conflict_resolution` (all must stay green: the rebuilt `get_available_slots` is the gate).
- [ ] **Step 5: Commit** `feat(db): overlap_allowed makes the occupancy constraint partial; shared booking_blockers`.

### Task 2: `book_appointment_internal` and the booking/package RPCs take the override

**Files:** Create `supabase/migrations/0110_staff_override_rpcs.sql`, `supabase/tests/090_override_booking.sql`.

**Interfaces — Produces:** trailing `target_override boolean default false` on `book_appointment_internal` (13 args), `book_appointment` (8), `sell_package` (6), `book_package_item` (5); `P0065 BOOKING_NEEDS_CONFIRMATION` with `DETAIL = array_to_string(reasons, ',')`.

- [ ] **Step 1: pgTAP red (`090`).** As the owner and as the professional (their own agenda): free slot books as today; occupied slot without the flag -> `P0065` with detail `occupied`; with the flag -> succeeds and the row has `overlap_allowed = true`; Sunday/outside hours/blocked without the flag -> `P0065` with the right detail, with the flag -> succeeds with `overlap_allowed = false`; both reasons -> detail `occupied,outside_hours`. A professional overriding another professional's agenda -> `BOOKING_FORBIDDEN`. As a customer: occupied slot -> still `P0001 SLOT_UNAVAILABLE`; flag `true` -> `BOOKING_FORBIDDEN`; two customers on the same free slot -> the second still raises `SLOT_UNAVAILABLE` (the constraint still guards: `overlap_allowed` false). A customer cannot book the slot of an override row (`get_available_slots` has it occupied). Past start with the flag -> `INVALID_BOOKING_START`. `sell_package` and `book_package_item` (staff) honor the flag; a customer's `book_package_item` rejects it. Notification and revenue rows for an override booking are the same as for a normal booking (assert the count of `notifications` rows equals a control booking).
- [ ] **Step 2: Red.** Run `090`.
- [ ] **Step 3: Migration.** Replace `book_appointment_internal` (take the latest body from the local DB with `pg_get_functiondef`, do not copy from old migrations): after the `INVALID_BOOKING_START` check, replace the single `get_available_slots` check by

```sql
  if target_override and not (
    (target_source in ('owner', 'professional')) or (target_source = 'recurrence' and owner_actor)
  ) then
    raise exception using errcode = 'P0008', message = 'BOOKING_FORBIDDEN';
  end if;

  blockers := public.booking_blockers(target.professional_id, target_starts_at, target_starts_at + appointment_duration * interval '1 minute',
                                      target_starts_at + (appointment_duration + target.buffer_minutes) * interval '1 minute');
  if cardinality(blockers) > 0 and not target_override then
    if target_source = 'customer' then
      raise exception using errcode = case when target_duration_minutes is null then 'P0001' else 'P0055' end,
        message = case when target_duration_minutes is null then 'SLOT_UNAVAILABLE' else 'APPOINTMENT_DURATION_UNAVAILABLE' end;
    end if;
    raise exception using errcode = 'P0065', message = 'BOOKING_NEEDS_CONFIRMATION', detail = array_to_string(blockers, ',');
  end if;
```

Careful: the customer keeps the **existing** `get_available_slots` membership check (also keeps the 15-minute grid rule, which `booking_blockers` does not model); for staff without the flag keep the grid rule only for non-overridden paths: staff without the flag and a start not on the grid and with no blockers is still `SLOT_UNAVAILABLE`... decide in this step and cover it with a test: **staff books on a 5-minute grid** (the "Outro horário" picker): a staff start whose local minute is not a multiple of 5, or with seconds, raises `P0009 INVALID_BOOKING_START` with or without the flag; the 15-minute grid rule (membership in `get_available_slots`) applies to customers only. Test 07:35 (ok), 07:33 (P0009), customer 07:35 (SLOT_UNAVAILABLE). Insert with `overlap_allowed = target_override and 'occupied' = any(blockers)`; the `exclusion_violation` handler stays (it now only fires for non-flagged rows). Drop the old signatures of the four functions in the same file and recreate them with the extra parameter passed through (`sell_package`/`book_package_item` pass `booking_source`-aware flag; `book_package_item` passes the flag only when `booking_source <> 'customer'`, else raises `BOOKING_FORBIDDEN` if true). Re-grant `execute` to `authenticated` exactly as the old functions had (copy `proacl`).
- [ ] **Step 4: Green.** `migration up`; run `090`, `005`, `069`, `074`, `087`, `088` and the full suite against main's known failures.
- [ ] **Step 5: Commit.**

### Task 3: Moves and conflict resolution

**Files:** Modify via `0110` (same migration file, a second section); Create `supabase/tests/091_override_move.sql`, `supabase/tests/094_override_extend_reactivate.sql`.

- [ ] **Step 1: pgTAP red.** Staff `reschedule_appointment` to an occupied slot: no flag -> `P0065 occupied`; flag -> moved and `overlap_allowed = true`; moving it again to a free slot -> `overlap_allowed = false` and the row is back in the constraint (a following overlapping non-flagged insert fails 23P01); off-hours move with the flag works; customer reschedule unchanged (`SLOT_UNAVAILABLE`, 90-minute lock, daily limit); the temporary cancellation trick still does not fire the package trigger. `resolve_recurrence_conflict` with the flag onto an occupied slot succeeds for the owner.
- [ ] **Step 1b: pgTAP red (`094`).** `set_appointment_price` lengthening a price-on-request appointment into the next one: no flag -> `P0065` with `occupied`; flag -> succeeds, `overlap_allowed = true`; shortening it back recomputes the flag to false; an extension that stays free is unchanged; customers cannot call it (existing `APPOINTMENT_FORBIDDEN`). `reactivate_recurrence_series`: an ended series whose cancelled occurrence now sits on an overlap-allowed row -> after reactivation the occurrence stays cancelled and a `recurrence_conflicts` row (`SLOT_UNAVAILABLE`) exists; with `allow_overrides = true` it is restored with `overlap_allowed = true`; a free occurrence is restored as today.
- [ ] **Step 2: Red. Step 3: Implement** `set_appointment_price(..., target_override default false)` per spec D6b and, in `reactivate_recurrence_series`, a `booking_blockers` check per occurrence before the `UPDATE` (D6c). Then `reschedule_appointment(appointment_id, new_starts_at, target_override boolean default false)` (drop the 2-arg version): staff path computes `booking_blockers` (own row excluded because it is already cancelled), raises `P0065` without the flag, and the final `update` sets `overlap_allowed = target_override and 'occupied' = any(blockers)`; the grid rule applies to customers only. `resolve_recurrence_conflict(target_conflict_id, new_starts_at, target_override default false)` passes it on. **Step 4: Green** (`091`, `094`, `038`, `006`, `008`, `039`, and the price-on-request pgTAP). **Step 5: Commit.**

### Task 4: Plans (manual recurrence)

**Files:** Modify `0110`; Create `supabase/tests/092_override_plans.sql`.

- [ ] **Step 1: pgTAP red.** `create_recurrence_for_customer(..., target_override => true)` for a Monday 07:00 (outside hours) creates a series with `allow_overrides = true`; `ensure_recurrence_window` materializes every occurrence (`appointments_created = n`, `conflicts_created = 0`), none becomes a `recurrence_conflicts` row, and an occurrence over another appointment is stored with `overlap_allowed = true`; the same plan without the flag keeps producing conflicts (today's behavior); the nightly path `materialize_recurrence_job()` (impersonating the owner) honors the series flag; `request_recurrence` series never get the flag; a series created with the flag by a professional is still limited to that professional's service (`is_own_professional`).
- [ ] **Step 2: Red. Step 3:** `alter table recurrence_series add column allow_overrides boolean not null default false`; `create_recurrence_for_customer(... , target_override boolean default false)` (drop the old 5-arg) stores it, forbids it unless staff; `ensure_recurrence_window` and `reactivate_recurrence_series` pass `series_row.allow_overrides` to `book_appointment_internal`. **Step 4: Green** (`092`, `008`, `031`, `034`, `039`, `040`, `041`). **Step 5: Commit.**

### Task 5: Staff read RPCs

**Files:** Create `supabase/migrations/0111_staff_day_slots.sql`, `supabase/tests/093_staff_day_slots.sql`.

**Produces:** `list_staff_day_slots(professional_id uuid, local_date date, professional_service_id uuid, p_duration_minutes integer default null, p_exclude_appointment_id uuid default null) returns table (local_date date, local_time time, starts_at timestamptz, ends_at timestamptz, occupied boolean, occupant_count integer, occupant_first_name text)`; `check_staff_booking(professional_id uuid, starts_at timestamptz, professional_service_id uuid, p_duration_minutes integer default null, p_exclude_appointment_id uuid default null) returns text[]`.

- [ ] **Step 1: pgTAP red.** Owner and the professional themself get rows; another professional, a customer and anon get `42501`; free rows equal `get_available_slots` row for row; an occupied candidate inside an opening appears with `occupied = true`, `occupant_first_name` = first token, `occupant_count` = 2 when two active appointments overlap it; cancelled appointments do not count; blocked time (lunch/block) produces no row; `check_staff_booking` returns the same reasons as `booking_blockers` with the service duration and buffer taken from the service.
- [ ] **Step 2: Red. Step 3: Implement** (security definer, check `is_shop_owner(shop)` or `is_own_professional(professional_id)` first; reuse the candidate generation of `get_available_slots`, left-joined to overlapping appointments). **Step 4: Green. Step 5: Commit.**

### Task 6: Client API, domain error, copy

**Files:** Create `src/features/availability/staff-api.ts`; modify `src/features/appointments/api.ts`, `owner-api.ts`, `professional-booking.ts`, `src/features/packages/api.ts`, `src/features/recurrence/requests-api.ts`, `src/i18n/errors.ts`, `src/i18n/locales/{pt,en,es}.ts`; tests `tests/unit/staff-api.test.ts`, `tests/unit/booking-needs-confirmation.test.ts`.

- [ ] **Step 1: Jest red.** `bookAppointment(..., { override: true })` sends `target_override: true` only when true (absent otherwise, so old mocks/e2e stay valid); the same for `sellPackage`, `bookPackageItem`, `rescheduleAppointment`, `resolveConflict`, `createRecurrenceForCustomer`, `setAppointmentPrice`; a Postgres error with code `P0065` and `details: "occupied,outside_hours"` becomes `DomainError("BOOKING_NEEDS_CONFIRMATION")` with `reasons: ["occupied","outside_hours"]`; `listStaffDaySlots` maps rows (`occupied`, `occupantCount`, `occupantFirstName`); `checkStaffBooking` returns the reasons array.
- [ ] **Step 2: Red. Step 3: Implement** the API functions and the error (`toDomainError` reads `error.details`); add typed keys (pt/en/es): `staffOverride.occupiedConfirm` "Este horário já tem um agendamento. Agendar mesmo assim?", `staffOverride.outsideConfirm` "Fora do horário de atendimento. Agendar mesmo assim?", `staffOverride.confirm` "Agendar mesmo assim", `staffOverride.cancel`, `staffOverride.busyBadge` "Ocupado · {{name}}", `staffOverride.manyBadge` "{{count}} agendados", `staffOverride.extendConfirm` "Vai encostar no próximo agendamento. Confirmar?", `staffOverride.otherTime` "Outro horário", `staffOverride.otherTimeLabel`, `staffOverride.dayClosed`/`dayBlocked` markers, `errors.BOOKING_NEEDS_CONFIRMATION`. **Step 4: Green** + `tsc` (the typed locale check). **Step 5: Commit.**

### Task 7: Shared steps in staff mode

**Files:** Create `OverrideDialog.tsx`, `OtherTimeField.tsx`, `staff-slots.ts`; modify `steps.tsx`, `AvailabilityCalendar.tsx`, `use-availability-selection.ts`; tests `tests/unit/staff-time-step.test.ts`, `tests/unit/staff-date-step.test.ts`.

**Produces:** `DateStep` and `TimeStep` accept `staff?: boolean`; `TimeStep` accepts `override: boolean` and `onOverrideChange(value: boolean)`, so the flow owns the flag.

- [ ] **Step 1: Jest red.** Staff `DateStep`: a closed/blocked day (from `list_unavailable_dates`) is selectable, carries the marker label, and `canContinue` stays true; the non-staff `DateStep` is unchanged (existing tests). Staff `TimeStep`: free slots as today; an occupied slot renders with the `occupied` style and the badge ("Ocupado · Ana", "2 agendados"); tapping a free slot selects with `override = false`; tapping an occupied slot opens `OverrideDialog`, "Agendar mesmo assim" selects with `override = true`, cancel selects nothing; "Outro horário" opens the field, a typed `13:25` (5-minute steps; `13:22` keeps Continue disabled with a hint) calls `checkStaffBooking`: `[]` selects with `override = false`, `["outside_hours"]` opens the dialog with the outside sentence, `["occupied","outside_hours"]` shows both sentences once; invalid text keeps the button disabled; the non-staff `TimeStep` never shows the button.
- [ ] **Step 2: Red. Step 3: Implement.** `OverrideDialog` = centered floating card (reuse the pop-up primitive used by `PricePrompt`/`PackagePaidPrompt`), `OtherTimeField` uses `TimeInput` and `localDateTimeToInstant(localDate, time)` for the instant. The calendar marks `unavailableDates` for staff with a small dot and an accessibility label, never `disabled`. **Step 4: Green. Step 5: Commit.**

### Task 8: Wire every staff flow

**Files:** modify `appointment-form.tsx`, `ProfessionalBookFlow.tsx`, `BookingSteps.tsx` (prop `staff`, set by the staff sale; the customer package booking keeps `false`), `PackageSellFlow.tsx`, `RescheduleFlow.tsx` (prop `staff`, true from `move-appointment` and `conflict-reschedule`, false from the customer's), `ManualRecurrenceFlow.tsx` (weekday/time step uses the staff time list; confirmation sets the series override sent to `createRecurrenceForCustomer`); tests per flow, each **entering through "O que agendar?"** where that applies (`tests/unit/book-type-*.test.ts` harness).

- [ ] **Step 1: Jest red, one test per flow:** the flag state resets when date/time/service/professional changes; the final call carries `override: true` only after a confirmation; a `BOOKING_NEEDS_CONFIRMATION` answer (slot taken meanwhile) opens the dialog instead of the old "horário indisponível" toast and retries with the flag on yes; Back/arrow behavior of the steps is unchanged (the dialog closes first; Android Back closes only the dialog: register it with `useStepBack`).
- [ ] **Step 1b:** `PricePrompt`/`use-price-agreement` (owner and professional): lengthening into the next appointment shows "Vai encostar no próximo agendamento. Confirmar?" on `BOOKING_NEEDS_CONFIRMATION`, retries with `override: true` on yes (copy key `staffOverride.extendConfirm` in pt/en/es, added in Task 6).
- [ ] **Step 2: Red. Step 3: Implement** flow by flow (owner service, professional service, owner/professional package sale, move, conflict reschedule, owner/professional plan). **Step 4: Green. Step 5: Commit per flow.**

### Task 9: Agenda: overlaps side by side

**Files:** Create `src/features/appointments/overlap-groups.ts`; modify `ProfessionalAgenda.tsx`, `app/(owner)/agenda.tsx`, `AgendaCard.tsx` (compact variant); tests `tests/unit/overlap-groups.test.ts`, screen tests.

- [ ] **Step 1: Jest red.** `groupOverlaps(appointments)` chains appointments whose `[startsAt, occupiedUntil)` intersect (transitively) into groups, keeps single ones alone, ignores cancelled; the day view renders a group as a row of equal-width cards (two columns, wrapping), single ones as today; week/month unchanged; `buildDayTimeline` still hides free slots under live appointments; an off-hours appointment (07:00) appears in order with no special range logic.
- [ ] **Step 2: Red. Step 3: Implement. Step 4: Green. Step 5: Commit.**

### Task 10: End to end and review

- [ ] **Playwright (mocked REST, static export):** owner books an occupied slot (dialog, `target_override: true` in the `book_appointment` body); professional books outside hours through "Outro horário" via "O que agendar?"; staff move with the dialog; owner creates a plan with a confirmed first occurrence (body of `create_recurrence_for_customer` has `target_override: true`); a customer booking spec asserts no "Outro horário" button and no occupied slots.
- [ ] **Real stack smoke (scripts, throwaway fixtures):** run the pgTAP set and one local session scenario with the service key for fixtures only (no user passwords entered): override booking by a staff JWT, then a customer attempt on the same slot fails.
- [ ] **Gates:** `tsc`, `eslint .`, full Jest, full Playwright, pgTAP on a scratch DB with the exact failures compared with main. Then code review (requesting-code-review) before the report; phone checklist (pt-BR) for: overlap on the owner's agenda, off-hours single booking by a professional, closed day marked in the calendar, move onto an occupied slot, plan with a confirmed first occurrence, and a customer unable to see any of it.

## Self-review

- Spec D1 -> Task 1; D2 -> Tasks 2-3; D3 -> Task 1; D4 -> Task 5; D5 -> Task 4; D6 -> Task 3; D7 -> Tasks 7-9; D8 -> Task 6; rules that must not change -> pgTAP 090/091/093 and the customer-unchanged Jest tests.
- Names used across tasks: `overlap_allowed`, `target_override`, `P0065 BOOKING_NEEDS_CONFIRMATION`, `booking_blockers`, `professional_open_ranges`, `professional_block_ranges`, `list_staff_day_slots`, `check_staff_booking`, `allow_overrides`, `staff` (UI prop), `override` (flow state).
- Open points in the spec are listed under "Before starting"; Task 2 step 3 fixes the grid rule (staff 5-minute, customers 15-minute) with its own tests.
