# Block 3 Design — Shared Staff Booking Flow & RescheduleFlow Polish

Date: 2026-12-30
Status: reviewed by the orchestrator, waiting for the product owner. No code changed.
Model: `docs/superpowers/specs/2026-12-30-actions-warnings-design.md`
Audit findings covered: P19 (verified), P20, P21, P22, P23, P24, P25 (already fixed), P26 (note), P27, P28; Section C items 3, 6 (booking/reschedule boxes), 8.

---

## 0. Orchestrator's review (wins over everything below)

1. **Q1 yes** (no phantom step), **Q2 yes** (test ids stay), **Q3 yes** (the professional's row shows duration and price only when they differ).
2. **Q4: "Agendamento criado."** / "Appointment created." / "Cita creada.", not "Atendimento agendado.": it completes the series people already read on both
   agendas (criado, atualizado, remarcado, cancelado). `staffBook.booked` takes this text.
3. **Notes have the customer flow's limit**, 500 characters (`book/review.tsx:38`), one shared constant; too long says so on the field, before sending.
4. **`from=new-client` after a reload.** The name lives in memory, so a reload loses it, and `getMyClient` refuses that customer. The screen says "Cliente não
   encontrado" and Back returns to `/clients/new`. Accepted on purpose: today it books with a blank name on the review.
5. **The return parameter.** Both flows send `booked=1` and `date`. `agenda.tsx` stops reading `created` (only this flow sent it; the two
   `recurrence-manual` routes send `created` to OTHER screens and do not change).
6. **`inFlight` after a success stays locked** until the instance is gone, as section 5 says; it is not cleared "on unmount" (section 2 says so by mistake).
7. **One PR.** Order: RescheduleFlow (its own small run, in parallel: it shares no file), then the shared flow by ONE agent, then the reviewer. The old
   files and texts go in the same PR.
8. The professional's row "Profissional" is not shown to the professional; everything else on the review is equal, in the same order.

## 1. Goal & Out of Scope

**Goal:** Replace the two duplicated staff booking flows — `app/(owner)/appointment-form.tsx` (380 lines) and `src/features/appointments/professional-book/ProfessionalBookFlow.tsx` (294 lines) — with one shared `StaffBookingFlow` behind thin owner and professional route files. Same steps, texts, service metadata, review card, error handling, double-tap guard, notes field, and cache invalidation for both roles; only role-allowed data and actions differ via a small adapter. Also fix `RescheduleFlow` safe-area edges inside Tabs, keyboard-aware scrolling, and summary `Card` (P27, P28).

**Out of scope:** Customer self-booking (`app/(customer)/(tabs)/book/*`, `BookingSummary.tsx`); `ManualRecurrenceFlow`, `PackageSellFlow`, `PackageBookScreen` (only note optional shared pieces below); My details, vocabulary cleanup outside this flow, and card shells elsewhere (block 4); accounts with two roles; changing any route path or URL shape.

**Optional reuse left untouched for later:**
- `StaffBookingFlow`'s `onError` + `OverrideDialog` + `inFlight` submit pattern could later replace the duplicate submit blocks in `ManualRecurrenceFlow.tsx:117-137` and `RescheduleFlow.tsx:83-102`.
- `CustomerPicker` (`src/features/customers/CustomerPicker.tsx:73,77,92`) and `NewCustomerForm` (`src/features/customers/NewCustomerForm.tsx:64`) currently read `owner.appointmentForm.*` / `professionalBook.newCustomer`; updating those 4 lines to `staffBook.*` is included in Section 6 so the old namespaces can be dropped cleanly.

---

## 2. Comparison Table (Today vs Shared Flow)

| Aspect | Owner today (`file:line`) | Professional today (`file:line`) | Shared `StaffBookingFlow` | Why |
| --- | --- | --- | --- | --- |
| **Routes & entry points** | `/appointment-form` (`app/(owner)/appointment-form.tsx`); from `/book-type` (`from=type`), `/customer-detail` (`customerId`) | `/professional-book` (`app/(professional)/professional-book.tsx`); from `/professional-book-type` (`from=type` + slot), `/clients/[id]` (`customerId`), `/clients/new` (`customerId`, `from=new-client`) | Same routes & addresses; thin route wrappers pass role adapter | No broken links or `parents.ts` churn |
| **Presets** | `customerId` only (`:52-55`) | `parsePresets`: `customerId`, `localDate`, `localTime`, `startsAt`, `until` (`ProfessionalBookFlow.tsx:60`, `presets.ts:7-9`) | Shared flow calls `parsePresets` for both; `slotPreset` activates only when `startsAt` is present (professional agenda) | Unified parser; owner keeps zero slot presets unless an owner free slot is added later |
| **New-customer name in memory** | Uses `pickedCustomer` state for newly created picks (`:81,165`) and `catalog.refetch()` (`:209`) | Reads `["picked-customer-name", customerId]` cache written by `clients/new.tsx:55` (`ProfessionalBookFlow.tsx:67`) | Adapter supplies `initialCustomerName(customerId)` (pro reads cache; owner returns `null`); both keep `pickedCustomer` for in-flow creates | Never puts customer name/phone/e-mail in URL |
| **Steps & step bar** | `customer › [category] › service › professional › date › time › review › confirm` (`:46,143`): phantom `"confirm"` gives `Step 1 of 7` / `8` | `customer › [category] › service › date › time › review` (`flow.ts:4-8`): no `"confirm"`, gives `Step 1 of 5` / `6` | `staffBookSteps({ hasProfessional, customerKnown, slotPreset })`; **keep no phantom `"confirm"` step** (Q1) | Accurate count: user sees real interactive steps (5/6 pro, 6/7 owner, minus presets) |
| **Categories** | Optional `"category"` sub-step inside `"service"` (`:139-146`), waits on `categories.pending` (`:296`) | Same (`ProfessionalBookFlow.tsx:95-106`), waits on `professional.isLoading \|\| categories.pending` (`:97`) | Shared `categoryCards` / `servicesIn` logic; waits on adapter `loadingCategories` | Identical UX and back behavior |
| **Service list metadata (P23)** | Name only (`:301`) | `serviceName · durationMinutes min · priceText(...)` (`:239`) | `name · durationMinutes min · priceText(t, priceCents, priceOnRequest)` for both | Pro & customer already show duration and price; owner uses base service values (overrides noted on professional step if different) |
| **Prices on request** | `choice.service.priceOnRequest` (`:167`) | `service.priceCents === null` (`:90`); `list_my_professional_services` (`0026_professional_functions_and_rls.sql:165-173`) has no `price_on_request` column | `onRequest = service.priceOnRequest \|\| service.priceCents === null` | Works accurately for both without a DB migration |
| **Agreed price & duration** | `AgreedPriceFields` + `parseAgreedPrice` + `confirmationCovers` (`:168-174,356`); resets on `selectedProfessionalServiceId` change (`:170-173`) | Same helpers (`:91,156,285`); resets on service click (`:243-244`) | Shared state reset whenever `professionalServiceId` changes (also resets duration to effective estimate) | Preserves server re-check when agreed duration differs from estimate |
| **Override confirmation** | `TimeStep staff` + `OverrideDialog` (`:182-186,337,361-374`) | Same (`:134-138,196-207,258`) | Identical shared handling | Same server contract (`BookingConfirmationError`) |
| **Occupied times** | `TimeStep staff` (`:337`) shows busy toggle & `"Outro horário"` | Same (`:258`) | Identical (`TimeStep staff`) | Unchanged |
| **Customer archived / not found (preset)** | Early screen with `ScreenHeader`, `SkeletonBlock`, `ErrorRetry`, `EmptyState` (`common.noShop` / `customers.notFound`), `lockedPreset` (`:82,161-164,222-246`) | **No guard.** Silently ignores `client.error` (`:86`), shows empty customer name if archived/unavailable | Shared guard using adapter `resolvePresetCustomer(customerId)` + `lockedPreset` for both; shows `SkeletonBlock` / `ErrorRetry` / `EmptyState` (`customers.notFound`), **never falls back to picker** | Prevents booking under a blank or invalid customer after reload |
| **Professional without services** | N/A | Early screen: `EmptyState` (`professionalBook.noServices`) + hint (`askForServices`) (`:165-176`) | Shared empty screen rendered from adapter's `emptyServicesSlot` | Pro cannot assign services themselves |
| **Owner without services / professionals** | Combined `choices.length === 0` (`:129,249-260`) -> `EmptyState` + `Button` to `/professionals` | N/A | Adapter returns `emptyServicesSlot` (same `EmptyState` + button to `/professionals`); **distinguishes 0 active professionals** (see Section 4) | Better message when team itself is empty vs unassigned |
| **Notes field (P21)** | Optional multiline `Input` (`:357`), passed to `bookOwnerAppointment` (`:179`) | **Missing** in UI (`:259-287`), though `bookAsProfessional` (`professional-booking.ts:56`) already passes `notes` to `book_appointment` (`0110_staff_override_rpcs.sql:189-214`) | Shared multiline `Input` (`book.notes`, `examples.notes`) on review step for both roles | **No migration needed:** `book_appointment` already accepts `notes` |
| **Review summary (P20, P24)** | Hand-rolled `<View>` (`:342-355`): Customer, Professional, Service, Date, Time — **no Price, no Duration** | Hand-rolled `<View>` (`:263-275`): Customer, Service, Date, Time, Price — **no Duration, no Professional** | `<Card variant="flat">` (see Section 3): Customer, [Professional (owner)], Service, Duration, Price, Date, Time | Reuses `Card`; always shows Duration and Price; avoids altering customer `BookingSummary` |
| **Double-tap guard (P22)** | **None** (`:358` relies only on `disabled={create.isPending}`) | `inFlight` ref (`:76,156-159`) | Shared `inFlight` ref reset in `onError` (and on unmount/restart) | Same-frame double taps cannot create two bookings |
| **Load errors** | `ErrorRetry` in early branch (`:231-239`) and inline (`:281`); `shop.data === null` uses bare `<Text>` (`:282`) | **Hidden** (`professional.error`, `services.error`, `client.error` never rendered) | `ErrorRetry` for every load failure (respecting `src/lib/screen-errors.ts` one-card-per-screen rule); `EmptyState` for `noShop` | Consistent recovery; never silently broken |
| **Booking refusal error (P22)** | `Toast` (`variant="error"`), clears `startsAt`, returns to `"time"` (`:190-194,375`) | Inline `StepError`, clears `startsAt`, returns to `"date"` if `slotPreset` else `"time"` (`:140-145,195`) | Inline **`StepError`** at top of steps; clears `startsAt`; returns to `"date"` if `slotPreset` else `"time"`; clears on next pick | Stays visible above the times while choosing again (never auto-dismisses like `Toast`) |
| **Success toast on return** | `/agenda?created=1` -> `owner.appointmentForm.created` (`agenda.tsx:86-91`) | `/my-agenda?booked=1&date=...` -> `professional.agenda.bookSuccess` (`ProfessionalAgenda.tsx:129-135`) | Both return with `booked=1` + `date=<localDate>` (owner route stays compatible or updates `agenda.tsx:89` to read `booked` — see Section 6) | One message & key; agenda opens on booked day |
| **Date after booking** | Does **not** pass `date` to `/agenda` (`:199`); `agenda.tsx:194-205` already reads `date` param | Passes `date: chosen?.localDate ?? localDate` to `/my-agenda` (`:153`) | **Both** pass `date: chosen?.localDate ?? localDate` | Both agendas jump to the day just booked so the user sees it immediately |
| **Post-booking invalidation** | Only `["available-slots"]`, `["owner-agenda"]` (`:197-198`) | `["professional-agenda"]`, `["professional-slots"]`, `["professional-customers"]`, `["available-slots"]` (`:148-151`) | `invalidateAgendaEffects(queryClient, customerId)` (`agenda-query-keys.ts:15-21`) + adapter `extraInvalidationKeys` | Keeps agenda dots, reports, payouts, and customer record fresh across both roles |
| **Fresh on focus (P25)** | `useFreshOnFocus()` + `key` (`:51,55`) — **already fixed** | `useFreshOnFocus()` + `key` + `onDone={restart}` (`:46-48`) | `useFreshOnFocus()` + `key` + `onDone={restart}` (note: owner `key` also includes `customerId`) | Guaranteed full reset on re-entry and post-booking |
| **Android / Web Back** | `useStepBack(addingCustomer \|\| inCategory \|\| trail.length > 1, goBack)` (`:153`) | Same (`:109`) | Identical shared hook | Consistent arrow, Android Back, and web Back |
| **Hidden tab** | `app/(owner)/_layout.tsx:14,55` (`MANAGE_SCREENS`, highlights Manage) | `app/(professional)/_layout.tsx:21,88` (`professional-book*`, highlights Agenda) | Unchanged layout declarations; `useFreshOnFocus` resets state because hidden tabs stay mounted | Preserves SDK 58 navigability & tab highlighting |
| **Texts & test IDs** | `owner.appointmentForm.*`, `owner-*` testIDs | `professionalBook.*`, `professional-book-*` testIDs | One `staffBook.*` namespace + `testPrefix` (`"owner"` / `"professional"`) or unified IDs — see Section 8 (Q2) | One copy source; minimal test churn |

**Note on P26:** `CustomerPicker` (`CustomerPicker.tsx:87`) keeps `showLabel` (`staffField.label`) unchanged here; aligning it with standalone lists is left to block 4.

---

## 3. Shared Flow Architecture

### Files
- **New:** `src/features/appointments/staff-book/StaffBookingFlow.tsx` (shared UI + state machine, ~290 lines)
- **New:** `src/features/appointments/staff-book/flow.ts` (replaces `professional-book/flow.ts`: pure step calculation `staffBookSteps`, `visibleFlow`)
- **New:** `src/features/appointments/staff-book/types.ts` (`StaffBookingService`, `StaffBookingChoice`, `StaffBookingAdapter`, `PresetCustomerState`)
- **New:** `src/features/appointments/staff-book/use-owner-booking-adapter.ts` (~75 lines)
- **New:** `src/features/appointments/staff-book/use-professional-booking-adapter.ts` (~60 lines)
- **Changed (thin routes):**
  - `app/(owner)/appointment-form.tsx` (~15 lines: `useFreshOnFocus`, `parsePresets`, calls `<StaffBookingFlow adapter={...} />`)
  - `app/(professional)/professional-book.tsx` (~15 lines: same)
- **Removed:** `src/features/appointments/professional-book/ProfessionalBookFlow.tsx`, `src/features/appointments/professional-book/flow.ts` (after all imports update).

### Why `<Card variant="flat">` instead of `BookingSummary`
`BookingSummary` (`src/components/domain/BookingSummary.tsx:6-35`) is tailored to the customer flow: it has no `customerName`, cannot omit `professionalName`, has no `testID` prop, and itself hand-rolls `<View className="gap-2 rounded-[20px] bg-neutral-50 p-4">` instead of `<Card variant="flat">`. Reusing `<Card variant="flat">` directly inside `StaffBookingFlow` keeps customer booking strictly untouched (out of scope), matches `ManualRecurrenceFlow.tsx:212` and `RescheduleFlow` (P28), and renders all review rows cleanly in one place.

### Adapter shape (`src/features/appointments/staff-book/types.ts`)
Role differences enter through **one small adapter hook per role** (not twenty props):

```ts
export type StaffBookingOption = {
  durationMinutes: number;          // Effective duration (with override if chosen)
  priceCents: number | null;        // Effective price (null when priceOnRequest)
  priceOnRequest: boolean;
  professionalId: string;
  professionalName: string;
  professionalServiceId: string;
  serviceId: string;
  serviceName: string;
};

export type PresetCustomerState = {
  customer: { id: string; fullName: string } | null;
  error: unknown;
  isLoading: boolean;
  notFound: boolean;
};

export type StaffBookingAdapter = {
  /** Whether the flow shows the Professional step (true for owner, false for pro). */
  hasProfessionalStep: boolean;
  /** Passed to CustomerPicker / NewCustomerForm (shop UUID for owner, null for pro, undefined while loading). */
  shopId: string | null | undefined;
  /** True when the shop query explicitly returned null (owner with no shop). */
  noShop: boolean;
  /** Blocking load error for the whole flow (ErrorRetry card; screen-errors keeps one visible). */
  loadError: unknown;
  isLoading: boolean;
  loadingCategories: boolean;
  onRetry: () => void;
  /** Flat list of active offerable (professional, service) pairs. */
  choices: StaffBookingOption[];
  /** Optional role-specific empty screen when choices.length === 0 (e.g. no pros, no services). */
  emptyState: ReactNode | null;
  /** Resolves a ?customerId= preset without falling back to the picker. */
  presetCustomer: PresetCustomerState;
  /** CustomerPicker callbacks. */
  createCustomer: (input: NewCustomer) => Promise<PickedCustomer>;
  findCustomersByName: (name: string) => Promise<CustomerNameMatch[]>;
  /** Final RPC call. */
  book: (input: {
    agreedPriceCents?: number;
    customerId: string;
    durationMinutes?: number | null;
    notes: string | null;
    override: boolean;
    professionalServiceId: string;
    startsAt: string;
  }) => Promise<unknown>;
  /** Extra React Query keys invalidated alongside invalidateAgendaEffects (e.g. ["professional-customers"]). */
  extraInvalidationKeys: readonly (readonly string[])[];
  /** Destination agenda path on success. */
  agendaPath: "/agenda" | "/my-agenda";
  /** TestID prefix for role-specific IDs if kept distinct (see Section 8 / Q2). */
  testPrefix: "owner" | "professional";
};
```

**Note on `owner` adapter's `serviceOptions`:** Because multiple professionals may offer the same `serviceId`, the service step deduplicates by `serviceId` using the base `services.durationMinutes`, `services.priceCents`, and `services.priceOnRequest` (preserving catalogue order). At the professional step, if a professional overrides duration or price, the row shows `durationOverride · priceText` beside the name. At the review step, `choice` is already picked so Duration and Price always show the **effective** `professionalService` values.

**Note on `noShop` / `presetCustomer`:**
- Owner adapter (`use-owner-booking-adapter.ts`) keeps query key `["owner-appointment-form", shopId]` (so `CUSTOMER_LISTS` in `src/features/customers/ContactLookupResult.tsx:13` stays valid), keeps `lockedPreset` (`useEffect` locking the first resolved match so a background refetch never flashes `notFound` mid-booking), keeps `listOwnerCustomers` inside `catalog` to verify `?customerId=` is active and not anonymized, and sets `extraInvalidationKeys: [["owner-customers"]]` (creating a customer inside `CustomerPicker` also invalidates `owner-customers` and refetches `catalog`).
- Professional adapter (`use-professional-booking-adapter.ts`) reads `["picked-customer-name", customerId]` from query cache when `customerId` is set (handles `from=new-client` with zero `getMyClient` call!), otherwise calls `getMyClient(supabase, customerId)`. If `getMyClient` fails with `CUSTOMER_UNAVAILABLE` (or `APPOINTMENT_NOT_FOUND`), `notFound = true`; any other error sets `presetCustomer.error` for `ErrorRetry`. Sets `extraInvalidationKeys: [["professional-customers"], ["my-clients"]]`.

### State & steps for each role and preset
Shared state inside `StaffBookingSteps`: `reschedule`, `trail`, `addingCustomer`, `categoryId`, `selectedCustomer` (`PickedCustomer | null`), `selectedServiceId`, `selectedProfessionalServiceId`, `localDate`, `startsAt`, `confirmedAt`, `needsConfirmation`, `notes`, `agreedPrice`, `agreedDuration`, `error`, plus `inFlight` ref.

| Role | Entry point | Params received | Steps shown (no categories) | Steps shown (with categories) |
| --- | --- | --- | --- | --- |
| Owner | `/agenda` › `/book-type` | `from=type` | `customer › service › professional › date › time › review` (6) | `+ category` (7) |
| Owner | `/customer-detail` | `customerId` | `service › professional › date › time › review` (5) | `+ category` (6) |
| Owner | Direct URL | none | `customer › service › professional › date › time › review` (6) | `+ category` (7) |
| Professional | `/my-agenda` › `/professional-book-type` | `from=type` | `customer › service › date › time › review` (5) | `+ category` (6) |
| Professional | `/my-agenda` free slot › `/professional-book-type` | `from=type`, `localDate`, `localTime`, `startsAt`, `until` | `customer › service › review` (3) | `+ category` (4) |
| Professional | `/clients/[id]` | `customerId` | `service › date › time › review` (4) | `+ category` (5) |
| Professional | `/clients/new` (not my client) | `customerId`, `from=new-client` (+ name in cache) | `service › date › time › review` (4) | `+ category` (5) |

Clicking `"Alterar data e hora"` on review (or `"Escolher outro horário"` when no service fits a tapped slot) sets `reschedule = true`, clears `startsAt`, offers all active services again, and jumps to `"date"` (from review) or keeps `"service"` (from empty-fit state).

---

## 4. What Each Screen Shows (Changes Only)

All steps share `Screen edges={["top", "left", "right"]}` › `KeyboardAwareScrollView bottomOffset={24} keyboardShouldPersistTaps="handled"` › centered `max-w-[420px] gap-4 p-5` with `ScreenHeader`, `StepBar`, `StepError` (mutation refusal), and `ErrorRetry` (load failure, one card per screen).

**Service step (owner gains duration & price — P23; pro unchanged):**
```text
+-----------------------------------+
| <  Escolha o serviço              |
| [====----]  Passo 2 de 6 · Serviço|
| +-------------------------------+ |
| | (o) Corte · 30 min · R$ 40,00 | |
| | ( ) Tranças · 60 min ·        | |
| |     A combinar                | |
| +-------------------------------+ |
+-----------------------------------+
```
*(When `slotPreset` has zero fitting services, shows `EmptyState` `staffBook.noFit` + `Button` `bookingType.chooseOtherTime`.)*

**Review step (unified `<Card variant="flat">`, Price + Duration + Notes for both — P20, P21, P24):**
```text
+-----------------------------------+
| <  Revise e agende                |
| [========]  Passo 5 de 5 · Revisão|
| +-------------------------------+ |  <- <Card variant="flat">
| | Cliente             Ana Souza | |
| | Profissional            Bruno | |  <- owner only
| | Serviço                 Corte | |
| | Duração                30 min | |
| | Valor                R$ 40,00 | |  <- "A combinar" if onRequest
| | Data               30/12/2026 | |
| | Horário                 10:30 | |
| +-------------------------------+ |
| [ Alterar data e hora ]           |  <- only when slotPreset
| (AgreedPriceFields if onRequest)  |
| Observações (opcional)            |
| [_______________________________] |  <- multiline Input, both roles
| [            Agendar            ] |
+-----------------------------------+
```

**Owner without active professionals (vs active pros without services):**
- If `professionals.length === 0`: `EmptyState` `staffBook.noProfessionals` + `Button` `staffBook.addProfessionals` → `/professionals`.
- If `professionals.length > 0 && choices.length === 0`: `EmptyState` `staffBook.noServicesOwner` + `Button` `staffBook.assignServices` → `/professionals`.
- Professional with `choices.length === 0`: `EmptyState` `staffBook.noServicesPro` + centered hint `staffBook.askForServices`.

**Preset customer loading / error / not found (now both roles):**
- Loading: `SkeletonBlock` (never shows `CustomerPicker`).
- Error: `ErrorRetry` (`onRetry` refetches).
- `noShop` (owner): `EmptyState` `common.noShop`.
- `notFound` (archived, anonymized, or unavailable): `EmptyState` `customers.notFound`.

---

## 5. Errors, Double Taps, Back & Hidden Tab

- **Load errors (`ErrorRetry` + `src/lib/screen-errors.ts`):** Every failed query (`shop`, `catalog`, `professional`, `services`, `client`) renders `ErrorRetry` (with `onRetry` fallback; `ErrorRetry.tsx:58` already refetches all active failed queries). Because `Screen` wraps children in `ScreenErrorsContext` (`src/components/ui/Screen.tsx:31,42`), if two queries fail together only the first `ErrorRetry` draws with `loadFailed.several`.
- **Booking refusal (`StepError`):** On mutation error other than `BookingConfirmationError`: reset `inFlight.current = false`, invalidate `["available-slots"]` and `["professional-slots"]`, clear `startsAt`, navigate trail back to `"date"` if `slotPreset` (with `reschedule = true`) else `"time"`, and show inline `StepError` at the top of the steps. Selecting a new time, date, or slot action clears `error`.
- **Confirmation needed (`BookingConfirmationError`):** Reset `inFlight.current = false`, open `OverrideDialog` keeping the chosen `startsAt`. Confirming calls `confirm(true)` (sets `confirmedAt` and re-submits).
- **Double taps:** `inFlight` ref checked before `mutation.mutate(...)`, set synchronously to `true`, cleared in `onError`. `onSuccess` leaves it locked while navigating and `restart()` unmounts the instance via `key={generation}`. Confirm button is also `disabled={!startsAt || booking.isPending || (onRequest && agreed === null)}`.
- **Back in its three forms (on-screen arrow, Android hardware Back, web browser Back):** All three run through `goBack` + `useStepBack(addingCustomer || inCategory || trail.length > 1, goBack)` (`src/lib/navigation/use-step-back.ts:12-45`):
  1. If `addingCustomer` → closes only `NewCustomerForm`, returns to customer list.
  2. Else if `inCategory` → clears `categoryId`, returns to category cards.
  3. Else if `trail.length > 1` → pops one step.
  4. Else → calls `useBack()` (uses `ROUTE_PARENTS` in `src/lib/navigation/parents.ts:79,101`: returns to `/book-type` or `/professional-book-type` preserving slot params when `from=type`, `/clients/new` when `from=new-client`, `/customer-detail` or `/clients/[id]` when `customerId`, else `/agenda` or `/my-agenda`). On web, `stepHistory` (`src/lib/navigation/step-history.ts`) pushes one sentinel history entry whenever `canPop` is true and consumes it cleanly when steps run out.
- **Hidden tab:** Both routes stay declared without `href: null` (`app/(owner)/_layout.tsx:55`, `app/(professional)/_layout.tsx:88`) so SDK 58 keeps them navigable and keeps Manage / Agenda highlighted. Because hidden tabs stay mounted, `useFreshOnFocus` (`key={generation}`) remounts `StaffBookingSteps` on every focus and after booking (`onDone={restart}`). **Fix owner key:** keep `key={`${generation}-${customerId ?? ""}`}` so navigating straight from `/customer-detail?id=a` to `/customer-detail?id=b` also resets.

---

## 6. Texts (`pt-BR` / `en` / `es`)

No string uses `barbearia`, `barber`, or `loja`. English uses `"customer"`. Reused unchanged: `common.back`, `common.customer`, `common.noShop`, `common.priceOnRequest`, `customers.notFound`, `book.stepOf`, `book.notes`, `book.summary.{professional,service,duration,price,date,time}`, `bookingType.chooseOtherTime`, `examples.notes`, `professional.agenda.updated`, `professional.agenda.appointmentMoved`, `professional.agenda.appointmentCancelled`.

| Key | pt-BR | en | es | Status |
| --- | --- | --- | --- | --- |
| `staffBook.titles.customer` | Escolha o cliente | Choose the customer | Elige el cliente | new |
| `staffBook.titles.category` | Escolha a categoria | Choose the category | Elige la categoría | new |
| `staffBook.titles.service` | Escolha o serviço | Choose the service | Elige el servicio | new |
| `staffBook.titles.professional` | Escolha o profissional | Choose the professional | Elige al profesional | new |
| `staffBook.titles.date` | Escolha a data | Choose the date | Elige la fecha | new |
| `staffBook.titles.time` | Escolha o horário | Choose the time | Elige la hora | new |
| `staffBook.titles.review` | Revise e agende | Review and book | Revisa y agenda | new |
| `staffBook.steps.{customer,category,service,professional,date,time,review}` | Cliente / Categoria / Serviço / Profissional / Data / Horário / Revisão | Customer / Category / Service / Professional / Date / Time / Review | Cliente / Categoría / Servicio / Profesional / Fecha / Hora / Revisión | new |
| `staffBook.confirm` | Agendar | Book | Reservar | new |
| `staffBook.booked` | Atendimento agendado. | Appointment booked. | Cita reservada. | new (both agendas on `?booked=1`; see Q4) |
| `staffBook.bookError` | Não foi possível agendar este horário. | Could not book this time. | No se pudo reservar este horario. | new |
| `staffBook.loadError` | Não foi possível carregar o formulário. | Unable to load the booking form. | No se pudo cargar el formulario. | new |
| `staffBook.newCustomer` | Novo cliente | New customer | Nuevo cliente | new (also `CustomerPicker`, `NewCustomerForm`) |
| `staffBook.newCustomerError` | Não foi possível cadastrar o cliente. | Could not add the customer. | No fue posible registrar al cliente. | new (also `CustomerPicker`, `clients/new.tsx`) |
| `staffBook.pickFromList` | Escolher da lista | Choose from the list | Elegir de la lista | new (`CustomerPicker`) |
| `staffBook.changeTime` | Alterar data e hora | Change date and time | Cambiar fecha y hora | new |
| `staffBook.noFit` | Nenhum serviço cabe neste horário antes do próximo agendamento. | No service fits this time before the next appointment. | Ningún servicio cabe en este horario antes de la próxima cita. | new |
| `staffBook.noServicesOwner` | Nenhum profissional tem serviços para agendar. | No professional has services to book. | Ningún profesional tiene servicios para agendar. | new |
| `staffBook.noProfessionals` | Nenhum profissional ativo para agendar. | No active professional to book. | Ningún profesional activo para agendar. | new |
| `staffBook.assignServices` | Atribuir serviços | Assign services | Asignar servicios | new |
| `staffBook.addProfessionals` | Gerenciar profissionais | Manage professionals | Gestionar profesionales | new |
| `staffBook.noServicesPro` | Você ainda não tem serviços para agendar. | You have no services to book yet. | Todavía no tienes servicios para agendar. | new |
| `staffBook.askForServices` | Peça ao responsável pelo estabelecimento para atribuir seus serviços. | Ask the person in charge of the business to assign your services. | Pide al responsable del establecimiento que te asigne tus servicios. | new |
| `owner.appointmentForm.*` | — | — | — | **removed** once `CustomerPicker`, `clients/new.tsx`, `agenda.tsx` switch |
| `professionalBook.*` | — | — | — | **removed** once `NewCustomerForm` switches |
| `professional.agenda.bookNoEmailHint` | — | — | — | **removed** (unused dead key with `"email"` missing hyphen at `pt.ts:1337`) |

*(Keep `professional.agenda.book` (`"Agendar"`) for the agenda CTA button and `professional.agenda.bookPhone`/`bookCustomerName`/`bookEmail` used by `NewCustomerForm.tsx:66-69` in this block; moving them to `staffField.*` is block 4.)*

---

## 7. `RescheduleFlow` (P27 & P28)

Verified against current code:
1. **Safe-area edges (P27):** `RescheduleFlow.tsx:108` hardcodes `edges={["top", "bottom", "left", "right"]}`. Add `edges?: ScreenEdge[]` defaulting to `["top", "bottom", "left", "right"]` so `app/(customer)/reschedule.tsx` (Stack screen, no tab bar) is unchanged. Pass `edges={["top", "left", "right"]}` from all 3 tabbed staff routes **and** on their early-return loading/error/empty `<Screen>` wrappers:
   - `app/(owner)/conflict-reschedule.tsx:78,104`
   - `app/(owner)/owner-move-appointment.tsx:96,129`
   - `app/(professional)/move-appointment.tsx:86,113`
2. **Keyboard-aware scroll (P27):** Does `RescheduleFlow` have a field? **Yes.** When `staff` is true, `TimeStep` (`src/features/availability/steps.tsx:151`) renders `OtherTimeField` (`src/features/availability/OtherTimeField.tsx:28`), which renders `<TimeInput>`. Replace `<ScrollView className="flex-1">` (`RescheduleFlow.tsx:109`) with `<KeyboardAwareScrollView bottomOffset={24} className="flex-1" keyboardShouldPersistTaps="handled">`.
3. **Summary `Card` (P28):** Replace `<View className="gap-2 rounded-[20px] bg-neutral-50 p-4" testID={`${testPrefix}-summary`}>` (`RescheduleFlow.tsx:140`) with `<Card testID={`${testPrefix}-summary`} variant="flat"><View className="gap-2">...</View></Card>`.

---

## 8. Test IDs & Existing Tests That Change on Purpose

Keep role-prefixed IDs via `adapter.testPrefix`? **Recommendation (Q2):** Keep `owner-*` and `professional-book-*` via a small `testIDs` map on `StaffBookingFlow` (only 11 strings), so ~20 existing test files stay green without churn except where **behavior** actually changed.

| Role element | Kept test ID (owner) | Kept test ID (pro) |
| --- | --- | --- |
| Customer picker | `owner-new-customer`, `owner-new-customer-back`, `owner-new-customer` (form), `owner-customer-list`, `owner-customer-search` | `professional-book-new-customer`, `professional-book-new-customer-back`, `professional-book` (form), `professional-book-customers`, `professional-book-search` |
| Services / Pros | `owner-service-list`, `owner-professional-list` | `professional-book-services` |
| Date / Time continue | `owner-continue` | `professional-book-continue-date`, `professional-book-continue-time` |
| Review summary / Agreed | `owner-summary`, `owner-form-price`, `owner-form-duration` | `professional-book-summary`, `professional-book-price`, `professional-book-duration` |
| Notes / Confirm / Error | `owner-form-notes`, `owner-form-create`, `owner-book-error` *(new)* | `professional-book-notes` *(new)*, `professional-book-confirm`, `professional-book-error` |
| Empty / Slot actions | `owner-assign-services`, `appointment-form-loading`, `appointment-form-retry`, `appointment-customer-not-found` | `professional-book-other-time`, `professional-book-change-time` |

**Existing tests that change on purpose (behavior changed):**
- **Step count drops phantom `"confirm"` step (Q1):** `tests/e2e/owner-appointment-form.web.spec.ts:83,101,106,110,114,119,144,147,149,171,185,192,206,227,273,276,281` (`of 7` → `of 6`, `of 8` → `of 7`), `tests/unit/owner-appointment-form-steps.test.ts:59,83,137,156`, `tests/unit/book-type-owner-service.test.ts:88,97,101,103,105,107,109,111,114`.
- **Owner success toast & wording (`staffBook.booked`):** `tests/e2e/owner-appointment-form.web.spec.ts:129,233,251` (`"Appointment created."` → `"Appointment booked."`), `tests/e2e/owner-agenda.web.spec.ts` (if asserting created text).
- **Owner refusal uses `StepError` (visible alert):** `tests/e2e/owner-appointment-form.web.spec.ts:170` (assert `owner-book-error` instead of Toast text, `Step 5 of 6 · Time`).
- **Owner service list includes duration/price:** `tests/unit/owner-appointment-form-steps.test.ts:86` (already uses `toHaveTextContent("Haircut")`; mocks should include `durationMinutes` / `priceCents` so labels don't render `undefined min`).
- **Mocks for `invalidateAgendaEffects` / `useQueryClient`:** any test mocking `owner/appointment-form` or `professional-book` directly should verify no broken relative imports after deleting `ProfessionalBookFlow.tsx`.
- **Locale parity:** `tests/unit/locale-parity.test.ts` (checks new/removed keys across `pt.ts`, `en.ts`, `es.ts`).
- **Existing `owner-customer-presets.test.ts`, `owner-appointment-form-reset.test.ts`, `owner-appointment-form-new-customer.test.ts`, `staff-override-owner-flow.test.ts`, `staff-override-professional-flow.test.ts`, `hardware-back-flows.test.ts`, `professional-book-flow.screen.test.ts`, `e2e/professional-booking.web.spec.ts`, `e2e/booking-type.web.spec.ts`, `e2e/professional-clients.web.spec.ts`, `e2e/staff-override.web.spec.ts`, `e2e/owner-conflicts.web.spec.ts`:** IDs stay green; update only assertions on step count, toast wording, or new `notes` / `price` / `duration` fields.

---

## 9. Tests to Add

- **Unit `tests/unit/staff-booking-flow.test.ts`:**
  - Double-tap guard on owner flow: two same-frame presses on `owner-form-create` call `bookOwnerAppointment` once.
  - Notes sent on professional flow: typing into `professional-book-notes` passes `notes` to `bookAsProfessional`.
  - Owner service step renders `name · durationMinutes min · price` (and `"A combinar"` for price on request); review always renders Duration + Price (effective override values).
  - Owner with 0 active professionals shows `staffBook.noProfessionals` + `owner-assign-services` (→ `/professionals`).
  - Professional with archived / unavailable `?customerId=` shows `customers.notFound` (never picker); network error shows `ErrorRetry` (single card via `screen-errors.ts`); `from=new-client` still reads `["picked-customer-name", id]` without calling `getMyClient`.
  - Both roles call `invalidateAgendaEffects` + `extraInvalidationKeys` and navigate with `{ booked: "1", date: chosen.localDate }`.
  - `owner-book-error` clears when user picks a new time or date.
- **Unit `tests/unit/reschedule-flow-edges.test.ts`:** `RescheduleFlow` defaults to `["top", "bottom", "left", "right"]`, accepts `["top", "left", "right"]`, uses `KeyboardAwareScrollView`, renders `<Card variant="flat">` summary with `${testPrefix}-summary`.
- **Playwright:**
  - Professional booking with optional notes arrives in `book_appointment` payload (`notes`), and `/my-agenda` opens on booked date.
  - Owner booking jumps `/agenda` to a future booked date (when booking tomorrow) and displays `"Appointment booked."` toast + price & duration in summary.
  - Mobile viewport check on `/owner-move-appointment` and `/move-appointment` confirming no double bottom inset above `BottomTabBar`.

---

## 10. Work Split & Order

**Honest answer: parallel agents do NOT help much here.** Almost the entire change centers on one component (`StaffBookingFlow.tsx`), its two tightly coupled adapters, one locale migration, and tests that exercise those exact routes. Splitting the flow across agents would cause merge conflicts and churn.

**Recommended sequential order (1 implementer, 3 small commits/PRs):**
1. **RescheduleFlow (P27, P28) — independent:** `RescheduleFlow.tsx`, `conflict-reschedule.tsx`, `owner-move-appointment.tsx`, `move-appointment.tsx`, `tests/unit/reschedule-flow-edges.test.ts`. *(Could run in parallel with step 2 as a tiny 2nd task if desired — zero overlapping files.)*
2. **Shared texts + `staff-book/` core:** `pt.ts`/`en.ts`/`es.ts` (add `staffBook.*`), `CustomerPicker.tsx`, `NewCustomerForm.tsx`, `clients/new.tsx`, `agenda.tsx` (`?booked=1` + `date`), `staff-book/{types,flow,use-owner-booking-adapter,use-professional-booking-adapter,StaffBookingFlow}.ts(x)`.
3. **Wire thin routes, remove old files, update tests & drop dead keys:** `app/(owner)/appointment-form.tsx`, `app/(professional)/professional-book.tsx`, delete `professional-book/{ProfessionalBookFlow.tsx,flow.ts}`, remove `owner.appointmentForm.*`, `professionalBook.*`, `professional.agenda.bookNoEmailHint`, update tests from Section 8 and add Section 9 tests.

---

## 11. Risks & Covering Tests

| Risk | Why it matters | Covering test |
| --- | --- | --- |
| **Owner service overrides vs base service** | Owner hasn't picked a professional at the service step, so base price/duration could differ from a specific professional's override | Unit test asserting owner service step shows base values, professional step surfaces overrides if different, and review shows effective `professionalService` values |
| **Stale `professional` / `owner` booking on rapid double tap** | Could create duplicate appointments (especially owner, which had no `inFlight` ref) | Same-frame double-press unit test on both `owner-form-create` and `professional-book-confirm` |
| **Owner `customerId` preset flashing `notFound` on refetch** | Without `lockedPreset`, background catalogue refresh after creating/editing could unmount the active flow | Existing `owner-customer-presets.test.ts` + new pro preset refetch test |
| **Pro `from=new-client` calling `getMyClient` unnecessarily** | Non-client customers return `CUSTOMER_UNAVAILABLE` from `get_my_customer`; calling it would block booking | `professional-book-flow.screen.test.ts:346-359` |
| **Web/Android Back sentinel desync** | Changing `addingCustomer` / `inCategory` / `trail` order could leave an extra history entry or pop out of the flow | `book-type-owner-service.test.ts`, `hardware-back-flows.test.ts`, `professional-book-flow.screen.test.ts:259-292` |
| **Agreed duration invalidating prior override** | Changing duration on price-on-request review must clear `override` so the server re-checks overlaps | `staff-override-owner-flow.test.ts:98-115` and `staff-override-professional-flow.test.ts` |
| **Owner `/agenda` not resetting pagination or view when jumping to `?date=`** | Returning from booking on a future day while on Week/Month view must switch to Day on that date | `agenda.tsx:194-205` already resets `view="day"` and `pagination`; Playwright test booking tomorrow |
| **Test ID drift across 12+ test files** | Dropping `owner-*` / `professional-book-*` IDs unnecessarily multiplies failure surface | Keep role-prefixed IDs via `testPrefix` map (Section 8) |

---

## 12. Open Questions for the Product Owner

| # | Question | Options | Recommendation |
| --- | --- | --- | --- |
| Q1 | Remove the phantom trailing `"confirm"` step from the owner's `StepBar` so both roles count only real screens (owner `Step 1 of 6` / `7` instead of `7` / `8`), or add `"confirm"` to the professional? | (a) Remove `"confirm"` for both; (b) Add `"confirm"` for both | **(a)** Remove `"confirm"`. The button lives on Review; counting a step the user never visits misleads them (matches `professional-book`). |
| Q2 | Keep role-prefixed test IDs (`owner-form-create`, `professional-book-confirm`, etc.) via a small map, or rename all to `staff-book-*`? | (a) Keep role-prefixed IDs; (b) Rename to `staff-book-*` | **(a)** Keep role-prefixed IDs — zero visual difference to users, far smaller diff across 12+ existing tests. |
| Q3 | On the owner's **professional step**, when a professional has a custom duration or price override for the chosen service, should we show `name · duration · price` on that row too? | (a) Yes, show override when it differs (or always); (b) Name only, show effective values on review | **(a)** Show `duration · price` only when that professional differs from the base service, so the owner isn't surprised on review. |
| Q4 | For the unified success toast wording, use `"Agendamento criado."` / `"Appointment created."` or `"Atendimento agendado."` / `"Appointment booked."`? | (a) `"Agendamento criado."` / `"Appointment created."`; (b) `"Atendimento agendado."` / `"Appointment booked."` | **(b)** `"Atendimento agendado."` / `"Appointment booked."` (already in `pt.ts:1339` / `en.ts:1340` / `es.ts:1339`). |
