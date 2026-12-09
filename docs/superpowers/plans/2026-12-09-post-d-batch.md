# Post-D fix batch Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans, inline, TDD. Steps use checkbox syntax.

**Goal:** Five fixes found after block D: stale reschedule screens, Android Back inside flows, a package-sale step bar, withdrawing a cancelled plan request's notice, and default hours for new professionals.

**Architecture:** Small changes in the flows that already exist, plus two database triggers (migrations 0107, 0108). No design is new: the audit file `auditoria-voltar-e-aviso.md` (parts 1-4) and the approval of 2026-12-09 (part 5) are the spec.

**Tech Stack:** Expo Router, react-query, Jest + RNTL, Playwright, Postgres + pgTAP.

## Global Constraints

- Branch `fix-post-d-batch`, stacked on `feat-shop-partners` (0c9dd2d). One PR. Never `db reset`; apply with `npx supabase migration up`.
- Existing specs pass unchanged; a setup change in an old test is reported.
- A test that reproduces comes first, and is seen to fail.
- pt/en/es for any text. "Estabelecimento", never "barbearia".

### Task 1: a reschedule always opens fresh, and Back goes one step back

**Files:** `src/features/appointments/RescheduleFlow.tsx`, `app/(professional)/move-appointment.tsx`, `app/(owner)/conflict-reschedule.tsx`; test `tests/unit/reschedule-fresh.test.ts`.

- [ ] Failing tests: the two screens are hidden tabs, so (a) opened for another appointment after leaving mid-flow they start on the date step, not Review with the old time; (b) reopened for the same one they start fresh; (c) Android Back at times / review goes one step back (customer reschedule too) and at the first step falls through.
- [ ] `useStepBack(trail.length > 1, goBack)` in `RescheduleFlow`; `useFreshOnFocus` in both screens, with `key={`${generation}-${id}`}` on the flow.

### Task 2: Planos and the new-customer form

**Files:** `app/(customer)/me/recurrence.tsx`, `app/(owner)/appointment-form.tsx`; tests next to the existing ones.

- [ ] Failing tests: Android Back on a Planos step pops one step; with the new-customer form open in booking step 1, the arrow and Android Back close only the form.
- [ ] `useStepBack` in Planos; in the booking form `goBack` closes the form first, and `useStepBack` is armed while it is open.

### Task 3: the package-sale step bar

**Files:** `src/features/packages/PackageSellFlow.tsx`, `src/features/packages/BookingSteps.tsx`; `tests/unit/package-sell-steps.test.ts`.

- [ ] Failing test: the customer and package screens show the same bar as the rest, with every step counted (customer, package, service, professional, date, time, review; without customer when it is fixed, without date and time at a tapped slot), and the booking steps carry on from there instead of restarting at 1.
- [ ] `PackageBookingSteps` takes `leading: string[]` (the earlier steps, by key); the sell flow draws the bar on its own phases with the same list.

### Task 4: withdraw the notice of a cancelled plan request

**Files:** `supabase/migrations/0107_withdraw_cancelled_request_notice.sql`, `supabase/tests/087_withdraw_request_notice.sql`.

- [ ] Failing pgTAP: a pending request cancelled (by the customer, or replaced by a change) loses its inbox rows (professional and every partner) and its unsent pushes; a sent push row stays; accepted and rejected requests keep theirs; the one-off cleanup removes the rows of requests already cancelled.
- [ ] AFTER UPDATE trigger on `recurrence_requests` when `status` becomes `cancelled`; the cleanup runs once in the migration.

### Task 5: default hours for a new professional

**Files:** `supabase/migrations/0108_professional_default_hours.sql`, `supabase/tests/088_professional_default_hours.sql`.

- [ ] Failing pgTAP, through the real creation path (an owner inserting under RLS) and the others (an invite creates the row the same way; the owner's own "também atendo"): a new professional gets the shop's hours; a shop with none copies nothing; later shop-hour changes do not reach it; the backfill gives hours to every professional with none and leaves the others alone.
- [ ] AFTER INSERT trigger copying `shop_hours` into `working_periods`; backfill in the same migration. A mocked browser test cannot see a trigger, so the real check is pgTAP.

### Task 6: gates

- [ ] `tsc`, `eslint`, Jest, Playwright (static export, `.env.local` aside), pgTAP against main's tests on the same database, clean-database run, then report.
