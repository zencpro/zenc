# Zenc hub (business directory): design

Date: 2026-12-17. Base: `origin/main` 5db788f. Status: spec only, no plan and no code yet.

One spec, three parts. Each part gets its own plan and PR, in this order:

1. **Shop profile** (owner side).
2. **Browsing without login** (visitor on `<slug>.zencpro.app`).
3. **The hub** (bare domain `zencpro.app`).

User-facing copy says "estabelecimento" or "negócio". "Barbearia" appears only as the name of one category.

Mockups (the drawings stand in for the owners' photos):

- Hub, phone: [hub-mobile.png](2026-12-17-hub/hub-mobile.png)
- Hub, desktop: [hub-desktop.png](2026-12-17-hub/hub-desktop.png)
- Visitor profile: [shop-profile.png](2026-12-17-hub/shop-profile.png)
- Search: [search.png](2026-12-17-hub/search.png) (only the search side; the profile in that round was rejected)

Reviewed on 2026-12-17: the decisions are listed at the end.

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
| `get_available_slots` returns today's past times; fixed separately in the app (branch `fix-past-slots`: `getAvailableSlots` keeps only the starts ahead) | latest definition has no `now()` filter |
| Session cookie is shared across subdomains; auth flow is implicit (tokens in the link's hash), so an e-mail link works on another device | `src/lib/supabase/cookie-storage.ts`, `client.ts` |
| Redirect allow-list: prod `https://*.zencpro.app/**`, dev only the workers.dev address, local includes `*.localhost` | `supabase/config.toml:43,113,142` |
| `avatars` is the only storage bucket (public, 2 MB, jpeg/png/webp) | `0027_customer_profile.sql` |
| Owners already hold `UPDATE` on `shops.name`, address and contact; `slug` is not updatable | column grants |
| `is_shop_owner` includes partners | `0101_shop_members.sql:51` |

## Part 1: shop profile (owner side)

### Screen

New owner screen `app/(owner)/shop-profile.tsx`, "Perfil do estabelecimento", in Gerenciar (add to `MANAGE_SCREENS`, parent `/manage`). Order:

1. Cover photo, with a preview of the hub card as it will look (photo, name, categories, district and city).
2. Logo (optional). Stored for later; not shown publicly.
3. Name (required, max 80).
4. Short description (optional, max 300, counter).
5. Categories (one or more), chips with the professional terms as helper text.
6. Address with CEP, phone, WhatsApp (moved from `shop.tsx`, same components and CEP lookup).
7. "Aparecer no hub" switch, default on.

`app/(owner)/shop.tsx` keeps week hours and breaks, closed dates, booking window and self-booking. New title: "Horários e agendamento". Its save writes hours, window and self-booking only; `updateShopContact` splits in two (profile fields, booking fields).

The slug never changes (no grant, and no field). Professionals do not see the screen.

### Photos

- Public bucket `shop-photos`, 2 MB, `image/jpeg|png|webp`.
- Paths: `<shop_id>/cover-<epoch>.jpg`, `<shop_id>/cover-thumb-<epoch>.jpg`, `<shop_id>/logo-<epoch>.jpg`. A new name per upload avoids stale CDN and browser caches; the client deletes the previous objects after saving.
- Resize before upload with `expo-image-manipulator` (already used for avatars): cover 1280x720, thumbnail 640x360, logo 512x512, JPEG 0.8. Image transformations on the server are a paid Supabase feature, so the thumbnail is made on the device.
- The web image picker ignores `allowsEditing` and `aspect`, so the app must center-crop to 16:9 itself on every platform.

### Categories

A fixed list in app code (`src/features/directory/categories.ts`): key, translated name, search synonyms. Stored on the shop as `categories text[]` with a check against the same keys. Adding a category later is a migration that replaces the check, plus the list entry. These are unrelated to the owner's `service_categories`.

| key | name | terms (helper text and search synonyms) |
| --- | --- | --- |
| `barber` | Barbearia | barbeiro, corte, barba |
| `salon` | Salão de beleza | cabeleireiro, hair stylist, coloração, escova |
| `nails` | Unhas | manicure, pedicure, nail designer, alongamento |
| `lashes` | Cílios e sobrancelhas | lash designer, designer de sobrancelhas, extensão |
| `makeup` | Maquiagem | maquiador, make, noivas |
| `braids` | Tranças | trancista, box braids |
| `aesthetics` | Estética | esteticista, limpeza de pele |
| `waxing` | Depilação | depiladora, cera, laser |
| `spa` | Spa e massagem | massoterapeuta, relaxamento |

### Listing rule

A shop is **listed** when all hold: `setup_completed_at` is set, `cover_path` is set, `categories` is not empty, `hub_visible` is true. One SQL function `is_shop_listed(shops)` is the only definition (used by the hub RPCs).

While `hub_visible` is on and something is missing, the profile screen and Gerenciar show what is missing with a button to the screen. With the switch off, nothing is shown.

Because Part 1 ships before the hub, the notice must not claim the shop is visible. copy: "Em breve o Zenc terá uma página onde clientes encontram estabelecimentos. Para aparecer nela, falta: foto, categoria." When complete: "Perfil pronto para a página de estabelecimentos." Part 3 changes it to "Seu estabelecimento aparece em zencpro.app".

### Setup

Still 5 steps. "details" opens `/shop-profile`, "hours" opens `/shop` (`app/(owner)/setup.tsx:70,73`). `useFromSetup().returnToSetup` works on both. Photo and category are not in `shop_setup_missing`: nothing changes there.

### Data: `0114_shop_profile.sql`

```
alter table public.shops
  add column description text,            -- check char_length <= 300
  add column categories text[] not null default '{}',  -- check <@ the fixed keys
  add column cover_path text,
  add column cover_thumb_path text,
  add column logo_path text,
  add column hub_visible boolean not null default true,
  add constraint shops_name_len check (char_length(name) <= 80);
-- each path column: check (path is null or path like id::text || '/%')
grant select (description, categories, cover_path, cover_thumb_path, logo_path, hub_visible) ... to anon, authenticated;
grant update (same columns) ... to authenticated;   -- shops_update_owner already limits the rows
create function public.is_shop_listed(public.shops) returns boolean ...;
insert into storage.buckets ('shop-photos', public, 2097152, jpeg/png/webp);
-- storage.objects policies for authenticated, bucket 'shop-photos': select, insert, update, delete where
--   exists (select 1 from public.shops s where s.id::text = (storage.foldername(name))[1] and public.is_shop_owner(s.id))
```

Public reading goes through the bucket's public URL, so `anon` needs no storage policy.

### Tests

- pgTAP: owner and partner write every new column; professional and customer cannot; check constraints (description length, unknown category, foreign path); storage policies (own folder allowed, another shop's folder refused, professional refused); `is_shop_listed` truth table.
- Jest: profile screen (load, save, validation, CEP, switch), crop and resize sizes, missing-items notice including switch off, shop screen no longer writing contact.
- e2e: owner fills the profile; setup "details" goes and returns; existing `owner-shop`, `owner-setup-return`, `booking-window`, `self-booking-off` specs adjusted to the split.

## Part 2: browsing without login

### What a visitor sees

`<slug>.zencpro.app`, signed out, shop open: the visitor version of the customer "Início" ([shop-profile.png](2026-12-17-hub/shop-profile.png)), built from `Button`, `ShopInfoCard`, `ServiceCard`, `ProfessionalCard`, the bottom tabs and the shop theme.

- Header: "Entrar". The "Zenc" link back to the hub ships with Part 3, not before (there is no hub to go to).
- Cover, name, categories, description, "Agendar um horário".
- "Endereço e horários" (`ShopInfoCard` with a `title` prop; today it prints the shop name).
- Services with prices. Price on request shows "A combinar". When professionals charge differently, "a partir de R$ X".
- Team. Tapping a professional starts booking with them.

A shop without cover, categories or description shows the page without those blocks.

Signed-in customers keep today's Início plus a link to the same profile page at a new route `/business` (`/shop` is taken by the owner group). Staff still go to their agenda.

Self-booking off: "Agende pelo WhatsApp" replaces the button, service and professional cards are not tappable. Setup not finished: today's closed page, unchanged.

Agenda and Perfil tabs: each shows a "Entre para ver" prompt with a button, instead of redirecting (the pages are all mounted and swipeable, so redirects would fire while swiping).

### Routing and gates

- `resolveAuthRedirect`: signed out is also allowed on `/`, `/home`, `/appointments`, `/profile`, `/business` and `/book/*`. Everything else still goes to `/login`, including plans, packages, `/me/*`, notifications and reschedule.
- `CustomerLayout`: signed out renders the stack without the bootstrap; signed in customers as today.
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
2. After login or signup the root redirect goes to the stored review, instead of `/`. Order: pending legal (`/accept-terms`) first, then the pending choice; then the customer layout runs `ensure_my_customer`; then the review is drawn. Staff accounts ignore and clear it.
3. The stored choice is cleared when the review opens, when a booking succeeds, or after 24 h.
4. The customer taps "Confirmar". Nothing is booked automatically.

Notes typed before login are kept in that stored choice only (same browser, same 24 h) and are put back in the review. They are never part of the e-mail link, so a confirmation opened on another device arrives without them.

**E-mail confirmation** (hosted has confirmations on): `emailRedirectTo` is the review URL with the choice only: `/book/review?shopId&professionalId&professionalServiceId&localDate&startsAt` (plus `shop=` on the hosted dev address). No name, e-mail, phone or notes. With the implicit flow the link signs in on any tab or device. A new account recorded the legal versions in its metadata, so `/accept-terms` does not interrupt. Signup on a phone app keeps `zenc://`.

**Open redirect:** no parameter ever carries a URL or a path. The app builds the route itself from ids validated as UUIDs and a date and instant validated by format; `shopId` is ignored in favour of the host (as `useBookingShopId` already does). Invalid input means `/`.

**Redirect allow-list:** prod and local already cover these URLs; the dev entry `https://zenc-web-dev.zenc.workers.dev/**` covers the `?shop=` form. Verify on dev with a real e-mail.

### The slot is not held

The review checks that `startsAt` is still in `get_available_slots` for that day; if not, or if the booking fails with slot taken, past start or closed window, show "Esse horário não está mais disponível. Escolha outro." and go to the time step with everything else kept (`router.replace` to its href, because a resumed link has no stack).

### Database: `0115_visitor_availability.sql`

- `grant execute on list_unavailable_dates to anon`, and, when `auth.uid()` is null, clamp the range to today through the shop's booking window and return nothing for unfinished or self-booking-off shops.
- When `auth.uid()` is null, `get_available_slots` ignores `p_duration_minutes` and `p_exclude_appointment_id` (no visitor needs them).
- Today's past times are already filtered out in the app (fixed separately, before this part).

**What opening `list_unavailable_dates` exposes:** the days a professional does not work, has blocked or is on leave. No appointment or customer data. The same can already be derived by calling `get_available_slots` day by day; the addition is that "does not work" becomes distinguishable from "fully booked". `book_appointment` and every other write stays closed to `anon`.

### Tests

- pgTAP: `anon` can execute exactly the intended functions (assert the whole list); cannot book; clamp and unfinished-shop cases; ignored parameters.
- Jest: `resolveAuthRedirect` table; `steps.ts`, `StepIndicator` and `parents.ts` with `serviceId`; pending-choice storage (expiry, validation, clearing, staff); visitor home, tabs prompts; review signed out, slot taken.
- e2e: visitor browses, books up to review, signs in, confirms; signup with confirmation link opened in a fresh browser context; slot taken; self-booking off; unfinished shop; a mocked request log showing no authenticated-only call while signed out.

## Part 3: the hub

### Page

Bare domain, signed out or signed-in customer ([hub-mobile.png](2026-12-17-hub/hub-mobile.png), [hub-desktop.png](2026-12-17-hub/hub-desktop.png)).

- Black header: wordmark, "Entrar" or avatar, "Sua vez. Seu estilo.", search.
- Category chips, only categories that have listed shops, plus "Todos".
- "Recentes" (signed-in customers): listed shops where they have appointments, most recent first.
- "Estabelecimentos": big cards (photo, name, categories, district and city).
- Footer: "Tem um negócio? Fale com a Zenc" (`mailto:contato@zencpro.com.br`) and the legal links (`LegalFooter`).
- Scrolling: the black header leaves with the page; the search bar sticks to the top on a light background; chips scroll away. Desktop: three cards per row.
- Order: shuffled once per day, deterministic (hash of shop id and the date in America/Sao_Paulo). No location.
- A card opens `shopUrl(slug, ...)` on the shop's subdomain. Staff are still redirected to their own shop.
- Zenc default theme (no shop colours).

### Routing

- `resolveShopRoute`: `no-slug` returns `app` for signed out and customers (the "bare" message goes away; staff keep the redirect).
- `resolveAuthRedirect`: on the bare domain `/` is public. `app/index.tsx` renders the hub when there is no slug.
- Signup and "create account" work on the bare domain (accounts are Zenc-wide). Terms are recorded from the metadata when the person first visits a shop, as today.
- Native and the hosted dev address without `?shop=` also resolve to no slug, so they show the hub.
- A "Zenc" link back to the hub appears in the header of a shop's pages (first added here, not in Part 2).

### Account from the hub

Tapping the avatar opens the person's profile **in the hub**: a full screen on a phone, a panel sliding in from the right on desktop (wide screens), with the sub-screens opening inside the panel.

Contents: today's customer profile menu without the shop-bound entries (recurrence and packages): account (photo, name, nickname, phone), security, settings, privacy, about, and sign out where it is today. The existing screens are reused, not forked:

- The menu body of `app/(customer)/(tabs)/profile.tsx` moves into one component, rendered by the tab (with the shop entries) and by a new hub route `app/(customer)/me/index.tsx` (without them). The hub route is outside the tabs, so no bottom bar.
- `CustomerLayout` with no shop skips the `ensure_my_customer` bootstrap. On a wide screen it draws the hub behind, a scrim, and its `Stack` in a right-hand column (about 420 px); the routes stay real routes, so browser Back and Android Back work, and closing goes to `/`.
- `parents.ts`: with no shop, the parent of `/me/*` is `/me`, and of `/me` is `/`.
- Only the profile menu and `me/account.tsx` use the current shop (`listMyCustomers`); security, settings, privacy, about and language do not.
- Web push is subscribed per origin: the switch in settings on the hub subscribes the hub's origin. Verify that a notification still opens the shop's address.

**Account with no shop visited yet.** A person who signed up on the hub has no `customers` row: `update_my_profile` raises `CUSTOMER_UNAVAILABLE` and the phone lives only in `customers`. Design:

- `profiles.phone` (new, same format rule). `update_my_profile` writes it together with the name and nickname, then updates every `customers` row of the account, and no longer raises when there is none.
- `ensure_my_customer` takes `profiles.phone` before the signup metadata when it creates a row.
- The account screen reads the phone from the profile, falling back to the `customers` row (existing accounts have it only there; the first save copies it).
- With no shop the screen takes the name from the profile. Photo already works (`set_my_avatar` needs no `customers` row).

### Data: `0116_hub.sql`

- `list_hub_shops() returns jsonb`, security definer, `anon` and `authenticated`: for listed shops only, `{id, slug, name, categories, district, city, state, thumb_path, services: [{id, name, price_cents, from, price_on_request}]}`. Services: active, offered by at least one active professional; `price_cents` is the lowest among them, `from` true when they differ. One JSON value, so the 1000-row API limit does not apply.
- `list_my_recent_shops() returns setof uuid`, `authenticated`: shops of the caller's appointments, newest first. Based on appointments, not on `customers` rows: merely visiting a shop signed in already creates one.
- `profiles.phone`, `update_my_profile` and `ensure_my_customer` as in "Account from the hub" (`get_current_profile` returns the phone too).
- The hub never selects from `shops` directly.

### Payload

About 60 bytes per service. 100 shops with 30 services each: about 200 KB of JSON, about 30 KB compressed. Acceptable up to a few hundred shops, then search moves to the server. Photos are the heavy part: thumbnails only (about 40 KB each), a virtualized list so off-screen images are not requested. Cache the list for 5 minutes.

### Search

Interface, so it can move to Postgres later:

```
type SearchIndex = ReturnType<typeof buildSearchIndex>;
buildSearchIndex(shops, categories): SearchIndex
searchShops(index, query): { corrected?: string; services: Suggestion[]; categories: Suggestion[]; shops: ShopMatch[] }
```

Pure functions, no library, results on every keystroke ([search.png](2026-12-17-hub/search.png)).

- Normalise: lower case, strip accents (NFD), collapse punctuation.
- Filler words are ignored ("em", "de", "da", "do", "no", "na", "para", "com", "e"), so "unha em boa viagem" equals "unha boa viagem". A query made only of filler words behaves like an empty one (the normal page, no "no result").
- Each remaining query word must match something of the shop (AND across fields), so "unha boa viagem" works.
- A word matches by: equal, prefix, or typo (edit distance 1 from 4 letters, 2 from 8 letters, transposition counts 1).
- Fields: shop name, category name and synonyms, service names, district, city.
- Ranking: exact shop name, then category, service, place; typos below exact and prefix; ties keep the day's order.
- Suggestions grouped as "Serviços" (distinct names with the number of shops), "Categorias", "Estabelecimentos".
- A corrected word shows "Mostrando resultados para X".
- The shop result says why it matched ("Progressiva · R$ 150,00") and opens the shop with that service highlighted: `?service=<id>` on the shop URL; the profile scrolls to and highlights it.
- No result: the closest known term, plus the category chips. Never an empty screen.

Budget: under 16 ms per keystroke for 300 shops and 10,000 services (a Jest test with a generated fixture).

### Installed app (manual test)

The manifest is per origin (`start_url` and `scope` are `/`). From a hub installed as an app, another subdomain is outside the scope:

- iPhone: expected to open in the in-app Safari sheet; an installed app's cookies are separate from Safari's, so check whether the session carries over.
- Android: expected to open in a Chrome custom tab, sharing Chrome's cookies.

Test on both, signed out and signed in, before calling Part 3 done. Also: a shop installed as an app and the "back to the hub" link.

### Tests

- pgTAP: `list_hub_shops` returns only listed shops and only bookable services, lowest price and `from`, no other columns; `list_my_recent_shops` sees only the caller's; profile save with no `customers` row, with several, and the phone copied to a new one.
- Jest: search (accents, typos, partial and multiple words, synonyms, ranking, grouping, no result, performance), daily shuffle, chips, recents, `resolveShopRoute` table; filler words; the account menu with and without a shop.
- e2e: hub signed out and signed in on a bare host, filter, search, open a shop, desktop three columns, sticky search (computed CSS); the account full screen on a phone and as a side panel on desktop, saving with no shop visited.

## Cross-cutting

- **i18n:** every new string in pt, es and en. Category names are translated; the Portuguese terms of the table are searched in every UI language.
- **Routes and parents:** `/shop-profile` → `/manage`; `/business` → `/home`; visitor `/book/*` keep their parents. No URL may exist in two role groups (`route-collisions.test.ts`).
- **Migrations:** append-only, `0114` to `0116`, one per part.
- **Privacy and legal:** the hub publishes name, address, prices and photos of the business; photos may show people. Check the privacy policy and business terms before Part 3.

## Out of scope

Location, reviews, favourites, paid highlights, a cross-shop agenda, photo gallery, owner self-signup, dual-role accounts (next block), "sem preferência" professional.

## Decisions (2026-12-17)

| # | Question | Decision |
| --- | --- | --- |
| 1 | Title of the old shop screen | "Horários e agendamento" |
| 2 | Part 1 wording before the hub exists | "Em breve o Zenc terá uma página..." (above) |
| 3 | Existing shops enter the hub as soon as they add photo and category | Yes, and tell the owners before Part 3 ships |
| 4 | Price when professionals differ | "a partir de R$ X" |
| 5 | Tapping a professional on the profile starts booking with them | Yes |
| 6 | Agenda and Perfil tabs signed out | In-page login prompt |
| 7 | Way back to the hub from a shop | A "Zenc" link in the header, live only from Part 3 |
| 8 | What the avatar on the hub opens | The profile inside the hub: full screen on a phone, right-hand panel on desktop |
| 9 | Shops with self-booking off are listed | Yes; the profile offers WhatsApp |
| 10 | Notes typed before login | Kept in the same browser with the stored choice (24 h), never in the e-mail link |
