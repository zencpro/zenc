# Hub Return Band, `ServiceCard` Overflow, and Post-Deploy Recovery

Date: 2026-12-31 · Spec: `docs/superpowers/specs/2026-12-31-hub-return-design.md` (Section 0 wins) · Model: `docs/superpowers/plans/2026-12-30-details-leftovers.md`
Scope: Parts **A, B, C** run **at the same time** in separate worktrees (zero file overlap). One PR, commits in order **B → C → A**.
Rules: simple English; reuse existing components; strict lint; no new dependency; no DB migration; no forbidden terms. Run Jest as `npx jest --maxWorkers=2`.
E2E session rule: every made-up session builds its JWT header with `btoa(JSON.stringify({ alg: "none" }))`, never a literal that looks like a token.

---

## 0. Rulings That Win Over Spec Body (`spec §0`)

1. One PR, one commit per piece, in order **B, C, A**.
2. Native apps hold one fixed business (`EXPO_PUBLIC_DEV_SHOP_SLUG`). One helper `canLeaveBusiness()` (`Platform.OS === "web"`) gates both `ShopHubBand` and `CustomerProfileMenu`: on native, the band renders non-pressable `Wordmark` alone (no arrow, no link) and the menu hides `menu-hub`.
3. No band on `business.tsx`; band stays fixed above `RefreshableScrollView`; no `/_expo/*` 404 Worker now; `ServiceCard` price stays one line.
4. Recovery script covers the second page still serving the old HTML/JS: renders fallback message + button, **never** loops.
5. Sign-in screen (`app/(auth)/login.tsx`) keeps its logo and button unchanged.
7. The arrow is `ChevronLeft`, the one `ScreenHeader` uses and the mock-up showed, not `ArrowLeft`; its glyph lines up with the content column.
8. The unit test of the band mocks nothing of the band itself; the native case mocks only `Platform.OS`.
6. Branch sits on top of block 4 (`docs/superpowers/plans/2026-12-30-details-leftovers.md`).

---

## Ownership Table (One Part Per File — Zero Overlap)

| Part | Owned files |
| --- | --- |
| **A — Band & menu row** | New: `src/features/shops/can-leave-business.ts`, `src/features/hub/HubSignInButton.tsx`, `src/features/shops/ShopHubBand.tsx`, `tests/unit/shop-hub-band.test.ts`, `tests/e2e/hub-return.web.spec.ts`. Edited: `src/components/domain/Wordmark.tsx`, `src/features/shops/HubLogo.tsx`, `src/components/domain/NotificationBell.tsx`, `src/features/hub/HubScreen.tsx`, `src/features/shops/ShopProfileView.tsx`, `app/(customer)/(tabs)/home.tsx`, `src/features/account/CustomerProfileMenu.tsx`, `src/i18n/locales/pt.ts`, `src/i18n/locales/en.ts`, `src/i18n/locales/es.ts`, `tests/unit/visitor-home.test.ts`, `tests/unit/wordmark.test.ts`, `tests/unit/customer-profile-menu.test.ts`, `tests/unit/customer-home-packages.test.ts`, `tests/unit/self-booking-customer.test.ts`. |
| **B — `ServiceCard`** | New: `tests/e2e/service-card-overflow.web.spec.ts`. Edited: `src/components/domain/ServiceCard.tsx`, `tests/unit/service-card.test.ts`, `tests/unit/empty-state-icons.test.ts`. |
| **C — Post-deploy page** | New: `src/lib/web/asset-recovery-script.ts`, `tests/unit/asset-recovery-script.test.ts`, `tests/e2e/asset-recovery.web.spec.ts`. Edited: `app/+html.tsx`, `app/_layout.tsx`, `tests/unit/html-head.test.ts`, `tests/unit/html-document-nodes.test.ts`, `tests/unit/root-layout.test.ts`. |

Only **Part A** edits the three locale files (new key: `hub.logoLinkLabel`). Part C's three texts live inside `ASSET_RECOVERY_SCRIPT`.

---

## Part A — Hub Return Band & Profile Menu Row

### Exact Geometry at 320, 360, 390, and 1280 px

