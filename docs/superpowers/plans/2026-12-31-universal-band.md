# Universal Dark Band Implementation Plan

> **For agentic workers:** Use TDD (`test-driven-development`) and fresh verification (`verification-before-completion`) for every task. Steps use checkbox (`- [ ]`) syntax.

**Goal:** Put the fixed `#171412` top band (`AppBand`) on every screen of Zenc except `HubScreen` (and modals/overlays), move titles 20 px below the band at `text-3xl leading-[44px] font-display-bold text-ink`, resume mid-booking sign-ins from any step via URL params, return `/login` via history, and return notifications to the bell's origin screen (bin icon for clear-all).

**Architecture:** Option A — split `AppBand` into pure `AppBandFrame` + router/session-aware `AppBand`, add `BandScreen` (with `TabScreen` delegating to it), convert `ScreenHeader` into a title-only row (keeping `onBack`/`backLabel` optional until the Final Part so parallel branches compile independently), extend `pending-booking.ts` for all 6 booking steps with URL-carried state (no draft registry module variable), and add `return-origin.ts` for notifications `?from=`.

**Tech Stack:** Expo SDK 58, React Native + Web, `expo-router`, NativeWind, React Query, Supabase, `lucide-react-native`, Jest + RNTL, Playwright.

**Spec:** [docs/superpowers/specs/2026-12-31-universal-band-design.md](../specs/2026-12-31-universal-band-design.md)

## Precedence & Rulings Over Sections a–j

Section **0** wins over **Orchestrator's rulings (R1–R8)**, which win over sections **a–j**:

- **R1:** Option A (`BandScreen`, guard test, title-only `ScreenHeader`). `ScreenHeader` keeps optional `onBack?` and `backLabel?` during Parts 1 and A–D; the **Final Part** removes them.
- **R2:** Booking 0.10 saves **one way only**: each step passes `onSignIn` to `BandScreen` / `TabScreen`, closing over its own choices. **No** `useRegisterBookingDraft`, **no** module variable.
- **R3:** Returning to a step carries choices in the **URL** (IDs, `localDate`, `startsAt`, including unconfirmed picks). `book/date` and `book/time` read them as initial state. Storage is read only to know where to go and for review `notes`. Past dates / gone slots fall back as today.
- **R4:** Every path to `/login` either saves (booking steps, review) or clears (band outside booking, `SignInPrompt`, hub, invite). Section c rule 2 ("Back on `/login` clears") is **dropped**. TTL stays 24 h. `pending.shopId` must match once `currentShop` is known; while `shopStatus === "loading"`, wait.
- **R5:** `/login` arrow uses **history** (preserves behind-screen state); without history, `/home` (shop) or `/` (hub). `/signup` and `/forgot-password` pop back to the existing `/login` (never push a second one). After `sessionEnded`: hub on web, hide arrow on native. Only fall back to section e's origin variable if a test proves history wrong.
- **R6:** Notifications opened from the bell return to the screen still open behind WITH its state; `?from=` serves after reload and in staff tabs. Prove state survives in all 3 roles. A later opening without `?from=` (a push) must not inherit an old `?from=` on mounted staff tabs. Visitor sees no `"Entrar"`.
- **R7:** Root loading spinner (`app/_layout.tsx:97`) and `ShopGate` `wait` / `redirect` (`ShopGate.tsx:68-70`) stay **without** the band (overrides §b table).
- **R8:** Open questions 1, 2, 4, 5 as recommended (`accept-terms` `logoLink={false}`; `ShopGate` web logo uses `window.location.assign(hubUrl(...))`; legal band stays `max-w-[460px]`; native `sessionEnded` hides login arrow). Q3: keep 24 h TTL with R4.

## Orchestrator's rulings on this plan (they win over every task below)

P1. **`ScreenHeader` keeps drawing its old arrow while `onBack` is given** (Part 1 to E), so that a screen not converted yet still works and its tests stay green. The title has the new style at once. The Final Part removes `onBack`, `backLabel` and the arrow.
P2. **Notifications (C1): only the bell opens these screens** (checked: no push, no other link). It always passes `from`, so no old origin can remain: no `setParams`, no ref, no token, no clean-up on blur. Back: the customer with `from` and `router.canGoBack()` uses `router.back()`; after a reload `dismissTo(from)`; staff `router.navigate(from)`; no `from`: the fixed parent.
P3. **Staff flows restart when their screen is focused again** (`useFreshOnFocus`), so the bell in the middle would lose everything. Coming back from Notifications with its arrow must NOT restart them; every other way of coming back still does. One place: `use-fresh-on-focus.ts` (Part C owns it and its tests): a mark set by the arrow of Notifications, good for that one return, which never remains for a later visit to another flow (test it: bell from a screen without a flow, back, then open a flow left half-made before: it restarts).
P4. **One login in the history (R5):** signing up and recovering return with `router.dismissTo("/login")`, for the arrow and the buttons of the page, not `canGoBack() ? back() : replace()`. `useBack` does the same for the `(auth)` group (`use-back.ts` and its test belong to Part B).
P5. **Saved progress is spent on arrival:** each of the five steps before the review clears the pending booking once a signed-in customer is on it (one small hook, `src/features/booking/use-spend-pending-booking.ts`, Part A), or "/" would send the customer back to that step for 24 hours. The review keeps its own effect, which reads the notes first.
P6. **`BookingSteps` draws its own frame:** no `onBackChange` callback, no effect that copies a function to the parent. The step component renders `BandScreen` and the scroll with its live `goBack` (or its state goes up in a hook), whichever moves less code; `PackageSellFlow` must not show two bands.
P7. **`ShopGate` reuses `HubLogo`** (it already works there: `ShopGate` uses `useRouter` itself) inside `AppBandFrame standalone`; only `useFocusEffect` cannot be used there.
P8. The four account screens shared by the roles pass `signIn={false}` always: nobody signed out opens them.
P9. **Five parallel parts:** D is split. **D** = the 6 shared screens + the 7 professional screens; **E** = the 23 owner screens. Of the 47 tests listed for D, E owns those named `owner-*`, `service-*`, `package-form*`, `shop-*`, `price-on-request-service`, `post-save-confirmations`, `lunch-break-card`, `team-freshness`, `book-type-owner*`, `staff-override-owner-flow`, `staff-override-plan-flow`; D owns the others. A test of another part that breaks: do not edit it, report it.
P10. Commands: always `npx eslint app src tests` (never a path with parentheses) and `npx jest --maxWorkers=3 <files>`. Playwright is run by the orchestrator only.

---

## Global Constraints

- Band background is fixed `#171412` (`DEFAULT_COLORS.ink`), height `min-h-14` (`APP_BAND_HEIGHT = 56`), inner row `mx-auto min-h-14 w-full max-w-[460px] flex-row items-center justify-between px-5`.
- Safe area `insets.top` belongs exclusively to `AppBandFrame`; `BandScreen` uses `edges={["left","right"]}` (plus `"bottom"` only when `bottomInset` is true). Double-padding is forbidden.
- Title below band: `text-3xl leading-[44px] font-display-bold text-ink`, inside `p-5` (20 px below band). Anything beside the title today (`InfoHint`, clear bin icon) stays beside the title.
- Keep `testID`s unchanged: `shop-hub-band`, `hub-band-back`, `back-to-hub`, `back` (now on `AppBand` when `left="back"`), `visitor-sign-in`, `notification-bell`, `notifications-clear`, `login-back-to-hub`.
- Reuse existing i18n keys only (`common.back`, `owner.conflicts.back`, `notifications.clearAll`, `hub.backToHub`, `hub.logoLinkLabel`, `visitor.signIn`, `notifications.bellLabel`). No new keys needed.
- Never leak `notes` or personal data into URL query strings or email-confirmation URLs.
- **Must NOT change:** `HubScreen.tsx` header/layout; `Modal`/sheet/dialog overlays; main-tab arrow/logo rules (`left="hub"`); `login.tsx` big `<HubLogo>` (`back-to-hub`) and `login-back-to-hub` button; `ToastHost` offset (`insets.top + APP_BAND_HEIGHT + 12`); `band-status-bar.ts` logic; `DemoFrame` layout; `owner/shop-link` Back destination (`/manage`); `BottomTabBar` / `FabAdd` / `BottomActionBar` positioning; `book/review` `"Entrar para confirmar"` button; `stepHref` behavior.

---

## 0. Contracts (Produced by Part 1)

### `src/components/domain/AppBand.tsx`

