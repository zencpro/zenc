# Booking window per business Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The owner chooses how many days ahead the agenda is open (1..365, default 30); the database rejects bookings and reschedules beyond it for everyone, every calendar honours it, and the calendar stays cheap with a wide window.

**Architecture:** One column on `shops`, one `BEFORE INSERT OR UPDATE` trigger on `appointments` that is the server rule (instead of patching `book_appointment`, `book_appointment_internal`, `professional_book_new_customer` and `reschedule_appointment`, which the packages branches also redefine: a trigger covers every present and future path and cannot conflict with them), one owner-only count function for the lowering warning. The app reads the window from the current shop (`PublicShop.bookingWindowDays`) in the one component every calendar goes through (`AvailabilityCalendar`) and in `RescheduleFlow`; `MonthCalendar` renders the grid only for the visible month and its neighbours. The owner picks it in "Dados e horários".

**Tech Stack:** Postgres/pgTAP, Expo Router + React Native Web, react-query, i18next, Jest/RNTL 14, Playwright.

**Spec:** `docs/superpowers/specs/2026-11-29-booking-window-design.md`

## Global Constraints

- Branch `feat-booking-window` (from origin/main). Migrations continue after the packages ones: this feature is `0093_` and pgTAP `075_` (packages use 0084-0092 / 066-074; if this lands first, whoever merges second renumbers; nothing else conflicts).
- Error code `P0053` = `BOOKING_WINDOW_CLOSED` (P0047-P0052 are packages). Copy: pt "Esta data ainda não está aberta para agendamento.", en "This date is not open for booking yet.", es "Esta fecha aún no está abierta para reservas."
- Never `supabase db reset` (apply with `npx supabase migration up --include-all`, or psql plus a `schema_migrations` row when local files for other branches' migrations are missing); no `config push`; no hosted access; fake passwords in tests are constants without "password" in the name.
- Copy in pt-BR, en and es; customer-facing text says estabelecimento/negócio, never barbearia; pop-ups are centered floating cards (X top-right, tap outside closes); every `<Input>` has a `placeholder` from `examples.*`.
- RNTL 14 renders async; QueryClient `gcTime: 0` in tests; className only on plain RN elements; check every changed screen in a browser at 390 px (screenshot + computed CSS).
- Commit trailer `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`; no push, no PR.
- Not limited: recurrence materialization (`source = 'recurrence'`) and its conflict resolution keep their own 90-day horizon. Package item bookings go through `book_appointment_internal`, so the trigger already covers them; they must also satisfy the package validity (already enforced by the packages functions).

## File Structure

| File | Responsibility |
|---|---|
| `supabase/migrations/0093_booking_window.sql` | column, grants, trigger function + trigger, `count_appointments_beyond_window` |
| `supabase/tests/075_booking_window.sql` | pgTAP |
| `src/lib/errors/domain-errors.ts`, `src/i18n/locales/*` | `BOOKING_WINDOW_CLOSED` and the new copy |
| `src/features/shops/api.ts` | `bookingWindowDays` on `PublicShop`; `updateShopContact` also saves it; `countAppointmentsBeyondWindow` |
| `src/features/shops/booking-window.ts` | presets, validation, helper line, `shouldWarn` |
| `src/features/shops/BookingWindowSection.tsx`, `BookingWindowWarning.tsx` | the "Agenda aberta" section and the lowering pop-up |
| `app/(owner)/shop.tsx` | uses both and saves with the rest |
| `src/components/domain/MonthCalendar.tsx`, `src/features/availability/AvailabilityCalendar.tsx`, `src/features/appointments/RescheduleFlow.tsx` | window from the shop; lazy month grids |
| `tests/unit/*`, `tests/e2e/booking-window.web.spec.ts` | tests |

---

### Task 1: Column, server rule and count function (0093) and pgTAP 075

**Files:** Create `supabase/migrations/0093_booking_window.sql`, `supabase/tests/075_booking_window.sql`.

- [ ] **Step 1: pgTAP** (fixtures like `supabase/tests/069`-style: owner, professional with working periods every weekday, customer with account, services, one shop; `set local role authenticated` + `request.jwt.claim.sub`). Cases:
  - `shops.booking_window_days` defaults to 30; a direct update to 0 and to 366 fails the check; the owner can update it (RLS), a professional and a customer cannot.
  - With the window at 7: a customer `book_appointment` for local today + 7 works and today + 8 raises `P0053` `BOOKING_WINDOW_CLOSED`; the same for the owner (`source 'owner'`) and the professional (`source 'professional'`); `professional_book_new_customer` for today + 8 raises it.
  - `reschedule_appointment` of an existing appointment to today + 8 raises it (customer, owner and professional); to today + 7 works.
  - Raising the window to 30 makes today + 8 bookable again; the limit uses the shop's local day (an appointment at 23:30 local on today + 7 passes even when its UTC date is today + 8).
  - An appointment booked while the window was 30 and now beyond a window of 7 stays: it can be confirmed (`set_owner_appointment_status`), cancelled by the customer and by the owner, and its status changes raise nothing.
  - A `source = 'recurrence'` appointment inserted beyond the window is accepted (materialization is not cut).
  - `count_appointments_beyond_window(shop, 7)` returns (n, cutoff = local today + 7): counts only `scheduled`/`confirmed` of that shop that start after the cut-off; cancelled/completed/no-show and other shops' appointments are not counted; a non-owner (customer, professional, other shop's owner, anonymous) is rejected with `42501`; a value outside 1..365 is rejected (`P0053`).
