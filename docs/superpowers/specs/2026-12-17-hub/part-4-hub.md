# Part 4: the hub

Part of [the Zenc hub spec](../2026-12-17-hub-design.md).

### Page

Bare domain, signed out or signed-in customer ([hub-mobile.png](hub-mobile.png), [hub-desktop.png](hub-desktop.png)).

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
- Signup and "create account" work on the bare domain (accounts are Zenc-wide). Terms are recorded from the signup metadata at sign-in (Part 2 moves that out of `ensure_my_customer`); a phone already taken is handled as in Part 2.
- After signing up or in on the hub, records join the account as in Part 2 and the hub shows "Encontramos agendamentos para você", leading to the profile's lists; those shops appear in "Recentes".
- Native and the hosted dev address without `?shop=` also resolve to no slug, so they show the hub.
- A "Zenc" link back to the hub appears in the header of a shop's pages (first added here, not in Part 3).

### Account from the hub

Tapping the avatar opens the person's profile **in the hub**: a full screen on a phone, a panel sliding in from the right on desktop (wide screens), with the sub-screens opening inside the panel.

Contents: the customer profile menu of Part 2, all of it, plans and packages included (they are Zenc-wide lists): account (photo, name, nickname, phone), recurrence, packages, security, settings, privacy, about, and sign out where it is today. The existing screens are reused, not forked:

- The menu body of `app/(customer)/(tabs)/profile.tsx` moves into one component, rendered by the tab and by a new hub route `app/(customer)/me/index.tsx`. The hub route is outside the tabs, so no bottom bar.
- On a wide screen `CustomerLayout` with no shop draws the hub behind, a scrim, and its `Stack` in a right-hand column (about 420 px); the routes stay real routes, so browser Back and Android Back work, and closing goes to `/`.
- `parents.ts`: with no shop, the parent of `/me/*` is `/me`, and of `/me` is `/`.
- Anything that books or changes a plan or package opens on that business's own address (Part 2, "Actions belong to a business"), leaving the hub.
- Web push is subscribed per origin: the switch in settings on the hub subscribes the hub's origin. Verify that a notification still opens the shop's address.

The account with no shop visited yet needs nothing special here: after Part 2 name, phone and photo live on the account.

### Data: `0118_hub.sql`

- `list_hub_shops() returns jsonb`, security definer, `anon` and `authenticated`: for listed shops only, `{id, slug, name, categories, district, city, state, thumb_path, services: [{id, name, price_cents, from, price_on_request}]}`. Services: active, offered by at least one active professional; `price_cents` is the lowest among them, `from` true when they differ. One JSON value, so the 1000-row API limit does not apply.
- `list_my_recent_shops() returns setof uuid`, `authenticated`: shops of the caller's appointments (not the ones hidden from the customer, Part 2), newest first. Based on appointments rather than `customers` rows: it needs the latest date, and a row can exist for a sale or a confirmed claim with no visit yet.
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

Pure functions, no library, results on every keystroke ([search.png](search.png)).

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

Test on both, signed out and signed in, before calling Part 4 done. Also: a shop installed as an app and the "back to the hub" link.

### Tests

- pgTAP: `list_hub_shops` returns only listed shops and only bookable services, lowest price and `from`, no other columns; `list_my_recent_shops` sees only the caller's.
- Jest: search (accents, typos, partial and multiple words, synonyms, ranking, grouping, no result, performance), daily shuffle, chips, recents, `resolveShopRoute` table; filler words; the account menu with and without a shop.
- e2e: hub signed out and signed in on a bare host, filter, search, open a shop, desktop three columns, sticky search (computed CSS); the account full screen on a phone and as a side panel on desktop, saving with no shop visited; plans and packages opening the shop's address.

