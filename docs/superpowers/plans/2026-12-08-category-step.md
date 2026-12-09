# Category Step in Booking Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans. Executed inline by the worker session.

**Goal:** Booking asks for the category before the service, instead of one list with headings.

**Architecture:** Two pure functions decide the cards and the flat list; one component draws the cards. The customer wizard gets a route (`/book/category`) and carries `categoryId` in its addresses; owner and staff flows keep the choice in state inside their existing `service` step.

**Tech Stack:** Expo Router, React Query, i18next, Jest + RNTL, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-08-service-categories-design.md`, "Revision 2026-12-08 (2)".

## Global Constraints

- Flows: customer booking, owner appointment form, staff booking. Management lists keep their headings.
- No Category step when nothing in the list is categorised or the categories fail to load.
- Category / "Outros" / "Ver todos" lists are alphabetical and flat; without the step the old order stays.
- Copy: "{{count}} serviço(s)", "Outros", "Ver todos os serviços"; pt, en and es.
- No database change. No push.

---

### Task 1: Cards, flat list and strings

**Files:** Create `src/features/services/category-step.ts`, `src/features/services/CategoryCards.tsx`, `tests/unit/category-step.test.ts`; modify the three locale files.

**Interfaces (produces):**

```ts
export type CategoryCard = { count: number; id: string; name: string | null }; // name null: "other" or "all"
categoryCards<T>(items: T[], serviceIdOf: (item: T) => string, categories: ServiceCategory[]): CategoryCard[] // [] = no step
servicesIn<T>(items: T[], serviceIdOf, nameOf: (item: T) => string, categories, categoryId: string | null): T[]
<CategoryCards cards={CategoryCard[]} onChoose={(id: string) => void} />  // testID category-card-<id>
```

- [ ] Write the failing test: order of cards, empty category hidden, "other" only with leftovers, "all" last, `[]` when nothing is categorised; list per choice, alphabetical, unknown id = all, untouched order without cards.
- [ ] Run `npx jest tests/unit/category-step.test.ts` (fails: module not found), implement, run again.

```ts
export function categoryCards<T>(items, serviceIdOf, categories) {
  const inside = (category) => items.filter((item) => category.serviceIds.includes(serviceIdOf(item))).length;
  const cards = categories.map((c) => ({ count: inside(c), id: c.id, name: c.name })).filter((card) => card.count > 0);
  if (cards.length === 0) return [];
  const rest = items.filter((item) => !categories.some((c) => c.serviceIds.includes(serviceIdOf(item)))).length;

  return [...cards, ...(rest ? [{ count: rest, id: "other", name: null }] : []), { count: items.length, id: "all", name: null }];
}

export function servicesIn<T>(items, serviceIdOf, nameOf, categories, categoryId) {
  if (categoryCards(items, serviceIdOf, categories).length === 0) return items;
  const linked = (item) => categories.filter((c) => c.serviceIds.includes(serviceIdOf(item)));
  const chosen = items.filter((item) =>
    categoryId === "other" ? linked(item).length === 0 : linked(item).some((c) => c.id === categoryId),
  );

  return [...(chosen.length ? chosen : items)].sort((a, b) => nameOf(a).localeCompare(nameOf(b)));
}
```

- [ ] Strings `categories.all`, `categories.count_one`, `categories.count_other`. Commit.

### Task 2: Customer wizard

**Files:** Modify `src/features/booking/steps.ts`, `src/lib/navigation/parents.ts`, `src/components/domain/StepIndicator.tsx`, `app/(customer)/(tabs)/book/{professional,service,date,time,review}.tsx`, locales (`book.categoryTitle`, `book.steps.category`); create `app/(customer)/(tabs)/book/category.tsx`, `src/features/booking/use-has-category-step.ts`; tests `booking-steps`, `route-parents`, `book-professional-screen`, and `booking-category-sections.test.ts` replaced by `customer-category-step.test.ts`.

**Interfaces:** `BookingStep` gains `"category"`; `BookingIds.categoryId?`; `stepNumber(step, steps = BOOKING_STEPS)`; `useHasCategoryStep(shopId: string, professionalId?: string): boolean`.

- [ ] Failing tests first: `stepHref("category")` and `categoryId` carried; parents of `/book/category`, `/book/service` with and without `categoryId`; cards screen (counts, order, push with `categoryId`, `<Redirect>` to `/book/service` when nothing is categorised, skeleton while loading); service screen shows the flat list of `categoryId` and pushes `/book/date` with it; counter 7 steps with categories, 6 without.
- [ ] `stepHref`: `category` needs `professionalId`; `service`, `date`, `time` append `&categoryId=` when present.
- [ ] `parents`: `"/book/service": (p) => stepHref(p.categoryId ? "category" : "professional", bookingIds(p))`.
- [ ] `category.tsx`: skeleton while `!shopId || services.isLoading || categories.isLoading`; no cards: `<Redirect href="/book/service?...">`; `<ScrollView>`.
- [ ] `professional.tsx` pushes `/book/category`; `service/date/time/review` read `categoryId` and hand it on. Run the tests. Commit.

### Task 3: Owner and staff flows

**Files:** Modify `app/(owner)/appointment-form.tsx`, `src/features/appointments/professional-book/ProfessionalBookFlow.tsx`, locales (`owner.appointmentForm.categoryTitle`, `.steps.category`, `professionalBook.steps.category`, `.titles.category`); tests `owner-appointment-form-steps`, `professional-book-flow.screen`.

**Shared shape (inside each flow):**

```ts
const [categoryId, setCategoryId] = useState<string | null>(null);
const cards = categoryCards(options, idOf, categories.data ?? []);
const view = step === "service" && cards.length > 0 && categoryId === null ? "category" : step;
const inCategory = step === "service" && cards.length > 0 && categoryId !== null; // Back returns to the cards
const flow = cards.length > 0 ? STEPS.flatMap((key) => (key === "service" ? ["category", key] : [key])) : STEPS;
```

- [ ] Failing tests first, per flow: cards instead of headings; counter one longer; list of the chosen category, alphabetical; "Ver todos" once each; on-screen and Android Back from the list return to the cards; step bar "category" returns to the cards; a pick outside the new category is forgotten; no categories: as before. Staff only: tapped slot counts only what fits; preset client starts at the cards.
- [ ] Picking a customer resets `categoryId`. Owner focus cleanup resets it too. While categories load, the service step shows a skeleton. Commit per flow.

### Task 4: Clean up, browser tests and gates

- [ ] `groupByCategory` is now only used by management lists: drop the `once` option (always once) and the "every section" test.
- [ ] Playwright `booking.web.spec.ts`: category card then service, Back returns to the cards; the scroll test goes through "Ver todos". `owner-appointment-form.web.spec.ts`: one run with a category.
- [ ] `npx jest`, Playwright on the static export, `npx supabase test db`, `npx tsc --noEmit`, `npx eslint .`. Screenshot the cards at 360x640.
- [ ] Commit; note and phone checklist for the orchestrator.
