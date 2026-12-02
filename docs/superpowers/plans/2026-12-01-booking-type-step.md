# Booking type step and stepped professional booking Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A first step "O que agendar?" in front of the existing booking flows (owner: Serviço comum, Plano, Pacote; professional: Serviço comum, Pacote), and a stepped service booking for the professional that replaces the `ProfessionalBookingSheet` pop-up.

**Architecture:** One shared `BookingTypeStep` component rendered by two thin route files (owner `/book-type`, professional `/professional-book-type`). It forwards the presets (slot `startsAt`/`until`, `customerId`) to the chosen flow as route params and marks the flow with `from=type`, which the parent map uses so Back on the first step returns to the type step. The professional's stepped service flow is a new `ProfessionalBookFlow` built from the existing step parts (`DateStep`, `TimeStep`, `StepBar`, `RadioBlock`, `AgreedPriceFields`, `bookAsProfessional`); packages reuse `PackageSellFlow` with an optional preset slot. Every flow restarts through `useFreshOnFocus`. No SQL change.

**Tech Stack:** Expo Router (hidden tab screens), React Native, react-query, i18next (pt/en/es), Jest + RNTL 14 (async `render`), Playwright (chromium, firefox, webkit).

**Spec:** `docs/superpowers/specs/2026-11-30-booking-type-step-design.md`

## Global Constraints

