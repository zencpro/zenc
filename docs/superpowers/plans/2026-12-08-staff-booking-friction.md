# Booking by the business: less friction Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans, INLINE in the worker session, task by task, no subagents. Steps use checkbox (`- [ ]`) syntax for tracking. **Do not start before the orchestrator's go**, and apply the user's answers to D1–D3 first.

**Goal:** The business can book a customer who is just a name, without leaving the booking, is warned before registering the same name twice, and is told why when there is nothing to book.

**Architecture:** Migration 0096 drops the contact check and adds two RPCs (same-name lookup; owner find-or-create sharing one internal function with the staff one). A shared `NewCustomerForm` (fields, hint, warning, Continuar) serves the staff step and the owner booking. Empty states are plain early returns in the two flows.

**Tech Stack:** Postgres/pgTAP (Supabase), Expo Router + React Native, react-query, i18next (pt/en/es), Jest + RNTL 14, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-08-staff-booking-friction-design.md`

## Global Constraints

- Branch `feat-staff-booking-friction`. One commit per task, red test first, no push, no force push, never `db reset` (the local DB holds the user's accounts).
- Commits end with the attribution line the session's environment asks for.
- Test constants never contain "password". Prefix shell reads with `rtk` where it wraps the command.
- 0096 is only on this branch (on no hosted database): it is edited in place. The local DB already recorded 0096, so changed objects are applied with `docker exec -i supabase_db_zenc psql -U postgres -d postgres` (`create or replace`), and the report says so.
- Normalized name = `lower(extensions.unaccent(regexp_replace(btrim(name), '\s+', ' ', 'g')))`.
- Pop-ups: centred floating card, X top right, tap outside closes.
- Say "estabelecimento"/"negócio", never "barbearia". Strings in pt, en, es.
- Jest: `await render`, one `QueryClient` per test with `gcTime: 0` for queries and mutations.

## Already on the branch (kept; WIP `29c48b2` and the commits below it)

| Piece | State |
|---|---|
| `0096_name_only_customers.sql` (drop check, `unaccent`, `find_customers_by_name`) | kept; Task 1 adds the cap, order, phone rule and the two functions |
| `079_name_only_customers.sql`, `017` update | kept; extended in Task 1 |
| Name-only `customerSchema`, `canSubmitCustomerForm` | kept as is |
| `findCustomersByName`, `DuplicateCustomerDialog` | kept; Task 3 makes the dialog show a masked phone |
| Warning in staff `CustomerStep` | moved into `NewCustomerForm` (Task 3) |
| Warning in the owner customer form | kept; Task 6 adds the hint and the fresh start |
| Staff empty states (no services; no fit + "Escolher outro horário") | kept as is, nothing to do |
| e2e: staff warning, staff no services, owner customer form | kept |

Nothing is discarded.

---

### Task 1: Database — cap, phone rule and owner find-or-create

**Files:**
- Modify: `supabase/migrations/0096_name_only_customers.sql`
- Test: `supabase/tests/079_name_only_customers.sql`

**Interfaces:**
- Produces: `find_customers_by_name(target_name text) → (id uuid, full_name text, phone text)`, at most 5, newest first, phone masked `•••• 1234` for a professional on a customer that is not theirs (D1); `owner_find_or_create_customer(target_shop_id uuid, target_name text, target_email text default null, target_phone text default null) → (id uuid, full_name text, has_account boolean)`; internal `find_or_create_customer_internal(target_shop uuid, target_name text, target_email text, target_phone text, by_professional uuid)` (no grants).

- [ ] **Step 1: Add the failing assertions to 079** (raise `select plan(17)` to the new total, 32):
  - cap: insert 6 active customers named "Maria Cap" in shop A, as the owner `select count(*) from find_customers_by_name('maria cap')` is 5, and the oldest one is not among them;
  - phone rule: as the professional, a customer with a phone that is not theirs comes back as `•••• 0001`; after `update customers set created_by_professional_id = <ana>` it comes back whole; the owner always gets it whole;
  - `owner_find_or_create_customer`: as the owner — name only creates a row with `created_by_professional_id is null`; calling again with an e-mail already in the shop (other case) returns that id; an e-mail of a confirmed customer account with no row in the shop returns `has_account = true`; an archived customer's e-mail raises `P0007`; blank name raises `P0024`; bad e-mail raises `P0025`;
  - refused with `P0008`: another shop's owner (with shop A's id), the professional, a customer account; `anon` gets `42501`;
  - `enqueue_email_reminders()` adds no `notification_jobs` row for an appointment of a name-only customer 24 h ahead (count before and after).
- [ ] **Step 2: Run, see them fail:** `npx supabase test db supabase/tests/079_name_only_customers.sql`.
- [ ] **Step 3: Edit 0096.** Replace the body of `find_customers_by_name` from the shop lookup on:

```sql
declare
  caller_shop uuid;
  me uuid;
  needle text := lower(extensions.unaccent(regexp_replace(btrim(coalesce(target_name, '')), '\s+', ' ', 'g')));