- Outer band: `w-full` with fixed `backgroundColor: DEFAULT_COLORS.ink` (`#171412`), `paddingTop: insets.top` (never `bg-ink`, which shop themes shift).
- Inner row: `mx-auto h-14 w-full max-w-[460px] flex-row items-center justify-between px-5` (56 px tall, 20 px side padding; caps at 460 px so inner 420 px aligns to the pixel with `max-w-[420px]` inside `p-5`).
- Left arrow (`ArrowLeft size={24}`): `h-11 w-11 items-start justify-center` (44×44 touch box, glyph flush with left content edge).
- Centre logo (`size={24}`): `absolute inset-0 items-center justify-center` with `pointerEvents="box-none"` so it sits at **true** horizontal center regardless of slot widths. `"ZENC."` in Oswald Bold 24 px (`letterSpacing: 1.44`, gap `1.2`, dot `4`) is ~55–60 px wide (conservative max **60 px**, half = **30 px**).
- Right visitor button: `HubSignInButton` with `compact` (`h-button-height-sm min-w-[44px] rounded-full border border-white/40 px-4`, `text-sm font-sans-semibold text-white`, `numberOfLines={1}`). Width incl. 2 px border: `"Entrar"` max **80 px**, `"Sign in"` max **86 px**. `HubScreen`'s `px-6 text-base` is ~102–108 px — at 320 px that leaves only **2 px** beside the centered logo! `compact` leaves **24–30 px** visual gap (**16 px** even with logo `hitSlop={8}`). `HubScreen` keeps default `compact={false}` (`px-6 text-base`).

| Viewport | Row | Content | Center | Logo (60) | Arrow (44) | Gap L | `"Entrar"` (80) | Gap R | `"Sign in"` (86) | Gap R |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **320** | `0..320` | `20..300` | **160** | `130..190` | `20..64` | 66 px | `220..300` | **30 px** | `214..300` | **24 px** |
| **360** | `0..360` | `20..340` | **180** | `150..210` | `20..64` | 86 px | `260..340` | **50 px** | `254..340` | **44 px** |
| **390** | `0..390` | `20..370` | **195** | `165..225` | `20..64` | 101 px | `290..370` | **65 px** | `284..370` | **59 px** |
| **1280** | `410..870` | `430..850` | **640** | `610..670` | `430..474` | 136 px | `770..850` | **100 px** | `764..850` | **94 px** |

*Page title below the band:* both `ShopProfileView` (`mode="visitor"`) and `SignedInCustomerHome` use `<Screen edges={["left", "right"]}>`, mount `<ShopHubBand ... />` **fixed above** `<RefreshableScrollView>`, drop `<ScreenTopBar>`, and place `<Text accessibilityRole="header" className="w-full max-w-[420px] text-3xl leading-[44px] font-display-bold text-ink">{title}</Text>` as the first child of `<View className="items-center gap-4 p-5">` inside the scroll view. It sits 20 px below the band edge (26 px below the 44 px bell inside the 56 px band, keeping `notifications.web.spec.ts:91` green), aligns flush with the left arrow and 420 px column, and scrolls under the fixed band.

### Ready-to-Paste Contracts