```ts
import type { ReactNode } from "react";

export type AppBandFrameProps = {
  center?: ReactNode;
  left?: ReactNode;
  right?: ReactNode;
  /** True only outside a navigator (ShopGate): registers with band-status-bar via useEffect instead of useFocusEffect. */
  standalone?: boolean;
  testID?: string;
};

export function AppBandFrame({
  center,
  left,
  right,
  standalone = false,
  testID = "shop-hub-band",
}: AppBandFrameProps): React.JSX.Element;
// Renders: View(bg #171412, paddingTop: insets.top, width: "100%", testID)
//   > View("mx-auto min-h-14 w-full max-w-[460px] flex-row items-center justify-between px-5")
//     left ?? spacer(h-11 w-11)
//     absolute center slot (pointerEvents="box-none") with {center}
//     right slot (relative z-10 flex-row items-center) with {right}
// Status bar: if standalone, useEffect(() => (insets.top > 0 ? enterBand() : undefined), [insets.top > 0]).
// When standalone is false, AppBand calls useFocusEffect.

export type AppBandProps = {
  /** "hub" = arrow to hub (web customer/visitor only); "back" = arrow calling onBack (testID="back"); "none" = spacer. */
  left?: "hub" | "back" | "none";
  /** Required when left="back". */
  onBack?: () => void;
  /** Defaults to t("common.back"). */
  backLabel?: string;
  /** Centered ZENC logo. False on /login (0.6). */
  logo?: boolean;
  /** Force logo non-pressable even on web customer/visitor (accept-terms, setup). */
  logoLink?: boolean;
  /** Show NotificationBell when signed in. False on notifications / auth / gates. */
  bell?: boolean;
  /** Show "Entrar" when signed out. False on /book/review, /me/*, legal, invite, notifications, auth, gates. */
  signIn?: boolean;
  /** Booking steps only (R2). If provided, band "Entrar" calls onSignIn() before /login.
   *  If omitted, band "Entrar" calls clearPendingBooking() before /login (R4). */
  onSignIn?: () => void;
};
// Defaults: left="hub", logo=true, logoLink=true, bell=true, signIn=true.
// left="back": 44x44 Pressable testID="back", accessibilityRole="button",
//   accessibilityLabel={backLabel ?? t("common.back")}, hitSlop={8}, ChevronLeft(white, 24) at marginLeft:-8.
// center: logo ? (logoLink && showHubLink ? <HubLogo .../> : <Wordmark .../>) : null.
// right: isVisitor ? (signIn ? <HubSignInButton ... onPress={() => { if (onSignIn) onSignIn(); else clearPendingBooking(); router.navigate("/login"); }}/> : null)
//                  : (bell ? <NotificationBell maxFontSizeMultiplier={1.3} tone="dark" /> : null).
```

### `src/components/domain/BandScreen.tsx` & `src/components/domain/TabScreen.tsx`

```ts
// BandScreen.tsx
export type BandScreenProps = PropsWithChildren<AppBandProps & {
  /** Pad bottom safe area (screens without a tab bar: root, auth, setup, customer Stack). */
  bottomInset?: boolean;
  testID?: string;
}>;
export function BandScreen({ bottomInset = false, children, testID, ...band }: BandScreenProps) {
  return (
    <Screen className="flex-1 bg-canvas" edges={bottomInset ? ["left", "right", "bottom"] : ["left", "right"]} testID={testID}>
      <AppBand {...band} />
      {children}
    </Screen>
  );
}

// TabScreen.tsx
export type TabScreenProps = PropsWithChildren<{ bell?: boolean; onSignIn?: () => void; testID?: string }>;
export function TabScreen({ bell = true, children, onSignIn, testID }: TabScreenProps) {
  return <BandScreen bell={bell} onSignIn={onSignIn} testID={testID}>{children}</BandScreen>;
}
```

### `src/components/domain/ScreenHeader.tsx` (Transitional — Final Part removes `onBack`/`backLabel`)

```ts
export const HEADER_ICON_SIZE = 26;
/** Transitional: onBack and backLabel stay optional during Parts A–D so parallel parts compile. Final Part removes both. */
export type ScreenHeaderProps = {
  title: string;
  right?: ReactNode;
  testID?: string;
  /** @deprecated Removed in Final Part; pass onBack to BandScreen. */
  onBack?: () => void;
  /** @deprecated Removed in Final Part; pass backLabel to BandScreen. */
  backLabel?: string;
};
export function ScreenHeader({ title, right, testID }: ScreenHeaderProps) {
  return (
    <View className="flex-row items-center gap-2" testID={testID}>
      <Text accessibilityRole="header" className={`text-3xl leading-[44px] font-display-bold text-ink${right ? " flex-1" : ""}`}>
        {title}
      </Text>
      {right}
    </View>
  );
}
```
Note: `ScreenHeader` stops rendering the arrow immediately in Part 1 — wait! If Part 1 removes the arrow immediately, unmigrated screens in Parts A–D would lose their arrow only briefly until merged, and **no** type error occurs while A–D run in parallel. All branches merge together before Final Part runs verification.

### `src/features/booking/pending-booking.ts` (R2, R3, R4 — no `useRegisterBookingDraft`, no module draft var)

```ts
export type PendingBookingStep = "professional" | "category" | "service" | "date" | "time" | "review";

export type PendingBooking = {
  step?: PendingBookingStep; // omitted on legacy entries -> treated as "review"
  shopId: string;
  professionalId?: string;
  professionalServiceId?: string;
  serviceId?: string;
  categoryId?: string;
  localDate?: string;
  startsAt?: string;
  notes?: string; // storage/memory only; NEVER in URL
  savedAt: number;
};
export type PendingBookingDraft = Omit<PendingBooking, "savedAt">;

export function validatePendingBooking(input: Partial<Record<keyof PendingBooking, unknown>>): PendingBookingDraft | null;
// step defaults to "review" if omitted. Rejects unknown step.
// Validates required fields by step:
//   professional: shopId
//   category:     shopId, professionalId
//   service:      shopId, professionalId
//   date:         shopId, professionalId, professionalServiceId (optional valid localDate)
//   time:         shopId, professionalId, professionalServiceId, localDate (optional valid startsAt)
//   review:       shopId, professionalId, professionalServiceId, localDate, startsAt
// Optional UUIDs: serviceId. Optional categoryId: isValidCategoryParam. Notes: trimmed <= 500.

export function buildPendingBookingHref(pending: PendingBookingDraft): string;
// Builds `/book/<step>?shopId=...&...` using URLSearchParams (or encodeURIComponent). NEVER includes `notes`.

export function buildEmailConfirmStepUrl(origin: string, pending: PendingBookingDraft, shopSlug?: string | null): string;
// `${origin.replace(/\/$/, "")}${buildPendingBookingHref(pending)}${shopSlug ? `&shop=${encodeURIComponent(shopSlug)}` : ""}`.

export function savePendingBooking(choice: PendingBookingDraft, now?: number): void;
// Calls validatePendingBooking(choice); stores JSON with savedAt: now.

export function readPendingBooking(now?: number): PendingBooking | null;
// Checks TTL (24h) and validatePendingBooking; clears and returns null on malformed/expired.

export function readPendingBookingHref(now?: number, currentShopId?: string | null): string | null;
// If currentShopId is non-empty and pending.shopId !== currentShopId: clearPendingBooking() and return null.
// Else returns buildPendingBookingHref(pending).

export function hasPendingBooking(now?: number): boolean;
// Used by app/_layout.tsx to know whether to wait while shopStatus === "loading" (R4).
```
Existing `validateReviewChoice`, `buildReviewHref`, `buildEmailConfirmReviewUrl`, `clearPendingBooking`, and `buildSignupRedirectUrl` stay exported (`buildSignupRedirectUrl` delegates to `buildEmailConfirmStepUrl` for any step).

### `src/lib/navigation/return-origin.ts` (R6)

```ts
export const NOTIFICATION_PATHS = ["/notifications", "/owner-notifications", "/professional-notifications"] as const;
export const AUTH_PATHS = ["/login", "/signup", "/forgot-password", "/reset-password"] as const;

/** Rejects non-root paths, "//", "://", and blocked pathname prefixes. */
export function safeInternalHref(raw: unknown, blockedPrefixes: readonly string[]): string | null;

/** Serialises pathname + safe scalar search params (drops `from`, `slotLost`, `booked`, `moved`, `requested`). */
export function currentHref(pathname: string, params: Record<string, string | string[] | undefined>): string;
```

