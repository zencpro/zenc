# Booking by the business: less friction (Block A, 2026-12-08)

Status: the user approved the design in chat on 2026-12-08. Revised the same day after checking it against the code (see "What was checked"). Three points wait for the user (marked **D1–D3**); each states the default the plan uses. Plan: `docs/superpowers/plans/2026-12-08-staff-booking-friction.md`. No implementation before the go.

## Why

The feedback came from a family business on the app: the mother is the owner and the stepfather is a professional. The owner books for walk-in and phone customers, and the app gets in the way:

- **Owner booking needs a registered customer.** `app/(owner)/appointment-form.tsx` only lists existing customers on its customer step. To book someone new, the owner has to leave, register the customer, and start over.
- **Registering needs e-mail or phone.** The owner customer form refuses a name-only customer:
  - `src/features/customers/validation.ts` refines "Provide an account, email, or phone for the customer.";
  - the DB check `customers_contact_present` (0007, widened in 0023 and 0031) only lets a name-only row through when `created_by_professional_id` is set. That is the professional flow, which already works name-only (pgTAP 018/024).
- **A professional with no services sees a blank screen.** In the staff booking (`ProfessionalBookFlow`) he went past the customer step and the service step rendered empty, with no explanation.

Every customer already has its own id. Two customers with the same name are two rows, so contact data is not needed to tell people apart.

## 1. Name-only customers, everywhere

- **DB (migration `0096`):** drop the `customers_contact_present` check. A customer needs only a non-blank `full_name`.
- **Kept:** e-mail and phone not blank when present; e-mail unique per shop; find-or-create by e-mail; anonymization.
- **App:** remove the refine from `customerSchema`; `canSubmitCustomerForm` needs only a name. The owner customer form saves with a name only.
- **No e-mail hint:** shown wherever the business types a new customer and the e-mail is empty.
  - Booking steps: the existing text, "Sem email, o cliente não verá este agendamento no app."
  - **D3** — customer form, where there is no appointment: default "Sem email, o cliente não verá os agendamentos no app."
- **Customer form starts fresh:** it is a hidden tab that stays mounted and keeps the typed values after saving, so the next "+" opens filled with the previous person. It restarts on every focus (`useFreshOnFocus`, as `professional-new` does).

## 2. New customer inside the owner booking

The owner appointment form's customer step gets a **"Novo cliente"** section with the same fields as the staff flow (name required; e-mail and phone optional; the hint). **Continuar** creates or reuses the customer, selects them and moves to the service step.

- **Placement (D2):** the owner's list shows every active customer of the shop (the staff list shows at most 8), so a section below it can be many screens away. Default: a **"Novo cliente"** button between the search field and the list; it opens the section in place of the list, and "Escolher da lista" brings the list back.
- **Creation goes through a new RPC**, `owner_find_or_create_customer(target_shop_id, target_name, target_email, target_phone)`, not a direct insert:
  - the staff flow's rules live in `professional_find_or_create_customer`, which refuses a caller who is not an active professional (an owner who does not serve gets `BOOKING_FORBIDDEN`);
  - those rules reuse the shop's customer with that e-mail **and link a confirmed customer account with that e-mail**. A direct insert cannot do the second part, and the account holder would not see the booking (the later claim in `ensure_my_customer` only runs while `app_settings.email_claim_enabled` is on, and it ships off);
  - both RPCs share one internal function, so the rules cannot drift;
  - an archived customer with that e-mail raises `CUSTOMER_UNAVAILABLE`, as for staff.
- The customer is created on Continuar, not at the end of the booking. A booking abandoned later leaves the customer registered.
- The booking catalogue and the customers list are refreshed, and the new customer is selected.
- The section is cleared when the form resets (it is a hidden tab).

## 3. Duplicate-name warning

**When:** a new customer is being created **without an e-mail** and the caller's shop already has an active, not anonymized customer with the same normalized name (case-insensitive, accent-insensitive, outer spaces trimmed, inner runs collapsed). With an e-mail there is no warning: the e-mail decides.

**Where:** staff "Novo cliente", owner booking "Novo cliente", owner customer form (create only).

