# Return to the Hub, ServiceCard Layout, and Post-Deploy Recovery

Date: 2026-12-31. Status: APPROVED by the product owner on 2026-12-31. References verified against the current worktree.

## 0. Review (wins over everything below)

1. One PR with the three pieces, in the order B, C, A, one commit each.
2. The installed app holds one business and cannot leave it yet: an arrow there would lead back to the same screen. In native the band shows the logo alone, not
   pressable, without the arrow; the row in the profile menu does not show either. Both come when the app can open businesses (backlog). One helper says
   "this device can leave the business", used by the band and by the menu.
3. Open questions 1, 2 and 4 follow the recommendations: no band on `business.tsx`, the band stays fixed, no Worker for now. Question 3: one line.
9. Status bar icons are white only where the band really is behind them (`insets.top > 0`). Measured on the product owner's phone (Android 17, Expo Go): all insets are 0 and
   the strip behind the clock is the system's, white. The app cannot paint it there; an installed app draws edge to edge, still to be checked on a real build.
4. The recovery script also covers the case where the second page is still the old one: the message with the button, never a loop.
5. The sign-in screen keeps its logo and button as today.
6. The PR waits for block 4 (this branch is on top of it).

7. **The band is the pattern of the whole app** (product owner, 2026-12-31, after testing, with a mock-up approved). It shows on every MAIN tab of the three roles:
   customer and visitor (Início, Agendar, Agenda, Perfil), owner (Agenda, also "Minha agenda", Faturamento, Gerenciar, Conta), professional (Agenda, Clientes,
   Relatórios, Perfil). Logo in the centre, bell at the right for everybody signed in ("Entrar" for a visitor), always in place. Below it the title of the screen
   as today; the bell leaves the old top strip, which goes away. Inner screens (back arrow and title) do not change. The arrow and the link of the logo are for
   customers and visitors only: owners and professionals see the logo alone until the work on accounts with two roles. This replaces "Where It Shows".
8. One component holds it (`TabScreen`: the band, the side insets, the canvas), used by every main tab, so that no tab can drift. `ScreenTopBar` is deleted.

---

## Goal and Out of Scope

Three independent fixes:

- **A. Way back to the hub for customers and visitors** — add a dark top band on the business home (visitor and signed-in customer) matching the hub header, plus a profile menu row using the existing `hub.backToHub` string.
- **B. `ServiceCard` overflow** — stop long service names from pushing the price off screen at 320 px and 360 px, including with `"a partir de R$ 1.200,00"`.
- **C. Blank page after a deploy** — detect failed/HTML-substituted `/_expo/` scripts in static web exports, reload once with a time-bounded `sessionStorage` guard, and show a plain fallback message with a retry button if recovery fails.

**Out of scope:** owners and professionals in their own accounts (separate block); native app hub switching (`EXPO_PUBLIC_DEV_SHOP_SLUG` stays fixed); new dependencies; database migrations; changing Android or browser Back behaviour; putting personal data in any URL; adding a Content Security Policy.

---

## A. Way Back to the Hub

### Decisions and Drawings

The band uses fixed `#171412` (`DEFAULT_COLORS.ink`, `src/lib/design/colors.ts:31`), not the themeable `bg-ink` token: `ShopThemeProvider` shifts `ink` via `deriveBase` (`src/lib/design/theme/derive.ts:75-88`), whereas the hub has no shop theme so `HubScreen.tsx:157` renders `#171412`. Fixed `#171412` keeps both headers identical and matches `<meta name="theme-color" content="#171412">` (`app/+html.tsx:23`). Inside the band: back arrow at the left, white `ZENC.` wordmark with `WORDMARK_COLOR.dark` (`#C4455A`, `src/lib/design/brand.ts:3`) at the centre, and at the right either the outlined `"Entrar"` button (visitor) or the notification bell (signed-in customer).

Phone — visitor (320–390 px):
```text
┌────────────────────────────────────┐
│ ←         ZENC.         [ Entrar ] │  #171412, fixed, owns top inset
└────────────────────────────────────┘
  Studio Alfa                            canvas #F7F3EE, scrolls
  [cover / book / hours / services]
```

Phone — signed-in customer (320–390 px):
```text
┌────────────────────────────────────┐
│ ←         ZENC.             🔔(2)  │  #171412, fixed, owns top inset
└────────────────────────────────────┘
  Olá, Ana                               canvas #F7F3EE, scrolls
  [next appointment / packages / info]
```