### `src/features/shops/use-open-hub.ts` (R4)
Calls `clearPendingBooking()` before navigating to the hub (covers band arrow, `HubLogo`, `login-back-to-hub`, `CustomerProfileMenu` hub row in one place).

### `login.tsx` History Contract (R5 — no origin variable)
- `const showBack = !(sessionEnded && Platform.OS !== "web");`
- `goBack`: if `sessionEnded` (web), call `openHub()`; else if `router.canGoBack()`, call `router.back()`; else `router.replace(hasShop ? "/home" : "/")`.
- `useStepBack(showBack, goBack)` for Android hardware Back (since `app/(auth)/_layout.tsx` does not mount `useHardwareBack`).
- `signup.tsx` and `forgot-password.tsx` return to the existing login via `router.canGoBack() ? router.back() : router.replace("/login")` (never pushing a duplicate `/login`).

### Shared Jest Helper: `tests/unit/band-mocks.ts` (Created in Part 1)
Replaces duplicated mock boilerplate across converted screen tests:
```ts
export function createBandRouterMock(overrides?: Partial<{
  params: Record<string, string>;
  pathname: string;
  router: Partial<Record<"back" | "canGoBack" | "dismissAll" | "dismissTo" | "navigate" | "push" | "replace" | "setParams", jest.Mock>>;
  segments: string[];
}>): Record<string, unknown>;
export const defaultShopMock = { useCurrentShop: () => ({ shop: { id: "shop-1" }, status: "ready" }) };
export const defaultUnreadMock = { useUnreadCount: () => ({ data: 0 }) };
export const createSessionMock = (overrides?: Record<string, unknown>) => ({
  profile: { role: "owner", userId: "u1" },
  session: { user: { id: "u1" } },
  supabase: { rpc: jest.fn().mockResolvedValue({ data: 0, error: null }) },
  ...overrides,
});
```

### Before / After Examples

**1. Plain inner screen:**
```tsx
// Before
<Screen className="flex-1 bg-canvas" edges={["top", "left", "right"]}>
  <ScrollView className="flex-1"><View className="items-center p-5"><View className="w-full max-w-[420px] gap-4">
    <ScreenHeader backLabel={t("common.back")} onBack={back} title={t("owner.services.title")} />
// After
<BandScreen left="back" onBack={back}>
  <ScrollView className="flex-1"><View className="items-center p-5"><View className="w-full max-w-[420px] gap-4">
    <ScreenHeader title={t("owner.services.title")} />
```

**2. Flow with steps (`RescheduleFlow`):**
```tsx
// Before
<Screen className="flex-1 bg-canvas" edges={edges}>
  <KeyboardAwareScrollView ...><View ...><View ...>
    <ScreenHeader backLabel={t("common.back")} onBack={goBack} title={title} />
// After (BandScreen gets live goBack; bottomInset keeps customer /reschedule safe area)
<BandScreen bottomInset={edges.includes("bottom")} left="back" onBack={goBack}>
  <KeyboardAwareScrollView ...><View ...><View ...>
    <ScreenHeader title={title} />
```

**3. Form (`customer-form.tsx`):**
```tsx
// Before
<Screen className="flex-1 bg-canvas" edges={["top", "left", "right"]}>
  <KeyboardAwareScrollView bottomOffset={24} className="flex-1" keyboardShouldPersistTaps="handled">
    ...<ScreenHeader backLabel={t("common.back")} onBack={back} title={id ? t("owner.customers.editTitle") : t("owner.customers.newTitle")} />
// After (KeyboardAwareScrollView stays directly below AppBand)
<BandScreen left="back" onBack={back}>
  <KeyboardAwareScrollView bottomOffset={24} className="flex-1" keyboardShouldPersistTaps="handled">
    ...<ScreenHeader title={id ? t("owner.customers.editTitle") : t("owner.customers.newTitle")} />
```

**4. Early loading / error branch (`owner-move-appointment.tsx`):**
```tsx
// Before
if (loading || loadError || noShop || !appointment) {
  return (<Screen className="flex-1 bg-canvas" edges={["top", "left", "right"]}>...
    <ScreenHeader backLabel={t("common.back")} onBack={() => goToAgenda()} title={t("reschedule.dateTitle")} />...);
}
// After (band never jumps or disappears across branches)
if (loading || loadError || noShop || !appointment) {
  return (<BandScreen left="back" onBack={() => goToAgenda()}>...
    <ScreenHeader title={t("reschedule.dateTitle")} />...);
}
```

---

## Risks Settled From Code

1. **R6 — `router.dismissTo`, `navigate`, `back` across 3 navigators:**
   - **Customer** (`app/(customer)/_layout.tsx`, `Stack`): `/notifications` sits on `(customer)` `Stack`. Opening from `/me/*` pushes a sibling; opening from `/book/date` sits above `(tabs)` (`book` nested `Stack`). `router.dismissTo(origin)` pops `(customer)` back to `(tabs)` — verify in Playwright that `book/date` local state survives (if `dismissTo` rebuilds a nested route, prefer `router.back()` when opened from the bell in this session, using `?from=` only when `!router.canGoBack()` after reload).
   - **Owner / Professional** (`app/(owner)/_layout.tsx:37`, `app/(professional)/_layout.tsx:78`, `<Tabs backBehavior="history">`): inner screens stay mounted as hidden `<Tabs.Screen>` (`owner-notifications`, `professional-notifications`). Calling `router.navigate(origin)` switches back to the origin tab (preserving state). Inside `my-profile`, `owner-profile`, or `clients` nested `Stack`, `navigate("/owner-profile/account")` targets that tab's nested stack.
   - **Hidden staff tab keeping old `?from=`:** React Navigation `<Tabs>` can retain previous params on a mounted tab when a push/link opens `/owner-notifications` without `?from=`. Fix in Part C: `NotificationBell` always passes `?from=<encoded>` (or `from=""` explicitly when origin is empty); on push/cold open without `?from=`, `useFocusEffect` checks `params.from` and Part C clears stale `from` on unmount/fresh push? Care: clearing `from` on blur breaks browser Back from a tapped notification! Instead, record the `from` value in a ref **only while focused**, and when opening a notification via `NotificationBell`, set an explicit `origin` param (`from`); add a `NotificationsScreen` focus check comparing a monotonic bell press token (`?bt=<ts>`) vs `?from=` or clearing `from: undefined` only when `router.setParams` runs inside a push handler — **test explicitly in Part C with `book-type-router.ts`!** (See Part C Task C1.)
2. **R5 — One `/login` in history:** `app/(auth)/login.tsx` → `router.push("/signup")` / `router.push("/forgot-password")`. Returning via `router.replace("/login")` in React Navigation `Stack` can push a second login entry. Changing both buttons **and** the band `onBack` to `router.canGoBack() ? router.back() : router.replace("/login")` guarantees **one** `/login` in history. `app/reset-password.tsx:75` uses `router.replace` (no login behind it).
3. **`useStepBack` + Android Back with `BandScreen onBack`:** `useHardwareBack()` subscribes once at layout mount (`use-back.ts:55`); `useStepBack` subscribes on focus (`use-step-back.ts:17`). Last-registered wins, so `useStepBack` always runs before `useHardwareBack` for Notifications `?from=`, Login arrow, and all 6 step flows.
4. **Early returns:** Wrap **every** return branch in `BandScreen`: `signup.tsx` (2), `reset-password.tsx` (1 wrapping 3 states), `setup.tsx` (2), `owner-move-appointment.tsx` (early + `RescheduleFlow`), `conflict-reschedule.tsx` (early + `RescheduleFlow`), `move-appointment.tsx` (early + `RescheduleFlow`), `package-sell.tsx` (early + `PackageSellFlow`), `StaffBookingFlow.tsx` (3), `ShopProfileView.tsx` (2), `PackageBookScreen.tsx` (fixes missing header on error), `PackageRequestScreen.tsx` (fixes missing header on error).
5. **Desktop `hub-account-panel`:** `app/(customer)/_layout.tsx:72-91` renders `/me/*` inside a 420 px panel over `<HubScreen />`. Per-screen `BandScreen` scopes the band to the panel automatically.
6. **Scroll / measure screens:**
   - `app/(owner)/professional-profile.tsx:52` scrolls `scrollRef` to `servicesY` inside `<KeyboardAwareScrollView>`. Relative `y` is unaffected, **but** viewport top shifts down 56 px → `tests/e2e/owner-professionals.web.spec.ts:351` (`y < 80`) must adjust!
   - `src/features/shops/ShopProfileView.tsx:52` scrolls relative to `contentY.current + sectionY + rowY - 16` → unaffected.
   - `CalendarStrip`, `TimeSlotPicker`, `MonthCalendar`, `ColumnChart` measure their own container width → unaffected.