**UI:** the project's floating window (centred card, X at the top right, tap outside closes).
- One match: "Já existe {nome}", the phone if any, **"Usar este cliente"**.
- Several: each listed with **"Usar este"**.
- Always **"Criar outro mesmo assim"**. Closing creates nothing.
- In the booking flows "Usar este cliente" selects that customer and moves on; in the customer form it opens that customer.
- A failed lookup does not block: the warning is advice.

**Backend:** `public.find_customers_by_name(target_name text) returns table (id uuid, full_name text, phone text)`.
- Security definer, fixed `search_path`, granted to `authenticated` only.
- The caller's own shop: the one they own, else the one where they are an active professional. Anyone else: `P0008 BOOKING_FORBIDDEN`.
- At most 5 rows, most recently created first.
- Normalization with `unaccent` (extension in the `extensions` schema).
- **D1 — which phone a professional sees.** Today a professional's search only returns customers they served or created (0032), and 0034 deliberately stops handing back another person's phone for a probed e-mail. This lookup would give name and phone of any customer of the shop to whoever types the exact name. Default: the **owner** gets the full phone; a **professional** gets the full phone for their own customers and only the last 4 digits ("•••• 0001") for the others.

## 4. Empty states in booking

**Staff booking (`ProfessionalBookFlow`).** The owner cannot reach it: `resolveAuthRedirect` sends an owner out of the `(professional)` group, so there is no owner variant.
- **No active professional service:** at the start, before the customer step: "Você ainda não tem serviços para agendar." and "Peça ao responsável pelo estabelecimento para atribuir seus serviços."
- **Services exist, none fits the tapped slot:** on the service step: "Nenhum serviço cabe neste horário antes do próximo agendamento." and **"Escolher outro horário"**, which drops the slot preset and keeps the customer: every service is listed again, and picking one continues to date and time. (The date step cannot come first: the times depend on the service.)

**Owner booking (`appointment-form.tsx`).**
- The service step already lists only services that an active professional offers (`choices` filters both), so the professional step is never empty: no change, only a test.
- **No service offered by any active professional:** at the start, before the customer step: "Nenhum profissional tem serviços para agendar." and **"Atribuir serviços"**, which opens Profissionais (`/professionals`); each profile there has "Serviços e preços". Back from there goes to Gestão, as from the menu.

**Strings:** pt, en, es.

## What was checked

- **Privacy export and anonymization:** both act on the signed-in account's own rows; a name-only customer has no account.
- **Reminders and notifications:** `enqueue_email_reminders` (0082) joins the customer's account, so a name-only customer never gets a job and `dispatch-notifications` never sees one. Push and inbox notifications go to the customer's `user_id` only.
- **Owner customers list and search:** show "sem e-mail · sem telefone" and search by name.
- **CSV:** there is no customers export; the revenue CSV only lists names of package buyers.
- **Monthly customers and recurrence conflicts:** work without contact; the WhatsApp action already says there is no phone.
- **Owner insert path:** `createCustomer` inserts directly; RLS `customers_insert_owner` allows the shop's owner.
- **`unaccent`:** available locally (1.1). It is in Supabase's standard extensions; not verified against the hosted projects from here. The deploy applies migrations to dev first.

## Out of scope

- Service categories (Block B), fixed salary (Block C), partners (Block D), merging duplicate customers.

## Tests

**pgTAP:**
- owner name-only insert; e-mail uniqueness per shop; staff find-or-create unchanged (018/024 stay green);
- `owner_find_or_create_customer`: name only; reuse by e-mail; links a confirmed account; archived e-mail refused; another shop's owner, a professional, a customer and anon refused;
- `find_customers_by_name`: normalization, own shop only, archived excluded, 5-row cap, phone masking (D1), customer and anon refused;
- `enqueue_email_reminders` queues nothing for a name-only customer;
- compare `npm run test:db` failures with main exactly.

**Jest:** name-only validation; owner booking "Novo cliente" (created and selected, e-mail reuse, warning, reset); warning in all three places; the empty states; the customer form restarting.

**Playwright:** the owner books a new name-only customer end to end; the warning offers "Usar este cliente"; a professional with no services sees the message at the start; the full suite stays green.

## Rollout

One PR from main with migration 0096. The user tests on the phone (owner and professional) before the merge. The deploy applies the migration to dev, then to prod after approval.
