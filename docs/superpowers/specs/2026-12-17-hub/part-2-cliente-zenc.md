# Part 2: Cliente Zenc

Part of [the Zenc hub spec](../2026-12-17-hub-design.md).

**Principle:** the customer belongs to Zenc, never to a shop. Their profile and functions work Zenc-wide; shops serve Zenc customers.

## Decided

- Agenda, plans, packages and profile show **all** businesses, with the business name on each item, identical on the hub and on any shop address.
- Name, phone and photo live only on the Zenc account and only the customer changes them. Shops read them. The owner cannot edit them for a customer with an account.
- A `customers` row is the shop's record of the relationship: history, notes, active or archived, plans and packages sold there. Customers without an account stay as today (registered and edited by the shop) and join the account by confirmed e-mail.
- Visiting a shop creates no row. It is created at the first booking or purchase.
- The phone is optional and unique per account; a taken number gets a clear message. Records without an account are outside this rule.
- Staff (owner and professional) use one field in the customer step: empty shows the shop's recent customers; a partial name, phone or e-mail searches only the shop's own customers with today's visibility; a **full** phone or e-mail with no match in the shop searches all Zenc accounts; otherwise "Novo cliente". The Zenc-wide match shows only a partial name ("Marina A.") and that an account exists. No browsing, no name search across shops, rate-limited.
- First booking by a shop new to that customer: the customer gets a notification and answers "É meu" or "Não sou eu". The slot is held meanwhile and the shop gets no more data. "É meu" joins the customer to the shop; "Não sou eu" leaves the booking on the shop's agenda as a record without account and tells the shop to check the number. Staff flows never wait for it.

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
| `update_my_profile` raises `CUSTOMER_UNAVAILABLE` with no row; the phone lives only in `customers` | `0078_update_my_profile_void.sql:34` |
| The server keeps a typed `+55` in staff-entered phones; the app strips it | `find_or_create_customer_internal` vs `src/features/account/phone.ts:6` |

## Data model

**Recommendation: keep `customers.full_name` and `customers.phone`, as copies the database keeps in sync for linked rows.**

Removing them for linked rows would change the 15 functions that read them, the direct selects of the owner's customer list, the accent-insensitive name match and the professional's search, and leave two ways to read a name (account or walk-in) everywhere. With synced copies every read stays as it is, and the account is still the only place a linked customer's data can be written:

- `profiles.phone` (new), normalised, with `unique (phone) where phone is not null`.
- A trigger on `profiles` (name, phone, avatar) copies the values to every `customers` row of the account.
- A `before insert or update` trigger on `customers`: when `user_id` is set, the copies come from the account, whatever was sent; a direct write by `authenticated` that changes name, phone or e-mail of a linked row raises `ACCOUNT_OWNED`. When `user_id` is cleared (account deletion) it does nothing.
- `customers.avatar_path` (new, same rule) so shops can show the photo; used on the customer's detail screens only.
- The five referring tables do not change.

The owner's customer form shows name and phone of a linked customer read-only, with "o cliente altera esses dados na conta Zenc".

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

Claiming a walk-in record later follows the same order: the account's phone wins; if the account has none and the record's is free, the account takes it.

## Visiting, booking, claiming by e-mail

- `CustomerLayout` stops calling `ensure_my_customer` on arrival. Push registration depends on the profile instead.
- The app calls it right before the first action that needs a row: confirming a booking, requesting a package or a plan.
- `list_active_packages` no longer requires a row (any signed-in account).
- **New `claim_my_records()`, called once at sign-in:** links, in every shop, the walk-in rows with the account's confirmed e-mail (same flag `email_claim_enabled`, same merge as today), and records the signup consents. Without it, someone with history as a walk-in would open the new Zenc-wide agenda and find it empty until they booked again at that shop.
- Phones never claim records: they are not verified.
- `handle_new_auth_user` copies the signup phone to the profile when it is valid and free.

## The customer's screens, Zenc-wide

- Agenda, Início's next appointment and history: drop the shop filter, join `shops(name, slug)`, show the name on each card.
- Packages: `list_customer_packages` accepts a null shop for the caller's own and returns the shop's name. Plans: `list_my_recurrence_series` already spans shops; `list_my_recurrence_requests` gets the same treatment.
- Notifications and the bell: no shop filter for customers (`count_unread_notifications` already accepts null).
- Account and profile: name, phone and photo from the profile; no `listMyCustomers` (`account.tsx:37`, `profile.tsx:22`). `update_my_profile` writes the profile and no longer needs a row.

**Actions belong to a business.** Cancel works anywhere (the RPC needs only the appointment). Reschedule, booking a package item, and asking for a plan or a package depend on that shop's window, hours, self-booking and theme, so from another address they **open on the business's own subdomain** (the session is shared). Recommended over loading a second shop into the current page. Asking for a new plan or package starts on a shop's pages only.

## Staff: one customer field