7. **`bottom` edges preserved:** `bottomInset={true}` on: `app/(auth)/{login,signup,forgot-password}`, `app/reset-password`, `app/accept-terms`, `app/invite`, `app/index` (unknown role), `app/(owner)/setup`, `app/(customer)/reschedule` (via `RescheduleFlow` default `edges`), `app/(customer)/me/*`, `app/(customer)/business`. `ShopGate` `Message` uses `edges={["left", "right", "bottom"]}`. `ProfessionalLayout` early returns keep inner `<Screen edges={["bottom"]}>`.
8. **Visitor-reachable routes (`session.ts:27-37`):** `/`, `/login`, `/signup`, `/forgot-password`, `/reset-password`, `/legal`, `/privacidade`, `/termos`, `/contrato`, `/invite`, `/home`, `/book/*`, `/appointments`, `/profile`, `/business`. Band rules match §0.1–0.9 (no `"Entrar"` on `/book/review`, `/invite`, legal, auth, `/me/*`, notifications).
9. **Static export / hydration:** `app/_layout.tsx:96-101` stops static HTML export at the loading spinner (`isLoading || legal.isLoading || !fontsLoaded`). Per **R7**, that spinner keeps NO band, so SSR/hydration stays identical and error-free.

---

## Part Allocation Summary (Disjoint Files & Tests)

| Part | Runs | Code files | Unit test files | Focus |
| --- | --- | ---: | ---: | --- |
| **Part 1** | Sequential (first) | 8 | 5 | Core band, `ScreenHeader`, `pending-booking.ts`, `return-origin.ts`, `use-open-hub.ts`, `band-mocks.ts` |
| **Part A** | Parallel | 15 | 13 | Booking 0.9/0.10 (R2, R3, R4) + Customer tabs, `/me/*`, `ShopProfileView`, `SelfBookingOff`, `SignInPrompt` |
| **Part B** | Parallel | 12 | 8 | Auth (R5: login, signup, forgot/reset), Legal, Invite, `accept-terms`, `setup`, `ShopGate`, `HubScreen`, `_layout`, `index` |
| **Part C** | Parallel | 12 | 23 | Notifications (R6, 0.5) + `NotificationBell` + `RescheduleFlow`, `StaffBookingFlow`, `ManualRecurrenceFlow`, Package flows |
| **Part D** | Parallel | 36 | 47 | Plain shared screens (6) + Owner inner screens (23) + Professional inner screens (7) |
| **Final** | Sequential (last) | 1 | 1 new + 13 e2e | Remove transitional `onBack`/`backLabel`, `universal-band.test.ts` guard, Playwright specs (320/360/390/1280) |

---

## Part 1: Foundation (One Agent, Alone)

**Code files (8):** `src/components/domain/AppBand.tsx`, `src/components/domain/BandScreen.tsx` (new), `src/components/domain/TabScreen.tsx`, `src/components/domain/ScreenHeader.tsx`, `src/components/domain/index.ts`, `src/features/booking/pending-booking.ts`, `src/lib/navigation/return-origin.ts` (new), `src/features/shops/use-open-hub.ts`.
**Test files (5):** `tests/unit/band-mocks.ts` (new), `tests/unit/app-band.test.ts`, `tests/unit/pending-booking.test.ts`, `tests/unit/return-origin.test.ts` (new), `tests/unit/profile-components.test.ts`.

- [ ] **Task 1.1: `AppBandFrame`, `AppBand` props, `BandScreen`, `TabScreen`**
  - **Failing tests first** (`tests/unit/app-band.test.ts`):
    - `renders left="back" with testID="back", custom backLabel, and calls onBack`
    - `hides centered logo when logo={false} (login)`
    - `renders non-pressable Wordmark when logoLink={false}`
    - `hides Entrar when signIn={false} for visitors`
    - `calls onSignIn instead of clearing pending booking when onSignIn is provided`
    - `clears pending booking when visitor taps Entrar without onSignIn`
    - `AppBandFrame renders standalone without Navigation/Router context and registers status bar via useEffect`
    - `BandScreen omits top edge and includes bottom edge only when bottomInset={true}`
  - **Implement:** split `AppBand.tsx`, create `BandScreen.tsx`, update `TabScreen.tsx`, export `AppBandFrame`, `AppBandFrameProps`, `AppBandProps`, `BandScreen`, `BandScreenProps` from `src/components/domain/index.ts`.
  - **Update:** `src/features/shops/use-open-hub.ts` calls `clearPendingBooking()` before navigating to hub.
- [ ] **Task 1.2: Title-only `ScreenHeader` (transitional types)**
  - **Failing test first** (`tests/unit/profile-components.test.ts:80-88`):
    - `renders title as header at text-3xl leading-[44px] with no back button and preserves right slot`
  - **Implement:** `ScreenHeader.tsx` keeps `onBack?` / `backLabel?` optional, removes `<Pressable testID="back">`, upgrades title class to `text-3xl leading-[44px] font-display-bold text-ink`, keeps `HEADER_ICON_SIZE = 26`.
- [ ] **Task 1.3: Step-aware `pending-booking.ts` (R2, R3, R4)**
  - **Failing tests first** (`tests/unit/pending-booking.test.ts`):
    - `validates and builds href for every step: professional, category, service, date (with localDate), time (with startsAt), review`
    - `never includes notes in buildPendingBookingHref or buildEmailConfirmStepUrl`
    - `legacy entry without step is treated as review`
    - `readPendingBookingHref clears and returns null when currentShopId mismatches pending.shopId`
    - `readPendingBookingHref does not clear when currentShopId is null/undefined`
    - `hasPendingBooking returns true for valid entry and false for expired/missing`
    - `buildSignupRedirectUrl builds step URL with and without shop query param`
  - **Implement:** add `PendingBookingStep`, `PendingBookingDraft`, `validatePendingBooking`, `buildPendingBookingHref`, `buildEmailConfirmStepUrl`, `hasPendingBooking`, optional `currentShopId` on `readPendingBookingHref`. **No** `useRegisterBookingDraft`, **no** module draft variable.
- [ ] **Task 1.4: `return-origin.ts` & `band-mocks.ts`**
  - **Failing tests first** (`tests/unit/return-origin.test.ts`):
    - `safeInternalHref accepts /profile and /book/date?shopId=1`
    - `safeInternalHref rejects //evil.com, https://evil.com, /notifications, /owner-notifications?from=/a, /login`
    - `currentHref drops ephemeral params (from, slotLost, booked, moved, requested) and preserves business IDs`
  - **Implement:** `src/lib/navigation/return-origin.ts` and `tests/unit/band-mocks.ts`.
- [ ] **Verify Part 1:**
  `npx jest tests/unit/app-band.test.ts tests/unit/profile-components.test.ts tests/unit/pending-booking.test.ts tests/unit/return-origin.test.ts tests/unit/signup-redirect.test.ts tests/unit/component-exports.test.ts`
  `npx tsc --noEmit`
  `npx eslint src/components/domain/AppBand.tsx src/components/domain/BandScreen.tsx src/components/domain/TabScreen.tsx src/components/domain/ScreenHeader.tsx src/components/domain/index.ts src/features/booking/pending-booking.ts src/lib/navigation/return-origin.ts src/features/shops/use-open-hub.ts`

---

## Part A: Booking 0.9/0.10 (R2, R3, R4) & Customer Screens (Parallel)

**Code files (15):**
- `app/(customer)/(tabs)/book/{professional,category,service,date,time,review}.tsx` (6)
- `app/(customer)/me/{packages,language,recurrence,about}.tsx` + `app/(customer)/me/security/password.tsx` (5)
- `src/features/account/CustomerProfileMenu.tsx`, `src/features/shops/ShopProfileView.tsx`, `src/features/shops/SelfBookingOff.tsx`, `src/features/auth/SignInPrompt.tsx` (4)

**Owned unit test files (13):**
`tests/unit/book-professional-screen.test.ts`, `tests/unit/book-professional-service.test.ts`, `tests/unit/customer-category-step.test.ts`, `tests/unit/past-slots.test.ts`, `tests/unit/book-review-visitor.test.ts`, `tests/unit/error-retry-customer.test.ts`, `tests/unit/customer-packages-screen.test.ts`, `tests/unit/recurrence-back.test.ts`, `tests/unit/customer-profile-menu.test.ts`, `tests/unit/profile-hubs-consistency.test.ts`, `tests/unit/visitor-home.test.ts`, `tests/unit/self-booking-customer.test.ts`, `tests/unit/zenc-screens-more.test.ts`.
*(Note: `self-booking-customer.test.ts` also imports `LoginScreen`, which adds `useStepBack` in Part B — `useFocusEffect` is already mocked on line 13.)*