begin
  select s.id into caller_shop from public.shops s where s.owner_user_id = auth.uid() order by s.created_at, s.id limit 1;
  if caller_shop is null then
    select p.shop_id, p.id into caller_shop, me from public.professionals p where p.user_id = auth.uid() and p.active;
  end if;
  if caller_shop is null then
    raise exception using errcode = 'P0008', message = 'BOOKING_FORBIDDEN';
  end if;
  if needle = '' then
    return;
  end if;

  return query
  select c.id, c.full_name,
    -- A professional sees the whole phone only of their own customers (as their search does); otherwise just enough to tell two people apart.
    case
      when c.phone is null or me is null or c.created_by_professional_id = me
        or exists (select 1 from public.appointments a where a.customer_id = c.id and a.professional_id = me) then c.phone
      else '•••• ' || right(c.phone, 4)
    end
  from public.customers c
  where c.shop_id = caller_shop and c.active and c.anonymized_at is null
    and lower(extensions.unaccent(regexp_replace(btrim(c.full_name), '\s+', ' ', 'g'))) = needle
  order by c.created_at desc, c.id
  limit 5;
end;
```

  Then append: `find_or_create_customer_internal` — the body of `professional_find_or_create_customer` as it is today (see 0034) with `me.shop_id` → `target_shop` and `me.id` → `by_professional`; `revoke all ... from public, anon, authenticated`. `create or replace function public.professional_find_or_create_customer(...)` keeps its signature, return table, `P0008` check on the active professional, and ends with `return query select * from public.find_or_create_customer_internal(me.shop_id, target_name, target_email, target_phone, me.id);`. `owner_find_or_create_customer` raises `P0008` unless `public.is_shop_owner(target_shop_id)`, then returns the internal function with `null` as professional; `revoke all ... from public, anon; grant execute ... to authenticated`.
- [ ] **Step 4: Apply locally** (create or replace, via `psql`) and run 079, 017, 018, 019, 024, 046 — PASS (019 as compared with main).
- [ ] **Step 5: Commit** — `feat(db): capped same-name lookup and the owner's find-or-create`

---

### Task 2: Client for the owner find-or-create

**Files:**
- Modify: `src/features/customers/api.ts`
- Test: `tests/unit/customer-name-matches.test.ts`

**Interfaces:**
- Produces: `ownerFindOrCreateCustomer(supabase: Pick<SupabaseClient, "rpc">, input: { email: string; name: string; phone: string; shopId: string }): Promise<{ fullName: string; id: string }>`; errors through `toDomainError`.

- [ ] **Step 1: Failing tests:**

```ts
it("creates or reuses through the owner's function, blank e-mail and phone as null", async () => {
  const rpc = jest.fn().mockResolvedValue({ data: [{ full_name: "Ana", has_account: false, id: "c1" }], error: null });

  await expect(ownerFindOrCreateCustomer({ rpc } as never, { email: " ", name: "Ana", phone: "", shopId: "s1" })).resolves.toEqual({ fullName: "Ana", id: "c1" });
  expect(rpc).toHaveBeenCalledWith("owner_find_or_create_customer", { target_email: null, target_name: "Ana", target_phone: null, target_shop_id: "s1" });
});

it("throws the domain error of an archived e-mail", async () => {
  const rpc = jest.fn().mockResolvedValue({ data: null, error: { code: "P0007" } });

  await expect(ownerFindOrCreateCustomer({ rpc } as never, { email: "a@x.com", name: "Ana", phone: "", shopId: "s1" })).rejects.toMatchObject({ code: "CUSTOMER_UNAVAILABLE" });
});
```
- [ ] **Step 2: Run, fail. Step 3: Implement** (`email.trim() || null`, `phone || null`, first row of `data`). **Step 4: PASS.**
- [ ] **Step 5: Commit** — `feat(customers): owner find-or-create client`

---

### Task 3: One "Novo cliente" form for both bookings

**Files:**
- Create: `src/features/customers/NewCustomerForm.tsx`
- Modify: `src/features/appointments/professional-book/CustomerStep.tsx`, `src/features/customers/DuplicateCustomerDialog.tsx`
- Test: `tests/unit/duplicate-customer-dialog.test.ts` (extend); `tests/unit/professional-book-customer-step.test.ts` must stay green unchanged