```ts
// src/features/shops/can-leave-business.ts
import { Platform } from "react-native";

export const canLeaveBusiness = () => Platform.OS === "web";
```
```ts
// Wordmark.tsx: add decorative?: boolean
// decorative=true: View uses accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" aria-hidden (no label/role).
export type WordmarkProps = { decorative?: boolean; scheme?: "dark" | "light"; size?: number };

// HubLogo.tsx: add optional accessibilityLabel; always renders <Wordmark {...wordmark} decorative />
export type HubLogoProps = Omit<WordmarkProps, "decorative"> & { accessibilityLabel?: string; className?: string };

// NotificationBell.tsx: tone="light" (default, unchanged) | "dark" (white icon + border border-[#171412] on badge)
export type NotificationBellProps = { tone?: "dark" | "light" };

// src/features/hub/HubSignInButton.tsx
// compact=false (HubScreen): px-6, text-base. compact=true (ShopHubBand): px-4, text-sm, numberOfLines={1}.
// Both: h-button-height-sm min-w-[44px] items-center justify-center rounded-full border border-white/40, text white semibold.
export type HubSignInButtonProps = { compact?: boolean; onPress: () => void; testID: string };
```
```tsx
// src/features/shops/ShopHubBand.tsx
import { useFocusEffect, useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { ChevronLeft } from "lucide-react-native";
import { useCallback, useState } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { NotificationBell } from "../../components/domain/NotificationBell";
import { Wordmark } from "../../components/domain/Wordmark";
import { isDemoEnvironment } from "../../lib/demo";
import { DEFAULT_COLORS } from "../../lib/design/colors";
import { HubSignInButton } from "../hub/HubSignInButton";
import { canLeaveBusiness } from "./can-leave-business";
import { HubLogo } from "./HubLogo";
import { useOpenHub } from "./use-open-hub";

export function ShopHubBand({ mode }: { mode: "customer" | "visitor" }) {
  const { t } = useTranslation();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const openHub = useOpenHub();
  const canLeave = canLeaveBusiness();
  const [focused, setFocused] = useState(true);

  useFocusEffect(useCallback(() => {
    setFocused(true);
    return () => setFocused(false);
  }, []));

  const lightStatus = focused && !isDemoEnvironment(process.env.EXPO_PUBLIC_APP_ENV);

  return (
    <View style={{ backgroundColor: DEFAULT_COLORS.ink, paddingTop: insets.top, width: "100%" }} testID="shop-hub-band">
      <StatusBar style={lightStatus ? "light" : "dark"} />
      <View className="mx-auto h-14 w-full max-w-[460px] flex-row items-center justify-between px-5">
        {canLeave ? (
          <Pressable accessibilityLabel={t("hub.backToHub")} accessibilityRole="link" className="h-11 w-11 items-start justify-center" hitSlop={8} onPress={openHub} testID="hub-band-back">
            <ChevronLeft color={DEFAULT_COLORS.white} size={24} />
          </Pressable>
        ) : <View className="h-11 w-11" />}
        <View className="flex-row items-center">
          {mode === "visitor" ? <HubSignInButton compact onPress={() => router.push("/login")} testID="visitor-sign-in" /> : <NotificationBell tone="dark" />}
        </View>
        <View className="absolute inset-0 items-center justify-center" pointerEvents="box-none">
          {canLeave ? <HubLogo accessibilityLabel={t("hub.logoLinkLabel")} scheme="dark" size={24} /> : <Wordmark scheme="dark" size={24} />}
        </View>
      </View>
    </View>
  );
}
```

- `pt`: `logoLinkLabel: "Ir para a página inicial da Zenc"`, `en`: `"Go to Zenc home"`, `es`: `"Ir al inicio de Zenc"` (`hub:` at `pt.ts:664`, `en.ts:665`, `es.ts:664`).
- *`CustomerProfileMenu.tsx`:* below `settings`/`privacy`/`about`, add `{shopId && canLeaveBusiness() ? <MenuBlock items={[{ icon: Compass, key: "hub", label: t("hub.backToHub"), onPress: openHub }]} /> : null}` (import `Compass`, `canLeaveBusiness`, `useOpenHub`).

### Steps (Tests First)

1. Write `tests/unit/shop-hub-band.test.ts`:
   - *visitor mode (web)*: `#171412` background with `insets.top` padding; `hub-band-back` (`link`, `hub.backToHub`); centered `back-to-hub` (`link`, `hub.logoLinkLabel`, distinct from arrow) with `#C4455A` dot and decorative hidden `Wordmark`; `visitor-sign-in` (`px-4`, `text-sm`, pushes `/login`).
   - *customer mode (web)*: renders `NotificationBell` with white icon and `#171412` badge border when unread > 0; no `visitor-sign-in`.
   - *native (`canLeaveBusiness` false)*: hides `hub-band-back` and `back-to-hub`, renders non-pressable `wordmark` alone, keeps right slot.
   - *status bar*: `light` when focused and non-demo; `dark` on blur cleanup; `dark` when `EXPO_PUBLIC_APP_ENV === "dev"`.
   - *navigation*: arrow and logo both call `openHub`.
