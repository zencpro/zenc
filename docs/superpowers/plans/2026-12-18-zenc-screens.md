# Cliente Zenc 2a-ii: Zenc-wide screens (Implementation Plan)

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans, inline. Every task: failing test, run, code, run, commit.

**Goal:** the customer's agenda, packages, plans, notifications and bell show every business, the same on any shop address; a record is created only at the first booking, package or plan request.

**Architecture:** reads become cross-shop by dropping the shop filter and embedding the business in the same query (no query per item); actions that depend on a business's rules open on that business's own address. Migration `0116` only widens four functions and remembers a phone refused at signup.

**Spec:** docs/superpowers/specs/2026-12-17-hub/part-2-cliente-zenc.md ("The customer's screens").

## Settled
- **Another business's action** (reschedule, book again, package booking, replacing a plan): if the item's shop is not the address's, a full navigation to that shop: on the base domain `https://<slug>.<base>/<path>`; on any other web host (dev address, plain localhost) the same origin with `?shop=<slug>`; on `<slug>.localhost` the other subdomain (the session cookie is shared only when `EXPO_PUBLIC_AUTH_COOKIE_DOMAIN` covers it, else the person signs in again); in the native app (no subdomains) the system browser. The current theme never changes for an item.
- **Item's business** decides: self-booking off, contact buttons, calendar location, time zone of the labels. The 90-minute cancellation lock is one server rule for every business. Booking window and theme apply on the destination address.
- **No record on visit:** `ensure_my_customer` is called by the app right before a booking, a package request or a plan request. The layout no longer waits for anything.
- **Packages offered** are the address's business (request here); "Meus pacotes" and plan requests are every business's.
- **Phone taken at signup:** `profiles.phone_taken`, set by the signup trigger (no lookup the person could probe), cleared by the next saved phone; a notice on the first screen leads to Meus dados.

## Tasks
1. `0116_zenc_screens.sql` + `supabase/tests/096_zenc_screens.sql`: `list_customer_packages` (null shop = the caller's own, with shop id, name, slug), `get_customer_package` (same three), `list_my_recurrence_requests` (same three), `list_active_packages` (any signed-in account), `phone_taken`; the old calls still work.
2. `src/features/shops/item-address.ts` (where an item's action goes) and `formatInstantInShopTime(instant, timeZone?)`.
3. Appointments across shops with the business embedded: `listMyAppointments` without a shop, `useAppointmentCards` from the row; home, agenda (cancel anywhere, actions per item's business), reschedule.
4. Packages, plans, notifications and bell across shops with the business name.
5. No record on visit: layout, review, package and plan requests; claim result refreshes the lists; phone-taken notice.
6. e2e with two businesses, screenshots, gates, push.