Desktop web (> 460 px):
```text
┌────────────────────────────────────────────────────────────────────┐
│                  ←           ZENC.           [ Entrar ]            │  edge-to-edge #171412
└────────────────────────────────────────────────────────────────────┘
                   Studio Alfa                                          max-w-[420px] aligned
                   [cover / book / hours / services]
```

Inner alignment: the band background spans `w-full`; its content row uses `mx-auto w-full max-w-[460px] px-5`, so the left arrow and right button align to the pixel with the `max-w-[420px]` content column inside `p-5` (`app/(customer)/(tabs)/home.tsx:72`, `src/features/shops/ShopProfileView.tsx:98`).

### Where It Shows

| Screen | Band? | Reason |
| --- | --- | --- |
| Visitor home (`ShopProfileView mode="visitor"`, `app/(customer)/(tabs)/home.tsx:37`) | **Yes** | Primary entry for visitors. |
| Customer home (`app/(customer)/(tabs)/home.tsx:42`) | **Yes** | Signed-in customers currently have zero hub link. |
| `book/*`, `appointments`, `profile` tabs | **No** (recommended) | Own headers/back arrows/titles; signed-in customers get the menu row on `profile`. |
| `business.tsx` (`ShopProfileView mode="business"`) | **No** (recommended) | Already has `ScreenHeader` back to `/home` (`src/lib/navigation/parents.ts:49`); stacking two back arrows would confuse users. |

### Behaviour Details

- **Fixed vs scrolling:** recommend **fixed above `RefreshableScrollView`**. On web, `RefreshableScrollView.web.tsx:73-77` translates the whole scroll child down on pull-to-refresh; putting the band inside it would reveal a light spinner above a detached dark bar. Fixed above it keeps the seam clean and navigation/bell/Entrar reachable.
- **Pull to refresh:** unchanged — starts at the top of `RefreshableScrollView` directly beneath the band.
- **Safe area & status bar icons:** home screens switch to `<Screen edges={["left", "right"]}>`; the band pads `paddingTop: insets.top` so `#171412` extends behind the notch/status bar. `expo-status-bar` (`package.json:25`, `app.json:41`) is already installed with zero call sites today. Render `<StatusBar style={lightStatus ? "light" : "dark"} />` where `lightStatus` is true **only** when the home tab is focused (`useIsFocused()`), because `app/(customer)/(tabs)/_layout.tsx:30` uses `lazy: false` (all four tabs stay mounted simultaneously), AND `!isDemoEnvironment(process.env.EXPO_PUBLIC_APP_ENV)`. Under `DemoFrame` (`src/components/domain/DemoBanner.tsx:21-26`), the light amber banner sits above the band and already sets `insets.top = 0` via `SafeAreaInsetsContext`, so status bar icons must stay **dark** on dev and the band does not double-pad.
- **Arrow and logo accessibility (no double announcement):** today both `HubLogo` (`src/features/shops/HubLogo.tsx:14`) and `Wordmark` (`src/components/domain/Wordmark.tsx:16`) set `accessibilityLabel={t("common.appName")}`. Add `decorative?: boolean` to `Wordmark` so when nested inside `HubLogo` it hides itself from the accessibility tree (`accessible={false}`, `accessibilityElementsHidden`, `importantForAccessibility="no-hide-descendants"`, and `aria-hidden` on web). Both the arrow and logo call `useOpenHub()` as separate pressables in `flex-row items-center justify-between` with the logo centred via absolute non-blocking wrapper (`pointer-events: "box-none"`):
  - Arrow (`testID="hub-band-back"`): `accessibilityRole="link"`, `accessibilityLabel={t("hub.backToHub")}`.
  - Logo (`HubLogo`, `testID="back-to-hub"`): `accessibilityRole="link"`, `accessibilityLabel={t("hub.logoLinkLabel")}` (distinct from arrow, no double announcement).