- [ ] **Task A1: Booking steps 0.10 (R2, R3) + `book/review` 0.9**
  - **Failing tests first:**
    - `book-professional-screen.test.ts`: tapping band `Entrar` calls `savePendingBooking({ step: "professional", shopId, serviceId? })`
    - `customer-category-step.test.ts`: `category` and `service` render `BandScreen` with `back` and save step draft on `onSignIn`
    - `date` (add test in `customer-category-step.test.ts` or new `tests/unit/book-resume-steps.test.ts`): reads initial `localDate` from URL param (clamped to `>= today`); `onSignIn` saves current picked `localDate`
    - `past-slots.test.ts`: `time` reads initial `startsAt` from URL param; dropped if missing from `availability.data`; `onSignIn` saves current `startsAt`
    - `book-review-visitor.test.ts`: `book/review` renders `shop-hub-band`, `back`, logo, and NO `visitor-sign-in` (0.9)
  - **Implement:**
    - `book/professional.tsx`: pass `onSignIn` to `<TabScreen>` saving `{ step: "professional", shopId, ...(serviceId ? { serviceId } : {}) }`.
    - `book/category.tsx`, `book/service.tsx`: `<BandScreen left="back" onBack={back} onSignIn={...}>`, title-only `<ScreenHeader>`.
    - `book/date.tsx`: read `localDate` param; init `picked` with `isValidLocalDate(paramLocalDate) ? paramLocalDate : today`; `<BandScreen left="back" onBack={back} onSignIn={() => savePendingBooking({ step: "date", shopId, professionalId, professionalServiceId, ...(categoryId ? { categoryId } : {}), ...(serviceId ? { serviceId } : {}), localDate })}>`.
    - `book/time.tsx`: read `startsAt` param; init `startsAt` with `isValidIsoInstant(paramStartsAt) ? paramStartsAt : null`; `<BandScreen left="back" onBack={back} onSignIn={...}>`.
    - `book/review.tsx`: `<BandScreen left="back" onBack={back} signIn={false}>`, keep `"Entrar para confirmar"` `savePendingBooking` untouched.
- [ ] **Task A2: `SignInPrompt` clears pending booking (R4)**
  - **Failing test first** (`tests/unit/visitor-home.test.ts` or `self-booking-customer.test.ts`): pressing `SignInPrompt` calls `clearPendingBooking()` before `router.push("/login")`.
  - **Implement:** `SignInPrompt.tsx` calls `clearPendingBooking()` in `onPress`.
- [ ] **Task A3: Customer `/me/*`, `CustomerProfileMenu`, `ShopProfileView`, `SelfBookingOff`**
  - **Failing tests first:**
    - `visitor-home.test.ts:187`: flip `ShopProfileView mode="business"` assertion to expect `shop-hub-band` + `back`
    - `customer-profile-menu.test.ts:70`: flip `/me` (`showHeader: true`) assertion to expect `shop-hub-band`, `back`, and NO `visitor-sign-in`
    - `self-booking-customer.test.ts:73`: flip `SelfBookingGate tab={false}` assertion to expect `shop-hub-band` + `back`
  - **Implement:**
    - `app/(customer)/me/{packages,language,recurrence,about}.tsx` and `me/security/password.tsx`: `<BandScreen bottomInset left="back" onBack={goBack/back} signIn={false}>`, title-only `<ScreenHeader>`.
    - `CustomerProfileMenu.tsx`: when `showHeader`, `<BandScreen bottomInset left="back" onBack={onClose} signIn={false}>`.
    - `ShopProfileView.tsx`: both early `!shop` branch and main return for `mode === "business"` use `<BandScreen bottomInset left="back" onBack={back}>`.
    - `SelfBookingOff.tsx`: `tab={false}` branch uses `<BandScreen bottomInset left="back" onBack={back}>`.
- [ ] **Verify Part A:**
  `npx jest tests/unit/book-professional-screen.test.ts tests/unit/book-professional-service.test.ts tests/unit/customer-category-step.test.ts tests/unit/past-slots.test.ts tests/unit/book-review-visitor.test.ts tests/unit/error-retry-customer.test.ts tests/unit/customer-packages-screen.test.ts tests/unit/recurrence-back.test.ts tests/unit/customer-profile-menu.test.ts tests/unit/profile-hubs-consistency.test.ts tests/unit/visitor-home.test.ts tests/unit/self-booking-customer.test.ts tests/unit/zenc-screens-more.test.ts`
  `npx tsc --noEmit`
  `npx eslint app/\(customer\)/\(tabs\)/book app/\(customer\)/me/packages.tsx app/\(customer\)/me/language.tsx app/\(customer\)/me/recurrence.tsx app/\(customer\)/me/about.tsx app/\(customer\)/me/security/password.tsx src/features/account/CustomerProfileMenu.tsx src/features/shops/ShopProfileView.tsx src/features/shops/SelfBookingOff.tsx src/features/auth/SignInPrompt.tsx`

---

## Part B: Auth (R5), Public, Legal, Invite, Setup, `ShopGate`, Root (Parallel)

**Code files (12):**
- `app/(auth)/{login,signup,forgot-password}.tsx`, `app/reset-password.tsx` (4)
- `app/accept-terms.tsx`, `app/invite.tsx`, `app/(owner)/setup.tsx` (3)
- `app/_layout.tsx`, `app/index.tsx` (2)
- `src/features/legal/LegalDocumentScreen.tsx`, `src/features/shops/ShopGate.tsx`, `src/features/hub/HubScreen.tsx` (3)

**Owned unit test files (8):**
`tests/unit/enter-submit-auth.test.ts`, `tests/unit/signup-phone.screen.test.ts`, `tests/unit/team-invite.test.ts`, `tests/unit/setup-screen.test.ts`, `tests/unit/shop-gate.test.ts`, `tests/unit/root-layout.test.ts`, `tests/unit/root-index-pending.test.ts`, `tests/unit/hub-screen.test.ts`.

- [ ] **Task B1: `/login`, `/signup`, `/forgot-password`, `/reset-password` (0.6, 0.7, R5)**
  - **Failing tests first** (`tests/unit/enter-submit-auth.test.ts`, `tests/unit/signup-phone.screen.test.ts`):
    - `/login`: band has `back` arrow and NO centered logo; big page logo + `login-back-to-hub` stay; arrow calls `router.back()` when `canGoBack()`, else `router.replace(hasShop ? "/home" : "/")`
    - `/login` with `sessionEnded=true`: web arrow calls `openHub()`; native hides arrow (`left="none"`)
    - `/signup` and `/forgot-password`: band has `back` + logo, no bell/`Entrar`; arrow and "Voltar para entrar" / "Já tem conta?" call `router.back()` when `canGoBack()`, else `router.replace("/login")` (leaves ONE login in history)
    - `/signup` `confirmationSent` branch keeps the same `BandScreen`
    - `/reset-password`: single `BandScreen` wraps `checking`, `invalid`, and `ready` states
  - **Implement:** add `useStepBack(showBack, goBack)` to `login.tsx`; update all 4 auth screens with `bottomInset`.
- [ ] **Task B2: Clear pending booking on Hub & Invite `"Entrar"` (R4)**
  - **Failing tests first** (`tests/unit/hub-screen.test.ts`, `tests/unit/team-invite.test.ts`): tapping `hub-sign-in` or `invite-sign-in` calls `clearPendingBooking()` before navigating to `/login`.
  - **Implement:** `HubScreen.tsx:172`, `invite.tsx:70`.
- [ ] **Task B3: Legal, Invite, `accept-terms`, `setup` (0.7, 0.8, R8)**
  - **Failing tests first** (`tests/unit/team-invite.test.ts`, `tests/unit/setup-screen.test.ts`):
    - `/invite` and `LegalDocumentScreen`: `back` + logo, no `"Entrar"` for visitors, bell when signed in
    - `/setup` (both error branch and checklist): `left="none"`, `logoLink={false}`, `bell={false}`, `signIn={false}`, `bottomInset`
  - **Implement:** `app/invite.tsx`, `src/features/legal/LegalDocumentScreen.tsx`, `app/accept-terms.tsx` (`logoLink={false}`, `left="none"`, `bell={false}`, `signIn={false}`, `bottomInset`), `app/(owner)/setup.tsx`.
