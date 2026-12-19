# Part 2: Cliente Zenc

Part of [the Zenc hub spec](../2026-12-17-hub-design.md).

**Principle:** the customer belongs to Zenc, never to a shop. Their profile and functions work Zenc-wide; shops serve Zenc customers.

## Decided

- Agenda, plans, packages and profile show **all** businesses, with the business name on each item, identical on the hub and on any shop address.
- Name, phone and photo live only on the Zenc account and only the customer changes them. Shops read them once the link is confirmed (below). The owner cannot edit them for a customer with an account.
- A `customers` row is the shop's record of the relationship: history, notes, active or archived, plans and packages sold there. Customers without an account stay as today (registered and edited by the shop) and join an account that matches their e-mail or phone (below).
- Visiting a shop creates no row. It is created at the first booking or purchase.
- The phone is optional and unique per account; a taken number gets a clear message. Records without an account are outside this rule.
- Staff (owner and professional) use one field in the customer step: empty shows the shop's recent customers; a partial name, phone or e-mail searches only the shop's own customers with today's visibility; a **full** phone or e-mail with no match in the shop searches all Zenc accounts; otherwise "Novo cliente". The Zenc-wide match shows only a partial name ("Marina A.") and that an account exists. No browsing, no name search across shops, rate-limited.
- A record without account joins a Zenc account **directly**: no question, no pending state.
  - Staff find the account by full phone or e-mail and check the partial name; the booking or sale links the shop's record at once, the item appears in the customer's app and they are told "<estabelecimento> agendou um horário para você".
  - The same for a record without account whose phone or e-mail matches an account, however staff picked it. Staff see the account's partial name before booking, so a mismatch can be noticed.
  - Someone who creates the account later joins the records that match their confirmed e-mail **or only their phone**, and the app says "Encontramos agendamentos para você".
- Until the link is confirmed, the shop's record keeps what staff typed and shows only the partial name: no full name, phone or photo. What confirms it depends on how it was made ("Confirmed links").
- On an automatic phone-only join the customer sees the shop's items but cannot change them in the app until a visit they booked themselves is completed.
- The shop gets no notification about any of this.
- A phone-only match shows only what is ahead or still active; the older history stays with the shop. An e-mail match shows everything.
- Lookup is exact only, shows a partial name, is limited to 30 an hour and 100 a day per shop with a visible message, the phone is unique, and support can release a number.

Decided by the user later (2026-12-18): **the automatic phone join applies to every account**, existing ones included, with a confirmed e-mail; the migration itself joins nothing. Refused phone attempts count towards the change limit. A phone-only record does not merge into a record of the account that has no completed visit the account booked (it would lift the restrictions).

## What the code does today

| Fact | Where |
| --- | --- |
| 47 functions mention `customers`; 15 read a customer's name or phone | counted on the local database |
| Five tables point at `customers`: `appointments`, `recurrence_series`, `recurrence_requests`, `customer_packages` (restrict) and `professional_customer_notes` (cascade) | foreign keys |
| The owner writes `customers` directly, name and phone included, also for linked rows | `src/features/customers/api.ts` `updateCustomer`; `app/(owner)/customer-form.tsx:68` |
| Entering a shop signed in creates the row | `app/(customer)/_layout.tsx:25` |
| The review cannot confirm without a row | `app/(customer)/(tabs)/book/review.tsx:62-68,152` |
| Claiming walk-in records by e-mail and recording signup consents happen only inside `ensure_my_customer` | latest in `0080` |
| Staff typing the e-mail of a confirmed account links the row to it **at once** | `0096_name_only_customers.sql:85-90` |
| Listing active packages requires already being a customer of the shop | `0086_package_catalogue.sql:156` (`is_shop_customer`) |
| Lists are asked per shop: appointments, packages, plan requests, notifications | `lifecycle.ts:71`, `use-my-packages.ts:10-12`, `me/recurrence.tsx:76-78`, `inbox-api.ts:54,83` |
| Rescheduling and booking take window, self-booking and theme from the shop of the address | `availability/booking-window.ts:8`, `RescheduleFlow.tsx:63` |
| `appointments` RLS already lets a customer read their rows in every shop | `appointments_select_self` |
| The merge of a walk-in record into the account's record moves appointments, plans and notes, but **not** `customer_packages` or `recurrence_requests`, and then deletes the record: with either of them the delete is refused. Rare today, ordinary after this part | `ensure_my_customer`, latest definition |
| A customer can cancel or move every appointment of a linked record, whoever created it | `cancel_appointment`, `reschedule_appointment` |
| `update_my_profile` raises `CUSTOMER_UNAVAILABLE` with no row; the phone lives only in `customers` | `0078_update_my_profile_void.sql:34` |
| The server keeps a typed `+55` in staff-entered phones; the app strips it | `find_or_create_customer_internal` vs `src/features/account/phone.ts:6` |

