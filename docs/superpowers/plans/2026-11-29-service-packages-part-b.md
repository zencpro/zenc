# Service packages, Part B (customer side) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A customer sees the shop's package catalogue, requests a package (first item, professional and slot through the normal booking flow), the business confirms and the package becomes active, and the customer books the remaining items, sees "Meus pacotes" and a Home card per active or pending package.

**Architecture:** Builds on Part A (tables, `book_package_item`, `sell_package`, reads, notifications, the `features/packages` module). Adds one migration (`request_package`, the pending-to-active and pending-to-ended transitions in the existing appointment trigger, the customer activation notification) and the customer screens, which follow `app/(customer)/me/recurrence.tsx` and reuse the booking steps of `app/(customer)/(tabs)/book/*`.

**Tech Stack:** as Part A.

**Spec:** `docs/superpowers/specs/2026-11-29-service-packages-design.md`. Part A plan: `docs/superpowers/plans/2026-11-29-service-packages-part-a.md` (Global Constraints, error codes and the flagged refinements apply here unchanged).

## Global Constraints

Same as Part A (migrations continue at `0092_`, pgTAP at `074_`; `P0052 PACKAGE_REQUEST_DUPLICATE` is used here; no `db reset`, no `config push`, no hosted access; pt/en/es copy with estabelecimento/negócio; floating-window pop-ups; browser check at 390 px for every screen; RNTL 14 async; fake credentials without "password" in the name). Branch `feat-service-packages-customer`, created from the tip of `feat-service-packages` once Part A is green. Commit trailer `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`. No push.

## File Structure

| File | Responsibility |
|---|---|
| `supabase/migrations/0092_package_request.sql` | `request_package`, extension of `package_appointment_lifecycle()` (confirm activates, cancel ends a pending package), activation notification |
| `supabase/tests/074_package_request.sql` | pgTAP |
| `src/features/packages/api.ts` | `requestPackage(...)` |
| `app/(customer)/me/packages.tsx`, `app/(customer)/me/package.tsx` | catalogue + "Meus pacotes", package screen with open items |
| `src/features/packages/customer/*` | `PackageOffer`, `MyPackageCard`, `PackageBookingFlow`, `use-my-packages.ts`, `HomePackageCard` |
| `app/(customer)/(tabs)/profile.tsx`, `app/(customer)/_layout.tsx`, `app/(customer)/(tabs)/home.tsx` | menu entry "Pacotes" below "Planos", routes, Home cards |
| `src/i18n/locales/*`, `tests/unit/*`, `tests/e2e/packages-customer.web.spec.ts` | copy and tests |

---

### Task 1: Request, confirm and cancel transitions (0092) and pgTAP 074

**Files:** Create `supabase/migrations/0092_package_request.sql`, `supabase/tests/074_package_request.sql`.

