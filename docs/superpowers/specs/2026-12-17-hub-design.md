# Zenc hub: design

Date: 2026-12-17. Base: `origin/main` 5db788f. Status: specs only. No plan and no implementation for any part until the user says go.

Four parts, in this order, one file each:

| # | Part | File | Migration | PRs |
| --- | --- | --- | --- | --- |
| 1 | Shop profile (owner side) | [part-1-shop-profile.md](2026-12-17-hub/part-1-shop-profile.md) | `0114` | 1 |
| 2 | Cliente Zenc (the account is Zenc-wide) | [part-2-cliente-zenc.md](2026-12-17-hub/part-2-cliente-zenc.md) | `0115`, `0116` | 2 (2a, 2b) |
| 3 | Browsing without login | [part-3-visitor.md](2026-12-17-hub/part-3-visitor.md) | `0117` | 1 |
| 4 | The hub (`zencpro.app`) | [part-4-hub.md](2026-12-17-hub/part-4-hub.md) | `0118` | 1 |

## Shared decisions

- The customer belongs to Zenc, never to a shop (Part 2). This replaces the earlier "no cross-shop agenda".
- User-facing copy says "estabelecimento" or "negócio". "Barbearia" appears only as the name of one category.
- Migrations are append-only, numbered as above.
- Every new string in pt, es and en. No URL may exist in two role groups (`route-collisions.test.ts`).

Mockups (the drawings stand in for the owners' photos): [hub on a phone](2026-12-17-hub/hub-mobile.png), [hub on desktop](2026-12-17-hub/hub-desktop.png), [visitor profile](2026-12-17-hub/shop-profile.png), [search](2026-12-17-hub/search.png) (only the search side).

## What the code does today (checked)

| Fact | Where |
| --- | --- |
| Signed out, everything but `(auth)` and the legal pages redirects to `/login` | `src/features/auth/session.ts:54` |
| Bare domain: signed out gets the app (so login), signed in gets the "bare" message | `src/features/shops/shop-route.ts:34`, `ShopGate.tsx:73` |
| Signup redirects to `/login` on the bare domain; login hides "create account" there | `app/(auth)/signup.tsx:59`, `login.tsx:26` |
| The customer layout waits for `ensure_my_customer` before drawing anything; signed out it would show the skeleton forever | `app/(customer)/_layout.tsx:24,43` |
| The customer tabs mount all four pages at once (`lazy: false`) | `app/(customer)/(tabs)/_layout.tsx:30` |
| The top bar always draws the notification bell | `src/components/domain/ScreenTopBar.tsx:13` |
| `anon` reads `shops` (all rows, including unfinished ones), `services`, `professionals` (active), `professional_services`, `shop_hours`, `service_categories` and links | `0004_initial_rls.sql:66`, `0030`, `0097` |
| `anon` executes `get_available_slots` and `resolve_effective_service`; it does **not** execute `list_unavailable_dates`, `book_appointment` or any other booking RPC | verified on the local DB; `0076...sql:78` |
| `get_available_slots` returns today's past times; fixed separately in the app (PR #154, tested by the user, merges once CI passes: `getAvailableSlots` keeps only the starts ahead) | latest definition has no `now()` filter |
| Session cookie is shared across subdomains; auth flow is implicit (tokens in the link's hash), so an e-mail link works on another device | `src/lib/supabase/cookie-storage.ts`, `client.ts` |
| Redirect allow-list: prod `https://*.zencpro.app/**`, dev only the workers.dev address, local includes `*.localhost` | `supabase/config.toml:43,113,142` |
| `avatars` is the only storage bucket (public, 2 MB, jpeg/png/webp) | `0027_customer_profile.sql` |
| Owners already hold `UPDATE` on `shops.name`, address and contact; `slug` is not updatable | column grants |
| `is_shop_owner` includes partners | `0101_shop_members.sql:51` |

The customer-record facts are in Part 2.

## Cross-cutting

- **Routes and parents:** `/shop-profile` → `/manage`; `/business` → `/home`; visitor `/book/*` keep their parents; on the hub `/me/*` → `/me` → `/`.
- **Privacy and legal:** Part 2 changes the privacy policy and business terms; before Part 4, check that they cover publishing a business's name, address, prices and photos (which may show people).
- **Release order:** the database of a part ships before or with its app.

## Out of scope

Location, reviews, favourites, paid highlights, photo gallery, owner self-signup, dual-role accounts (the block after), phone verification by SMS, "sem preferência" professional.

## Decisions (2026-12-17)

| # | Question | Decision |
| --- | --- | --- |
| 1 | Title of the old shop screen | "Horários e agendamento" |
| 2 | Part 1 wording before the hub exists | "Em breve o Zenc terá uma página..." (above) |
| 3 | Existing shops enter the hub as soon as they add photo and category | Yes, and tell the owners before Part 4 ships |
| 4 | Price when professionals differ | "a partir de R$ X" |
| 5 | Tapping a professional on the profile starts booking with them | Yes |
| 6 | Agenda and Perfil tabs signed out | In-page login prompt |
| 7 | Way back to the hub from a shop | A "Zenc" link in the header, live only from Part 4 |
| 8 | What the avatar on the hub opens | The profile inside the hub: full screen on a phone, right-hand panel on desktop |
| 9 | Shops with self-booking off are listed | Yes; the profile offers WhatsApp |
| 10 | Notes typed before login | Kept in the same browser with the stored choice (24 h), never in the e-mail link |
| A | Name and phone on `customers` for linked rows | Kept as database-synced copies |
| B | Same number on two existing accounts | Neither gets it; each is asked; history table |
| C | E-mail or phone typed by staff that matches an account | Links at once, no question; staff see the partial name before booking |
| D | Foreign phone numbers on the account | Brazilian only for now |
| E | Taken phone at signup | Account created without it, said on the first screen; the message in the form only when signed in |
| F | (was: how long a confirmation stays open) | No confirmation and no pending state; the customer can refuse with "Não reconheço" |
| G | Someone holding another person's number | Support releases it; no SMS yet |
| H | Lookup limits | 30 an hour and 100 a day per shop, the name preview included; the field says when the limit is reached |
| I | Actions on another business's item | Open on that business's address |
| J | Customer photo for shops | Copied to the record; shown only on customer detail screens |
| K | Older history at the shop when the account matched only by phone | Not shown: only what is ahead or still active; the older history stays with the shop. Matched by confirmed e-mail: everything |
| L | Someone who creates an account later and matches only by phone | Joins directly; accepted risk, revisit with WhatsApp or SMS verification |
| M | Phone changes | Once a day and 3 in 30 days, first one free, support can lift |

## Open decisions (Part 2)

| # | Question | Recommendation |
| --- | --- | --- |
| N | Linking copies the account's full name, phone and photo into the shop's record. A shop that types any number and books learns them, although the search shows only a partial name. Keep it that way? | No: until the customer books there themselves or an appointment is completed, the record keeps what the shop typed and shows the partial name; full data follows after |
| O | On a phone-only join, may the account cancel or move bookings the shop made? (the accepted risk was explained as seeing them) | Not from the app until the same proof as N; they can see them and use "Não reconheço" |