2. Add *`decorative` hides `Wordmark` with no label/role* to `tests/unit/wordmark.test.ts`; add *`menu-hub` shown only when `shop` is set and `canLeaveBusiness()` is true, pressing calls `openHub`* to `tests/unit/customer-profile-menu.test.ts`.
3. Create `tests/e2e/hub-return.web.spec.ts` (320×640, 360×640, 390×844, 1280×800): PT `"Entrar"` + EN `"Sign in"` + signed-in customer via `signInAsCustomer` (uses `btoa(JSON.stringify({ alg: "none" }))`); assert logo center within 2 px of viewport center, zero overlap and ≥ 16 px gap vs arrow and button, edge-to-edge `#171412` at 1280 px, arrow aligned with content column, title below band, `hub-band-back` / `back-to-hub` / `/profile` `menu-hub` navigate to hub.
4. Add `hub.logoLinkLabel` to `pt.ts`, `en.ts`, `es.ts`; create `can-leave-business.ts`, `HubSignInButton.tsx`; update `Wordmark.tsx`, `HubLogo.tsx`, `NotificationBell.tsx`, `HubScreen.tsx` (reuse `HubSignInButton` with `testID="hub-sign-in"`).
5. Create `ShopHubBand.tsx`; update `ShopProfileView.tsx` (visitor mode only), `app/(customer)/(tabs)/home.tsx`, and `CustomerProfileMenu.tsx`.
6. Update existing tests below.

### Existing Tests Changed (File, Line, Why)

- `tests/unit/visitor-home.test.ts:34` — add `useFocusEffect` to `expo-router` mock (`ShopHubBand`).
- `tests/unit/visitor-home.test.ts:136` — `wordmark-dot` `#7A1F2B` → `#C4455A` (dark band uses `WORDMARK_COLOR.dark`).
- `tests/unit/customer-home-packages.test.ts:11,19,57,62,65` — add `useFocusEffect` to `expo-router` mock, drop unused `ScreenTopBar` mock, answer `count_unread_notifications` (`0`) in `mockRpc`, and count only `list_customer_packages` calls (since `NotificationBell` now calls `mockRpc` on mount).
- `tests/unit/self-booking-customer.test.ts:30` — drop unused `ScreenTopBar` mock.
- `tests/unit/customer-profile-menu.test.ts:10` — add `replace: mockReplace` to `expo-router` mock for `menu-hub` press test.

**Must NOT change:** `app/(auth)/login.tsx` (§0.5), `ShopProfileView` `mode="business"`, `ScreenTopBar.tsx`, `profile-hubs-consistency.test.ts` & `customer-profile-order.test.ts` invariants, `src/lib/navigation/parents.ts`, `src/features/shops/host.ts`, `src/features/shops/hub-url.ts`.

**Done when:** `npx jest --maxWorkers=2 tests/unit/shop-hub-band.test.ts tests/unit/wordmark.test.ts tests/unit/hub-screen.test.ts tests/unit/visitor-home.test.ts tests/unit/customer-home-packages.test.ts tests/unit/self-booking-customer.test.ts tests/unit/customer-profile-menu.test.ts tests/unit/customer-profile-order.test.ts tests/unit/profile-hubs-consistency.test.ts tests/unit/locale-parity.test.ts tests/unit/no-hardcoded-text.test.ts` · `npx tsc --noEmit` · `npx eslint` on A's TS/TSX files.

---

## Part B — `ServiceCard` Overflow

### Ready-to-Paste Change (`src/components/domain/ServiceCard.tsx:38-58`)

```tsx
const cardClass = `flex-row items-center justify-between gap-3 rounded-[20px] p-4 ${selected ? "bg-primary-50 border-[1.5px] border-primary-400" : "bg-neutral-50"}`;
// Line 41:
<View className="flex-1 min-w-0">
// Line 53:
<Text className="shrink-0 text-xl font-display-bold text-primary-600" numberOfLines={1} style={{ fontVariant: ["tabular-nums"] }}>
```

At 320 px: 280 px card (`p-5` outer) → 248 px inner (`p-4`). With `gap-3` (12 px) and `"a partir de R$ 1.200,00"` (~160–170 px), the name keeps **66–76 px** and wraps while price stays uncut on one line. At 360 px: **106–116 px**.

### Steps (Tests First)

