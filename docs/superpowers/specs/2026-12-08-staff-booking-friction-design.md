# Booking by the business: less friction (Block A, 2026-12-08)

Status: design approved by the user in chat on 2026-12-08. This spec is waiting for the user's review. After that comes a plan via /writing-plans, and the worker implements by following the plan.

## Why

The feedback came from a family business on the app: the mother is the owner and the stepfather is a professional. The owner books for walk-in and phone customers, and the app gets in the way:

- **Owner booking needs a registered customer.** `app/(owner)/appointment-form.tsx` only lists existing customers on its customer step. To book someone new, the owner has to leave, register the customer, and start over.
- **Registering needs e-mail or phone.** The owner customer form refuses a name-only customer:
  - `src/features/customers/validation.ts` refines "Provide an account, email, or phone for the customer.";
  - the DB check `customers_contact_present` (0007, widened in 0031) only lets a name-only row through when `created_by_professional_id` is set. That is the professional flow, which already works name-only (pgTAP 018/024).
- **A professional with no services sees a blank screen.** The stepfather had no services assigned. In the staff booking (`src/features/appointments/professional-book/ProfessionalBookFlow.tsx`) he went past the customer step and the service step rendered empty, with no explanation.

Every customer already has its own id (uuid primary key). Two customers with the same name are two rows, so contact data is not needed to tell people apart.

## 1. Name-only customers, everywhere

- **DB (migration `0096`):** drop the `customers_contact_present` check. A customer needs only a non-blank `full_name`.
- **Kept as is:**
  - email and phone are not blank when present;
  - email is unique per shop;
  - find-or-create by e-mail in `professional_find_or_create_customer`;
  - anonymization (0023).
- **Check before dropping:**
  - privacy export and anonymization;
  - reminders: `dispatch-notifications` must skip a customer without e-mail and without an account, and must not error;
  - the owner customers list, search and CSV export;
  - monthly customers.
- **App:** remove the refine from `customerSchema`. The owner customer form (`app/(owner)/customer-form.tsx`) saves with a name only.
- **No e-mail:** the existing hint stays ("Sem email, o cliente não verá este agendamento no app."). It also shows in the owner flows when the e-mail is empty.

## 2. New customer inside the owner booking

The owner appointment form's customer step gets a **"Novo cliente"** section below the search and list, the same as the staff flow's `CustomerStep`:
- fields: name (required), e-mail and phone (optional);
- the no-e-mail hint;
- **Continuar** creates the customer and moves to the service step.

Creation rules:
- With an e-mail, it reuses the shop's customer with that e-mail, as the staff flow does. Otherwise it creates the customer.
- The customer is created when the owner taps Continuar on that step, not at the end of the booking. A booking abandoned later leaves the customer registered. That is acceptable: the owner meant to add that person.
- The customer list and catalog refresh so the new customer shows up as selected.

## 3. Duplicate-name warning

**When:** a new customer is being created **without an e-mail**, and the same shop already has an active customer with the same normalized name. Normalization:
- case-insensitive;
- accent-insensitive;
- leading and trailing spaces trimmed, internal runs of spaces collapsed.

**Where:**
- the staff `CustomerStep` ("Novo cliente");
- the owner appointment form ("Novo cliente", section 2);
- the owner customer form (create only, not edit).

**UI:**
- Before creating, show "Já existe {nome}", with the phone if there is one.
- Several matches are all listed, each with **"Usar este cliente"**.
- One **"Criar outro mesmo assim"** creates the new customer.
- In the booking flows, "Usar este cliente" selects that customer and moves on. In the customer form, it opens that customer.
- It can be inline under the form or the standard floating card (centred, X top right, tap outside closes, like AppointmentSheet). Pick whichever fits the step better and keep it the same in all three places.

**Backend:**
- New `public.find_customers_by_name(target_name text)` returns `(id uuid, full_name text, phone text)`.
- It is security definer with `set search_path`, granted to authenticated only.
- It is scoped to the caller's shop: an active professional of that shop or its owner. Anyone else gets the existing forbidden error.
- Active customers only, at most 5 rows.
- Normalization: `unaccent` if the extension is available on hosted Supabase (check `pg_extension` and the hosted list). Otherwise use an equivalent `translate` of the Portuguese accented letters. It must behave the same locally and hosted.

**With an e-mail:** no warning. The e-mail match decides, as today.

## 4. Empty states in booking

**Staff booking (`ProfessionalBookFlow`, books for the signed-in professional):**
- **No active professional service at all:** at the START of the flow, before the customer step, show "Você ainda não tem serviços para agendar." and "Peça ao responsável pelo estabelecimento para atribuir seus serviços."
  - The staff flow is not reachable by the owner role today, so it has no owner variant.
  - If the owner can reach it in some path, check that. In that case show the "Atribuir serviços" button described below for the owner.
- **Services exist, but none fits the tapped slot** (`slotPreset` with `fitsBefore` filtering everything out): on the service step, show "Nenhum serviço cabe neste horário antes do próximo agendamento." and a button that drops the slot preset and continues to the date step with the same customer.
  - If dropping the preset is not supported cleanly, go back to the agenda instead.
  - The plan states which option it uses.

**Owner booking (`appointment-form.tsx`):**
- The service step lists only services that some active professional offers, so the professional step is never empty.
- **No service offered by any active professional:** at the START, before the customer step, show "Nenhum profissional tem serviços para agendar." with a button **"Atribuir serviços"** that opens Profissionais (`/professionals`), where each profile has "Serviços e preços".

**Strings:** i18n in pt, en and es.

## Out of scope

- Service categories and how services are organized (Block B).
- Fixed salary (Block C).
- Partners (Block D).
- Merging duplicate customers after the fact.

## Tests

**pgTAP:**
- An owner creates a name-only customer, and the check is gone.
- E-mail uniqueness per shop and find-or-create by e-mail are unchanged.
- `find_customers_by_name`:
  - matches normalized names (case, accents, spaces);
  - returns active customers of the caller's shop only;
  - a professional of another shop and anon are denied;
  - returns at most 5 rows.
- Compare `npm run test:db` failures with main exactly.

**Jest:**
- `customerSchema` accepts a name only.
- Owner appointment form:
  - a new customer with a name only is created and selected;
  - with an e-mail, the existing customer is reused.
- Duplicate warning in all three places: use existing, create anyway, several matches, and no warning with an e-mail.
- Empty states:
  - staff with no services, at the start;
  - the staff no-fit message and its button;
  - owner with no offered services, at the start, and the button goes to `/professionals`.
- `dispatch-notifications` skips a customer with no e-mail and no account.

**Playwright:**
- The owner books a new name-only customer end to end.
- The duplicate warning offers "Usar este cliente".
- A professional with no services sees the message at the start.
- The full suite stays green; it runs in CI.

## Rollout

One PR from main, which needs migration 0096. The user tests on the phone (owner and professional) before the merge. The deploy applies the migration to dev, then to prod after approval.