- **Right slot:**
  - Visitor: extract `HubSignInButton` from `HubScreen.tsx:172-179` (`h-button-height-sm min-w-[44px] items-center justify-center rounded-full border border-white/40 px-6`, white semibold label `t("visitor.signIn")`). Pass `testID="hub-sign-in"` in `HubScreen` and `testID="visitor-sign-in"` in the band so existing tests keep matching.
  - Customer: add optional `tone?: "light" | "dark"` to `NotificationBell` (`src/components/domain/NotificationBell.tsx:11-37`). When `"dark"`, icon stroke is `colors.white` (`#FFFFFF`); badge keeps `bg-danger-500` (`#DC3B30`) with white text and adds `border border-[#171412]` to cleanly separate it from the white bell outline.
- **Profile menu row:** add a bottom `<MenuBlock>` in `src/features/account/CustomerProfileMenu.tsx` with `icon: Compass`, `key: "hub"`, `label: t("hub.backToHub")`, `onPress: openHub` (`useOpenHub()`). Gate it on `Boolean(shopId)` (`CustomerProfileMenu.tsx:22`) so it does **not** appear inside `/me` on the bare hub (`app/(customer)/me/index.tsx:8`). Placing it below `settings`/`privacy`/`about` preserves `tests/unit/profile-hubs-consistency.test.ts:16-24` and `tests/unit/customer-profile-order.test.ts:34-41`.
- **Safe-area/status-bar note for web:** `<StatusBar>` is a native API (no-op on web); on web `app/+html.tsx:23` already sets `<meta name="theme-color" content="#171412" />` and `app/+html.tsx:26` sets `black-translucent`.
- **No hidden tab:** the hub is not mounted inside a hidden tab; it renders at `/` when `status === "no-slug"` (`app/index.tsx:22`).
- **Android and browser Back:** unchanged. `/home` stays in `ROOT_ROUTES` (`src/lib/navigation/parents.ts:9-14`); `useHardwareBack` (`src/lib/navigation/use-back.ts:55-64`) returns `false` and keeps default OS Back.
- **Direct link without ever visiting the hub:** `hubUrl(baseDomain, window.location)` (`src/features/shops/hub-url.ts:4-10`) builds the bare origin from `baseDomain` and `window.location` only — never `document.referrer` or history. Works on cold loads, and on the shared dev worker `currentShopSlug()` clears `sessionStorage["zenc.shop"]` on bare `/` (`src/features/shops/host.ts:28-34`).
- **Native app leaving a business (`router.replace("/")`):** today this does **not** work when `EXPO_PUBLIC_DEV_SHOP_SLUG` is set. `useOpenHub` (`src/features/shops/use-open-hub.ts:13`) calls `router.replace("/")`, but `currentShopSlug()` on native always returns `validShopSlug(EXPO_PUBLIC_DEV_SHOP_SLUG)` (`src/features/shops/host.ts:22`), memoized once in `CurrentShopProvider.tsx:18`. Because `status` remains `"ready"` (not `"no-slug"`), `app/index.tsx:22` skips `HubScreen`, `app/index.tsx:25` redirects a signed-in customer back to `/home`, and `src/features/auth/session.ts:76-78` redirects a signed-out visitor back to `/home`. Deferred until native ships with hub support (will need stateful `slug` in `CurrentShopProvider`).
- **Owner or professional opening the visitor page:** when signed in on their own shop, `resolveAuthRedirect` (`src/features/auth/session.ts:109-116`) redirects them out of `(customer)` routes to `/agenda` or `/my-agenda`. On another shop's host, `resolveShopRoute` (`src/features/shops/shop-route.ts:32`) redirects them to their own subdomain. Signed out, they are treated as ordinary visitors and see `Entrar`.

### Component Shape and Files

New: `src/features/shops/ShopHubBand.tsx` — `{ right: ReactNode }` (or `{ mode: "visitor" | "customer" }`): owns `insets.top`, fixed `#171412` background, `max-w-[460px] px-5` inner row, `h-14` content height (`min-h-[44px]` touch targets), arrow + centred `HubLogo scheme="dark" size={24}` + `right`, and focus-gated `StatusBar`.

Also extract `HubSignInButton` (in `src/features/hub/HubSignInButton.tsx` or `ShopHubBand.tsx`), update:
- `src/components/domain/Wordmark.tsx` (`decorative?: boolean`)
- `src/features/shops/HubLogo.tsx` (pass `decorative` to `Wordmark`, accept optional `accessibilityLabel`)
- `src/components/domain/NotificationBell.tsx` (`tone?: "light" | "dark"`)
- `src/features/hub/HubScreen.tsx` (reuse `HubSignInButton`)
- `src/features/shops/ShopProfileView.tsx` (visitor mode renders `ShopHubBand` above `RefreshableScrollView`, plain `Text` title inside, drops `ScreenTopBar`)
- `app/(customer)/(tabs)/home.tsx` (customer mode renders `ShopHubBand` above `RefreshableScrollView`, plain `Text` title inside, drops `ScreenTopBar`)
- `src/features/account/CustomerProfileMenu.tsx` (bottom `MenuBlock` with `menu-hub` when `Boolean(shopId)`)