1. `tests/unit/service-card.test.ts`: add *long name with `"a partir de R$ 1.200,00"` sets `gap-3` on card, `flex-1 min-w-0` on name wrapper, and `shrink-0` + `numberOfLines={1}` on price*.
2. `tests/unit/empty-state-icons.test.ts:45`: update assertion (see below).
3. Create `tests/e2e/service-card-overflow.web.spec.ts`: at 320×640 and 360×640 with long service name + two professionals producing `"a partir de R$ 1.200,00"`, assert name wraps (`height > 28`), price stays single-line inside card right edge, and `scrollWidth <= viewportWidth`.
4. Edit those 3 lines in `src/components/domain/ServiceCard.tsx`.

### Existing Tests Changed (File, Line, Why)

- `tests/unit/empty-state-icons.test.ts:45` — `expect(nameNode.parent?.props.className).toBeUndefined()` → expect `flex-1` and `min-w-0`. Line 46 (`.not.toContain("gap-2")`) stays green because Part B uses `gap-3`.

**Must NOT change:** `formatPriceBRL`, `Clock` row, `onPress`/`accessibilityState`, callers, locale files.

**Done when:** `npx jest --maxWorkers=2 tests/unit/service-card.test.ts tests/unit/empty-state-icons.test.ts tests/unit/price-on-request-service.test.ts tests/unit/component-exports.test.ts` · `npx tsc --noEmit` · `npx eslint src/components/domain/ServiceCard.tsx`.

---

## Part C — Blank Page After a Deploy

### Ready-to-Paste Recovery Script (`src/lib/web/asset-recovery-script.ts`)

Pure ES5 (no modern syntax; `top/right/bottom/left` instead of `inset`), wrapped in `try/catch` (cannot throw), **no** `innerHTML` or manual escaping (`createElement` + `textContent`), handles `document.body === null` via `DOMContentLoaded`, checks `err.name === "SyntaxError"` (safe across `vm` realms), and never loops when the second page is still old.

```ts
// Inlined in <head> before Expo's headNodes/bodyNodes (app/+html.tsx). Pure ES5, no innerHTML, cannot throw.
export const ASSET_RECOVERY_SCRIPT = `(function () {
  try {
    var RELOAD_KEY = "zenc.assetReloadAt";
    var LANG_KEY = "zenc.language";
    var WINDOW_MS = 60000;
    var handled = false, waitingBody = false;
    var TEXTS = {
      pt: ["Não foi possível carregar a página", "O site acabou de ser atualizado ou houve uma falha de conexão.", "Recarregar"],
      en: ["Could not load the page", "The site was just updated or there was a connection issue.", "Reload"],
      es: ["No se pudo cargar la página", "El sitio acaba de actualizarse o hubo un problema de conexión.", "Recargar"]
    };

    function pickLang() {
      var stored = "";
      try { stored = window.localStorage.getItem(LANG_KEY) || ""; } catch (_e) {}
      if (stored === "pt" || stored === "en" || stored === "es") return stored;
      var nav = "";
      try { nav = String((window.navigator && window.navigator.language) || "").toLowerCase(); } catch (_e) {}
      var base = nav.split("-")[0].split("_")[0];
      return base === "en" || base === "es" ? base : "pt";
    }

    function renderFallback() {
      try {
        if (!document.body || document.getElementById("zenc-asset-recovery")) return;
        var copy = TEXTS[pickLang()];
        var box = document.createElement("div");
        box.id = "zenc-asset-recovery";
        box.setAttribute("role", "alert");
        box.style.cssText = "position:fixed;top:0;right:0;bottom:0;left:0;z-index:2147483647;background:#F7F3EE;color:#171412;display:flex;align-items:center;justify-content:center;padding:24px;font-family:system-ui,-apple-system,sans-serif;text-align:center;";
        var card = document.createElement("div");
        card.style.cssText = "max-width:360px;width:100%;";
        var title = document.createElement("h1");
        title.textContent = copy[0];
        title.style.cssText = "font-size:20px;line-height:28px;margin:0 0 8px;font-weight:700;";
        var body = document.createElement("p");
        body.textContent = copy[1];
        body.style.cssText = "font-size:15px;line-height:22px;margin:0 0 20px;color:#564A3D;";
        var btn = document.createElement("button");
        btn.type = "button";
        btn.textContent = copy[2];
        btn.style.cssText = "min-height:44px;padding:0 24px;border-radius:9999px;border:0;background:#171412;color:#FFFFFF;font-size:15px;font-weight:600;cursor:pointer;";
        btn.onclick = function () { try { window.location.reload(); } catch (_e) {} };
        card.appendChild(title); card.appendChild(body); card.appendChild(btn);
        box.appendChild(card);
        while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
        document.body.appendChild(box);
      } catch (_e) {}
    }

    function showFallback() {
      if (document.body) { renderFallback(); return; }
      if (waitingBody || !document.addEventListener) return;
      waitingBody = true;
      document.addEventListener("DOMContentLoaded", renderFallback);
    }

    function shouldRecover(event) {
      if (!event || window.__zencBooted === true) return false;
      var target = event.target;
      var src = target && target.tagName === "SCRIPT" ? String(target.src || "") : "";
      if (src.indexOf("/_expo/") !== -1) return true;
      var file = event.filename ? String(event.filename) : "";
      if (file.indexOf("/_expo/") === -1) return false;
      var err = event.error;
      var msg = event.message ? String(event.message) : "";
      return Boolean((err && err.name === "SyntaxError") || /Unexpected token/.test(msg));
    }

    window.addEventListener("error", function (event) {
      try {
        if (handled || !shouldRecover(event)) return;
        handled = true;
        var now = Date.now();
        var reloaded = false;
        try {
          var s = window.sessionStorage;
          var prev = Number(s.getItem(RELOAD_KEY) || 0);
          if (!prev || now - prev > WINDOW_MS || prev > now) {
            s.setItem(RELOAD_KEY, String(now));
            window.location.reload();
            reloaded = true;
          }
        } catch (_e) {}
        if (!reloaded) showFallback();
      } catch (_e) {}
    }, true);
  } catch (_e) {}
})();`;
```

