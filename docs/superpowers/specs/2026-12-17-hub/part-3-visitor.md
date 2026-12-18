# Part 3: browsing without login

Part of [the Zenc hub spec](../2026-12-17-hub-design.md).

### What a visitor sees

`<slug>.zencpro.app`, signed out, shop open: the visitor version of the customer "Início" ([shop-profile.png](shop-profile.png)), built from `Button`, `ShopInfoCard`, `ServiceCard`, `ProfessionalCard`, the bottom tabs and the shop theme.

- Header: "Entrar". The "Zenc" link back to the hub ships with Part 4, not before (there is no hub to go to).
- Cover, name, categories, description, "Agendar um horário".
- "Endereço e horários" (`ShopInfoCard` with a `title` prop; today it prints the shop name).
- Services with prices. Price on request shows "A combinar". When professionals charge differently, "a partir de R$ X".
- Team. Tapping a professional starts booking with them.

A shop without cover, categories or description shows the page without those blocks.

Signed-in customers keep the Início of Part 2 (next appointment from any business, this shop's card) plus a link to the same profile page at a new route `/business` (`/shop` is taken by the owner group). Staff still go to their agenda.

Self-booking off: "Agende pelo WhatsApp" replaces the button, service and professional cards are not tappable. Setup not finished: today's closed page, unchanged.

Agenda and Perfil tabs: each shows a "Entre para ver" prompt with a button, instead of redirecting (the pages are all mounted and swipeable, so redirects would fire while swiping).

### Routing and gates

- `resolveAuthRedirect`: signed out is also allowed on `/`, `/home`, `/appointments`, `/profile`, `/business` and `/book/*`. Everything else still goes to `/login`, including plans, packages, `/me/*`, notifications and reschedule.
- `CustomerLayout`: after Part 2 there is no bootstrap on arrival, so signed out only needs the redirect rules above.
- Signed out, no query that needs a user may run (appointments, packages, profile, invites, consents, push), and the bell is hidden.
- Signup and login keep working on the shop's host as today.

### Booking steps

Unchanged order: professional > category > service > date > time > review, all open without login.

**Booking a given service** (tap on the profile or in search): the route is `/book/professional?shopId&serviceId`.

- The professional list shows only those who offer the service (active). No match: the normal list with a notice.
- Picking one resolves their `professionalServiceId` and goes straight to `/book/date?...&serviceId=...`.
- `BookingIds` gains `serviceId`. With it, `BOOKING_STEPS` drops `category` and `service`, so `StepIndicator` shows 5 steps (professional, date, time, review, confirm).
- `stepHref("professional", ids)` keeps `serviceId`. `stepHref("service", ids)` with a `serviceId` returns the professional step, so Back from the date goes there (`src/lib/navigation/parents.ts:52`).
- One professional only: still shown and chosen by the customer (keeps one rule).

### Review, login and coming back

Signed out, the review button says "Entrar para confirmar".

1. It stores the choice in the browser, on the shop's own origin (`zenc.pendingBooking`: shopId, professionalId, professionalServiceId, categoryId or serviceId, localDate, startsAt, notes, savedAt), valid 24 h, then opens `/login`.
2. After login or signup the root redirect goes to the stored review, instead of `/`. Order: pending legal (`/accept-terms`) first, then `claim_my_records` (Part 2), then the pending choice. "Encontramos agendamentos para você" shows as a notice on whatever screen comes next, the resumed review included; it never takes the person away from it. No `customers` row is created on arrival (Part 2): "Confirmar" calls `ensure_my_customer` and then books. Staff accounts ignore and clear it.
3. The stored choice is cleared when the review opens, when a booking succeeds, or after 24 h.
4. The customer taps "Confirmar". Nothing is booked automatically.

Notes typed before login are kept in that stored choice only (same browser, same 24 h) and are put back in the review. They are never part of the e-mail link, so a confirmation opened on another device arrives without them.

**E-mail confirmation** (hosted has confirmations on): `emailRedirectTo` is the review URL with the choice only: `/book/review?shopId&professionalId&professionalServiceId&localDate&startsAt` (plus `shop=` on the hosted dev address). No name, e-mail, phone or notes. With the implicit flow the link signs in on any tab or device. A new account recorded the legal versions in its metadata, so `/accept-terms` does not interrupt. Signup on a phone app keeps `zenc://`.

**Open redirect:** no parameter ever carries a URL or a path. The app builds the route itself from ids validated as UUIDs and a date and instant validated by format; `shopId` is ignored in favour of the host (as `useBookingShopId` already does). Invalid input means `/`.

**Redirect allow-list:** prod and local already cover these URLs; the dev entry `https://zenc-web-dev.zenc.workers.dev/**` covers the `?shop=` form. Verify on dev with a real e-mail.

### The slot is not held

The review checks that `startsAt` is still in `get_available_slots` for that day; if not, or if the booking fails with slot taken, past start or closed window, show "Esse horário não está mais disponível. Escolha outro." and go to the time step with everything else kept (`router.replace` to its href, because a resumed link has no stack).

### Database: `0117_visitor_availability.sql`

- `grant execute on list_unavailable_dates to anon`, and, when `auth.uid()` is null, clamp the range to today through the shop's booking window and return nothing for unfinished or self-booking-off shops.
- When `auth.uid()` is null, `get_available_slots` ignores `p_duration_minutes` and `p_exclude_appointment_id` (no visitor needs them).
- Today's past times are already filtered out in the app (PR #154, tested by the user, merges once CI passes).

**What opening `list_unavailable_dates` exposes:** the days a professional does not work, has blocked or is on leave. No appointment or customer data. The same can already be derived by calling `get_available_slots` day by day; the addition is that "does not work" becomes distinguishable from "fully booked". `book_appointment` and every other write stays closed to `anon`.

### Tests

- pgTAP: `anon` can execute exactly the intended functions (assert the whole list); cannot book; clamp and unfinished-shop cases; ignored parameters.
- Jest: `resolveAuthRedirect` table; `steps.ts`, `StepIndicator` and `parents.ts` with `serviceId`; pending-choice storage (expiry, validation, clearing, staff); visitor home, tabs prompts; review signed out, slot taken.
- e2e: visitor browses, books up to review, signs in, confirms; signup with confirmation link opened in a fresh browser context; a first booking at a new shop creating the row; slot taken; self-booking off; unfinished shop; a mocked request log showing no authenticated-only call while signed out.