- [ ] **Task B4: `ShopGate` (0.8, R7, R8) + `_layout.tsx` / `index.tsx` shop-match wait (R4)**
  - **Failing tests first** (`tests/unit/shop-gate.test.ts`, `tests/unit/root-layout.test.ts`, `tests/unit/root-index-pending.test.ts`):
    - `ShopGate` `wait` / `redirect` render NO band (R7)
    - `ShopGate` `not-found`, `error`, `coming-soon` render `AppBandFrame` (`standalone`) with logo (web: `<Pressable>` calling `window.location.assign(hubUrl(...))`); `bare` renders plain non-pressable `Wordmark`
    - `RootNavigator` holds redirect when `shopStatus === "loading"` and `hasPendingBooking()` is true; once `shopStatus === "ready"`, passes `currentShop.id` to `readPendingBookingHref(Date.now(), currentShop.id)`
    - `app/index.tsx` passes `currentShop?.id` to `readPendingBookingHref`, and wraps unknown-role fallback in `<BandScreen bottomInset bell={false} left="none" logoLink={false} signIn={false}>`
  - **Implement:** `ShopGate.tsx`, `app/_layout.tsx`, `app/index.tsx`. (Root loading spinner at `_layout.tsx:97` stays WITHOUT band per R7.)
- [ ] **Verify Part B:**
  `npx jest tests/unit/enter-submit-auth.test.ts tests/unit/signup-phone.screen.test.ts tests/unit/team-invite.test.ts tests/unit/setup-screen.test.ts tests/unit/shop-gate.test.ts tests/unit/root-layout.test.ts tests/unit/root-index-pending.test.ts tests/unit/hub-screen.test.ts tests/unit/auth-redirect.test.ts`
  `npx tsc --noEmit`
  `npx eslint app/\(auth\) app/reset-password.tsx app/accept-terms.tsx app/invite.tsx app/\(owner\)/setup.tsx app/_layout.tsx app/index.tsx src/features/legal/LegalDocumentScreen.tsx src/features/shops/ShopGate.tsx src/features/hub/HubScreen.tsx`

---

## Part C: Notifications (R6, 0.5) & Multi-Step Flows (Parallel)

**Code files (12):**
- `src/components/domain/NotificationBell.tsx`, `src/features/notifications/NotificationsScreen.tsx` (2)
- `src/features/appointments/RescheduleFlow.tsx`, `app/(customer)/reschedule.tsx`, `src/features/appointments/staff-book/StaffBookingFlow.tsx`, `src/features/recurrence/ManualRecurrenceFlow.tsx` (4)
- `src/features/packages/{BookingSteps,PackageSellFlow,PackageBookScreen,PackageDetailScreen}.tsx`, `src/features/packages/customer/{PackageRequestScreen,CustomerPackageScreen}.tsx` (6)

**Owned unit test files (23):**
`tests/unit/use-unread.test.ts`, `tests/unit/notifications-no-shop.test.ts`, `tests/unit/confirm-dialogs-finance.test.ts`, `tests/unit/error-retry-finance.test.ts`, `tests/unit/pull-to-refresh-screens.test.ts`, `tests/unit/reschedule-fresh.test.ts`, `tests/unit/reschedule-current.test.ts`, `tests/unit/staff-reschedule.test.ts`, `tests/unit/reschedule-flow-edges.test.ts`, `tests/unit/stale-slot-recovery.test.ts`, `tests/unit/customer-return-confirmations.test.ts`, `tests/unit/staff-booking-flow.test.ts`, `tests/unit/hardware-back-flows.test.ts`, `tests/unit/package-sell-flow.test.ts`, `tests/unit/package-sell-steps.test.ts`, `tests/unit/package-book-fresh.test.ts`, `tests/unit/package-book-screen.test.ts`, `tests/unit/package-booking-steps.test.ts`, `tests/unit/package-booking-leading.test.ts`, `tests/unit/package-request-exit.test.ts`, `tests/unit/customer-package-screens.test.ts`, `tests/unit/zenc-links-customer.test.ts`, `tests/unit/recurrence-manual-fresh.test.ts`.
*(All strictly exclusive to Part C. `error-retry-finance.test.ts` and `confirm-dialogs-finance.test.ts` belong here because both import `NotificationsScreen` directly.)*

- [ ] **Task C1: `NotificationBell` `?from=` + `NotificationsScreen` (0.5, R6)**
  - **Failing tests first** (`tests/unit/use-unread.test.ts`, `tests/unit/notifications-no-shop.test.ts`, `tests/unit/confirm-dialogs-finance.test.ts`, `tests/unit/error-retry-finance.test.ts`):
    - `NotificationBell` pushes `${notificationsPath(role)}?from=${encodeURIComponent(origin)}` when `safeInternalHref(origin, NOTIFICATION_PATHS)` is valid
    - `NotificationsScreen` renders `BandScreen` with `bell={false}`, `signIn={false}`, `left="back"`
    - Clear-all button renders `Trash2` (not `X`) with `testID="notifications-clear"` and `accessibilityLabel={t("notifications.clearAll")}`
    - With `?from=/revenue`, Back calls `router.navigate("/revenue")` (staff) or `router.dismissTo("/book/date?...")` (customer)
    - Without `?from=` (cold link / push), Back falls back to `useBack()` fixed parent (`/home`, `/my-agenda`, `/agenda`)
    - Mounted staff tab opened with `?from=/revenue` and later reopened via push **without** `?from=` does NOT return to `/revenue`
  - **Implement:**
    - `NotificationBell.tsx`: read `usePathname()` and `useGlobalSearchParams()`, pass `?from=<encoded>` (safe internal href only).
    - `NotificationsScreen.tsx`: replace `X` with `Trash2` (`lucide-react-native`). Add `useStepBack(Boolean(origin), goBack)`. To stop stale `?from=` on mounted staff tabs, clear `from` only when opened without a new `from` param (e.g., `NotificationBell` passes `from=<encoded>&originTs=<now>`? Simpler: in `NotificationsScreen`, snapshot `origin` on focus from `useLocalSearchParams().from`; when `NotificationsScreen` blurs after a Back press to exit, call `router.setParams({ from: undefined })` — **do NOT clear on blur when pushing an `inboxRoute` target**, tracked via a `navigatingToItemRef`!). Test that browser Back from an opened notification still keeps `?from=`, while returning via Back arrow + later push without `?from=` clears it!
    - For customer `router.dismissTo(origin)`: if `origin` points inside `(tabs)/book/*`, test in Final Part Playwright whether `dismissTo` preserves local state; if not, switch customer bell-return to `router.back()` when `router.canGoBack()`.
- [ ] **Task C2: `PackageBookingSteps` live `onBackChange` + package screens**
  - **Failing tests first** (`tests/unit/package-booking-steps.test.ts`, `tests/unit/package-book-screen.test.ts`, `tests/unit/package-request-exit.test.ts`, `tests/unit/package-sell-flow.test.ts`):
    - `PackageBookingSteps` reports its active `goBack` via `onBackChange?: (goBack: () => void) => void`
    - `PackageBookScreen` and `PackageRequestScreen` keep `shop-hub-band` visible even on error branch (fixes missing header today)
    - `PackageSellFlow` updates `BandScreen`'s `onBack` across `customer`, `addingCustomer`, `package`, and `booking` phases
  - **Implement:** add `onBackChange` to `BookingSteps.tsx`; migrate `PackageSellFlow.tsx`, `PackageBookScreen.tsx`, `PackageDetailScreen.tsx`, `PackageRequestScreen.tsx`, `CustomerPackageScreen.tsx` to `BandScreen` (customer screens set `bottomInset signIn={false}`).
- [ ] **Task C3: `RescheduleFlow`, `StaffBookingFlow`, `ManualRecurrenceFlow`**
  - **Failing tests first** (`tests/unit/reschedule-flow-edges.test.ts`, `tests/unit/staff-booking-flow.test.ts`, `tests/unit/hardware-back-flows.test.ts`):
    - `RescheduleFlow` passes `bottomInset={edges.includes("bottom")}` and live `goBack` to `BandScreen`
    - `StaffBookingFlow` wraps all 3 return branches in `BandScreen`
    - `ManualRecurrenceFlow` passes live `goBack` to `BandScreen`
  - **Implement:** convert all 3 flows + update `tests/unit/pull-to-refresh-screens.test.ts` (add `useFocusEffect` to `expo-router` mock) + update mocks in all owned test files via `tests/unit/band-mocks.ts`.