- `app/_layout.tsx` (after `initMonitoring();`, line 113): `if (typeof window !== "undefined") (window as Window & { __zencBooted?: boolean }).__zencBooted = true;`
- `app/+html.tsx`: inject `<script dangerouslySetInnerHTML={{ __html: ASSET_RECOVERY_SCRIPT }} />` **before** `INSTALL_CAPTURE_SCRIPT`, `<ScrollViewStyleReset />`, and `{headNodes}`.

### Steps (Tests First)

1. Write `tests/unit/asset-recovery-script.test.ts` — imports `ASSET_RECOVERY_SCRIPT` and executes **that exact string** via `vm.runInNewContext(ASSET_RECOVERY_SCRIPT, sandbox)` with stubbed `window`, `document`, `navigator`, `sessionStorage`, `localStorage`, and `Date` (mirroring `tests/unit/install-capture.test.ts`): ES5/no-`innerHTML` guard (no `const `, `let `, `=>`, backticks, `?.`, `??`, `inset:`, `innerHTML`); HTML `SyntaxError` on `/_expo/` reloads once and writes `sessionStorage["zenc.assetReloadAt"]`; 404 `<script>` error on `/_expo/` reloads once; second failure within 60 s (second page still old) skips reload and renders `role="alert"` fallback in `pt`/`en`/`es` (`localStorage["zenc.language"]` and `navigator.language`); failure after > 60 s reloads again; blocked/throwing `sessionStorage` never throws, never reloads, and shows fallback; `document.body === null` queues `DOMContentLoaded` and renders once body exists; `window.__zencBooted === true` and non-`/_expo/` errors are ignored; multiple errors in one load are handled once; button `onclick` calls `location.reload()`.
2. Update `tests/unit/html-head.test.ts`, `tests/unit/html-document-nodes.test.ts`, `tests/unit/root-layout.test.ts`.
3. Create `tests/e2e/asset-recovery.web.spec.ts`: `page.route("**/_expo/static/js/web/*.js", ...)` returns `<html>old</html>` (status 200) on request #1 and passes through on #2 → reloads once and renders app; HTML on both requests → shows `role="alert"` + `"Recarregar"` without looping.
4. Create `src/lib/web/asset-recovery-script.ts`; edit `app/+html.tsx` and `app/_layout.tsx`.

### Existing Tests Changed (File, Line, Why)