- [ ] **Step 2:** `npx supabase test db supabase/tests/075_booking_window.sql` fails.
- [ ] **Step 3: Migration**
  - `alter table public.shops add column booking_window_days smallint not null default 30 check (booking_window_days between 1 and 365);`
  - `grant select (booking_window_days) on table public.shops to anon, authenticated; grant update (booking_window_days) on table public.shops to authenticated;` (the `shops_update_owner` policy already limits updates to the owner).
  - `public.enforce_booking_window()` (security definer, `set search_path = pg_catalog, public, pg_temp`) `BEFORE INSERT OR UPDATE ON public.appointments FOR EACH ROW`: return `new` when `new.source = 'recurrence'`, when `new.status not in ('scheduled','confirmed')`, when `auth.uid() is null` (maintenance and jobs), or on an update that keeps `starts_at` and an already active status; otherwise load `booking_window_days` and the timezone of `new.shop_id` and `raise exception using errcode = 'P0053', message = 'BOOKING_WINDOW_CLOSED'` when `(new.starts_at at time zone tz)::date > (clock_timestamp() at time zone tz)::date + booking_window_days`.
  - `public.count_appointments_beyond_window(p_shop_id uuid, p_window_days integer) returns table (total integer, cutoff date)`: `42501 FORBIDDEN` unless `is_shop_owner(p_shop_id)`; `P0053` when the value is outside 1..365; counts active appointments starting after the cut-off. `revoke all ... from public, anon; grant execute ... to authenticated`.
- [ ] **Step 4:** apply, pgTAP 075 green, then `npm run test:db` shows no new failure (existing fixtures insert as the table owner with `auth.uid()` null, so the trigger does not touch them; a fixture that books far dates through the functions as an authenticated user must pass a bigger window or use the recurrence source: fix the fixture, never the rule).
- [ ] **Step 5: Commit** `feat(db): booking window per business, enforced by trigger (0093)`.

### Task 2: Error mapping and shop API

**Files:** Modify `src/lib/errors/domain-errors.ts`, `src/features/shops/api.ts`, `src/i18n/locales/{pt,en,es}.ts`; create `tests/unit/booking-window-api.test.ts`.

- [ ] **Step 1: Tests first:** `P0053` maps to `BOOKING_WINDOW_CLOSED` with copy in pt, en and es; `getShopBySlug` maps `booking_window_days` to `bookingWindowDays` (30 when the column is missing, as older mocks); `updateShopContact` sends `booking_window_days` with the other columns when given; `countAppointmentsBeyondWindow(supabase, shopId, days)` calls `count_appointments_beyond_window` with `{ p_shop_id, p_window_days }` and returns `{ count, cutoff }`; errors are mapped.
- [ ] **Step 2-4:** run (red), implement (`PUBLIC_SHOP_COLUMNS` gets `booking_window_days`; `PublicShop.bookingWindowDays: number`), green, typecheck, lint. **Commit** `feat(shops): booking window in the shop API`.

### Task 3: Selector helpers, section and warning

**Files:** Create `src/features/shops/booking-window.ts`, `BookingWindowSection.tsx`, `BookingWindowWarning.tsx`; tests `tests/unit/booking-window.test.ts`.

