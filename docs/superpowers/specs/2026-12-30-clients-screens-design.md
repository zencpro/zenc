# Block 1 Design — Clients Screens (Owner & Professional)

Date: 2026-12-30
Status: reviewed by the orchestrator, waiting for the product owner. No code changed.
Scope: Owner and professional client list, new client, and client record screens.
Out of scope: Moving/rescheduling appointments, reminders, other confirmations, full booking-flow refactor, agenda redesign (only minimal link/preset wiring noted below).

---

## 1. Goal

Make client management look and work the same for both staff roles:
- Professional's list matches the owner's (`SearchInput` on top, filter chips below, `FabAdd` "+", new client on its own screen with in-memory prefill).
- Owner gets a full client record matching the professional's (`clients/[id].tsx`), covering the whole business, with `Edit` and `Activate`/`Deactivate` (confirmed via `ConfirmDialog`).
- Shared texts use one key per concept, PT `"e-mail"`, EN `"customer"`, and no `"barbearia"`/`"loja"`.

---

## 2. Decisions

1. **Reuse — record component vs new-client screen:**
   - **Record:** Extract one shared `src/features/customers/CustomerRecordView.tsx` used by both `app/(professional)/clients/[id].tsx` and new `app/(owner)/customer-detail.tsx`. Props/slots carry the role differences (`role: "owner" | "professional"`, `showProfessionalName`, `noteSlot`, `ownerActions`, `packageLinks`). **Saves ~120 lines** of duplicated layout and keeps both roles identical.
   - **New client:** Keep `app/(owner)/customer-form.tsx` for owner create + edit (it already handles edit, `ACCOUNT_OWNED`, phone refusal, and 6 test suites pin it). Add a thin `app/(professional)/clients/new.tsx` (~55 lines) wrapping `NewCustomerForm` inside a `Card` + `ScreenHeader`. Creating a separate `StaffNewCustomerScreen` would only save ~25 lines while risking unnecessary churn on `customer-form.tsx`.