- `tests/unit/html-head.test.ts:25` — assert `zenc.assetReloadAt` appears before `__zencInstallPromptEvent`.
- `tests/unit/html-document-nodes.test.ts:21` — assert `zenc.assetReloadAt` precedes `/_expo/static/css/app.css` and `/_expo/static/js/web/entry.js`.
- `tests/unit/root-layout.test.ts` — assert `(window as { __zencBooted?: boolean }).__zencBooted === true` after loading `app/_layout.tsx`.

**Must NOT change:** `wrangler.jsonc`, `public/_headers`, `tests/unit/deploy-config.test.ts`, `INSTALL_CAPTURE_SCRIPT`, `headNodes`/`bodyNodes` contract, locale files.

**Done when:** `npx jest --maxWorkers=2 tests/unit/asset-recovery-script.test.ts tests/unit/html-head.test.ts tests/unit/html-document-nodes.test.ts tests/unit/root-layout.test.ts tests/unit/install-capture.test.ts tests/unit/deploy-config.test.ts` · `npx tsc --noEmit` · `npx eslint src/lib/web/asset-recovery-script.ts app/+html.tsx app/_layout.tsx`.

---

## Join, Playwright & Manual Checks

1. **Merge order:** **B → C → A** (one commit each; zero shared files).
2. **Playwright files to run (after `npm run e2e:export`):** new `hub-return.web.spec.ts`, `service-card-overflow.web.spec.ts`, `asset-recovery.web.spec.ts`; regressions `hub.web.spec.ts`, `hub-hosted-dev.web.spec.ts`, `visitor.web.spec.ts`, `smoke.spec.ts`, `notifications.web.spec.ts`, `owner-profile.web.spec.ts`, `professional-profile.web.spec.ts`.
3. **What to look at by hand:**
   - 320, 360, 390, 1280 px (PT `"Entrar"` + EN `"Sign in"`): logo centered, clear gap beside arrow and button, edge-to-edge `#171412` on desktop, arrow aligned with 420 px column, title sits cleanly below band, pull-to-refresh moves content **under** the fixed band.
   - Customer: white bell + `#171412` badge border; `/profile` shows `menu-hub` at bottom; hub `/me` hides it.
   - Native/demo: native shows logo alone (not pressable) and hides `menu-hub`; demo keeps dark status bar icons under `DemoFrame`.
   - `ServiceCard` at 320/360 px with `"a partir de R$ 1.200,00"`: check whether ~70 px name width looks readable.
   - Recovery alert card in `pt`/`en`/`es` (contrast, 44 px button, no flicker).

---

## Where the Spec Does Not Hold in the Code

1. **`useIsFocused` is unused in the repo** and `@react-navigation/native` is not a direct dependency in `package.json`; existing tests mock `expo-router`. Part A uses `expo-router`'s `useFocusEffect`.
2. **`tests/unit/html-head.test.ts` already exists** (listed under "Tests to Add" in spec). Part C updates it along with `html-document-nodes.test.ts` and `root-layout.test.ts`.
3. **`HubScreen`'s `px-6 text-base` `"Sign in"` button nearly touches the centered logo at 320 px** (~2 px gap). Part A adds `compact` (`px-4 text-sm`) to `HubSignInButton` for the band while `HubScreen` keeps `px-6 text-base`.
4. **Tests missed by spec:** `visitor-home.test.ts:34` (`useFocusEffect`), `customer-home-packages.test.ts:11,57,62,65` (`useFocusEffect` + `mockRpc` now called by `NotificationBell`), `customer-profile-menu.test.ts:10` (`replace` mock + `menu-hub`), `wordmark.test.ts` (`decorative`), `html-document-nodes.test.ts`, and `root-layout.test.ts`.
5. **`app/(auth)/login.tsx:61` uses `HubLogo`**, and spec §0.5 leaves it untouched; `HubLogo` defaults to `t("common.appName")` when `accessibilityLabel` is omitted.
6. **`event.error instanceof SyntaxError` fails across `vm` realms** in Jest; Part C checks `err && err.name === "SyntaxError"`.
7. **Spec §C omits `document.body === null`** (script runs in `<head>`) and uses `inset:0`-class modern styling; Part C queues `DOMContentLoaded` and uses `top/right/bottom/left`.
