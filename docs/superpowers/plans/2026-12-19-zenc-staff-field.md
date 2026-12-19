# 2b-3: the staff customer field (Implementation Plan)

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans, inline. Failing test, run, code, run, commit.

**Goal:** staff find a customer phone first, see whose number it is before registering anyone, and a join nobody checked never happens between two different names.

**Spec:** docs/superpowers/specs/2026-12-17-hub/part-2-cliente-zenc.md ("Staff: one customer field"), plus the user's changes of 2026-12-19 (name guard, phone first).

**Release rule:** PR #158 (2b-1/2b-2) goes to production only together with this step, or after it.

## Database (`0118_staff_field.sql`)
- `names_share(typed, account_names)`: accents, case, order ignored; titles and linking words are not names; a name of 3+ letters that starts the other counts (Mari/Marina).
- `link_record(customer, user, by, checked default false)`: a number-only, unchecked join needs a shared name (full name or nickname). E-mail and checked joins do not.
- `zenc_lookups` (shop, staff user, keyed hash of the term, found, time): 30 an hour and 100 a day per shop, all staff, under a per-shop lock; the same staff and term within an hour is not counted twice; kept 30 days.
- `zenc_shown` (shop, staff, customer, account, hash of the record's contact, time): written only by the functions that return the name for that record. A staff booking within an hour of it joins as **checked**.
- `search_shop_customers(shop, term)`, `lookup_contact(shop, term)`, `preview_record(customer)`, `pick_zenc_match(shop, term)`.
- Registering an e-mail: the "has an account" answer counts in the same limit; past it, nothing is joined or said.
- `customers.avatar_path`: copied on confirmed records only.
- Cleanup: restricted, unconfirmed number joins of 0117 between names that share nothing are undone (not a refusal: a checked join may still happen). Production has none: 0117 and 0118 ship together.

## Tasks
- [x] 1. Name guard and checked joins (`103_name_guard.sql`).
- [x] 2. Search, lookup, preview, pick, limits, e-mail answer, concurrency (`104_staff_field.sql`).
- [x] 3. `CustomerPicker` owns the search and the lookup, phone first; every flow uses it; "Novo cliente" prefilled; the name dialog before a booking.
- [x] 4. Gerenciar > Clientes > Novo (owner) and "Novo cliente" on the professional's clients screen; late data never overwrites typing.
- [x] 5. Customer photo on the two detail screens (`105_customer_photo.sql`).
- [x] 6. Spec, rollback, dev database, gates, screenshots, push, report.