---

## B. `ServiceCard` Overflow

In `src/components/domain/ServiceCard.tsx:38-58`:
- Left `<View>` (line 41) lacks `flex-1 min-w-0`, so long names push the price off screen.
- `cardClass` (line 38) has `justify-between` but no horizontal gap between name and price.
- Price `<Text>` (line 53) lacks `shrink-0` and `numberOfLines={1}`.
- The `Scissors` icon was already removed (`tests/unit/empty-state-icons.test.ts:37-50`); only the 14 px `Clock` next to duration remains (`ServiceCard.tsx:44`).

Change (3 lines, no new dependency):
- `cardClass`: add `gap-3`.
- Left `<View>`: `className="flex-1 min-w-0"`.
- Price `<Text>`: `className="shrink-0 text-xl font-display-bold text-primary-600"` and `numberOfLines={1}` (on web, RNW emits `white-space: nowrap`; combined with `flexShrink: 0` the price never shrinks, wraps, or clips).

Width check at 320 px: `p-5` outer leaves a 280 px card; `p-4` inside leaves 248 px content width. With `gap-3` (12 px) and `"a partir de R$ 1.200,00"` in condensed Oswald Bold 20 px (~160–170 px), the name keeps ~66–76 px and wraps onto multiple lines while the price stays intact on one line. At 360 px the name gets ~106–116 px.

---

## C. Blank Page After a Deploy

### Why It Happens

`wrangler.jsonc:9,15` sets `"not_found_handling": "single-page-application"`. For seconds after a deploy, a browser with the previous HTML requests `/_expo/static/js/web/entry-<old>.js`, which no longer exists. Cloudflare serves `index.html` with **HTTP 200** (`text/html`). A `<script>` element's `error` event does **not** fire for HTTP 200; instead the browser fails to parse HTML as JS (`SyntaxError: Unexpected token '<'`), firing a script error event on `window`.

### Exact Behaviour (in Order)

Place a tiny inline script `ASSET_RECOVERY_SCRIPT` in `src/lib/web/asset-recovery-script.ts` (following `src/features/install/capture-script.ts`) and inject it in `app/+html.tsx` **before** `{headNodes}` and `{bodyNodes}`. Static export includes `app/+html.tsx` in every generated HTML file; native ignores it completely. No Content Security Policy exists in the repo (`grep` found none across `src`, `app`, `public`, `tests`, `scripts`, `wrangler.jsonc`).

1. **Attach before app scripts:** `window.addEventListener("error", onError, true)` (capture phase catches **both** `target.tagName === "SCRIPT"` load errors on 404/network/MIME block **and** `ErrorEvent` parse errors where `event.filename` points to `/_expo/`).
2. **Filter:** ignore everything if `window.__zencBooted === true`. Match only if:
   - `event.target && event.target.tagName === "SCRIPT"` and `(event.target.src || "").indexOf("/_expo/") !== -1`, **or**
   - `(event.filename || "").indexOf("/_expo/") !== -1` and `(event.error instanceof SyntaxError || /Unexpected token/.test(String(event.message || "")))`.
3. **App boot flag:** set `window.__zencBooted = true` at top level of `app/_layout.tsx` (when `typeof window !== "undefined"`), so post-boot errors never trigger reload or fallback.
4. **Loop guard (`sessionStorage`):** key `"zenc.assetReloadAt"`, window `60000` ms. Wrap storage access in `try/catch`.
   - If `sessionStorage` is readable/writable AND `Date.now() - Number(prev || 0) > 60000`: write `String(Date.now())`, call `window.location.reload()`, return.
   - Otherwise (already reloaded within 60 s, **or** `sessionStorage` threw/is blocked — never loop blindly): go to step 5.