- [ ] **Step 1: pgTAP** (plan ~40). Fixtures as in Part A's `069` plus a customer with an account.
  - `request_package(target_package_id uuid, target_professional_service_id uuid, target_starts_at timestamptz, target_notes text default null) returns setof customer_packages` (customer only, for the customer of the calling user in the package's shop): creates the package `pending` (snapshots, items with shares, `activated_at` and `expires_on` null) and the first appointment (`scheduled`, source `customer`, share price) atomically; the appointment's service must be an item of the package (`P0048`); an inactive catalogue package, another shop's package, a staff user or an anonymous caller are rejected (`P0048`/`P0008`); a second request for the same catalogue package while one is pending is `P0052 PACKAGE_REQUEST_DUPLICATE` (the unique index of `0084`); an `ended`/`active` earlier package does not block a new request; the normal booking rules apply (slot `P0001`, daily limit `P0002`, closed shop `P0044`).
  - The owner and the professional of the appointment receive the existing "awaiting confirmation" notification with `package_name` in its params (Part A's `add_inbox_notification` change); no new kind.
  - **Confirm**: `set_owner_appointment_status` / `set_my_appointment_status` `confirmed` on the pending package's first appointment turns the package `active`, sets `activated_at = now()` and `expires_on = shop-local today + validity_days` (null without validity), and creates the `package_activated` notification (inbox + `package.activated` outbox) for the customer, once.
  - **Cancel while pending**: cancelling the first appointment (by the customer, the professional or the owner, through `cancel_appointment` or a direct status update) turns the package `ended` (`ended_at`, `ended_by = auth.uid()`), without a package notification (the normal appointment one goes out).
  - **No effect elsewhere**: confirming or cancelling an appointment of an `active` package, a normal appointment, or a second appointment of a pending package changes nothing; rescheduling the pending first appointment keeps the package pending; a pending package cannot receive `book_package_item` (`P0048`).
  - The customer's own packages show up in `list_customer_packages` / `get_customer_package` (Part A) including `pending`.
- [ ] **Step 2: Run (FAIL). Step 3: Migration:** `request_package` (same shape as `sell_package` but customer actor, status `pending`, price of the first unit from `package_item_price`, appointment through `book_appointment_internal` with the customer source); `create or replace function public.package_appointment_lifecycle()` adding the two transitions (the function of `0088` is replaced; keep its completion logic verbatim, covered by pgTAP `070` which must stay green); activation notification through `add_inbox_event`.
- [ ] **Step 4:** `npx supabase migration up`, pgTAP 074 and the full `npm run test:db` green. **Step 5: Commit** `feat(db): customers request packages; confirmation activates, cancellation ends (0092)`.

---

### Task 2: Client API for the customer

**Files:** Modify `src/features/packages/api.ts`, `types.ts`; create `src/features/packages/customer/use-my-packages.ts`; tests `tests/unit/package-customer-api.test.ts`.

**Interfaces (produced):** `requestPackage(supabase, { packageId, professionalServiceId, startsAt, notes? })`; `useMyPackages()` (react-query over `listCustomerPackages` for the signed-in customer and the current shop, keys `["my-packages", shopId]`); `useActivePackages()` (catalogue); helpers `openItems(sold)`, `nextExpiryText(t, sold)`, `remainingServicesText(t, sold)` ("faltam 3 serviços").

- [ ] Tests first: RPC name and argument mapping, `P0052` mapped to `PACKAGE_REQUEST_DUPLICATE` copy ("Você já pediu este pacote e está aguardando a confirmação do estabelecimento."), the helpers (counts, plural forms, expiry formatting in the shop language), the hooks with a mocked client (`gcTime: 0`). Implement, typecheck, lint. **Commit** `feat(packages): client API for customers`.

---

### Task 3: Profile menu, catalogue and "Meus pacotes"

**Files:** Create `app/(customer)/me/packages.tsx`, `src/features/packages/customer/PackageOffer.tsx`, `MyPackageCard.tsx`; modify `app/(customer)/(tabs)/profile.tsx` (a new `MenuBlock` entry "Pacotes" right below the "Planos" block, `testID="menu-packages"`, icon `Package`), `app/(customer)/_layout.tsx` (`<Stack.Screen name="me/packages" />`, `me/package`), locales.

- [ ] **Step 1: Jest tests:** the profile menu shows "Pacotes" directly after "Planos"; the packages screen shows the shop's active catalogue (name, description, services with quantities, total price, validity text, normal price and discount) with "Solicitar pacote", and "Meus pacotes" grouped as active, pending ("Aguardando confirmação") and history (completed, ended, expired) with status badges, progress ("faltam 3 serviços · válido até 15/02") and no payment info; empty states; errors mapped. Only the customer's own packages are listed.
- [ ] **Step 2-5:** run, implement (follow `me/recurrence.tsx`: `ScreenHeader`, `Card`, `SkeletonBlock`, `EmptyState`, `Toast`), browser check at 390 px, **Commit** `feat(packages): customer catalogue and my packages`.

---

### Task 4: Request flow and booking the next items

**Files:** Create `src/features/packages/customer/PackageBookingFlow.tsx`, `app/(customer)/me/package.tsx` (the package screen), `app/(customer)/me/package-request.tsx`; reuse `src/features/booking/steps.ts` and the date/time components of `app/(customer)/(tabs)/book/*`.

- [ ] **Step 1: Jest tests:** requesting a package: choose the first item, the professional (only professionals who do that service), date and slot (`get_available_slots` for the chosen professional service), a review step stating the total price and "O estabelecimento confirma o pacote e o primeiro serviço" and a call to `requestPackage`; the duplicate-request error; success returns to "Meus pacotes" with the pending entry. The package screen (`?id=`): items with progress (A 1/1, B 0/2), the package's appointments with status, validity, a **"Marcar"** button per open item (hidden for pending, ended, expired, completed packages and for items with nothing remaining) running the same steps and calling `bookPackageItem`; the expiry error `PACKAGE_EXPIRED` shows its copy; a no-show reopens the item (count returns).
- [ ] **Step 2-5:** run, implement (extract the shared steps component from the normal booking screens only where the existing ones cannot be reused, in a separate test-covered commit first), browser check, **Commit** `feat(packages): request a package and book its items as a customer`.

---

### Task 5: Home cards

**Files:** Create `src/features/packages/customer/HomePackageCard.tsx`; modify `app/(customer)/(tabs)/home.tsx`, locales, tests.

- [ ] **Step 1: Jest tests:** one card per active or pending package below the next-appointment card ("Pacote Noiva · faltam 3 serviços · válido até 15/02"; pending reads "Aguardando confirmação"), tapping opens `/me/package?id=`; no card for completed/ended/expired; no card when none; the home pull-to-refresh also refetches packages (`useRefresh` list gets the packages query).
- [ ] **Step 2-5:** run, implement, browser check (390 px screenshot of Home with two cards), **Commit** `feat(packages): home cards for active and pending packages`.

---

### Task 6: Playwright e2e (web)

**Files:** Create `tests/e2e/packages-customer.web.spec.ts`.

- [ ] **Step 1: Spec** (mocked REST): the customer opens Perfil > Pacotes, requests a package (item, professional, slot) and sees it pending; after the (mocked) confirmation the package is active and Home shows its card; the customer opens it, books the next item ("Marcar"), and a package past its validity shows the expiry error. Fake data only.
- [ ] **Step 2: Run on three engines; Step 3: Commit** `test(e2e): customer packages`.

---

### Task 7: Gates and Part B report

- [ ] `npm run typecheck`, `npx eslint app src tests scripts`, `npm test -- --runInBand` (background), `npm run test:db`, Playwright on 3 engines. Report to the orchestrator: commits, gate numbers, deviations, what is not verified (real devices, hosted).

---

## Self-review

- Spec coverage for Part B: request through the normal booking flow (Tasks 1, 4), pending to active on confirmation and the activation notification (Task 1), cancel while pending ends the package (Task 1), "Meus pacotes" (Task 3), Home card (Task 5), booking the next items (Task 4), profile menu below "Planos" (Task 3).
- The trigger function `package_appointment_lifecycle()` is replaced here, not edited in `0088`; its Part A tests stay green.