## Data model

**Recommendation: keep `customers.full_name` and `customers.phone`, as copies the database keeps in sync for linked rows.**

Removing them for linked rows would change the 15 functions that read them, the direct selects of the owner's customer list, the accent-insensitive name match and the professional's search, and leave two ways to read a name (account or walk-in) everywhere. With synced copies every read stays as it is, and the account is still the only place a linked customer's data can be written:

- `profiles.phone` (new), normalised, with `unique (phone) where phone is not null`.
- A trigger on `profiles` (name, phone, avatar) copies the values to every **confirmed** `customers` row of the account (see "Confirmed links").
- A `before insert or update` trigger on `customers`: on a confirmed link the copies come from the account, whatever was sent, and a direct write by `authenticated` that changes name, phone or e-mail raises `ACCOUNT_OWNED`. An unconfirmed link stays editable by the shop. When `user_id` is cleared (account deletion) it does nothing.
- `customers.avatar_path` (new, same rule) so shops can show the photo; used on the customer's detail screens only.
- The five referring tables do not change.

The owner's customer form shows name and phone of a confirmed customer read-only, with "o cliente altera esses dados na conta Zenc".

`profiles` stays readable only by its owner: shops see the copies, and only for their own customers, which is what the privacy policy already says.

## Phone normalisation

One SQL function `normalize_br_phone(text)`, used by every write and lookup, and the same rule in `phone.ts`:

1. Keep digits; drop the long-distance `0` (and carrier code) and a leading `55` when the number has more than 11 digits (as `phone.ts` does today).
2. Ten digits whose third digit is 6 to 9 is an old mobile: insert the `9`.
3. Valid: 11 digits with area 11 to 99 and third digit 9, or 10 digits with third digit 2 to 5 (landline). Stored without `+55`.

An account phone must be valid Brazilian; other numbers are refused with "Informe DDD + número". Records without an account are normalised when they can be and left as typed when not.

## Migrating existing data

- Several phones across shops for one account: the most recently updated row wins (after normalisation). Every replaced value goes to a `customer_phone_history` table first, so nothing is lost silently.
- The same number on two accounts: **neither gets it**. Their rows keep what they have, the pair is logged in the same table, and each account is asked for its phone on the account screen; the first to save it takes it. Picking a winner automatically would hand one person the other's lookups.
- An account with no phone on any row takes the signup metadata phone if it is free.
- The migration writes only non-empty values; it never clears a row's phone.

When a record joins an account: the account's phone wins; if the account has none and the record's is free, the account takes it.

## Visiting and booking

- `CustomerLayout` stops calling `ensure_my_customer` on arrival. Push registration depends on the profile instead.
- The app calls it right before the first action that needs a row: confirming a booking, requesting a package or a plan.
- `list_active_packages` no longer requires a row (any signed-in account).
- `handle_new_auth_user` copies the signup phone to the profile when it is valid and free.
- A taken phone is refused on the signup form itself (decision E): `signup_phone_available`, called once on submit and only with a phone; 20 checks an hour per address and 100 in all, counted per clock hour with a keyed hash of the address, kept 7 days (`signup_phone_checks`, readable by `service_role` to see abuse). The trigger and the unique index still settle two signups at once.

## The customer's screens, Zenc-wide

- Agenda, Início's next appointment and history: drop the shop filter, join `shops(name, slug)`, show the name on each card.
- Packages: `list_customer_packages` accepts a null shop for the caller's own and returns the shop's name. Plans: `list_my_recurrence_series` already spans shops; `list_my_recurrence_requests` gets the same treatment.
- Notifications and the bell: no shop filter for customers (`count_unread_notifications` already accepts null).
- Account and profile: name, phone and photo from the profile; no `listMyCustomers` (`account.tsx:37`, `profile.tsx:22`). `update_my_profile` writes the profile and no longer needs a row.

**Actions belong to a business.** Cancel works anywhere (the RPC needs only the appointment). Reschedule, booking a package item, and asking for a plan or a package depend on that shop's window, hours, self-booking and theme, so from another address they **open on the business's own subdomain** (the session is shared). Recommended over loading a second shop into the current page. Asking for a new plan or package starts on a shop's pages only.

## Staff: one customer field