2. **Database — new migration `0123_owner_customer_detail.sql`:**
   - Next free migration is `0123` (after `0122_people_search.sql`).
   - Add a **new RPC** `public.get_owner_customer(target_customer_id uuid) returns jsonb` instead of extending `get_my_customer`. Reasons: `get_my_customer` requires an active `professionals` row + `is_my_client` and returns `note`; a separate RPC makes it structurally impossible for the owner's payload to include a professional's private note or break `get_my_customer`'s contract/tests.
   - Security: `language plpgsql stable security definer set search_path = pg_catalog, public, pg_temp`. `revoke all ... from public, anon; grant execute ... to authenticated;`.
   - Authorization: fetch `cust` from `public.customers where id = target_customer_id`. Require `auth.uid() is not null` and `public.is_shop_owner(cust.shop_id)` (covers primary owner and all partners via `shop_members`, migration `0101_shop_members.sql`). If missing or unauthorized, raise `errcode = 'P0007', message = 'CUSTOMER_UNAVAILABLE'` so another business's owner, a professional, a customer, or `anon` cannot probe row existence.
   - Return shape (same shape `src/features/clients/api.ts` already maps, with no `note` field):
     - `customer`: `id`, `full_name`, `phone`, `email`, `has_account` (`user_id is not null`), `avatar_path` (`null` unless confirmed, enforced by trigger), `active`, `archived_at`, `confirmed_at`, `anonymized_at`.
     - `stats`: `visits`, `cancelled`, `no_show`, `last_visit_at`, `next_visit_at`, `favorite_service` across **all** professionals (`a.shop_id = cust.shop_id and a.customer_id = cust.id`).
     - `history`: latest 20 appointments (`order by a.starts_at desc, a.id desc limit 20`) with `id`, `starts_at`, `service_name` (`service_name_snapshot`), `status`, and `professional_name` (joined from `public.professionals pr on pr.id = a.professional_id and pr.shop_id = a.shop_id`).
   - Privacy guarantees: never queries `public.professional_customer_notes`; never joins `public.profiles` or `auth.users` (so an unconfirmed account's real name cannot leak — `customers.full_name` holds only what staff typed or `partial_name`, per `0117`/`0118`/`0119`); `a.shop_id = cust.shop_id` prevents cross-business reads.
   - **Deleted professionals:** the history now shows who served, and a deleted professional is stored as `'Barbeiro removido'`, which the app
     must never show (not every business is a barbershop). The same migration renames the stored rows to `'Profissional removido'` and
     replaces the latest definition of the function that writes it (last defined in `0117_customer_links.sql:1536`), changing only that
     text. `supabase/tests/084_account_deletion_both_sides.sql:47` changes with it.
   - Indexes: `appointments_customer_starts_at_idx (customer_id, starts_at)` (`0010_appointments_core.sql:64`) already covers this query. No new index needed.
   - Also add `anonymized_at` to `customerColumns` and `Customer`/`CustomerRow` in `src/features/customers/api.ts` and `types.ts` (needed by owner list and record).

3. **Packages inside the record (`ClientPackages`):**
   - `list_customer_packages(p_shop_id, p_status, p_customer_id)` and `can_view_customer_package` (`0089_package_reads.sql:11-15`) already allow `public.is_shop_owner(p_shop_id)`. **No database change needed.**
   - `useMyShop()` (`src/features/shops/my-shop.ts:20-25`) already works for both `owner` and `professional`.
   - Extend `ClientPackages` props: `detailPath: string`, `sellPath: string`, `canSell?: boolean` (false when customer is archived or anonymized).
   - Minimal wiring in `app/(owner)/package-sell.tsx`: read optional `?customerId`, look up the customer (from `get_owner_customer` or `owner-customers`), and pass `fixedCustomer` to `PackageSellFlow`.

4. **Booking from the owner's record:**
   - Pass `{ params: { customerId: id }, pathname: "/appointment-form" }` in the URL. IDs are already used in URLs across the app (`/customer-form?id=`, `/professional-book?customerId=`, `/package-detail?id=`); names, phones, and e-mails never are.
   - Minimal wiring in `app/(owner)/appointment-form.tsx`: read optional `customerId`, preselect it and start at step `"service"`. Do not refactor the rest of `appointment-form.tsx` in this block.

5. **Where else the record opens:**
   - `app/(owner)/agenda.tsx:237`: change `onOpenCustomer` from `pathname: "/customer-form"` to `pathname: "/customer-detail"` (same `params: { id: customerId }`).
   - `app/(owner)/customers.tsx`: whole card `Pressable` opens `/customer-detail?id=...`. Remove inline `Edit` and `Deactivate` buttons from the list (they move into `customer-detail.tsx`).
   - The owner's OWN agenda (`ProfessionalAgenda`, `mode="owner"`) has no "open customer" today (`onOpenCustomer` is undefined): it opens
     `/customer-detail` too, so both of the owner's agendas do the same.
   - Out of scope for Block 1: `monthly-customers.tsx` and `packages.tsx` sold rows (they have no customer link today).

6. **Routes, `parents.ts`, layouts, Back, hidden tabs, refresh:**
   - Add `app/(owner)/customer-detail.tsx` (`?id=<uuid>`). Declare `"customer-detail"` in `MANAGE_SCREENS` in `app/(owner)/_layout.tsx:14`.
   - Add `app/(professional)/clients/new.tsx`. Already inside `app/(professional)/clients/_layout.tsx` (Stack).
   - `src/lib/navigation/parents.ts`:
     - `"/customer-detail": "/customers"` (note: Back from agenda sheet uses history/fallback `/customers`).
     - `"/customer-form": (params) => (text(params.from) === "detail" && text(params.id) ? `/customer-detail?id=${text(params.id)}` : "/customers")`.
     - `"/clients/new": "/clients"`.
   - Hidden tabs staying mounted:
     - `customer-detail.tsx` keys its inner body on `id` so switching from customer A to B never flashes A's data.
     - `appointment-form.tsx` should use `useFreshOnFocus` only if needed when preset `customerId` changes; key its inner flow on `${generation}-${customerId ?? ""}` so stale state cannot leak between customers.
     - `clients/new.tsx` sits in a Stack (unmounts on Back). It reads `peekNewCustomerPrefill()` and clears via `queueMicrotask(() => clearNewCustomerPrefill(prefill))` (same StrictMode guard as `customer-form.tsx:86-96`).
   - Browser refresh: `/customer-detail?id=<uuid>` and `/clients/<uuid>` reload cleanly because only the UUID is in the URL. Refreshing `/clients/new` opens an empty form (no personal data in the URL).
   - Owner `customer-form.tsx` save target: create stays `/customers?saved=1` (preserves existing toast flow); edit opened with `from=detail` returns to `/customer-detail?id=...` with a success toast.

7. **Anonymized/deleted accounts and archived customers:**
   - **Professional (`is_my_client`, `0037_professional_clients.sql:23-24`):** sees only `active and anonymized_at is null`. Archived and deleted accounts stay hidden from `clients/index.tsx` and return `CUSTOMER_UNAVAILABLE` on `clients/[id].tsx`: an `EmptyState` ("not found"). Trying again cannot help, so `ErrorRetry` is only for
     a failed request. The same on the owner's record.
   - **Owner (`listOwnerCustomers` + `get_owner_customer`):**
     - **Active:** full record and actions.
     - **Archived (`!active && !anonymizedAt`):** shown in list with `(archived)` label; record shows archived status, stats, history, packages; hides **Book** and **Sell package**; keeps **Edit** (unless `confirmedAt`) and **Activate** (with `ConfirmDialog`).
     - **Anonymized (`anonymizedAt !== null`):** shown in list as `"Cliente removido"` with `(removed)` badge (`phone`/`email` are `null`); record is **read-only** (stats, history, packages stay for accounting); hides WhatsApp/call, Book, Sell package, Edit, and Activate/Deactivate (cannot reactivate a deleted account).

---

## 3. Screens (block order top to bottom)

### `app/(professional)/clients/index.tsx` (Tab root)
1. Loose header `Text` (`text-3xl`, `"Clientes"` / `"Customers"`) — no back arrow.
2. `SearchInput` (debounced 300ms, value preserved when returning from `new` or `[id]`).
3. Filter row: `All` / `Lapsed` buttons (value preserved on return).
4. States: `SkeletonBlock` (loading), `ErrorRetry` (load error), `EmptyState` (`empty` / `emptyLapsed` / `emptySearch`).
5. Customer cards (`Pressable` → `/clients/[id]`, same content as today).
6. `Load more` button when `hasNextPage`.
7. `FabAdd` "+" pinned bottom-right (`contentContainerStyle={{ paddingBottom: 96 }}`): saves `search.trim() ? prefillFrom(search) : null` via `setNewCustomerPrefill` and pushes `/clients/new`.

### `app/(professional)/clients/new.tsx` (New Stack screen)
1. `ScreenHeader` with back arrow, title `"Novo cliente"` / `"New customer"`.
2. White `Card` wrapping `NewCustomerForm` (phone lookup first, name, e-mail, no-email hint, duplicate-name dialog, Continue).
3. `Toast` for save errors (and shared-phone note if `isPhoneRefusal`).
4. On save: invalidate `["my-clients"]`, `router.replace(\`/clients/${created.id}\`)`. On Back: return to `/clients` with search/filter intact.

### `app/(owner)/customers.tsx`
1. `ScreenHeader` with back arrow, title `"Clientes"` / `"Customers"`.
2. `SearchInput` (clear button `X`, value kept on return).
3. States: `SkeletonBlock` (loading), `ErrorRetry` (load error), `EmptyState` (`noShop`, `empty` when 0 customers total, `noCustomerMatch` when search yields 0).
4. Customer cards (`Pressable` → `/customer-detail?id=...`): `Avatar`, name + `(archived)` / `(removed)` suffix, `email · phone` (or `"sem e-mail"` / `"sem telefone"`). No inline Edit/Deactivate buttons.
5. `Toast` for `?saved=1` and status feedback.
6. `FabAdd` "+" (`paddingBottom: 96`): calls `setNewCustomerPrefill` and pushes `/customer-form`.

### `app/(owner)/customer-detail.tsx` & `app/(professional)/clients/[id].tsx` (via `CustomerRecordView`)
1. `ScreenHeader` with back arrow, title = customer name (fallback: `"Clientes"` / `"Customers"`).
2. States: `SkeletonBlock` (loading), `ErrorRetry` (load error), `EmptyState` (not found / unavailable).
3. Header block: `Avatar` (size 72), `WarningMark` (link warning), link mark text, status caption (`noAccount`, archived, anonymized).
4. Contact row (hidden if anonymized): `WhatsApp` and `Call` `ContactLink`s + `"sem telefone"` hint if no phone.
5. Primary CTA (active only): `Book` button (`/appointment-form?customerId=` for owner; `/professional-book?customerId=` for pro).
6. `ClientPackages` (`canSell = active && !anonymized`; owner links to `/package-detail` & `/package-sell`, pro links to `/professional-package-detail` & `/professional-package-sell`).
7. Stats grid (4 `StatTile`s): Visits, Cancelled, No-show, Favourite service.
8. Last visit & Next appointment `Card` (`variant="outlined"`).
9. Recent history `Card` (`variant="outlined"`, inner scroll `maxHeight: 260`): service name, date, `professionalName` (owner only), `StatusBadge`.
10. Role-only bottom block:
    - **Professional:** Private note (`Input` multiline, hint `"Só você vê isto."`, `Save note` button).
    - **Owner:** `Edit` button (hidden if anonymized; opens `/customer-form?id=...&from=detail`) + `Deactivate`/`Activate` button (hidden if anonymized; opens `ConfirmDialog`). **No note section and no mention that notes exist.**
11. `Toast` for feedback.

---

## 4. Data

| File / Migration | Change |
| --- | --- |
| `supabase/migrations/0123_owner_customer_detail.sql` | Create `public.get_owner_customer(target_customer_id uuid) returns jsonb`, grant to `authenticated` only. |
| `src/features/clients/api.ts` | Add `OwnerClientDetail` (same shape without `note`, adds `professionalName?` on history items and `active`/`archivedAt`/`confirmedAt`/`anonymizedAt` on `customer`) and `getOwnerClient(supabase, customerId)`. |
| `src/features/customers/types.ts` | Add `anonymizedAt?: string | null` to `Customer`, `anonymized_at?: string | null` to `CustomerRow`. |
| `src/features/customers/api.ts` | Add `anonymized_at` to `customerColumns` and map `anonymizedAt` in `toCustomer`. |
| `src/features/customers/CustomerRecordView.tsx` | New shared view used by both record screens. |
| `src/features/packages/ClientPackages.tsx` | Add `detailPath`, `sellPath`, `canSell` props. |
| `app/(owner)/package-sell.tsx` | Accept optional `?customerId`, pass `fixedCustomer` to `PackageSellFlow`. |
| `app/(owner)/appointment-form.tsx` | Accept optional `?customerId`, start at `"service"` with that customer picked. |

---

## 5. Texts (key → pt / en / es)

Keep existing keys where wording already matches; unify or fix the ones below:

| Key | pt | en | es |
| --- | --- | --- | --- |
| `customers.title` (replaces `owner.customers.title` `"Owner customers"` and `professional.clients.title` `"Clients"`) | Clientes | Customers | Clientes |
| `customers.searchLabel` (shared by both lists) | Buscar clientes | Search customers | Buscar clientes |
| `customers.add` (shared by FabAdd & `clients/new` title) | Novo cliente | New customer | Nuevo cliente |
| `customers.empty` (owner list when 0 rows) | Nenhum cliente cadastrado ainda. | No customers yet. | Aún no hay clientes. |
| `customers.removed` (anonymized badge) | (removido) | (removed) | (eliminado) |
| `customers.archivedBadge` (uses `common.archived`) | (arquivado) | (archived) | (archivado) |
| `customers.deactivateTitle` / `activateTitle` | Desativar cliente? / Reativar cliente? | Deactivate customer? / Reactivate customer? | ¿Desactivar cliente? / ¿Reactivar cliente? |
| `customers.deactivateBody` | Ele deixa de aparecer para novos agendamentos. O histórico fica salvo. | They will no longer appear for new bookings. History is kept. | Dejará de aparecer para nuevas citas. El historial se conserva. |
| `customers.activateBody` | Ele volta a aparecer para novos agendamentos. | They will appear again for new bookings. | Volverá a aparecer para nuevas citas. |
| `customers.noEmailHint` (reused by `NewCustomerForm` — fixes `"email"` → `"e-mail"` and adds phone matching) | Sem e-mail, o cliente só vê os agendamentos no app se a conta dele tiver o mesmo celular. | Without an e-mail, the customer only sees the appointments in the app if their account has the same phone number. | Sin correo electrónico, el cliente solo ve las citas en la app si su cuenta tiene el mismo teléfono. |
| `professional.clients.*` EN strings | (keep PT meaning) | Replace `"client"`/`"Client"` with `"customer"`/`"Customer"` | (keep ES `"cliente"`) |
| `packages.clientTitle` / `packages.clientEmpty` | Pacotes do cliente / Nenhum pacote vendido para este cliente. | Customer packages / No packages sold to this customer yet. | Paquetes del cliente / Ningún paquete vendido a este cliente. |
| `errors.codes.CUSTOMER_EMAIL_INVALID` | Informe um e-mail válido ou deixe em branco. | Enter a valid email or leave it blank. | Introduce un correo válido o déjalo en blanco. |
| `professional.agenda.bookEmail` | E-mail (opcional) | Email (optional) | Correo electrónico (opcional) |

No string in this block uses `"barbearia"`, `"barber"`, or `"loja"`.

---

## 6. Tests

### Existing tests to update
- `tests/unit/customer-search-prefill.test.ts` (lines 106–144): update pro tests to press `fab-add`, assert `router.push("/clients/new")`, mount `clients/new.tsx`, and verify in-memory prefill + clearing.
- `tests/unit/staff-customer-field.test.ts` (lines 368–370): move inline pro new-client assertion to `clients/new.tsx`.
- `tests/e2e/professional-clients.web.spec.ts` (lines 64, 235–236): heading `"Clients"` → `"Customers"`; click `fab-add`, assert URL `/clients/new`, no personal data in URL, verify prefill.
- `tests/e2e/owner-customers.web.spec.ts` (lines 125–137): edit/deactivate moved from list row to `/customer-detail?id=...` with `ConfirmDialog`; assert row click opens detail.
- `tests/e2e/owner-agenda.web.spec.ts` (line 158): agenda sheet now navigates to `/customer-detail?id=...` instead of `/customer-form?id=...`.
- `tests/unit/zenc-links-staff.test.ts` (line 37): update key if `owner.customers.noEmailHint` moves to `customers.noEmailHint`.
- `tests/unit/professional-book-customer-step.test.ts` (lines 25–29) and `tests/e2e/professional-booking.web.spec.ts` (line 92): verify shared hint wording.
- `tests/unit/route-parents-coverage.test.ts`: automatically verifies `/customer-detail` and `/clients/new` are in `src/lib/navigation/parents.ts`.
- `tests/unit/owner-layout-declares-screens.test.ts`: verifies `"customer-detail"` is in `app/(owner)/_layout.tsx`.
- `tests/unit/locale-parity.test.ts`: verifies all new/changed keys match across `pt.ts`, `en.ts`, and `es.ts`.

### New tests
- **pgTAP `supabase/tests/112_owner_customer_detail.sql`** (next free after `111_people_search.sql`):
  - Owner and partner of the shop receive stats across **all** professionals, history with `professional_name`, `active`/`archived_at`/`anonymized_at`, and **no `note` key** even when a professional note exists.
  - Unconfirmed account's real name is never returned (only typed/partial name, `avatar_path` is `null`).
  - Archived and anonymized customers remain readable by owner with correct flags.
  - Another business's owner, a professional, a customer, and `anon` all get denied (`P0007` or execute denied for `anon`).
  - History is capped at 20 rows ordered newest first.
- **Unit (`tests/unit/customer-record-view.test.ts`):** owner mode shows `professionalName`, `Edit`, and `ConfirmDialog` on deactivate, hides note; pro mode shows note, hides owner actions; anonymized hides contact/book/edit/toggle/sell.
- **Playwright:**
  - Owner list → row click → `/customer-detail?id=...` → packages, stats, history with pro name, no note text anywhere, deactivate via `ConfirmDialog`, edit via `customer-form?id=...&from=detail`, book opens `/appointment-form?customerId=...`.
  - Pro list → search + lapsed filter → `fab-add` → `/clients/new` (no name/phone/e-mail in URL) → save opens `/clients/<id>` → Back keeps search and filter.
  - Hard browser refresh on `/customer-detail?id=...` and `/clients/<id>`.

---

## 7. Risks

- **Stale hidden-tab state (owner):** `customer-detail.tsx` stays mounted; keying by `id` prevents flashing the previous customer. `appointment-form.tsx` must also key on `${generation}-${customerId ?? ""}`.
- **ConfirmDialog on owner deactivate:** accidental regression if `owner-customers.web.spec.ts` clicks only once; update the test alongside the code.
- **Cross-block touch:** adding optional `customerId` handling to `owner/appointment-form.tsx` and `owner/package-sell.tsx` is minimal wiring only — keep changes surgical and test them.
- **One more tap for the owner:** Edit and Deactivate leave the list for the record. Accepted: the row is the way in, as for the professional,
  and Deactivate gains a confirmation.
- **Search kept on return (pro):** `clients/index.tsx` stays mounted under `clients/_layout.tsx` Stack, so `useState` for `search` and `onlyLapsed` persists naturally; confirm on both native and web.

---

## 8. Manual Test Checklist (Phone & PC, both roles)

**Professional**
1. Open Clients tab: confirm loose title, `SearchInput` on top, `All`/`Lapsed` chips below, `+` button at bottom-right, no inline form.
2. Scroll a long list to the end: confirm the last card is not covered by the `+` button.
3. Type a phone number that does not exist, tap `+`: confirm `/clients/new` opens with back arrow, title, white card, prefilled phone, and **no phone/name/e-mail in the URL**.
4. Tap Back: confirm you return to Clients with the search text and filter still set.
5. Type a name, tap `+`, save: confirm it opens the new client's record (`/clients/<id>`).
6. Refresh the browser on `/clients/<id>`: confirm the record loads again.
7. Trigger a network error on Clients: confirm `ErrorRetry` appears and tapping Retry reloads the list.

**Owner**
8. Open Customers: confirm `Customers` title (EN) / `Clientes` (PT), empty state when shop has 0 customers, `ErrorRetry` on error, no inline Edit/Deactivate buttons.
9. Tap a customer row: confirm `/customer-detail?id=...` opens with photo, links/warnings, WhatsApp/Call, Book, Packages (with Sell package), 4 stats across all professionals, last/next visit, history showing who served, and **no private note** (even if a pro saved one).
10. Tap `Edit`, save: confirm you return to the record with updated data.
11. Tap `Deactivate`: confirm `ConfirmDialog` appears; cancel leaves customer active; confirm archives customer and hides Book / Sell package.
12. Open an anonymized (`Cliente removido`) customer: confirm it is read-only (no WhatsApp/Call, Book, Sell package, Edit, or Activate/Deactivate).
13. Tap a customer in the sheet of both agendas ("Loja" and "Minha agenda"): confirm it opens `/customer-detail?id=...` (not the edit form).
14. Tap `Book` and `Sell package` from an active customer record: confirm the customer is already selected.
15. Refresh the browser on `/customer-detail?id=...`: confirm the record reloads cleanly.