5. **Fallback UI (rendered once):** pick language from `localStorage.getItem("zenc.language")` (`src/i18n/index.ts:38`, inside `try/catch`, when `"pt"`, `"en"`, or `"es"`), else `navigator.language` prefix (`en`/`es`/`pt`), else `"pt"` (matching `src/i18n/language.ts:4-8`; `document.documentElement.lang` is only the static export's `"pt-BR"` default until JS runs, `app/+html.tsx:17`). Replace or overlay `document.body` with a plain inline-styled card (`#F7F3EE` bg, `#171412` text, `role="alert"`) containing the localized message and a button calling `window.location.reload()`.

Note: `public/_headers` currently only sets `Cache-Control: no-cache` for `/sw.js` and `/manifest.json` (`public/_headers:1-4`); adding HTML revalidation headers is optional and not required for the recovery script to work.

### Can Missing `/_expo/*` Answer 404?

Not with `wrangler.jsonc`'s pure-assets config alone: `assets.not_found_handling: "single-page-application"` applies uniformly to every missing path, with no built-in exclude rule. Returning 404 for `/_expo/*` requires adding a minimal Worker script (`main: "src/worker.ts"`, `run_worker_first: ["/_expo/*"]`) that returns `404` when `env.ASSETS.fetch(request)` misses under `/_expo/`. Note: **404 alone still leaves a blank page** — `ASSET_RECOVERY_SCRIPT` is still required to reload the user. Recommend shipping `ASSET_RECOVERY_SCRIPT` now with no Worker script; add the `/_expo/*` 404 Worker only later if cleaner 404 logs are wanted (it changes the deploy model and `tests/unit/deploy-config.test.ts:88,105`).

---

## Texts (pt-BR first)

| Key | pt-BR | en | es |
| --- | --- | --- | --- |
| `hub.backToHub` (existing) | `Ver estabelecimentos na Zenc` | `See businesses on Zenc` | `Ver negocios en Zenc` |
| `hub.logoLinkLabel` (new) | `Ir para a página inicial da Zenc` | `Go to Zenc home` | `Ir al inicio de Zenc` |
| `visitor.signIn` (existing) | `Entrar` | `Sign in` | `Entrar` |
| `common.appName` (existing) | `Zenc` | `Zenc` | `Zenc` |
| Inline fallback title (`ASSET_RECOVERY_SCRIPT`) | `Não foi possível carregar a página` | `Could not load the page` | `No se pudo cargar la página` |
| Inline fallback body (`ASSET_RECOVERY_SCRIPT`) | `O site acabou de ser atualizado ou houve uma falha de conexão.` | `The site was just updated or there was a connection issue.` | `El sitio acaba de actualizarse o hubo un problema de conexión.` |
| Inline fallback button (`ASSET_RECOVERY_SCRIPT`) | `Recarregar` | `Reload` | `Recargar` |

No forbidden terms appear in any user-facing text above.

---

## Tests

### Existing Tests That Change on Purpose

- `tests/unit/visitor-home.test.ts:136` — `wordmark-dot` changes from `#7A1F2B` (`light`) to `#C4455A` (`dark`).
- `tests/unit/empty-state-icons.test.ts:45` — `expect(nameNode.parent?.props.className).toBeUndefined()` changes to expect `flex-1` and `min-w-0` (line 46 `.not.toContain("gap-2")` stays green because we use `gap-3`).
- `tests/unit/customer-home-packages.test.ts:19` and `tests/unit/self-booking-customer.test.ts:30` — unused `ScreenTopBar` mocks can be removed if `home.tsx` drops `ScreenTopBar`.
- (Only if optional `/_expo/*` Worker is added) `tests/unit/deploy-config.test.ts:88,105`.

### Tests to Add

**Unit (Jest + RNTL):**
- `ShopHubBand`: renders arrow (`hub-band-back`), centred `back-to-hub` with `WORDMARK_COLOR.dark` dot, visitor `visitor-sign-in` vs customer `notification-bell` with white icon and `#171412` badge border; distinct accessible labels, `Wordmark` hidden when `decorative`; `StatusBar` `"light"` only when focused and non-demo.
- `CustomerProfileMenu`: `menu-hub` shown when `shop` is present, hidden when `shop` is `null` (hub `/me`).
- `ServiceCard`: left wrapper has `flex-1 min-w-0`, card has `gap-3`, price has `shrink-0` and `numberOfLines={1}` with `"a partir de R$ 1.200,00"`.
- `asset-recovery-script.test.ts` (following `tests/unit/install-capture.test.ts`): run in `vm` — HTML `SyntaxError` on `/_expo/` triggers one reload and writes `sessionStorage`; second failure within 60 s shows fallback in `pt`, `en`, `es` (no reload); blocked `sessionStorage` shows fallback immediately; `window.__zencBooted = true` ignores errors; non-`/_expo/` errors ignored; 404 script `target.tagName === "SCRIPT"` triggers reload.
- `tests/unit/html-head.test.ts`: asserts `ASSET_RECOVERY_SCRIPT` marker appears before bundle scripts.

**Playwright (web):**
- Business home at 320×640, 390×844, 1280×800: visitor and signed-in customer bands visible, edge-to-edge `#171412` background on desktop, inner row aligned with content column; arrow and logo both navigate to hub; `menu-hub` navigates from `/profile` to hub; `notifications.web.spec.ts:86-92` still passes.
- `ServiceCard` at 320 px and 360 px with long name + `"a partir de R$ 1.200,00"`: name wraps (`height > single line`), price bounding box stays fully inside card, single line, no horizontal scroll.
- Post-deploy recovery (`scripts/serve-web-static.mjs` already serves `index.html` with 200 for missing files): use `page.route("**/_expo/static/js/web/*.js", ...)` to serve HTML with status 200 on request #1 and pass through on request #2 → auto-reloads once and renders app. Variant serving HTML on both requests → shows fallback alert + `"Recarregar"` button without looping.

---

## Work Split

1. **PR 1 — B (`ServiceCard`)**: tiny isolated fix + unit & Playwright 320/360 px tests.
2. **PR 2 — C (Post-deploy recovery)**: `asset-recovery-script.ts`, `+html.tsx`, `__zencBooted` in `app/_layout.tsx`, `vm` unit tests, Playwright HTML-for-JS test.
3. **PR 3 — A (Hub return band + profile menu row)**: `Wordmark`/`HubLogo` `decorative`, `NotificationBell` `tone`, `HubSignInButton`, `ShopHubBand`, `ShopProfileView`, `home.tsx`, `CustomerProfileMenu`, i18n key `hub.logoLinkLabel`, unit & Playwright tests.

Each PR is independently shippable and revertible.

---

## Risks

| Risk | Mitigation / Test |
| --- | --- |
| Status bar stuck `"light"` when switching tabs (`lazy: false` keeps `home` mounted) | Gate `<StatusBar>` with `useIsFocused()` AND `!isDemoEnvironment(...)`; unit test focused vs unfocused vs demo. |
| Double screen-reader announcement on logo | `decorative` prop hides `Wordmark` inside `HubLogo`; unit test asserts only the link is accessible, distinct from arrow. |
| Infinite reload loop in `ASSET_RECOVERY_SCRIPT` (e.g. broken deploy or blocked `sessionStorage`) | 60 s `sessionStorage` timestamp + fallback immediately when storage throws; `vm` & Playwright tests. |
| False reload from a post-boot JS error or third-party script | Filter strictly on `/_expo/` + `SyntaxError`/script tag AND ignore when `window.__zencBooted === true`; `vm` tests. |
| Tight name column at 320 px with `"a partir de R$ 1.200,00"` | Name wraps cleanly while price stays uncut; Playwright verifies both boxes inside card at 320 px & 360 px. |
| Existing `visitor-home.test.ts` / `empty-state-icons.test.ts` assumptions | Updated intentionally in PR 3 / PR 1 as listed above. |

---

## Open Questions

1. **Should `business.tsx` stay without the band?** Recommend **no band** (it already has a back arrow to `/home`; two back arrows with different targets hurt clarity).
2. **Should the band stay fixed or scroll away on the home screen?** Recommend **fixed above `RefreshableScrollView`** (cleaner pull-to-refresh seam on web, way back always visible).
3. **At 320 px with `"a partir de R$ 1.200,00"`, is ~70 px acceptable for the name column, or should `"a partir de"` stack above the price on narrow cards?** Recommend **keep single line first** (matches the explicit rule "price never breaks") and inspect the Playwright 320 px screenshot during PR 1 review.
4. **Add the optional `/_expo/*` 404 Worker now or keep pure static assets?** Recommend **defer** — pure assets are simpler and `ASSET_RECOVERY_SCRIPT` is what actually prevents the blank page.