- `search_shop_customers(term)` for owner and professional: empty returns recent ones; otherwise today's matching and visibility. It replaces the client-side filtering of the owner's full list in the customer step.
- When the term is a valid full phone or e-mail and nothing matched in what the caller can see, `find_zenc_account(term)`:
  - If the account already has a row in this shop (served by a colleague, so hidden from this professional), it returns that row.
  - If a record without account in the shop has that phone or e-mail, it returns that record.
  - Otherwise it returns only the partial name. Picking it registers a record holding the partial name and the term the staff typed; the booking links it. Never `user_id`, the other contact or the photo.
- **Preview for records without account.** Picking one (from the recent list, a partial name, or "Novo cliente") whose phone or e-mail matches an account shows that account's partial name ("Conta Zenc: Marina A.") before the booking. It answers the same question as a lookup, so it **counts in the same limit**; otherwise typing numbers into new records would get names without any limit.
- Rate limit, in a table of lookups (shop, staff user, hash of the term, found, time): 30 an hour and 100 a day per shop. On reaching it the field says "Limite de buscas na Zenc atingido. Cadastre o cliente manualmente.", "Novo cliente" keeps working, and no preview is shown. Bookings still link.

**Changes by the user (2026-12-19), from testing:**
- **Phone first.** The field invites the number; staff do not type a name to find someone. On a full number or e-mail: the shop's own customer with it, else the partial name with "já tem conta", else "Novo cliente" with the number filled in. The same in Gerenciar > Clientes > Novo.
- **A record made by picking a Zenc match** holds the partial name and the typed number; its join counts as checked.
- **Name guard.** A number-only join that nobody checked (staff booking on an old record, sign-in, phone change) happens only when the typed name and the account's name share a name. Otherwise nothing happens: no question, no notice. Confirmed e-mail and checked joins ignore names.
- **Release:** 2b-1/2b-2 (PR #158) go to production only together with 2b-3, or after it.
- **One acceptance:** the legal version 2026-12-18 covers #158 and 2b-3 (released together). A daily job (`purge_contact_logs`) keeps the periods the policy states: lookups 30 days, shown names 1 day, signup counts 7.

## Linking a record to an account

**Where it happens: in the database**, so it does not depend on the screen or on how staff picked the record.

- **At a booking, sale or plan made by staff** on a row with `user_id` null whose normalised phone equals a `profiles.phone`, or whose e-mail equals a confirmed customer account's e-mail: the row is linked *before* the appointment's notification triggers run, so the customer gets one notice. If phone and e-mail point at two accounts, the e-mail wins (it is verified).
- **`claim_my_records()`**, called at sign-in and after the account's phone changes: links, in every shop, the rows without account that match the account's confirmed e-mail or phone, records the signup consents, and answers how many so the app can say "Encontramos agendamentos para você". Phone matches need a **confirmed e-mail** on the account (the same `email_claim_enabled` flag that guards e-mail matches today).
- A failure to link never fails a booking.
- If the account already has a row in that shop, the two merge, moving **all five** referring tables (today's merge misses packages and plan requests).

**`customer_links`** is the only new table: shop, customer row, account, matched by `email | phone`, linked at, whether staff checked the partial name, confirmed at, **the name, phone and e-mail the shop had typed**, ended at and why. It serves: knowing whether the link is confirmed or restricted, restoring the shop's record on unlink, and never linking that shop and account again automatically once refused.

**Older history (decided).** Phones are not verified.

- Matched by confirmed e-mail: the customer sees everything.
- Matched only by phone: the record's past appointments (ended or closed) and finished packages get `hidden_from_customer`; `appointments_select_self`, the package lists, `export_my_data` and Recentes leave them out. Future bookings, packages with sessions left and active plans show. The flag is per item, so it survives a merge. Support can show the rest.

### Confirmed links

Two kinds of link, two proofs:

| Link | Confirmed when |
| --- | --- |
| Staff-checked, or matched by confirmed e-mail | the customer books at that shop themselves, **or** a visit of the record is completed after the link |
| Automatic phone-only (below) | **only** when a visit **booked by that account** is completed. Booking alone does not, and neither does a visit the shop booked |

History completed before the link never counts. A row the customer created by booking is confirmed from the start.

**"Completed"** means `appointments.status = 'completed'`, which only staff set, from `scheduled` or `confirmed`. `cancelled` and `no_show` do not count. Nothing closes a booking by itself (no job does), so one nobody closes stays `scheduled` or `confirmed` and never confirms; the restriction then stays, with "Falar com a loja". The status functions do not check the time today, so the confirmation requires the start to be in the past when the status is set.

**"Booked by that account"** means a booking with source `customer` (a later move by staff does not change it), a package session the account booked, or an occurrence of a plan the account asked for.

Until confirmed:

- The shop's record keeps the name, phone and e-mail staff typed; staff screens add "Conta Zenc: Marina A.". No full name, phone or photo of the account reaches the shop.
- **The account's own bookings** show who is coming without touching the record: the agenda item, its detail and the staff notifications read "Agendado pela conta Marina A." next to the record's typed name. The contact is the record's phone, which is the number that matched. No photo. Computed when read, stored nowhere.
- The account sees the items, but not the shop's typed name or e-mail: its own rows of unconfirmed links are read through a function that omits them, and `export_my_data` omits them too.

On confirmation the account's name, phone and photo are copied to the record (the typed ones stay in `customer_links`).

If the shop corrects the phone or e-mail that matched on an unconfirmed record, the link ends (no block): that is how a shop acts on a wrong number.

### What an automatic phone-only join cannot do

It applies to a link that (a) matched by phone only and (b) nobody checked: made at sign-in or on a phone change, or at a booking where staff were not shown the partial name (lookup limit reached). "Checked" means the lookups log holds a lookup or preview of that number by that staff member shortly before the booking. A confirmed e-mail match or a checked link has no restriction.

Until the link is confirmed, on items the shop created (what the account booked itself is always its own to cancel and move):

| Action | Allowed |
| --- | --- |
| See appointments, plans, packages ahead or active | yes |
| Cancel or move an appointment (`cancel_appointment`, `reschedule_appointment`) | no |
| Use a package session (`book_package_item`): it spends what someone prepaid | no |
| Cancel or replace a plan (`request_series_cancellation`, `request_recurrence` with a replaced series) | no |
| Book, or ask for a new plan or package of their own | yes |

Enforced in those functions (`LINK_UNCONFIRMED`), not only on the screen. In their place the app offers **"Falar com a loja"**: WhatsApp, else the phone; a shop with neither (only old or cleared records, setup requires one) shows its address and "Fale com o estabelecimento".

The shop's bookings on these links never block account deletion (the account cannot cancel them): `prepare_account_deletion` unlinks and restores the record instead of writing "Cliente removido" over it, and moves what the account booked itself to an anonymised record. Its own future bookings block deletion as today, since it can cancel them.

### "Não reconheço" (customer)

A discreet action on an item staff created (appointment with source owner or professional, or a plan or package the customer did not request).

- **No activity of their own at that shop:** the whole record is unlinked, the typed name and contacts stay or come back, the bookings stay on the shop's agenda, and that shop and account are never linked automatically again. If the customer later books there themselves, they get a new record.
- **They have booked there themselves:** only the disputed item (with its plan or package) moves to a record without account; the rest stays and the link remains.
- **No notification to the shop.** The record and the appointment carry a small mark, "Telefone não reconhecido pelo cliente" ("Contato" when the match was by e-mail), seen when staff open them (`appointments.refused_at`, and the ended link).

### Accepted risk (user's decision, 2026-12-18)

A phone-only join is direct. Someone who signs up with another person's number, before that person has an account, sees where and when they will be. A one-time confirmation by the shop was recommended and declined. **Revisit when WhatsApp or SMS verification exists.** What limits it meanwhile: one account per number, a confirmed e-mail, the phone change limit, hidden history, no changes until confirmed.

**What still remains after the proof rule:**

- Staff learn that a number has an account by making a real booking on a record that carries it (the record then shows an account). Accepted (user, 2026-12-18); the lookup limit of 2b-3 does not cover this path.

- The wrong account sees where and when the person will be, including what the shop books for them later, and keeps seeing it until the shop corrects the number or support acts.
- It can book in its own name on that record (the shop sees "Agendado pela conta ..." with the partial name) and becomes confirmed if it attends and the visit is closed. That takes going to the shop.
- It also becomes confirmed if staff mark as completed a booking it made and did not attend, instead of "não compareceu".
- The person whose number it is finds it taken when they sign up, and needs support.

The change limit does not cover a **new** account, whose first number is free: the exposed people are exactly those who have no account yet.

## Someone else holding a number, and changing it

The message says "Este número já está em outra conta. Se ele é seu, fale com a Zenc" (contato@); support releases it with a service-role function that logs the release. No automatic takeover, no SMS yet.

Changing the phone now reveals bookings, so accepted changes are limited to **once a day and 3 times in 30 days**, counted in a log; support can lift it. The first phone ever set on an account is not counted. Clearing the number and setting another counts, or the limit could be walked around. A number another account holds is refused and **3 refusals a day** are allowed per account (user's decision, 2026-12-18); a refusal at signup does not count.

## Other functions and documents

- `find_or_create_customer_internal`: normalise the phone. Its immediate e-mail link now matches the design; it goes through the same linking function, so blocked pairs are respected.
- `sync_customer_email` can already hit the one-e-mail-per-shop index when a walk-in record holds the account's new address; merge or skip that record instead of failing the e-mail change.
- Duplicate-customer dialog: keeps the same-name check inside the shop; adds an exact-phone match inside the shop.
- Notifications: "<estabelecimento> agendou um horário para você" (to the customer only); appointment notices and e-mail reminders follow `customers.user_id` as today. `dispatch-notifications` gets the new kinds.
- `prepare_account_deletion`: unconfirmed links are unlinked and restored (above); confirmed ones as today, plus `avatar_path`. `export_my_data` follows the hidden flag.
- Privacy policy (sections 1, 2, 5) and business terms: one Zenc account across businesses; staff can learn that an account exists, and a partial name, from a full phone or e-mail; records join the account automatically by e-mail or phone; how to refuse ("Não reconheço"), what a shop learns before and after confirmation; phone uniqueness and the change limit. A new version makes everyone accept again.

## Preparing dual-role (not built)

After this part, being a customer is a property of the account (profile name, phone, photo, its `customers` rows), not of a role at a shop. The dual-role block then only has to let staff accounts hold that side and choose which one they are acting as. Nothing here adds a mode or a second profile.

## Splitting into pull requests

Three (approved 2026-12-18):

- **2a-i, the account** (`0115_zenc_account.sql`): normalisation, `profiles.phone`, the confirmed mark and the sync (protection N lives here: without it, linking by e-mail would show a shop the account's data), data migration with history, the complete merge, e-mail claim at sign-in, signup phone, profile save without a record, account screen, read-only name and phone in the owner's form for confirmed customers. Screens stay per business.
- **2a-ii, Zenc-wide screens** (`0116`): no record on visit; agenda, plans, packages, notifications and profile across businesses with the name on each item; actions on the item's address; packages listable without a record.
- **2b, in three (approved 2026-12-18):**
  - **2b-1, the links in the database** (`0117_customer_links.sql`): `customer_links`, joins at booking, sale, plan, sign-in and phone change, decisions K, M, N, O, "Não reconheço", merge, deletion, export. Not released without 2b-2.
  - **2b-2, the customer and the notices:** "Falar com a loja", "Não reconheço", the two notices, "Agendado pela conta" and the staff mark, privacy policy and terms.
  - **2b-3, the staff field** (`0118`): shop search, Zenc lookup, preview and limit (the "has an account" answer of registering an e-mail counts in it), customer photo.

**Confirmed, for records that already had an account** when 2a-i ships: a booking with source `customer`, or a completed visit. The others keep exactly the name and phone they had. The data migration copies the account's name and phone to confirmed records only, and every replaced value goes to `customer_phone_history` (which holds names too).

## Tests

- pgTAP: a normalisation table; uniqueness; the sync triggers (owner cannot change a linked row, can change a walk-in; profile changes reach every shop); migration cases on fixtures; the merge with a package and a plan request on the walk-in; linking by booking, sale and plan however the record was picked; e-mail over phone; no phone join without a confirmed e-mail; hidden history for a phone match and everything for an e-mail match, through a merge too; confirmation per kind of link: own booking or completed visit for checked and e-mail links; for an automatic phone-only one, only a completed visit the account booked (not its booking alone, not the shop's visit, not history, not `no_show`, not a future start); the shop sees typed data and the partial name until then, and "Agendado pela conta" on the account's own bookings in agendas and notifications; own bookings always cancellable and movable; each restricted function refusing an unchecked phone-only link and allowing a checked or e-mail one; correcting the matched contact; "Não reconheço" with and without own activity, no notification, the marks; a blocked pair never relinks by booking, sign-in or phone change; lookup visibility, masking, the 30/100 limits, previews counted; the 1-a-day and 3-in-30-days limit, first number free, clear-and-set counted; deletion of an account with unconfirmed links: shop bookings do not block, own future ones do, own past ones move to an anonymised record; export.
- Jest and e2e: lists from two shops with names; visiting creates nothing and confirming creates the row; reschedule from another address opens the right one; the one-field search states, partial name before booking, the limit message with manual registration; "Encontramos agendamentos para você"; "Não reconheço" and the mark; "Falar com a loja" with WhatsApp, phone only and neither; "Agendado pela conta" on the staff agenda; the account form's taken-number and change-limit messages.