**Interfaces:**
- Produces: `NewCustomerForm({ busy?, findByName?, onCreate, onUse, testIDPrefix }: { busy?: boolean; findByName?: (name: string) => Promise<CustomerNameMatch[]>; onCreate: (input: { email: string; name: string; phone: string }) => void; onUse: (match: CustomerNameMatch) => void; testIDPrefix: string })` — renders the "Novo cliente" header, name/e-mail/phone, the no-e-mail hint, Continuar (disabled while blank or `busy`) and the warning. testIDs `${prefix}-name`, `-email`, `-phone`, `-no-email`, `-customer-continue`.

- [ ] **Step 1: Failing test** in the dialog suite: a match with `phone: "•••• 0001"` shows exactly `•••• 0001` (today `formatPhone` would eat the dots).
- [ ] **Step 2: Run, fail.**
- [ ] **Step 3: Implement.** Dialog: `{match.phone ? <Text …>{/^\d+$/.test(match.phone) ? formatPhone(match.phone) : match.phone}</Text> : null}`. Move the new-customer state, `checking` ref, `next()`/`createNew()` and `DuplicateCustomerDialog` from `CustomerStep` into `NewCustomerForm` unchanged; `CustomerStep` keeps search + list and renders:

```tsx
<NewCustomerForm findByName={findByName} onCreate={onPick} onUse={(match) => onPick({ id: match.id, name: match.fullName })} testIDPrefix="professional-book" />
```
- [ ] **Step 4: Run** both suites and `tests/unit/professional-book-flow.screen.test.ts` — PASS.
- [ ] **Step 5: Commit** — `refactor(customers): one new-customer form with its same-name warning`

---

### Task 4: "Novo cliente" inside the owner booking

**Files:**
- Modify: `app/(owner)/appointment-form.tsx`, locales (`owner.appointmentForm.newCustomer` "Novo cliente" / "New customer" / "Nuevo cliente"; `pickFromList` "Escolher da lista" / "Choose from the list" / "Elegir de la lista"; `newCustomerError` "Não foi possível cadastrar o cliente." / "Could not add the customer." / "No fue posible registrar al cliente.")
- Test: `tests/unit/owner-appointment-form-new-customer.test.ts` (mocks as `owner-appointment-form-steps.test.ts`, plus `features/customers/api`)

**Interfaces:**
- Consumes: `NewCustomerForm`, `findCustomersByName`, `ownerFindOrCreateCustomer`.

Layout (D2 default): customer step = search field, button `owner-new-customer` ("Novo cliente"), list. Tapping the button replaces search and list with `NewCustomerForm` (prefix `owner-new-customer`) and an `owner-new-customer-back` button ("Escolher da lista"). State `addingCustomer` and a `formGeneration` counter used as the form's `key`; both reset in the existing blur cleanup (the screen is a hidden tab).

- [ ] **Step 1: Failing tests:** (1) button opens the form and "Escolher da lista" returns; (2) name only → `ownerFindOrCreateCustomer` called once with `{ email: "", name, phone: "", shopId }`, the customer step moves to service and the review shows the new name (the mocked `listOwnerCustomers` returns it on the refetch); (3) with an e-mail the RPC's returned id is the one booked, and `findCustomersByName` is not called; (4) warning → "Usar este cliente" selects that id without calling the RPC; (5) an RPC error shows its message and stays on the step; (6) after blur the form is gone and empty.
- [ ] **Step 2: Run, fail.**
- [ ] **Step 3: Implement** a `useMutation`:

```ts
const addCustomer = useMutation({
  mutationFn: (input: { email: string; name: string; phone: string }) => ownerFindOrCreateCustomer(supabase, { ...input, shopId: shopId ?? "" }),
  onError: (error) => setFeedback({ message: errorMessage(error, t, t("owner.appointmentForm.newCustomerError")), variant: "error" }),
  onSuccess: async (created) => {
    void queryClient.invalidateQueries({ queryKey: ["owner-customers"] });
    await catalog.refetch(); // the review reads the customer's name from the catalogue
    chooseCustomer(created.id);
  },
});
```
  where `chooseCustomer(id)` is `setSelectedCustomerId(id); setAddingCustomer(false); go("service")`, also used by the list and by `onUse`. `busy={addCustomer.isPending}`.
- [ ] **Step 4: PASS**, and `tests/unit/owner-appointment-form-*.test.ts` stay green.
- [ ] **Step 5: Commit** — `feat(owner): a new customer without leaving the booking`