- [ ] **Verify Part C:**
  `npx jest tests/unit/use-unread.test.ts tests/unit/notifications-no-shop.test.ts tests/unit/confirm-dialogs-finance.test.ts tests/unit/error-retry-finance.test.ts tests/unit/pull-to-refresh-screens.test.ts tests/unit/reschedule-fresh.test.ts tests/unit/reschedule-current.test.ts tests/unit/staff-reschedule.test.ts tests/unit/reschedule-flow-edges.test.ts tests/unit/stale-slot-recovery.test.ts tests/unit/customer-return-confirmations.test.ts tests/unit/staff-booking-flow.test.ts tests/unit/hardware-back-flows.test.ts tests/unit/package-sell-flow.test.ts tests/unit/package-sell-steps.test.ts tests/unit/package-book-fresh.test.ts tests/unit/package-book-screen.test.ts tests/unit/package-booking-steps.test.ts tests/unit/package-booking-leading.test.ts tests/unit/package-request-exit.test.ts tests/unit/customer-package-screens.test.ts tests/unit/zenc-links-customer.test.ts tests/unit/recurrence-manual-fresh.test.ts`
  `npx tsc --noEmit`
  `npx eslint src/components/domain/NotificationBell.tsx src/features/notifications/NotificationsScreen.tsx src/features/appointments/RescheduleFlow.tsx app/\(customer\)/reschedule.tsx src/features/appointments/staff-book/StaffBookingFlow.tsx src/features/recurrence/ManualRecurrenceFlow.tsx src/features/packages`

---

## Part D: Plain Shared Screens, Owner & Professional Inner Screens (Parallel)

**Code files (36):**
- **Shared plain (6):** `src/features/account/{AccountDetails,PrivacyData,ProfileSettings,Security}Screen.tsx`, `src/features/booking-type/BookingTypeStep.tsx`, `src/features/customers/CustomerRecordView.tsx`.
- **Owner inner (23):** `app/(owner)/{appearance,conflict-reschedule,customer-form,customers,monthly-customers,owner-move-appointment,package-form,package-sell,packages,payouts,professional-new,professional-profile,professionals,recurrence-conflicts,recurrence-plan-form,recurrence-plans,schedule,service-categories,service-form,services,shop,shop-link,shop-profile}.tsx`.
- **Professional inner (7):** `app/(professional)/{move-appointment,clients/new}.tsx`, `app/(professional)/my-profile/{availability,compensation,recurrence,services,shop-link}.tsx`.

**Owned unit test files (47, all strictly exclusive to Part D):**
`tests/unit/account-details-screen.test.ts`, `tests/unit/profile-settings-screen.test.ts`, `tests/unit/legal-links.test.ts`, `tests/unit/booking-type-step.test.ts`, `tests/unit/customer-record-view.test.ts`, `tests/unit/zenc-account-app.test.ts`, `tests/unit/enter-submit-customer.test.ts`, `tests/unit/owner-info-hints.test.ts`, `tests/unit/owner-schedule-professionals.test.ts`, `tests/unit/owner-schedule-toasts.test.ts`, `tests/unit/lunch-break-card.test.ts`, `tests/unit/service-form-categories.test.ts`, `tests/unit/service-form-error.test.ts`, `tests/unit/service-pickers-categories.test.ts`, `tests/unit/price-on-request-service.test.ts`, `tests/unit/owner-service-categories.test.ts`, `tests/unit/owner-services-screen.test.ts`, `tests/unit/package-form-screen.test.ts`, `tests/unit/owner-clients-list.test.ts`, `tests/unit/owner-customer-form-duplicate.test.ts`, `tests/unit/owner-customer-presets.test.ts`, `tests/unit/post-save-confirmations.test.ts`, `tests/unit/owner-professional-new-fresh.test.ts`, `tests/unit/owner-professional-resend.test.ts`, `tests/unit/team-freshness.test.ts`, `tests/unit/shop-profile-screen.test.ts`, `tests/unit/shop-link-screen.test.ts`, `tests/unit/owner-shop-split.test.ts`, `tests/unit/owner-agenda-feedback.test.ts`, `tests/unit/confirm-dialogs-staff.test.ts`, `tests/unit/earnings-salary.test.ts`, `tests/unit/professional-recurrence-tabs.test.ts`, `tests/unit/staff-customer-field.test.ts`, `tests/unit/customer-search-prefill.test.ts`, `tests/unit/book-type-owner.test.ts`, `tests/unit/book-type-owner-service.test.ts`, `tests/unit/book-type-owner-plan.test.ts`, `tests/unit/book-type-owner-package.test.ts`, `tests/unit/book-type-professional.test.ts`, `tests/unit/staff-override-owner-flow.test.ts`, `tests/unit/staff-override-plan-flow.test.ts`, `tests/unit/staff-override-professional-flow.test.ts`, `tests/unit/owner-appointment-form-steps.test.ts`, `tests/unit/owner-appointment-form-reset.test.ts`, `tests/unit/owner-appointment-form-new-customer.test.ts`, `tests/unit/professional-book-flow.screen.test.ts`, `tests/unit/professional-package-sell-route.test.ts`.
*(None of these appear in Parts 1, A, B, or C. Cross-import notes: `error-retry-customer.test.ts` stays in Part A and already mocks `useFocusEffect`/session/shop for `PrivacyDataScreen`; `enter-submit-customer.test.ts` stays here and also renders `me/security/password.tsx` from Part A; `book-type-*` already use `tests/unit/book-type-router.ts` with `useFocusEffect`.)*

- [ ] **Task D1: Convert the 6 shared plain screens**
  - Customer routes inside `/me/*` must keep `signIn={false}` and `bottomInset` — pass `signIn={role !== "customer"}`? Simpler: check `useSupabaseSession().profile?.role === "customer"` (or `group === "(customer)"`) in `AccountDetails`, `PrivacyData`, `ProfileSettings`, `SecurityScreen` so `/me/*` never shows `"Entrar"` even if rendered signed-out, while `/owner-profile/*` and `/my-profile/*` keep standard staff band (`bell` only, no hub link).
  - Preserve `InfoHint` in `PrivacyDataScreen` `right` slot (`owner-privacy-hint`).
  - Failing test first: assert `shop-hub-band` + `back` in `account-details-screen.test.ts` and `owner-info-hints.test.ts` (and `owner-privacy-hint` still renders beside title).
- [ ] **Task D2: Convert the 23 owner inner screens**
  - Swap `<Screen edges={["top", "left", "right"]}>` → `<BandScreen left="back" onBack={...}>`, remove `onBack`/`backLabel` from `<ScreenHeader>`.
  - **Special cases:**
    - `recurrence-conflicts.tsx`: keep custom `backLabel={t("owner.conflicts.back")}` on `<BandScreen>` and `InfoHint` (`conflicts-hint`) in `ScreenHeader` `right`.
    - `schedule.tsx`: keep `InfoHint` (`schedule-hint`) in `ScreenHeader` `right`.
    - `owner-move-appointment.tsx`, `conflict-reschedule.tsx`, `package-sell.tsx`: convert **early return** branch too (both branches show `BandScreen`).
    - `customers.tsx`, `packages.tsx`, `professionals.tsx`, `recurrence-plans.tsx`, `services.tsx`: keep `<FabAdd />` as sibling inside `<BandScreen>` after scroll view.
    - `professional-profile.tsx`: keep `scrollRef` and `onLayout` on `KeyboardAwareScrollView`.
    - `shop-link.tsx`: keep Back → `/manage` and `from=setup` `"Ir para a agenda"` button.
  - Failing test first: assert `shop-hub-band` + `back` in `owner-info-hints.test.ts` and `shop-profile-screen.test.ts`.
- [ ] **Task D3: Convert the 7 professional inner screens**
  - Swap `<Screen edges={["top", "left", "right"]}>` → `<BandScreen left="back" onBack={...}>`, remove `onBack`/`backLabel` from `<ScreenHeader>`.
  - `move-appointment.tsx`: convert early return branch too.
  - `clients/new.tsx`: keep `KeyboardAwareScrollView` directly under `AppBand`.
  - Failing test first: assert `shop-hub-band` + `back` in `staff-customer-field.test.ts`.