- `search_shop_customers(term)` for owner and professional: empty returns recent ones; otherwise today's matching and visibility. It replaces the client-side filtering of the owner's full list in the customer step.
- When the term is a valid full phone or e-mail and nothing matched, `find_zenc_account(term)`:
  - If the account already has a row in this shop (served by a colleague, so hidden from this professional), it returns that row; booking is direct.
  - If a record without account in the shop has that number, it returns that record.
  - Otherwise it returns a partial name and an opaque one-time `lookup_token`. Never `user_id`, phone, e-mail or photo.
- Rate limit, in a table of lookups (shop, staff user, hash of the term, found, time): 10 an hour and 30 a day per shop. Above it the field behaves as "nothing found".
- "Novo cliente" with an e-mail or phone that matches an account follows the same path as picking the match, so the form cannot be used to skip it.

## "É meu" / "Não sou eu"

**State.** The booking or sale is made on an ordinary walk-in row (`user_id` null) holding only what the staff typed, plus a row in `customer_claims` (shop, customer row, target account, status `pending | accepted | rejected | expired`, created, expires, decided). Nothing else changes: RLS, reminders and the customer's lists already ignore rows without an account, and staff flows never look at the claim.

**Lifetime.** Until the earlier of 7 days and the first appointment's start (7 days for a package alone). Expired claims leave the row as a walk-in.

**What the customer sees.** A notification and, in the bell and on the Agenda, a card: business name and address, service, professional, date and time (or package name), and the two buttons. No price history, no staff notes. RPCs: `list_my_claims`, `decide_claim(id, mine)`.

- "É meu": `user_id` is set (the triggers bring name and phone); if the account already has a row there, the records merge as the e-mail claim does today. Later bookings by that shop go straight in.
- "Não sou eu": claim rejected, the row stays a walk-in, the owner and the professional get "Confira o telefone de <nome digitado>".

**Plans and packages** sold to a Zenc-wide match hang on the same row, so they appear on acceptance and stay with the shop's record on rejection. The package's money is the shop's either way.

**Abuse.** One pending claim per shop and account; after a rejection that shop can never open another for that account (it gets a plain walk-in, silently); at most 5 new claim notifications a day per account across all shops; the lookup limit above.

**E-mail typed by staff.** Today it links at once (`0096:85-90`). Recommendation: the same claim as for a phone. The automatic e-mail link stays only where the account holder acts (sign-in).

## Someone else holding a number

Nothing is verified, so a wrong or malicious account can hold a number and block its owner. Cheapest fair way out for now: the message says "Este número já está em outra conta. Se ele é seu, fale com a Zenc" (contato@), and support releases it with a service-role function that logs the release. No automatic takeover (it would let anyone steal a number), no SMS yet. To keep the "already in use" answer from being used to find accounts: at most 5 phone changes a day per account.

## Other functions and documents

- `find_or_create_customer_internal`: normalise the phone; e-mail and lookup-token paths open claims instead of linking.
- `sync_customer_email` can already hit the one-e-mail-per-shop index when a walk-in record holds the account's new address; the new triggers must merge or skip that record instead of failing the e-mail change.
- Duplicate-customer dialog: keeps the same-name check inside the shop; adds an exact-phone match inside the shop.
- Notifications: new kind for the claim and for the rejection; appointment notices and e-mail reminders keep following `customers.user_id`, so none are sent before acceptance. `dispatch-notifications` gets the new kinds.
- `prepare_account_deletion`: cancels pending claims, clears `avatar_path` with the rest, frees the phone (the profile goes with the account). `export_my_data` adds claims; the profile already carries the phone.
- Privacy policy (sections 1, 2, 5) and business terms: one Zenc account across businesses, staff can learn that an account exists from a full phone or e-mail, the confirmation step, phone uniqueness. A new version makes everyone accept again.

## Preparing dual-role (not built)

After this part, being a customer is a property of the account (profile name, phone, photo, its `customers` rows), not of a role at a shop. The dual-role block then only has to let staff accounts hold that side and choose which one they are acting as. Nothing here adds a mode or a second profile.

## Splitting into pull requests

Too big for one. Two:

- **2a, the account** (`0115_zenc_account.sql`): normalisation, `profiles.phone`, sync triggers, data migration, `claim_my_records`, no row on visit, Zenc-wide lists, account screens, read-only fields in the owner's form.
- **2b, the staff field and claims** (`0116_customer_claims.sql`): shop search RPC, Zenc lookup and its limit, claims, notifications, privacy text.

2a stands alone. Between them, staff keep today's screens; the only change they notice is the read-only fields.

## Tests

- pgTAP: a normalisation table; uniqueness; the triggers (owner cannot change a linked row, can change a walk-in; profile changes reach every shop); migration cases on fixtures (two phones, shared number, claim with and without phone); `claim_my_records` across two shops; lookup visibility, masking and limits; claim lifecycle, expiry, rejection blocks, merge; deletion and export.
- Jest and e2e: lists from two shops with names; visiting creates nothing and confirming creates the row; reschedule from another address opens the right one; the one-field search states; accept and reject; the account form's taken-number message.