- No migration, no RPC change. `create_recurrence_series` stays owner-only: the professional never sees "Plano" on the type step.
- Copy in pt, en, es. pt: "Agendar", "O que agendar?", "Serviço comum", "Plano", "Pacote"; hints "Um atendimento avulso.", "Atendimentos que se repetem toda semana.", "Vários serviços vendidos juntos."; "Nenhum serviço deste pacote cabe neste horário." with "Escolher outro horário". Say "estabelecimento"/"negócio", never "barbearia".
- Old entry points (Pacotes › Vender pacote, Clientes mensais › Adicionar, the client screen "Agendar") keep opening their flow directly and skip the type step.
- The booking window (#129) applies to every date step (`DateStep` already does through `useAvailabilitySelection`).
- Every flow touched starts fresh when opened again and after success (`useFreshOnFocus`, `src/lib/navigation/use-fresh-on-focus.ts`); a failed booking shows its error in the persistent alert at the top (the pattern of `PackageBookingSteps`), never a toast at the bottom.
- Strict TDD: red test first, one commit per task, no push, no `db reset`. Jest tests use `gcTime: 0` for queries and mutations and one `QueryClient` per test (RNTL 14 `await render(...)`).
- RN `className` only on plain RN elements (no `className` on custom components that do not forward it).

## Route contract (used by every task)

Presets travel as route params (all strings, all optional):

| Param | Meaning |
|---|---|
| `startsAt` | ISO start of the tapped free slot |
| `until` | ISO start of the next appointment after the slot ("" or absent = free until the end of the day) |
| `localDate`, `localTime` | the slot's shop-local date and time (display and agenda day) |
| `customerId` | customer already known (client screen) |
| `from` | `"type"` when the flow was opened from the type step |

Routes: owner `/book-type`; professional `/professional-book-type`, `/professional-book` (stepped service flow). Existing: `/appointment-form`, `/recurrence-manual`, `/package-sell` (owner); `/professional-package-sell` (professional).

## File Structure

- Create `src/features/booking-type/presets.ts` — parse/serialise the route contract; `fitsBefore`.
- Create `src/features/booking-type/BookingTypeStep.tsx` — the step (cards per role).
- Create `app/(owner)/book-type.tsx`, `app/(professional)/professional-book-type.tsx` — thin routes.
- Create `src/components/domain/StepError.tsx` — the persistent error alert (extracted from `PackageBookingSteps`).
- Create `src/features/appointments/professional-book/` — `flow.ts` (pure step list), `CustomerStep.tsx`, `ProfessionalBookFlow.tsx`.
- Create `app/(professional)/professional-book.tsx` — route of the flow.
- Modify `src/features/appointments/day-slots.ts` (`fitsBefore`), `ProfessionalAgenda.tsx` (button, slot tap, remove sheet and `bookFor`), `app/(professional)/clients/[id].tsx` ("Agendar"), `app/(owner)/agenda.tsx` ("Agendar"), both layouts, `src/lib/navigation/parents.ts`, `PackageSellFlow.tsx`, `BookingSteps.tsx`, `rules.ts` (`BookingChoice.durationMinutes`), `use-my-booking-choices.ts`, `app/(professional)/professional-package-sell.tsx`, `app/(owner)/recurrence-manual.tsx`, `app/(owner)/appointment-form.tsx`, i18n locales, e2e specs.
- Delete `src/components/domain/ProfessionalBookingSheet.tsx`, its export in `src/components/domain/index.ts`, `tests/unit/professional-booking-sheet.test.ts`.

---

### Task 1: Presets and the "fits before" rule

**Files:**
- Create: `src/features/booking-type/presets.ts`
- Modify: `src/features/appointments/day-slots.ts`
- Test: `tests/unit/booking-presets.test.ts`

**Interfaces:**
- Produces: `type BookingPresets = { customerId: string | null; localDate: string | null; localTime: string | null; startsAt: string | null; until: string | null }`; `parsePresets(params: Record<string, string | string[] | undefined>): BookingPresets`; `presetParams(presets: Partial<BookingPresets>, extra?: Record<string, string>): Record<string, string>` (drops null/empty); `fitsBefore(startsAt: string, until: string | null, minutes: number): boolean`. `slotFitsService` keeps its signature and delegates to `fitsBefore`.

- [ ] **Step 1: Write the failing test**

```ts
import { fitsBefore, parsePresets, presetParams } from "../../src/features/booking-type/presets";
import { slotFitsService } from "../../src/features/appointments/day-slots";

describe("parsePresets", () => {
  it("reads the slot and the customer, treating blanks as absent", () => {
    expect(parsePresets({ customerId: "c1", localDate: "2026-12-10", localTime: "09:30:00", startsAt: "2026-12-10T12:30:00Z", until: "" }))
      .toEqual({ customerId: "c1", localDate: "2026-12-10", localTime: "09:30:00", startsAt: "2026-12-10T12:30:00Z", until: null });
    expect(parsePresets({})).toEqual({ customerId: null, localDate: null, localTime: null, startsAt: null, until: null });
    expect(parsePresets({ startsAt: ["a", "b"] }).startsAt).toBeNull();
  });
});

describe("presetParams", () => {
  it("keeps only what is set and adds the extras", () => {
    expect(presetParams({ localDate: "2026-12-10", startsAt: "x", until: null, customerId: null }, { from: "type" })).toEqual({ from: "type", localDate: "2026-12-10", startsAt: "x" });
  });
});

describe("fitsBefore", () => {
  const at = "2026-12-10T12:00:00Z";
  it("fits when nothing follows", () => expect(fitsBefore(at, null, 240)).toBe(true));
  it("fits up to the next appointment, not past it", () => {
    expect(fitsBefore(at, "2026-12-10T12:30:00Z", 30)).toBe(true);
    expect(fitsBefore(at, "2026-12-10T12:30:00Z", 31)).toBe(false);
  });
  it("is what slotFitsService decides", () => {
    expect(slotFitsService({ endsAt: "", localDate: "", localTime: "", startsAt: at }, "2026-12-10T12:30:00Z", 45)).toBe(false);
  });
});
```

- [ ] **Step 2: Run it and see it fail** — `npx jest tests/unit/booking-presets.test.ts` → FAIL, module not found.

- [ ] **Step 3: Implement**

```ts
// src/features/booking-type/presets.ts
export type BookingPresets = { customerId: string | null; localDate: string | null; localTime: string | null; startsAt: string | null; until: string | null };
type Params = Record<string, string | string[] | undefined>;

const text = (value: string | string[] | undefined) => (typeof value === "string" && value !== "" ? value : null);

export const parsePresets = (params: Params): BookingPresets => ({
  customerId: text(params.customerId), localDate: text(params.localDate), localTime: text(params.localTime), startsAt: text(params.startsAt), until: text(params.until),
});

export function presetParams(presets: Partial<BookingPresets>, extra: Record<string, string> = {}): Record<string, string> {
  const out: Record<string, string> = { ...extra };

  for (const [key, value] of Object.entries(presets)) if (value) out[key] = value;

  return out;
}

// Does a service of `minutes` starting at `startsAt` end before the next appointment (`until`)? No next appointment: it fits.
export function fitsBefore(startsAt: string, until: string | null, minutes: number) {
  return until === null || new Date(startsAt).getTime() + minutes * 60_000 <= new Date(until).getTime();
}
```

In `day-slots.ts` replace the body of `slotFitsService` with `return fitsBefore(slot.startsAt, nextBusyStart, durationMinutes);` and import `fitsBefore` from `../booking-type/presets`.

- [ ] **Step 4: Run it** — PASS; also `npx jest tests/unit/day-slots` still passes.
- [ ] **Step 5: Commit** — `git add src/features/booking-type src/features/appointments/day-slots.ts tests/unit/booking-presets.test.ts && git commit -m "feat(booking): presets contract and the fits-before rule"`

---

### Task 2: The type step component

**Files:**
- Create: `src/features/booking-type/BookingTypeStep.tsx`
- Modify: `src/i18n/locales/{pt,en,es}.ts` (new `bookingType` group)
- Test: `tests/unit/booking-type-step.test.ts`

**Interfaces:**
- Consumes: `BookingPresets`, `presetParams` (Task 1); `ScreenHeader`, `RadioBlock`-style cards.
- Produces: `BookingTypeStep({ onBack, onChoose, role }: { onBack: () => void; onChoose: (type: "service" | "plan" | "package") => void; role: "owner" | "professional" })`. testIDs: `booking-type-service`, `booking-type-plan`, `booking-type-package`; cards show the label and the one-line hint.

- [ ] **Step 1: Write the failing test** — owner sees the three options, professional sees service and package only (`queryByTestId("booking-type-plan")` is null); pressing a card calls `onChoose` with its type; the header title is "O que agendar?" (i18n pt) and pressing Back calls `onBack`.

```ts
import { fireEvent, render } from "@testing-library/react-native";
import React from "react";
import i18n from "../../src/i18n";
import { BookingTypeStep } from "../../src/features/booking-type/BookingTypeStep";

jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }) }));

describe("BookingTypeStep", () => {
  beforeAll(async () => i18n.changeLanguage("pt"));

  it("offers service, plan and package to the owner", async () => {
    const onChoose = jest.fn();
    const view = await render(React.createElement(BookingTypeStep, { onBack: jest.fn(), onChoose, role: "owner" }));

    expect(view.getByText("O que agendar?")).toBeTruthy();
    expect(view.getByText("Um atendimento avulso.")).toBeTruthy();
    await fireEvent.press(view.getByTestId("booking-type-plan"));
    expect(onChoose).toHaveBeenCalledWith("plan");
  });

  it("never offers a plan to a professional", async () => {
    const onChoose = jest.fn();
    const view = await render(React.createElement(BookingTypeStep, { onBack: jest.fn(), onChoose, role: "professional" }));

    expect(view.queryByTestId("booking-type-plan")).toBeNull();
    await fireEvent.press(view.getByTestId("booking-type-package"));
    expect(onChoose).toHaveBeenCalledWith("package");
  });

  it("goes back from the header", async () => {
    const onBack = jest.fn();
    const view = await render(React.createElement(BookingTypeStep, { onBack, onChoose: jest.fn(), role: "owner" }));

    await fireEvent.press(view.getByTestId("back"));
    expect(onBack).toHaveBeenCalled();
  });
});
```

- [ ] **Step 2: Run, see it fail** (module missing).
- [ ] **Step 3: Implement** — `Screen` + `KeyboardAwareScrollView` (as `PackageSellFlow`), `ScreenHeader` with `title={t("bookingType.title")}`, then one `Pressable` card per option (`accessibilityRole="button"`, `className="rounded-[20px] border border-neutral-200 bg-surface p-4 gap-1"`, label `text-base font-sans-semibold text-ink`, hint `text-sm font-sans text-neutral-600`). Options: `role === "owner" ? ["service","plan","package"] : ["service","package"]`. Locales (`bookingType`): `title` "O que agendar?" / "What to book?" / "¿Qué agendar?"; `service` "Serviço comum" / "Regular service" / "Servicio común"; `serviceHint` "Um atendimento avulso." / "A single appointment." / "Una cita suelta."; `plan` "Plano" / "Plan" / "Plan"; `planHint` "Atendimentos que se repetem toda semana." / "Appointments that repeat every week." / "Citas que se repiten cada semana."; `package` "Pacote" / "Package" / "Paquete"; `packageHint` "Vários serviços vendidos juntos." / "Several services sold together." / "Varios servicios vendidos juntos."; `book` "Agendar" / "Book" / "Agendar"; `noFit` "Nenhum serviço deste pacote cabe neste horário." / "No service of this package fits this time." / "Ningún servicio de este paquete cabe en este horario."; `chooseOtherTime` "Escolher outro horário" / "Choose another time" / "Elegir otro horario".
- [ ] **Step 4: Run** — PASS (`await i18n.changeLanguage("pt")` pattern as the other tests).
- [ ] **Step 5: Commit** — `feat(booking): the "O que agendar?" step`

---

### Task 3: Owner route, forwarding and Back to the type step

**Files:**
- Create: `app/(owner)/book-type.tsx`
- Modify: `app/(owner)/_layout.tsx` (add `"book-type"` to `AGENDA_SCREENS`), `app/(owner)/agenda.tsx` (button), `src/lib/navigation/parents.ts`, `app/(owner)/appointment-form.tsx`, `src/features/packages/PackageSellFlow.tsx` (back), `app/(owner)/recurrence-manual.tsx`, locales (`owner.agenda.newAppointment` → "Agendar" / "Book" / "Agendar")
- Test: `tests/unit/book-type-owner.test.ts`, `tests/unit/route-parents.test.ts` (extend)

**Interfaces:**
- Consumes: `BookingTypeStep` (Task 2).
- Produces: owner `/book-type` pushes `/appointment-form?from=type`, `/package-sell?from=type`, `/recurrence-manual?from=type`. Parent map: `/book-type` → `/agenda`; `/appointment-form`, `/package-sell`, `/recurrence-manual` → `/book-type` when `params.from === "type"`, otherwise their current parent (`/agenda`, `/packages`, `/monthly-customers`). A helper `typeParent(fallback: string, typeHref: string)` in `parents.ts` builds these.

- [ ] **Step 1: Failing tests.** `route-parents.test.ts`: `parentOf("/package-sell", { from: "type" })` is `/book-type`, `parentOf("/package-sell", {})` is `/packages`, same for the other two, and `parentOf("/book-type")` is `/agenda`. `book-type-owner.test.ts`: render the route with a mocked `useRouter().push`; pressing each card pushes the matching `{ pathname, params: { from: "type" } }`. Also assert the owner agenda button (`owner-new-appointment`, label "Agendar") pushes `/book-type` (adjust `tests/unit` agenda test if one asserts "/appointment-form").
- [ ] **Step 2: Run, see them fail.**
- [ ] **Step 3: Implement.** `book-type.tsx`: `const back = useBack(); const router = useRouter(); return <BookingTypeStep onBack={back} onChoose={(type) => router.push({ params: { from: "type" }, pathname: { service: "/appointment-form", package: "/package-sell", plan: "/recurrence-manual" }[type] } as never)} role="owner" />`. Declare the screen in `_layout.tsx` (`AGENDA_SCREENS`). `agenda.tsx`: `router.push("/book-type")`. In `appointment-form.tsx` nothing changes in behaviour (its `goBack` already calls `back()` from the first step). `PackageSellFlow`: phase `customer` header already calls `back`. `recurrence-manual.tsx`: `onExit={() => (from === "type" ? router.navigate("/book-type") : router.navigate("/monthly-customers"))}` with `from` from `useLocalSearchParams`. `parents.ts`: add `const fromType = (typeHref: string, fallback: string): Parent => (params) => (text(params.from) === "type" ? typeHref : fallback);` and use it for the three routes.
- [ ] **Step 4: Run** the new tests and `npx jest tests/unit/route-parents.test.ts tests/unit/owner` — PASS.
- [ ] **Step 5: Commit** — `feat(owner): "Agendar" opens the type step, which forwards to the existing flows`

---

### Task 4: Fresh flows (plan and owner appointment form)

**Files:**
- Modify: `app/(owner)/recurrence-manual.tsx`, `app/(professional)/my-profile/recurrence-manual.tsx`
- Test: `tests/unit/recurrence-manual-fresh.test.ts`

**Interfaces:**
- Consumes: `useFreshOnFocus`.

The owner `appointment-form` already resets itself on blur (its own `useFocusEffect` cleanup, covered by `owner-appointment-form-reset.test.ts`); leave it. `ManualRecurrenceFlow` keeps its state while hidden.

- [ ] **Step 1: Failing test** — mock `ManualRecurrenceFlow` with a stateful stub (like `package-book-fresh.test.ts`): pressing "next" changes the stub's step; invoking the captured focus callbacks again (the mock `useFocusEffect` runs the callback on mount and records it) brings it back to its first step; `onCreated` also restarts.
- [ ] **Step 2: Run, see it fail.**
- [ ] **Step 3: Implement** — in both route files `const { generation, restart } = useFreshOnFocus();` render `<ManualRecurrenceFlow key={generation} … onCreated={() => { restart(); router.navigate(…); }} />`.
- [ ] **Step 4: Run** — PASS.
- [ ] **Step 5: Commit** — `fix(recurrence): the manual plan flow starts fresh every time it opens`

---

### Task 5: The persistent error alert as a shared component

**Files:**
- Create: `src/components/domain/StepError.tsx`
- Modify: `src/features/packages/BookingSteps.tsx`
- Test: `tests/unit/package-booking-steps.test.ts` (existing, must stay green), `tests/unit/step-error.test.ts`

**Interfaces:**
- Produces: `StepError({ message, testID }: { message: string | null; testID: string })` → `null` when no message, else `<Text accessibilityRole="alert" className="rounded-2xl bg-danger-500 p-4 text-sm font-sans-medium text-white" testID={testID}>`.

- [ ] **Step 1: Failing test** — renders nothing without a message, the message with `accessibilityRole="alert"` otherwise.
- [ ] **Step 2: Run, fail.** 
- [ ] **Step 3: Implement** the component; in `BookingSteps.tsx` replace the inline alert with `<StepError message={feedback} testID={`${testIDPrefix}-error`} />`.
- [ ] **Step 4: Run** the new test and `tests/unit/package-booking-steps.test.ts` — PASS.
- [ ] **Step 5: Commit** — `refactor(booking): the persistent step error is a shared component`

---

### Task 6: The professional's step list (pure)

**Files:**
- Create: `src/features/appointments/professional-book/flow.ts`
- Test: `tests/unit/professional-book-flow.test.ts`

**Interfaces:**
- Produces: `type BookStep = "customer" | "service" | "date" | "time" | "review"`; `bookSteps({ customerKnown, slotPreset }: { customerKnown: boolean; slotPreset: boolean }): BookStep[]` — `["customer","service","date","time","review"]` minus `customer` when the customer is known, minus `date` and `time` when a slot is preset; `firstStep(steps)`.

- [ ] **Step 1: Failing test** — the four combinations.

```ts
expect(bookSteps({ customerKnown: false, slotPreset: false })).toEqual(["customer", "service", "date", "time", "review"]);
expect(bookSteps({ customerKnown: false, slotPreset: true })).toEqual(["customer", "service", "review"]);
expect(bookSteps({ customerKnown: true, slotPreset: false })).toEqual(["service", "date", "time", "review"]);
expect(bookSteps({ customerKnown: true, slotPreset: true })).toEqual(["service", "review"]);
```
- [ ] **Step 2: Run, fail.** **Step 3: Implement** (filter of the full list). **Step 4: PASS.**
- [ ] **Step 5: Commit** — `feat(professional): step list of the stepped booking`

---

### Task 7: The customer step (search, recent, new inline)

**Files:**
- Create: `src/features/appointments/professional-book/CustomerStep.tsx`
- Modify: locales (`professional.bookFlow` group: `searchCustomer`, `newCustomer`, `continue` reuse `book.continue`)
- Test: `tests/unit/professional-book-customer-step.test.ts`

**Interfaces:**
- Produces: `type CustomerChoice = { id: string; name: string } | { email: string; name: string; phone: string }`; `CustomerStep({ customers, onPick, onSearch }: { customers: ProfessionalCustomer[]; onPick: (customer: CustomerChoice) => void; onSearch: (term: string) => void })`. testIDs: `professional-book-search`, `option-<customerId>` (RadioBlock), `professional-book-name`, `professional-book-email`, `professional-book-phone`, `professional-book-no-email`, `professional-book-customer-continue`.

Behaviour (moved from the pop-up): typing in the search calls `onSearch`; tapping a customer calls `onPick({ id, name })` at once; the "Novo cliente" block has name, e-mail, phone (`PhoneInput`), the "no e-mail" hint once a name is typed with no e-mail, and a continue button disabled until the name is non-blank that calls `onPick({ email, name, phone })`. E-mail/phone validity stays where it is today (`parseProfessionalCustomerInput` inside `bookAsProfessional`).

- [ ] **Step 1: Failing tests** — pick an existing customer → `onPick({id,name})`; search text → `onSearch`; new customer: continue disabled until a name is typed, hint shown without e-mail and gone with it, continue → `onPick({ email, name, phone })` with the phone as digits.
- [ ] **Step 2: Run, fail. Step 3: Implement** (`Input`, `PhoneInput`, `RadioBlock`, `Button`; `useFieldChain(3)` for the new-customer fields as in the pop-up). **Step 4: PASS.**
- [ ] **Step 5: Commit** — `feat(professional): customer step of the stepped booking`

---

### Task 8: ProfessionalBookFlow from the "Agendar" button (all steps)

**Files:**
- Create: `src/features/appointments/professional-book/ProfessionalBookFlow.tsx`, `app/(professional)/professional-book.tsx`
- Modify: `app/(professional)/_layout.tsx` (declare `professional-book`, tab bar highlights `my-agenda` for names starting `professional-book` but not `professional-book-type`… both highlight `my-agenda`; `professional-package-*` stays `clients`), `src/lib/navigation/parents.ts`, locales (`professional.bookFlow`: `titles.{customer,service,date,time,review}`, `steps.{…}`, `changeTime`)
- Test: `tests/unit/professional-book-flow.screen.test.ts`

**Interfaces:**
- Consumes: `bookSteps` (6), `CustomerStep` (7), `StepError` (5), `parsePresets` (1), `DateStep`/`TimeStep`, `bookAsProfessional`, `listMyProfessionalServices`, `getMyProfessionalProfile`, `searchMyCustomers`, `useFreshOnFocus`.
- Produces: default export of `app/(professional)/professional-book.tsx` rendering `ProfessionalBookFlow`; parent map `/professional-book` → `/professional-book-type` + presets when `from=type`, `/clients/<customerId>` when `customerId` is set, else `/my-agenda`.

State: `trail` of steps (starts at the first of `bookSteps(...)`), `customer: CustomerChoice | null`, `professionalServiceId`, `localDate` (today, or the preset's), `startsAt`, agreed price/duration, `error`. `StepBar` over `bookSteps` (labels `professional.bookFlow.steps.*`). The service step lists the professional's active services as `RadioBlock` items labelled `Name · 30 min · R$ 40,00` (`A combinar` for a null price, via `priceText`); `DateStep` with `professionalId`; `TimeStep` with the chosen `professionalServiceId`; review: summary rows (customer name, service, date, time, price) + `AgreedPriceFields` (testPrefix `professional-book`) when the price is null (estimate = service duration) + `Button` `professional-book-confirm` ("Agendar", disabled while pending or while an agreed price is invalid) calling `bookAsProfessional` with `{ agreedPriceCents, durationMinutes, customer, professionalServiceId, startsAt }`. A ref guards a double tap (the pop-up's `inFlight` lesson). On success: invalidate `["professional-agenda"]`, `["professional-slots"]`, `["professional-customers"]`, then `router.navigate({ pathname: "/my-agenda", params: { booked: "1", date: localDate } })` and `restart()`. On error: invalidate slots, `error` set, `startsAt` cleared and the trail cut back to the time step.

- [ ] **Step 1: Failing tests** (mock `expo-router` incl. `useFocusEffect` recording callbacks, `AppProviders`, the `professionals/api` and `professional-booking` modules, and stub `DateStep`/`TimeStep` as in `package-booking-steps.test.ts`):
  1. customer (existing) › service › date › time › review: `bookAsProfessional` is called once with `{ customer: { id }, professionalServiceId, startsAt }`; router navigates to `/my-agenda` with `{ booked: "1", date }`.
  2. new customer inline › … › review: called with `customer: { email, name, phone }`.
  3. price-on-request service: Agendar is disabled until the agreed price is typed; the call carries `agreedPriceCents` and `durationMinutes`.
  4. a failed booking (`DomainError("SLOT_UNAVAILABLE")`) shows `professional-book-error`, returns to the time step and clears the chosen time.
  5. reopening (focus callback again) returns to the first step with nothing chosen; so does a successful booking.
  6. a double press of Agendar books once.
- [ ] **Step 2: Run, fail. Step 3: Implement** the component and the route file (`useFreshOnFocus` wraps an inner component keyed by `generation`). **Step 4: PASS.**
- [ ] **Step 5: Commit** — `feat(professional): stepped service booking (customer, service, date, time, review)`

---

### Task 9: Slot preset and client preset in the flow

**Files:**
- Modify: `src/features/appointments/professional-book/ProfessionalBookFlow.tsx`
- Test: `tests/unit/professional-book-flow.screen.test.ts` (extend)

**Interfaces:**
- Consumes: `parsePresets`, `fitsBefore`, `getMyClient`.

- [ ] **Step 1: Failing tests:**
  1. With `startsAt`/`until`/`localDate`/`localTime` params: the steps are customer › service › review; the service list only has services whose duration fits (`fitsBefore`), the review shows the preset date and time and `bookAsProfessional` gets `startsAt` = the preset.
  2. "Alterar data e hora" on the review (`professional-book-change-time`) reopens date and time (the step bar then lists them), the service list stops being filtered, and the chosen time replaces the preset.
  3. With `customerId`: the customer step is skipped (name read from `getMyClient`), steps service › date › time › review; the preset customer is submitted as `{ id }`; Back on the first step goes to `/clients/<id>` (parent map).
  4. A conflict on a preset slot shows the error and opens the date step (`setReschedule`).
- [ ] **Step 2: Run, fail. Step 3: Implement** (`slotPreset = presets.startsAt !== null && !reschedule`; `customerKnown = presets.customerId !== null`; the customer name comes from the `getMyClient` query; services filtered with `fitsBefore(presets.startsAt, presets.until, service.durationMinutes)` when `slotPreset`). **Step 4: PASS.**
- [ ] **Step 5: Commit** — `feat(professional): booking from a free slot or from a client keeps its presets`

---

### Task 10: Professional type step route, "Agendar" button and slot tap

**Files:**
- Create: `app/(professional)/professional-book-type.tsx`
- Modify: `app/(professional)/_layout.tsx`, `src/features/appointments/ProfessionalAgenda.tsx`, `app/(professional)/clients/[id].tsx`, `src/lib/navigation/parents.ts`, locales (`professional.agenda.book` "Agendar" / "Book" / "Agendar"; `professional.agenda.booked` reuse `bookSuccess`)
- Test: `tests/unit/professional-agenda-booking.test.ts`, `tests/unit/book-type-professional.test.ts`, `tests/unit/route-parents.test.ts` (extend)

**Interfaces:**
- Consumes: `BookingTypeStep` (2), `presetParams`/`parsePresets` (1).
- Produces: `/professional-book-type` forwards `service` → `/professional-book`, `package` → `/professional-package-sell`, both with `{ ...presets (without customerId), from: "type" }`. Parent map: `/professional-book-type` → `/my-agenda`; `/professional-package-sell` → type step (with presets) when `from=type`, else the existing rule; `/professional-book` as in Task 8.

Agenda changes (`ProfessionalAgenda`): in `mode === "professional"` add `<Button label={t("professional.agenda.book")} testID="professional-new-booking" onPress={() => router.push("/professional-book-type")} />` under the top bar; a free-slot tap does `router.push({ pathname: "/professional-book-type", params: presetParams({ localDate: slot.localDate, localTime: slot.localTime, startsAt: slot.startsAt, until: nextBusyStartFor(slot) }) })` where `until` is the first non-cancelled appointment start after the slot (computed from `dayAppointments`, as `nextBusyStart` is today). The client screen "Agendar" (`client-book`) pushes `{ pathname: "/professional-book", params: { customerId: id } }`. The agenda reads `booked` (with `date`, already handled by `parseAgendaTarget`) and shows the success toast once, like `moved`.

- [ ] **Step 1: Failing tests:** agenda shows the "Agendar" button for a professional and not in owner mode; tapping it and tapping a free slot call `router.push` with the right pathname and params (`until` = the next appointment's start, absent when none); `booked=1` shows the success toast and clears the param; the type step route forwards service/package with presets and `from=type`; parents.
- [ ] **Step 2: Run, fail. Step 3: Implement. Step 4: PASS.**
- [ ] **Step 5: Commit** — `feat(professional): "Agendar" and the free slot open the type step`

---

### Task 11: Package flow with a preset slot and a customer step for professionals

**Files:**
- Modify: `src/features/packages/rules.ts` (`BookingChoice.durationMinutes?: number`), `use-my-booking-choices.ts` (fill it), `BookingSteps.tsx` (`presetStartsAt`), `PackageSellFlow.tsx` (`preset`, `onSearch`, no-fit state), `app/(professional)/professional-package-sell.tsx`, locales
- Test: `tests/unit/package-booking-steps.test.ts` (extend), `tests/unit/package-sell-flow.test.ts` (extend), `tests/unit/professional-package-sell-route.test.ts`

**Interfaces:**
- `PackageBookingSteps` gains `presetStartsAt?: string`: the flow becomes service › professional › review (the step bar lists those three), `startsAt` starts as the preset, picking the professional goes straight to review.
- `PackageSellFlow` gains `preset?: { startsAt: string; until: string | null }`, `onSearch?: (term: string) => void` (when given, the customer list is the screen's server-side result and is not filtered locally) and `onChooseAnotherTime?: () => void`. With a preset, `firstChoices` also keeps only choices whose `durationMinutes` is unknown or `fitsBefore(preset.startsAt, preset.until, durationMinutes)`. When no choice is left: `EmptyState` "Nenhum serviço deste pacote cabe neste horário." (`sell-no-fit`) and a button "Escolher outro horário" (`sell-choose-other-time`) calling `onChooseAnotherTime`.
- `professional-package-sell.tsx`: read `parsePresets`; no `customerId` → customer step with `searchMyCustomers(term)` (key `["professional-customers", term]`); `customerId` set → fixed customer as today; preset from `startsAt`/`until`; `onChooseAnotherTime` → `router.navigate("/my-agenda")`; Back on the first phase follows the parent map (type step when `from=type`).

- [ ] **Step 1: Failing tests:** steps with a preset skip date and time and submit the preset; services that do not fit are not offered; "no fit" message and button; the professional route shows the customer step when there is no `customerId`, and keeps `fixedCustomer` when there is one.
- [ ] **Step 2: Run, fail. Step 3: Implement. Step 4: PASS** (`tests/unit/package` all green).
- [ ] **Step 5: Commit** — `feat(packages): sell a package into a free slot; professionals pick the customer`

---

### Task 12: Remove the pop-up and the `bookFor` banner

**Files:**
- Delete: `src/components/domain/ProfessionalBookingSheet.tsx`, `tests/unit/professional-booking-sheet.test.ts`
- Modify: `src/components/domain/index.ts`, `src/features/appointments/ProfessionalAgenda.tsx` (sheet, `bookingSlot`, `customerTerm`, `customers`, `book` mutation, `bookFor` query and banner, `initialCustomer`, `slotFitsService` import), `tests/e2e/professional-booking.web.spec.ts`, `tests/e2e/professional-clients.web.spec.ts`, any unit test importing the sheet (`tests/unit/component-exports.test.ts`)
- Test: `npm run typecheck`, `npm run lint`, the full Jest run

- [ ] **Step 1:** `git grep -n "ProfessionalBookingSheet\|bookFor\|professional-booking-for\|professional-book-sheet\|professional-book-dismiss"` lists everything that still points at the old flow; every hit is handled in this task or already rewritten in Tasks 8–10.
- [ ] **Step 2: Delete and fix** until `npm run typecheck && npm run lint && npx jest` are green (the agenda no longer imports `searchMyCustomers`, `bookAsProfessional`, `getMyClient`).
- [ ] **Step 3: Commit** — `refactor(professional): the stepped booking replaces the booking pop-up`

---

### Task 13: Playwright specs

**Files:**
- Modify: `tests/e2e/professional-booking.web.spec.ts` (the pop-up specs become the stepped flow), `tests/e2e/professional-clients.web.spec.ts`, `tests/e2e/owner-agenda.web.spec.ts`, `tests/e2e/owner-shell.web.spec.ts`, `tests/e2e/unavailable-days.web.spec.ts`, `tests/e2e/owner-appointment-form.web.spec.ts` (entry via `/book-type` where they click "Novo agendamento")
- Create: `tests/e2e/booking-type.web.spec.ts`

New specs (spec "Testing" section):
1. professional: tap a free slot › type step › Serviço comum › customer (new, name only) › service › review › Agendar → back on `/my-agenda` with the success toast and the booking posted to `professional_book_new_customer` with the slot's `startsAt`.
2. professional: "Agendar" button › Serviço comum › existing customer › service › date › time › review › booked.
3. professional: the type step has no "Plano".
4. owner: Agendar › Pacote reaches the package flow's customer step; Back returns to the type step; Agendar › Plano reaches the plan flow; Back returns to the type step.
5. professional: client screen "Agendar" skips the customer step.
6. a conflict on the preset slot shows the error alert and the date step.

- [ ] **Step 1:** update/replace the existing specs and add the new ones (red against the old UI is shown by the old specs failing before the update).
- [ ] **Step 2:** run them on the three engines (see "Gates").
- [ ] **Step 3: Commit** — `test(e2e): booking type step and the stepped professional booking`

---

## Gates (before reporting)

- `npm run typecheck`, `npm run lint`, `npx jest`, `npm run test:e2e:runner`.
- pgTAP: no SQL changes; run the full suite only to compare the failures with origin/main on a clean database (scratch database from `pg_dump` of the local schema plus `seed.sql`; the local dev data makes 010/012/016/029/055/063 fail by count).
- Playwright, three engines: `.env.local` moved aside and restored; static export `CI=1 npm run e2e:export`, `node scripts/serve-web-static.mjs .e2e-dist 4173`, `PLAYWRIGHT_ENGINES=all npx playwright test` with no `PLAYWRIGHT_TEST_BASE_URL`. Run the new spec and every spec that drives the professional agenda, "Novo agendamento", packages or plans; compare each failure with origin/main (known on main today: `owner-shop.web.spec.ts:179` on the 1st of a month; the three notification specs in Chromium).
- Not verifiable without a phone: keyboard behaviour of the inline new-customer form, and the free-slot tap on a real device.

## Self-review

- Spec coverage: type step per role (T2, T3, T10); presets forwarded (T3, T10); owner Serviço comum/Plano/Pacote unchanged behind the type step (T3); professional stepped flow from button, slot, client (T6–T10); customer step with search/recent/new inline (T7); service step with "A combinar" (T8); review with `AgreedPriceFields` and `bookAsProfessional` (T8); booking window through `DateStep` (T8); reset on reopen (T4, T8, T11 via `PackageSellFlow`); package with a preset slot, "no item fits" (T11); pop-up removed (T12); tests (T13). Plans for professionals out of scope (the type step never offers them).
- The spec's Delivery section ("branch from the open stack, rebase after the merges") no longer applies: #126–#134 are in `origin/main`, one PR from `main`. Updated in the same commit as this plan.
- Names used across tasks: `parsePresets`, `presetParams`, `fitsBefore`, `bookSteps`, `CustomerChoice`, `StepError`, `BookingTypeStep`, `useFreshOnFocus`.