- [ ] **Step 1: Tests first** (`booking-window.ts`): `PRESETS = [7, 15, 30, 60, 90, 180]`; `parseCustomWindow("45") = 45`, `""`, `"0"`, `"366"`, `"abc"`, `"1.5"` are invalid; `isPreset(30)` true, `isPreset(45)` false; `shouldWarn(saved, next) = next < saved`; helper line "Clientes e equipe podem marcar até 30 dias à frente." in pt/en/es (plural not needed: always "N dias"). Component tests: the section shows the six chips and "Outro" with the saved value selected (a non-preset saved value selects "Outro" and fills the field); choosing a chip calls `onChange(days)`; "Outro" reveals the numeric field (placeholder from `examples.windowDays`), an invalid value shows the error and calls `onChange(null)`; the helper line follows the choice. The warning pop-up (`BookingWindowWarning`, a centered `Modal` card, X top-right, tap outside closes): shows "Há 3 agendamentos depois de 06/12. Eles continuam marcados. Só novos agendamentos ficam limitados a 7 dias." (count and date from props, plural `_one/_other`), "Salvar" calls `onConfirm`, "Voltar" and X and tap outside call `onCancel`.
- [ ] **Step 2-4:** red, implement, green, lint. **Commit** `feat(shops): "Agenda aberta" selector and the lowering warning`.

### Task 4: Shop screen integration

**Files:** Modify `app/(owner)/shop.tsx`; test `tests/unit/owner-shop-window.test.ts`; locale keys (`owner.shop.window.*`, `examples.windowDays`).

- [ ] **Step 1: Tests first** (screen with mocked supabase): the section shows the saved value; saving with the same or a higher value calls `updateShopContact` with `bookingWindowDays` and no count call; lowering asks `count_appointments_beyond_window` first, shows the warning only when the count is above zero and saves after "Salvar"; with count 0 it saves straight away; "Voltar" keeps the old value and saves nothing; an invalid "Outro" value disables Save and says why; the saved value updates the current shop (`["current-shop"]` invalidated).
- [ ] **Step 2-4:** red, implement (extend the screen's existing `save`, no new update path), green, lint, browser check at 390 px (section with chips, "Outro" field, the warning pop-up). **Commit** `feat(shops): owner sets how far ahead the agenda is open`.

### Task 5: Calendars use the shop's window; lazy months

**Files:** Modify `src/components/domain/MonthCalendar.tsx`, `src/features/availability/AvailabilityCalendar.tsx`, `src/features/appointments/RescheduleFlow.tsx`; tests `tests/unit/month-calendar-window.test.ts`, extend `month-calendar-component.test.ts`.

- [ ] **Step 1: Tests first:** `MonthCalendar` with `maxDaysAhead={365}` builds 13 pages but renders day cells only for the visible month and the one before and after (count `month-calendar-day-*` testIDs: three months of cells at most, other pages hold no cells but keep `month-page-YYYY-MM`); swiping/arrows to a far month renders its cells (and its neighbours); the visible month's cells and the page widths are unchanged; `AvailabilityCalendar` passes `maxDaysAhead = shop.bookingWindowDays` (fallback `BOOKING_DAYS_AHEAD` when the shop has none): day today + 7 enabled and today + 8 disabled with a window of 7; `RescheduleFlow` opens on the current month when the appointment's date is beyond the window and accepts an initial date inside it.
- [ ] **Step 2-4:** red, implement (`MonthGrid` rendered only when `Math.abs(pageIndex - index) <= 1`; the strip keeps every page's wrapper width), green, lint. **Commit** `feat(calendar): every booking calendar honours the shop's window; months render lazily`.

### Task 6: Playwright e2e (web)

**Files:** Create `tests/e2e/booking-window.web.spec.ts`.

- [ ] **Step 1: Spec** (mocked REST, page clock pinned mid-month): the owner opens "Dados e horários", picks 7 and saves (request body carries `booking_window_days: 7`); the customer calendar (shop row with `booking_window_days: 7`) and the owner appointment calendar both disable day 8 and enable day 7; with 365 the calendar navigates to the last month (13 months) and shows only a few month grids in the DOM; lowering 30 → 7 with 2 appointments beyond shows the warning with the count, "Voltar" keeps 30 and "Salvar" saves; the server error `P0053` shows the new copy on a failed booking.
- [ ] **Step 2: Run on three engines; Step 3: Commit** `test(e2e): booking window`.

### Task 7: Gates and report

- [ ] `npm run typecheck`, `npx eslint app src tests scripts`, `npm test -- --runInBand` (background), `npm run test:db`, Playwright on 3 engines. Report: commits, gate numbers, deviations (the trigger instead of per-function checks), what must be reconciled with packages (migration/pgTAP numbers; package item booking already covered by the trigger), what is not verified.

## Self-review

- Spec coverage: presets + Outro + default 30 (Tasks 3, 1), everyone limited (trigger, Task 1), location and save path (Task 4), lowering warning with count (Tasks 1, 3, 4), lazy calendar (Task 5), existing appointments untouched (Task 1 tests), package interplay (constraints), error copy (Task 2), tests listed in the spec (Tasks 1, 3-6).
- Deviation from the spec text: the rule is one trigger rather than a check inside each function; behaviour is identical (every function inserts or updates `appointments`), and it also covers any path found later.