- [ ] **Verify Part D:**
  `npx jest tests/unit/account-details-screen.test.ts tests/unit/profile-settings-screen.test.ts tests/unit/owner-info-hints.test.ts tests/unit/shop-profile-screen.test.ts tests/unit/staff-customer-field.test.ts tests/unit/confirm-dialogs-staff.test.ts tests/unit/post-save-confirmations.test.ts tests/unit/owner-agenda-feedback.test.ts tests/unit/book-type-owner.test.ts tests/unit/book-type-professional.test.ts tests/unit/zenc-account-app.test.ts tests/unit/enter-submit-customer.test.ts`
  *(Plus all remaining owned test files listed above before declaring Part D done.)*
  `npx tsc --noEmit`
  `npx eslint src/features/account/AccountDetailsScreen.tsx src/features/account/PrivacyDataScreen.tsx src/features/account/ProfileSettingsScreen.tsx src/features/account/SecurityScreen.tsx src/features/booking-type/BookingTypeStep.tsx src/features/customers/CustomerRecordView.tsx app/\(owner\) app/\(professional\)`

---

## Final Part: Cleanup, Guard Test & Playwright E2E (One Agent, After A–D Merge)

- [ ] **Task F1: Remove transitional `onBack`/`backLabel` from `ScreenHeader`**
  - Edit `src/components/domain/ScreenHeader.tsx`: delete `onBack?` and `backLabel?` from `ScreenHeaderProps`.
  - Run `npx tsc --noEmit` — must pass with **0** errors (proves zero call sites still pass `onBack`/`backLabel`).
- [ ] **Task F2: Static guard test `tests/unit/universal-band.test.ts`**
  - Scan every `.tsx` under `app/` (excluding `_layout.tsx`, `+html.tsx`, `legal.tsx`, `index.tsx` router/delegator). Resolve thin re-exports and delegated feature components.
  - Assert: (1) every route renders `BandScreen` or `TabScreen` (only allowlist entry: `HubScreen.tsx`); (2) no route or feature screen passes `"top"` to `<Screen edges={...}>` or omits `edges` (allowlist: `HubScreen.tsx`, `Screen.tsx`); (3) no file passes `onBack=` to `<ScreenHeader`.
- [ ] **Task F3: Update existing Playwright specs (exact file & line)**
  - **Picking the visible screen among mounted screens:** always use the helper already established in `app-band.web.spec.ts:43-44` and `hub-return.web.spec.ts:47`:
    ```ts
    const active = (page: Page, testId: string) => page.locator(`[data-testid="${testId}"]:not([aria-hidden="true"] *)`);
    const activeHeading = (page: Page) => page.locator('[role="heading"]:not([aria-hidden="true"] *)').first();
    ```
  - **Existing specs that change:**
    - `tests/e2e/app-band.web.spec.ts:147,151,206,215,224`: flip `/me`, `business`, `book/service`, `clients/new`, `shop-profile` from `toHaveCount(0)` to `toBeVisible()` (+ `back` visible, bell count `1`, title `20 px ± 2 px` below band).
    - `tests/e2e/notifications-clear.web.spec.ts:39,48`: update test title (`X` → bin icon); raise `box.y < 120` to `box.y < 180` (band adds 56 px).
    - `tests/e2e/owner-profile.web.spec.ts:138-143`: `owner-privacy-hint-info` now sits beside the **heading**, NOT the `back` arrow in the band — compare `hint` vertical center against `activeHeading(page)`.
    - `tests/e2e/owner-professionals.web.spec.ts:351`: scroll viewport starts at `y = 56` under the fixed band — adjust `boundingBox().y` check from `< 80` to `< 136` (verify exact value).
    - `tests/e2e/hub.web.spec.ts:253-270`: keep both `login-back-to-hub` and `back-to-hub` checks; assert `/login` band has `back` and NO second logo.
    - `tests/e2e/auth.web.spec.ts:233-246`: verify `/login` centered `wordmark` + `login-email` bounds still pass with the 56 px band above.
    - `tests/e2e/profile.web.spec.ts:28,61,193`, `tests/e2e/owner-setup.web.spec.ts:79`, `tests/e2e/owner-shell.web.spec.ts:87`: switch bare `getByTestId("back")` to `active(page, "back")` if hidden mounted screens produce duplicates.
- [ ] **Task F4: New Playwright specs (all at `320`, `360`, `390`, `1280` px)**
  - `tests/e2e/universal-band-layout.web.spec.ts`: geometry of inner screens (`book/service`, `business`, `notifications`, `shop-profile`, `clients/new`, `/me`), `login` (arrow only, no band logo), `signup`/`forgot-password` (arrow + logo, no bell/`Entrar`), `privacidade`/`invite` (visitor: no `"Entrar"`), `accept-terms`/`setup`/`ShopGate coming-soon` (logo only), desktop `hub-account-panel` (420 px wide band scoped to panel), fixed band pinned on scroll. Assert full-width `#171412`, `>= 16 px` logo clearance at 320 px, title `20 px ± 2 px` below band, `44×44` touch targets, single heading, zero overlap with `InfoHint` / bin icon.
  - `tests/e2e/universal-band-booking-resume.web.spec.ts`: **0.9** (`book/review` hides `"Entrar"`, earlier steps show it); **0.10** (visitor picks pro → service → date → band `"Entrar"` → signs in → returns to `book/date` with picked date; repeat on `book/time` with picked time; repeat abandoning booking + tapping `"Entrar"` on `/home` → lands on `/home`); cross-shop mismatch clears draft.
  - `tests/e2e/universal-band-notifications-origin.web.spec.ts`: **0.5 / R6** (customer opens bell from `/profile` and from mid-booking `/book/date`, owner from `/revenue`, pro from `/earnings`, taps Back → returns with state intact; cold open `/notifications` → fixed parent; mounted staff tab opened with `?from=/revenue` then pushed without `?from=` → fixed parent; bin icon clears all).
  - `tests/e2e/universal-band-login-history.web.spec.ts`: **0.6 / R5** (login from business band with typed form state, from `/login` → `/signup` → Back → Back restores original screen with **one** login in history; direct `/login` → `/home` or `/`).
- [ ] **Verify Final Part:**
  `npx jest tests/unit/universal-band.test.ts`
  `npx jest` (full unit suite)
  `npx tsc --noEmit`
  `npx eslint src/components/domain/ScreenHeader.tsx tests/unit/universal-band.test.ts`
  `npx playwright test tests/e2e/app-band.web.spec.ts tests/e2e/notifications-clear.web.spec.ts tests/e2e/owner-profile.web.spec.ts tests/e2e/owner-professionals.web.spec.ts tests/e2e/hub.web.spec.ts tests/e2e/auth.web.spec.ts tests/e2e/profile.web.spec.ts tests/e2e/owner-setup.web.spec.ts tests/e2e/owner-shell.web.spec.ts tests/e2e/universal-band-layout.web.spec.ts tests/e2e/universal-band-booking-resume.web.spec.ts tests/e2e/universal-band-notifications-origin.web.spec.ts tests/e2e/universal-band-login-history.web.spec.ts`

---

## Orchestrator Manual Verification Checklist (320, 360, 390, 1280 px)

Check in **4 personas** (visitor, customer, professional, owner):
- **320 px:** Centered `ZENC.` keeps `>= 16 px` gap from left arrow and right bell / `"Entrar"`; long pt-BR/es titles wrap cleanly beside `InfoHint` / bin icon; `/login` form still fits comfortably below the 56 px band.
- **360 & 390 px:** Band pinned on scroll on `services` / `notifications`; title sits `20 px` below band; pull-to-refresh starts below band; `FabAdd` and `BottomActionBar` sit cleanly at bottom.
- **1280 px:** `#171412` spans full viewport width; inner controls align with `max-w-[420px]` column; `/me` inside desktop `hub-account-panel` scopes band to the 420 px panel without covering `HubScreen`.
- **Flows:** 0.5 bell origin (customer mid-booking, owner `/revenue`, pro `/earnings`, plus cold open); 0.6 `/login` → `/signup` → Back → Back (single login in history); 0.9 no `"Entrar"` on `book/review`; 0.10 resume from `book/date` and `book/time`; static export loads without hydration warning.
- **Real phone only (iOS + Android + Expo Go + Demo build):** `insets.top` edge-to-edge, Expo Go dark icons (`insets.top === 0`), zero status-bar flicker on swipe/navigation, `KeyboardAwareScrollView` clearing keyboard below 56 px band, Android hardware Back priority on Notifications/Login/flows, push cold-open without `?from=`, `DemoBanner` above `AppBand` without double top padding.
