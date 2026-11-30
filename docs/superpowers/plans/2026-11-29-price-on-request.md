# Services with price on request Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A service can be "Preço a combinar": the customer books a slot with an estimated duration, the business agrees the price (WhatsApp) and sets it, with an optional duration, when confirming; revenue and commission use the stored price as before.

**Architecture:** Builds on `feat-booking-window` (itself on the packages branches). The database keeps the rule in a few hard places instead of editing every confirm function: a `price_on_request` flag on `services` and a per-appointment snapshot of it, a nullable price snapshot, a trigger that refuses to confirm or complete an appointment that still has no price, and one new function `set_appointment_price` (owner or the appointment's professional) that sets or corrects the price, optionally changes the duration after checking it fits the agenda, and optionally confirms in the same call. `book_appointment_internal` and `get_available_slots` gain trailing optional parameters (existing callers unchanged). The app adds the switch to the service form, "A combinar" labels, the customer notice, a "Definir valor e confirmar" pop-up, the WhatsApp message and the notification text.

**Tech Stack:** Postgres/pgTAP, Expo Router + React Native Web, react-query, i18next, Jest/RNTL 14, Playwright.

**Spec:** `docs/superpowers/specs/2026-11-29-price-on-request-design.md`

## Global Constraints

- Branch `feat-price-on-request`, stacked on `feat-booking-window` (tip b68efe7: packages 0084-0092, booking window 0093). Migration `0094_`, pgTAP `076_`. Error codes continue at `P0054`: `P0054 APPOINTMENT_PRICE_REQUIRED` ("Defina o valor combinado antes de confirmar."), `P0055 APPOINTMENT_DURATION_UNAVAILABLE` ("Esse tempo não cabe na agenda."), `P0056 SERVICE_PRICE_LOCKED` ("Este serviço está em um plano ou pacote e não pode ficar com preço a combinar.").
- Plans and packages: price-on-request services are excluded from both in the app and rejected by the database in the plan and package functions; a service already in an active plan or package cannot be switched to price on request.
- Revenue and commission unchanged: they use the stored snapshot; null counts as zero (every report query tolerates null).
- Never `supabase db reset` (apply with psql plus a `schema_migrations` row, or `migration up --include-all`); no `config push`; no hosted access; fake passwords in tests without "password" in the name.
- pt-BR/en/es copy; customer-facing text says estabelecimento/negócio, never barbearia; pop-ups are centered floating cards (tap outside closes); every `<Input>` has a `placeholder` from `examples.*`; RNTL 14 async; QueryClient `gcTime: 0`; className only on plain RN elements; browser check at 390 px for every changed screen.
- Commit trailer `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`; no push, no PR.

## File Structure

| File | Responsibility |
|---|---|
| `supabase/migrations/0094_price_on_request.sql` | columns, constraints, trigger changes, `get_available_slots` and `book_appointment_internal` extensions, `book_appointment`/`professional_book_new_customer` price params, `set_appointment_price`, plan/package guards, agenda RPC column, notification param |
| `supabase/tests/076_price_on_request.sql` | pgTAP |
| `src/features/services/*`, `app/(owner)/service-form.tsx`, `services.tsx` | flag in types/API/validation, switch, "A combinar" |
| `src/features/appointments/*`, `src/components/domain/{AppointmentSheet,AgendaCard}.tsx` | `priceOnRequest` on appointments, tags, "Definir valor e confirmar" pop-up, "Corrigir valor", WhatsApp message |
| `app/(customer)/(tabs)/book/*`, `src/components/domain/{ServiceCard,BookingSummary}.tsx` | "A combinar", customer notice |
| `src/features/notifications/*`, `supabase/functions/dispatch-notifications/messages.ts` | text for a price-on-request booking |
| `src/features/packages/*`, `src/features/recurrence/*`, `app/(owner)/{package-form,recurrence-plan-form}.tsx` | exclude the flagged services |
| `tests/unit/*`, `tests/e2e/price-on-request.web.spec.ts` | tests |

---

### Task 1: Database (0094) and pgTAP 076

- [ ] **Step 1: pgTAP** (fixtures like 075: owner, professional with periods, customer with account, two services A normal and B flagged, one shop; 076 plans ~45): flag defaults false; `price_cents` null only with the flag (check), `-1` rejected; a customer books B: appointment `scheduled`, `price_on_request` snapshot true, price snapshot null, duration = the service estimate, the professional's `price_override_cents` ignored; booking A unchanged; the owner books B for a customer without a price: `P0054`; with `target_price_cents = 8000` and `target_duration_minutes = 90`: `confirmed`, price and duration stored, `ends_at` = start + 90 min; a 90-minute booking that leaves the working period or overlaps another appointment: `P0055`; confirming a null-price appointment through `set_owner_appointment_status` / `set_my_appointment_status`: `P0054` and completing it too; `set_appointment_price(appt, 5000)` by the owner and by the appointment's professional stores the price, with `target_confirm` it also confirms (customer notified once through the existing trigger); a longer duration that fits is applied, one that overlaps or leaves the agenda is `P0055` and changes nothing; price correction after confirmation works until `completed` and then fails (`P0013`); another professional, a customer, another shop's owner and anonymous are refused (`P0010`); a normal appointment cannot be priced (`P0054`); negative price `P0054`; an old snapshot trigger still blocks changes to the name and buffer; `save_package` with the flagged service `P0047`; creating a recurrence plan for it is rejected (`P0015`); switching a service in an active plan or package to the flag `P0056`; reports: a null-price appointment counts zero, an agreed one its price (owner shop report, professional report, payout balance); the agenda RPCs return `price_on_request`; the awaiting-confirmation notification of a flagged booking carries `price_on_request: true`.
- [ ] **Step 2:** run, expect failure. **Step 3: Migration** `0094_price_on_request.sql`: `services.price_on_request boolean not null default false`, `price_cents` nullable with `check (price_on_request or price_cents is not null)`; `appointments.price_on_request boolean not null default false`, `service_price_cents_snapshot` nullable with `check (price_on_request or service_price_cents_snapshot is not null)`; replace `prevent_appointment_snapshot_update` so duration and price snapshots may change only while `old.price_on_request` and the status is `scheduled`/`confirmed`; `BEFORE INSERT OR UPDATE` trigger `require_price_before_confirmation` (`confirmed`/`completed` with a null price raises `P0054`); `get_available_slots(professional_id, local_date, professional_service_id, p_duration_minutes integer default null, p_exclude_appointment_id uuid default null)` replacing the 3-argument one (body of 0048 with the duration override and the exclusion); `book_appointment_internal` 12 parameters (`target_price_on_request_cents`, `target_duration_minutes` trailing, defaults null): flagged service -> snapshot true and price null, or the given price when the source is `owner`/`professional` (required there, `P0054`), customer source never takes a price, duration override only for a flagged service and must come out of `get_available_slots` (`P0055`); `book_appointment` and `professional_book_new_customer` pass the two new optional parameters; `set_appointment_price(target_appointment_id, target_price_cents, target_duration_minutes default null, target_confirm boolean default false)`; guards: `save_package` and the recurrence plan save function reject flagged services, a `BEFORE UPDATE` trigger on `services` refuses the flag on a service used by an active plan or package (`P0056`); agenda RPCs (`list_owner_agenda`, `list_my_professional_agenda`) and the inbox notification params carry `price_on_request`.
- [ ] **Step 4:** apply with psql (+ `schema_migrations` row), pgTAP 076 green, `npm run test:db` shows no new failure (075 and 066-074 included). **Step 5: Commit** `feat(db): services with price on request (0094)`.

### Task 2: Service model, form and customer-facing labels

Tests first (`tests/unit/price-on-request-service.test.ts`, extend `service-form`/validation tests): `validateService` accepts a flagged service without a price and requires one otherwise; the API maps `price_on_request` and a null `price_cents` and saves `price_cents: null` with the flag; the form shows the switch "Preço a combinar", hides the price field when on, relabels the duration "Duração estimada" and shows the helper text; the owner's services list shows "A combinar"; `ServiceCard` and `BookingSummary` show "A combinar" instead of a price for a flagged service; the customer review shows the notice "O estabelecimento vai falar com você pelo WhatsApp para combinar o valor. Seu horário fica guardado, aguardando confirmação."; a professional's own price field for a flagged service is hidden; package form and plan form do not list flagged services. **Commit** `feat(services): price on request in the service form and the booking flow`.

### Task 3: Appointments carry the flag; tags; confirmation pop-up; WhatsApp

Tests first: `toAppointment` / agenda mappers read `price_on_request` and a null price; `AgendaCard` shows the "A combinar" tag while the price is null; `AppointmentSheet` (owner and professional): for a flagged appointment without price the button reads "Definir valor e confirmar" and opens the pop-up (price required, `parseReaisToCents`, duration pre-filled with the estimate, tap outside closes); submitting calls `setAppointmentPrice(supabase, { appointmentId, priceCents, durationMinutes?, confirm: true })`; a confirmed flagged appointment offers "Corrigir valor" (same pop-up, no confirm) until completed; `P0055` shows "Esse tempo não cabe na agenda"; the WhatsApp button is highlighted and opens the pre-filled message (name, business, service, date and time, URL-encoded); the owner's and professional's booking forms ask the price (and optional duration) for a flagged service. **Commit** `feat(appointments): set and correct the agreed price, with the WhatsApp message`.

### Task 4: Notification text

Tests first: the inbox item for an awaiting-confirmation booking with `price_on_request` renders "Novo agendamento a combinar: {serviço}, {cliente}, {dia} {hora}. Combine o valor pelo WhatsApp e confirme." (pt/en/es); `messages.ts` gives the same text for the push of `staff.awaiting_confirmation` when the payload has `price_on_request`. **Commit** `feat(notifications): price-on-request bookings read as such`.

### Task 5: Playwright e2e (web)

Owner creates a flagged service; the customer books it and sees "A combinar" and the notice; the business sets price and duration and confirms (RPC `set_appointment_price` body checked); the customer then sees the price. Three engines. **Commit** `test(e2e): price on request`.

### Task 6: Gates and report

`npm run typecheck`, `npx eslint app src tests scripts`, `npm test -- --runInBand` (background), `npm run test:db`, Playwright on 3 engines. Report with commits, gate numbers, deviations (confirm path: trigger + `set_appointment_price` instead of new arguments on the two confirm functions, to avoid rewriting them), what is not verified.

## Self-review

Spec coverage: flag and nullable price (T1), customer booking with null snapshot (T1), price at confirmation with optional duration and availability check (T1, T3), correction until completion (T1, T3), business booking asks the price (T1, T3), reports tolerate null (T1), plans and packages excluded (T1, T2), switching the flag off keeps old appointments asking for a price (the appointment snapshot, T1), screens and copy (T2-T3), notification (T4), tests (all).