---

### Task 5: Owner booking with nothing to book

**Files:**
- Modify: `app/(owner)/appointment-form.tsx`, locales (`owner.appointmentForm.noServices` "Nenhum profissional tem serviços para agendar." / "No professional has services to book." / "Ningún profesional tiene servicios para agendar."; `assignServices` "Atribuir serviços" / "Assign services" / "Asignar servicios")
- Test: `tests/unit/owner-appointment-form-steps.test.ts` (extend)

- [ ] **Step 1: Failing tests:** with `listOwnerProfessionalServices` returning `[]` the message shows at the start, no customer search, and `owner-assign-services` calls `router.push("/professionals")`; a service offered only by an inactive professional is not listed (characterisation of today's filter, expected to pass).
- [ ] **Step 2: Run, the first fails.**
- [ ] **Step 3: Implement:** `const nothingToBook = catalog.data !== undefined && choices.length === 0;` — when true render only the header (title `owner.agenda.newAppointment`, `onBack={back}`), `EmptyState` and the button, instead of the step bar and steps.
- [ ] **Step 4: PASS.**
- [ ] **Step 5: Commit** — `feat(owner): say why the booking has nothing to offer`

---

### Task 6: The customer form's hint and fresh start

**Files:**
- Modify: `app/(owner)/customer-form.tsx`, locales (`owner.customers.noEmailHint`, D3 default "Sem email, o cliente não verá os agendamentos no app." / "Without an e-mail the customer will not see their appointments in the app." / "Sin correo, el cliente no verá sus citas en la app.")
- Test: `tests/unit/owner-customer-form-duplicate.test.ts` (extend; `useFocusEffect` mock that records callbacks, as `package-sell-flow.test.ts`)

- [ ] **Step 1: Failing tests:** the hint `customer-no-email` shows with a name and no e-mail and goes away with one; after the focus callback runs again, name, e-mail and phone are empty and no warning is open.
- [ ] **Step 2: Run, fail.**
- [ ] **Step 3: Implement:** rename the current component to `CustomerForm`; the default export is `const { generation } = useFreshOnFocus(); return <CustomerForm key={generation} />;` (as `professional-new`). Add the hint under the phone field.
- [ ] **Step 4: PASS.**
- [ ] **Step 5: Commit** — `fix(owner): the customer form starts fresh and warns about a missing e-mail`

---

### Task 7: Playwright

**Files:**
- Modify: `tests/e2e/owner-appointment-form.web.spec.ts`

- [ ] **Step 1: Add** (mocking `rpc/find_customers_by_name` and `rpc/owner_find_or_create_customer`, and returning the new customer from `/customers` after creation): the owner books a new name-only customer end to end (payloads checked, "Appointment created."); the warning offers "Use this customer" and books that id without creating; with no professional services the message and "Assign services" show and open `/professionals`.
- [ ] **Step 2: Run the full suite** as CI does (see Gates). Fix only specs that assert the old behaviour.
- [ ] **Step 3: Commit** — `test(e2e): the owner books a name-only customer`

---

## Gates (after the last commit)

```bash
npx tsc --noEmit
npx eslint .
npx jest
```
- pgTAP: `npm run test:db`, then the same DB with main's test files (`git archive origin/main supabase/tests` into the scratchpad; `npx supabase test db <dir>`): the failing file and test numbers must match, except `017` test 1 (old assertion) and the new `079`. A clean database (schema dump + `btree_gist`, `pgcrypto`, `uuid-ossp`, `unaccent` + `seed.sql`, grep `^\s*not ok|ERROR`) must show only 014, 019, 050, 065, 070.
- Playwright via static export, `.env.local` moved aside and restored, no `PLAYWRIGHT_TEST_BASE_URL`: `CI=1 npm run e2e:export`, `node scripts/serve-web-static.mjs .e2e-dist 4173`, `npx playwright test`; then delete `.e2e-dist`. The whole suite green.
- Phone only (the user): the warning window and the new section with the keyboard open, on Android.

## Self-review

- Spec coverage: §1 (WIP + T1, T6), §2 (T1, T2, T3, T4), §3 (WIP + T1, T3), §4 staff (WIP), §4 owner (T5), "What was checked" (T1 reminder assertion), tests (T1–T7).
- Names used across tasks: `find_customers_by_name`, `owner_find_or_create_customer`, `findCustomersByName`, `ownerFindOrCreateCustomer`, `CustomerNameMatch`, `NewCustomerForm`, `DuplicateCustomerDialog`.
- D1 changes only the `case` in T1 and its assertions; D2 only T4's layout; D3 only one string in T6.
