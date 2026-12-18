# 2b-1: linking records to accounts, in the database (Implementation Plan)

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans, inline. Every step: failing test, run, code, run, commit.

**Goal:** shop records join Zenc accounts (at a staff booking/sale/plan, at sign-in, after a phone change), with decisions K, M, N, O and "Não reconheço" enforced in the database.

**Architecture:** migration `0117_customer_links.sql`: table `customer_links`, one linking function every path goes through, gates inside the existing RPCs, visibility through two definer predicates. No screens (2b-2); only the two new error codes reach the app.

**Spec:** docs/superpowers/specs/2026-12-17-hub/part-2-cliente-zenc.md.

## Contracts
- `customer_links(shop_id, customer_id, user_id, matched_by 'email'|'phone', checked, linked_at, confirmed_at, typed_name, typed_phone, typed_email, ended_at, ended_reason 'refused'|'contact_corrected'|'account_deleted')`; no grants to `authenticated`.
- `link_record(customer, user, by) -> surviving record id`; `link_for_staff(customer) -> id` (never fails a booking); `claim_shop_records` uses the first for e-mail then phone.
- `link_restricted(customer)`: active, unconfirmed, unchecked phone link. `booked_by_account(appointment)`: source `customer`, or an occurrence of a plan the account asked for.
- `refuse_item(p_appointment_id, p_package_id)`; `release_phone(phone)` and `lift_phone_limit(user)` for support (service_role).
- Errors: `P0068 LINK_UNCONFIRMED`, `P0069 PHONE_CHANGE_LIMIT`. `update_my_profile` returns json; a taken number answers HTTP 400 `P0066` without raising, so the refused attempt stays counted.

## Settled beyond the spec
- **Every account joins by phone** (user, 2026-12-18), confirmed e-mail required: at sign-in (`claim_my_records`), after saving a new phone, and at a staff booking. The migration joins nothing.
- **A phone-only, unchecked record never merges into a record the account already proved nothing on:** merging would lift the restrictions. It merges when the account has a completed visit it booked there (or its record is itself restricted); until then it stays apart.
- Until 2b-3 there is no lookup log, so every phone link made at a booking is unchecked.
- Refusing also blocks that record from joining anyone by that same phone.
- Correcting the matched contact ends the link; what the account booked itself moves to a record of its own, with the partial name.

## Tasks
- [x] 1. Links and joins: table, `link_record`, staff paths, e-mail path, claim by phone, concurrency-safe. Test `097_customer_links.sql`.
- [x] 2. Confirmation (N), restrictions (O), hidden history (K), what the account may read. Test `098_link_restrictions.sql`.
- [x] 3. Refusal, contact correction, phone limits (M), deletion, export. Test `099_link_refusal_limits.sql`; `095` updated for the json answer; the two error codes in the app.
- [x] 4. Concurrency script, production counts (`docs/ops/precheck-0117.sql`), rollback, old app with new database, real PostgREST check.
- [ ] 5. Gates, push, report.
