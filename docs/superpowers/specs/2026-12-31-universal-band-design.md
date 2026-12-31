# Universal Dark Band Design

Date: 2026-12-31. Status: reviewed, waiting for the product owner's approval.
Builds on: [2026-12-31-app-band-design.md](./2026-12-31-app-band-design.md) and the **Orchestrator's rulings** in [2026-12-31-app-band.md](../plans/2026-12-31-app-band.md).

## Current baseline (what exists today)

- `AppBand` (`src/components/domain/AppBand.tsx:18-51`) renders the fixed `#171412` (`DEFAULT_COLORS.ink`) top bar (`min-h-14` = `APP_BAND_HEIGHT = 56`, `src/components/domain/band-status-bar.ts:6`), pads `paddingTop: insets.top`, aligns an inner `max-w-[460px]` row with `px-5` to the `max-w-[420px]` content column below, shows the hub arrow (`hub-band-back`) + pressable `HubLogo` (`back-to-hub`) only when `canLeaveBusiness() && (!session || profile?.role === "customer")`, and renders `HubSignInButton` (`visitor-sign-in`) for visitors or `NotificationBell` (`bell` prop defaults to `true`) when signed in.
- `AppBand` calls `useFocusEffect(useCallback(() => (reachesStatusBar ? enterBand() : undefined), [reachesStatusBar]))` where `reachesStatusBar = insets.top > 0` (`src/components/domain/AppBand.tsx:29-31`), so Android Expo Go (`insets.top === 0`) and demo builds (`DemoFrame`, `src/components/domain/DemoBanner.tsx:11-29`) keep dark status-bar icons. `app/_layout.tsx:119-121,126` defines and renders one `<AppStatusBar />`.
- `TabScreen` (`src/components/domain/TabScreen.tsx:6-14`) wraps `<Screen className="flex-1 bg-canvas" edges={["left", "right"]}>` with `<AppBand bell={bell} />` above `{children}`.
- Only main tabs, `SignInPrompt`, `SelfBookingGate tab`, and `ProfessionalLayout` early returns (`app/(professional)/_layout.tsx:50-73`) use `TabScreen`. All **61 files** that render `<ScreenHeader>` (`src/components/domain/ScreenHeader.tsx:12-29`) still draw the back arrow and title *inside* their scroll view with `<Screen edges={["top", "left", "right"]}>` (or omitted `edges`, which defaults to all four sides in `src/components/ui/Screen.tsx:11,30`).
- `ToastHost` (`src/components/domain/ToastHost.tsx:83`) already positions toasts at `top: insets.top + APP_BAND_HEIGHT + 12`.

---

## 0. Decided by the product owner (wins over everything else)

0.1 The dark band is on **EVERY** screen of the app, for customer, visitor, professional and owner. Out: only the hub's home (`HubScreen`), which has its own dark header (`src/features/hub/HubScreen.tsx:158`), and the windows (`Modal` overlays/dialogs/sheets) that open over a screen (the band stays on the screen behind).

0.2 Inner screens and booking steps: back arrow at the left, white ZENC logo in the centre, bell at the right (visitor: "Entrar"). The title goes **BELOW** the band, left, the same size, line height and 20 px distance as the titles of the main tabs (`text-3xl leading-[44px] font-display-bold text-ink`, inside `p-5`). What sits beside a title today (an info hint, an action) stays beside the title.

0.3 The arrow does **exactly** what the screen's arrow does today (its fixed parent, or the previous step of a flow). On the main tabs nothing changes: customer and visitor, web, the arrow leads to the hub; staff have no arrow.

0.4 The ZENC logo, for a customer or visitor on the web, leads to the hub from every screen where it is in the band. For staff and in the installed app it does nothing.

0.5 Notifications: Back returns to the screen where the bell was tapped, for the three roles; without one (opened by a link or a push) the fixed parent of today. No bell on that screen. The `X` beside its title, which deletes all after a confirmation, becomes a bin icon (`Trash2` or the icon the app already uses to delete), same accessible name.

0.6 Login: the big logo stays in the page as it is; the band has the arrow **ONLY**, no logo. The arrow returns to where the person was. The page's button to the hub stays. (The page is redesigned later, with Google: change nothing else.)

0.7 Sign-up, forgot password, reset password: arrow and logo. Legal pages, team invite, and the profile opened from the hub (`/me` and its inner pages on the bare address): arrow and logo, and the bell when signed in, "Entrar" never on these for a visitor.

0.8 Accepting the terms, the owner's setup checklist, and the pages of `ShopGate` (business not found, closed, error): logo only.

0.9 The booking's review step, for a visitor: arrow and logo, **NO** "Entrar", because the page has its own "Entrar para confirmar". The other steps keep "Entrar" in the band.

0.10 A visitor who taps "Entrar" in the band in the middle of a booking and signs in, or creates an account, comes back to the **SAME** step with every choice made so far. Today only the review step keeps it.

---

## Orchestrator's rulings (after the review; they win over sections a to j, section 0 wins over them)

R1. **Mechanism: option A**, one wrapper per screen (`BandScreen`), the guard test and the title-only `ScreenHeader`. While the parts are being made `ScreenHeader` still accepts `onBack`; the last part removes it, so that no part breaks the types of another.
R2. **Saving the booking (0.10): one way only.** Each step gives `onSignIn` to its `BandScreen`, which holds its own choices. No `useRegisterBookingDraft`, no module variable.
R3. **Coming back to a step: the address carries the choices** (IDs, `localDate`, `startsAt`), also what is picked and not yet confirmed. `book/date` and `book/time` read them as the initial choice, the same way in the same browser, from the e-mail link and after Google. Storage is read only to know where to go, and for the notes of the review. A past day or a time that is gone falls back as today.
R4. **When saved progress is thrown away:** every way to `/login` either saves (a booking step, the review) or clears (the band outside a booking, `SignInPrompt`, the hub, the invite). Rule 2 of "When saved progress is discarded" (Back on `/login`) is dropped. The 24 hours stay. The business must match once it is known; while it loads, wait.
R5. **Login's arrow uses the history**, which keeps the screen behind with everything typed; without history, `/home` of the business or `/` of the hub. Signing up and recovering a password return to the login that is already there, they do not open a second one, or the arrow would seem dead. Only if a test proves the history wrong, use the origin variable of section e. After an ended session: the hub on the web, no arrow in the installed app.
R6. **Notifications:** opened from the bell, Back returns to the screen still open behind, WITH its state (a half-made booking, a form); `?from=` serves after a reload and in the staff's tabs. `router.dismissTo(origin)` on a nested route may build the screen again: prove the state survives, in the three roles. A later opening without `?from=` (a push) must not inherit an old one, because the staff's screen stays mounted. A visitor sees no "Entrar" there.
R7. **The first spinner of the app and ShopGate's `wait` / `redirect` stay without the band**: they last an instant, do not know yet whether the page is the hub, and a band there would jump into the hub's taller header.
R8. Open questions 1, 2, 4 and 5: as recommended. Question 3: as recommended, with R4.

---

## a) One mechanism (no screen can drift)

### Options compared

| Criterion | Option A: Per-screen wrapper (`BandScreen` + `AppBandFrame` + title-only `ScreenHeader`) | Option B: One band drawn by layouts (`_layout.tsx`) with a focus-aware config context |
| --- | --- | --- |
| Touching the 61 `ScreenHeader` files | Swap `<Screen edges={["top",...]}>` → `<BandScreen onBack={...} ...>` and drop `onBack`/`backLabel` from `<ScreenHeader>`. TypeScript flags every missed call site at compile time. | Still must touch all 61 files to drop `"top"` from `edges`, remove the arrow from `<ScreenHeader>`, bump title size, and call `useBandConfig(...)`. |
| Safe area (`insets.top`) | Owned exclusively by `AppBandFrame`. `BandScreen` hard-codes `edges={["left","right"]}` (optional `bottom` for `setup.tsx` / `ProfessionalLayout` gates). Double-padding is structurally impossible. | Layout owns `insets.top`, except `ShopGate` sits *above* `<Stack>` (`app/_layout.tsx:107-110`) and still needs its own band. Screens must still remove `"top"` manually. |
| Screens kept mounted behind others | Customer tabs use `lazy: false` (`app/(customer)/(tabs)/_layout.tsx:30`); owner/pro inner screens are hidden `<Tabs.Screen>` (`app/(owner)/_layout.tsx:53`, `app/(professional)/_layout.tsx:89`). Each screen owns its own band, so inactive tabs never overwrite the visible band and tab swipe shows each tab's exact band immediately. | Requires `useIsFocused()` guards on every screen pushing config into a shared context, or hidden tabs clobber the active screen's arrow/title/right slot. Swiping between `home` and `book/*` snaps the band state mid-gesture. |
| Status bar store (`band-status-bar.ts`) | Unchanged. `AppBand` registers `enterBand()` via `useFocusEffect` when `insets.top > 0`; `ShopGate` (outside any navigator) uses `AppBandFrame` + `useEffect`. Zero flicker between screens. | Still needs the ref-counted store for `ShopGate` and `HubScreen` exclusions. |
| Flows changing title and Back inside one screen | `RescheduleFlow`, `PackageSellFlow`, `PackageBookingSteps`, `StaffBookingFlow`, `ManualRecurrenceFlow`, `CustomerRecurrenceScreen` pass their live `goBack` directly to `<BandScreen onBack={goBack}>` and live `title` to `<ScreenHeader>`. Zero sync lag or effect loops. | Must push dynamic `goBack` closures into context on every step change, risking stale closures on Android Back or double-renders. |
| Loading / error branches | `<BandScreen>` wraps the *entire* return of every screen (above early returns and scroll views). In `owner-move-appointment`, `conflict-reschedule`, `move-appointment`, `owner/package-sell`, `StaffBookingFlow`, `PackageBookScreen`, `PackageRequestScreen`, `signup`, `reset-password`, `setup`, and `ProfessionalLayout`, the band never jumps or disappears. Fixes `PackageBookScreen.tsx:49` and `PackageRequestScreen.tsx:51`, which omit `ScreenHeader` on error today. | Needs layout config kept in sync across every early return branch. |
| Desktop hub account panel (`hub-account-panel`) | On `width >= 900` with `hasShop === false`, `app/(customer)/_layout.tsx:72-91` renders `/me/*` inside a 420 px side panel (`src/features/hub/account-panel.ts:2`) over `<HubScreen />`. Per-screen `AppBand` naturally spans the 420 px panel while `HubScreen` keeps its own dark header behind it. | Root layout band would incorrectly cover `HubScreen`'s header on desktop. |
| `ShopGate` (outside navigator) | `ShopGate` renders `<Message>` before `<Stack>` exists (`app/_layout.tsx:107-110`). Extracting a pure `AppBandFrame` (no `useRouter`, no `useFocusEffect`) prevents React Navigation crashes in `ShopGate`. | Layout cannot render for `ShopGate` at all. |
| Guard test for new screens | Trivial static test (`tests/unit/universal-band.test.ts`), mirroring `tests/unit/pull-to-refresh-screens.test.ts`. | Hard to verify that every screen also calls `useBandConfig(...)` in every branch. |

### Recommendation: **Option A**

1. **Split `AppBand.tsx` into two exports in the same file:**
   - `AppBandFrame`: pure presentational `#171412` bar (`paddingTop: insets.top`, `mx-auto min-h-14 w-full max-w-[460px] flex-row items-center justify-between px-5`), takes `{ left, center, right, testID }`. **No router or focus hooks.** Uses `useEffect` (not `useFocusEffect`) when `standalone` is `true` so `ShopGate` can register with `band-status-bar.ts` without crashing outside `<Stack>`.
   - `AppBand`: router/session-aware wrapper around `AppBandFrame`. Proposed props:
     ```ts
     export type AppBandProps = {
       /** Left slot. "hub" = arrow to hub (web customer/visitor only); "back" = arrow calling onBack; "none" = empty spacer. */
       left?: "hub" | "back" | "none";
       /** Called when left="back". */
       onBack?: () => void;
       /** Accessible label for the left="back" button. Defaults to t("common.back"). */
       backLabel?: string;
       /** Show centered ZENC logo (pressable hub link for web customer/visitor, plain Wordmark otherwise). */
       logo?: boolean;
       /** Force logo to be non-pressable even for web customer/visitor (used on blocking gates like accept-terms). */
       logoLink?: boolean;
       /** Show notification bell when signed in. */
       bell?: boolean;
       /** Show "Entrar" button when signed out (visitor). */
       signIn?: boolean;
       /** Optional callback fired before navigating to /login from "Entrar" (used by 0.10 to save booking draft). */
       onSignIn?: () => void;
     };
     ```
     Defaults keep existing `<AppBand />` identical: `left="hub"`, `logo={true}`, `logoLink={true}`, `bell={true}`, `signIn={true}`.
     - On `left="back"`: renders the **same** 44×44 chevron button with **`testID="back"`**, `accessibilityRole="button"`, `accessibilityLabel={backLabel ?? t("common.back")}`, `marginLeft: -8` (aligns the visible chevron with the 20 px content margin, matching `hub-band-back` in `src/components/domain/AppBand.tsx:37-40`).
     - On `left="hub"`: unchanged — renders `hub-band-back` only when `canLeaveBusiness() && (!session || profile?.role === "customer")`, empty `h-11 w-11` spacer otherwise.
     - On `center`: if `logo`, renders `HubLogo` (`back-to-hub`) when `logoLink && canLeaveBusiness() && (!session || profile?.role === "customer")`, else non-pressable `Wordmark`. If `!logo`, renders nothing (used by `login.tsx`).
     - On `right`: if `!session`, renders `HubSignInButton` (`visitor-sign-in`) only when `signIn` is `true` (calls `onSignIn?.()`, remembers login origin, then `router.navigate("/login")`). If `session`, renders `NotificationBell` when `bell` is `true`.

2. **Add `BandScreen` (keep `TabScreen` as a thin alias):**
   - `src/components/domain/BandScreen.tsx` wraps `<Screen className="flex-1 bg-canvas" edges={bottomInset ? ["left", "right", "bottom"] : ["left", "right"]} testID={testID}>` with `<AppBand {...bandProps} />` above `{children}`.
   - `TabScreen` (`src/components/domain/TabScreen.tsx`) delegates directly to `<BandScreen bell={bell} onSignIn={onSignIn} testID={testID}>{children}</BandScreen>` so existing main-tab callers stay untouched while `book/professional.tsx` can pass `onSignIn` for 0.10.
   - `BandScreen` has **no** built-in scroll view, so every screen keeps its own `ScrollView`, `RefreshableScrollView`, `KeyboardAwareScrollView`, `FabAdd`, `BottomActionBar`, sheets, and `Toast` siblings intact.

3. **Convert `ScreenHeader` (`src/components/domain/ScreenHeader.tsx`) into the title-only row below the band:**
   - Remove `onBack`, `backLabel`, and the `<Pressable testID="back">` arrow from `ScreenHeader`. Keep `HEADER_ICON_SIZE = 26` (imported by `src/components/domain/InfoHint.tsx:7`).
   - Change title class from `text-2xl` to `text-3xl leading-[44px] font-display-bold text-ink` (`accessibilityRole="header"`, `flex-1` when `right` is present) so every inner screen title matches main tab titles in size, line height, and 20 px (`p-5`) top gap.
   - Keep the optional `right?: ReactNode` slot on the exact same row (preserves `InfoHint` on `recurrence-conflicts`, `schedule`, `PrivacyDataScreen`, and the bin icon on `NotificationsScreen`).
   - **TypeScript safety:** removing `onBack` / `backLabel` forces every one of the 61 `ScreenHeader` call sites to migrate in lockstep — zero stale inner back arrows can survive compilation.
   - `ScreenHeader` continues to be exported from `src/components/domain/index.ts:32` (keeps `tests/unit/component-exports.test.ts:29` green; update `tests/unit/profile-components.test.ts:80-88`).

4. **Guard test (`tests/unit/universal-band.test.ts`):**
   - Scans every `.tsx` file under `app/` (excluding `_layout.tsx`, `+html.tsx`, `legal.tsx` redirect, and `index.tsx` router/delegator).
   - Resolves thin re-export routes (`export { default } from "..."`) and component delegates (`CustomerProfileMenu`, `LegalDocumentScreen`, `ShopProfileView`, `StaffBookingFlow`, `PackageSellFlow`, `PackageBookScreen`, `PackageDetailScreen`, `CustomerPackageScreen`, `PackageRequestScreen`, `CustomerRecordView`, `ManualRecurrenceFlow`, `RescheduleFlow`, `BookingTypeStep`, `ProfileSettingsScreen`, `AccountDetailsScreen`, `SecurityScreen`, `PrivacyDataScreen`, `NotificationsScreen`, `ProfessionalAgenda`, `SignInPrompt`, `SelfBookingGate`).
   - Asserts: (1) every route renders `BandScreen` or `TabScreen` (allowlist of **1** exception: `HubScreen.tsx`); (2) no route or feature screen passes `"top"` to `<Screen edges={...}>` or omits `edges` on `<Screen>` (allowlist: `HubScreen.tsx` and `Screen.tsx` itself; tab bars pass `edges={["bottom","left","right"]}`); (3) no file imports `ScreenHeader` with `onBack=`.

---

## b) Complete route and gate audit

Every `.tsx`/`.ts` file returned by `find app -name "*.tsx" -o -name "*.ts"` (**117 files**: 11 layout/`+html` files + **106 route files**), plus `ShopGate` and `SelfBookingGate` states.

Legend for **Band**:
- **hub-std** = `left="hub"` (arrow→hub on web customer/visitor; spacer on staff/native), centered logo (`back-to-hub` link on web customer/visitor; plain `Wordmark` on staff/native), right = `NotificationBell` (signed in) or `"Entrar"` (visitor).
- **back-std** = `left="back"` (`testID="back"`), centered logo (link for web customer/visitor; plain `Wordmark` for staff/native), right = `NotificationBell` (signed in) or `"Entrar"` (visitor).
- **back-nobell-signin** = `left="back"`, centered logo, right = nothing (signed in) or `"Entrar"` (visitor).
- **back-no-signin** = `left="back"`, centered logo, right = `NotificationBell` (signed in) or nothing (visitor).
- **back-logo-only** = `left="back"`, centered logo, right = nothing.
- **back-only** = `left="back"`, **no logo**, right = nothing.
- **logo-only** = `left="none"`, centered logo, right = nothing.

All titles sit **20 px** (`p-5`) below the band in `text-3xl leading-[44px] font-display-bold text-ink` unless noted.

### Layouts & infrastructure (11 files, no own band except `ProfessionalLayout` gates)

| File | Role / Note |
| --- | --- |
| `app/+html.tsx` | Web HTML shell (`theme-color` `#171412`, line 23). |
| `app/_layout.tsx` | Root `Stack`, `<AppStatusBar />` (line 126), `<DemoFrame>` (line 130), `<ToastHost>` (line 106), `<ShopGate>` (line 107). |
| `app/(auth)/_layout.tsx` | Auth `Stack`. No band. |
| `app/(customer)/_layout.tsx` | Customer `Stack` + `useHardwareBack()` (line 18) + desktop `hub-account-panel` (420 px, lines 70-91). No band. |
| `app/(customer)/(tabs)/_layout.tsx` | `TopTabs` (`lazy: false`, line 30), bottom bar owns `edges={["bottom","left","right"]}` (line 36). |
| `app/(customer)/(tabs)/book/_layout.tsx` | Wraps booking `Stack` in `<SelfBookingGate tab>` (line 7). |
| `app/(owner)/_layout.tsx` | Owner `Tabs` + `useHardwareBack()` (line 33), bottom bar owns `edges={["bottom","left","right"]}` (line 42); hidden when `setupPending`. |
| `app/(owner)/owner-profile/_layout.tsx` | Nested `Stack`. No band. |
| `app/(professional)/_layout.tsx` | Pro `Tabs` + `useHardwareBack()` (line 45). **Early returns** (lines 50-73: unlinked error & loading skeleton) already use `<TabScreen bell={false}>` → **logo-only** on those gates (`left="none"`, plain `Wordmark`, zero right control; `edges={["bottom"]}` stays on inner `<Screen>`). |
| `app/(professional)/my-profile/_layout.tsx` | Nested `Stack` (`initialRouteName: "index"`). No band. |
| `app/(professional)/clients/_layout.tsx` | Nested `Stack`. No band. |

### Root & Auth (11 route files)

| Route / File | Band | Arrow destination | Title (below band) | Loading / Error | Particular |
| --- | --- | --- | --- | --- | --- |
| `/` (`app/index.tsx`) | Bare hub visitor/customer: **NONE** (`HubScreen` own dark header, 0.1). Unknown role fallback (line 32): **logo-only**. | — | Hub headline in `HubScreen` | Inside `HubScreen` (`SkeletonBlock`, `ErrorRetry`, `EmptyState`) | Shop host redirects to `/home`, `/my-agenda`, `/agenda`, or pending booking href (lines 26-28). |
| `/login` (`app/(auth)/login.tsx`) | **back-only** (0.6). No logo in band. | Origin saved before `/login`; hub on `sessionEnded` (web); `/home` or `/` direct (see §e) | `auth.login.title` (below big `<HubLogo>` inside scroll) | Inline `Toast` error | Big `<HubLogo>` (`back-to-hub`, line 61) and `login-back-to-hub` button (line 78) **stay untouched**. Hide arrow on native if `sessionEnded`. |
| `/signup` (`app/(auth)/signup.tsx`) | **back-logo-only** (0.7) | Fixed parent `/login` (`useBack`, `parents.ts:47`) | `auth.signup.title`; confirmation branch has `EmptyState` (no header) | Inline field errors + `Toast` | `confirmationSent` branch (line 77) uses same `BandScreen` so band stays mounted. |
| `/forgot-password` (`app/(auth)/forgot-password.tsx`) | **back-logo-only** (0.7) | Fixed parent `/login` (`useBack`, `parents.ts:46`) | `auth.reset.title` | Inline `Toast` | `KeyboardAwareScrollView`. |
| `/reset-password` (`app/reset-password.tsx`) | **back-logo-only** (0.7) | History `useBack()` (`HISTORY_ROUTES`, `parents.ts:17`), fallback `/` | `auth.reset.invalidTitle` / `createTitle` / `setTitle` | `checking` skeleton, `invalid` state, `Toast` | Single `BandScreen` wraps all 3 states (`checking`, `invalid`, `ready`). |
| `/accept-terms` (`app/accept-terms.tsx`) | **logo-only** (`logoLink={false}`, 0.8) | None | `legal.gate.title` | `Toast` error | Blocking gate; see Open Question 1 on `logoLink`. |
| `/invite` (`app/invite.tsx`) | **back-no-signin** (0.7) | History `useBack()` (`HISTORY_ROUTES`, `parents.ts:17`), fallback `/` | `team.invite.title` | `SkeletonBlock`, `ErrorRetry`, `EmptyState` | Visitor sees arrow + logo, **never** `"Entrar"`. Signed-in sees bell. |
| `/legal` (`app/legal.tsx`) | Redirect only → `/privacidade` | — | — | — | No UI. |
| `/privacidade` (`app/privacidade.tsx` → `LegalDocumentScreen`) | **back-no-signin** (0.7) | History `useBack()` (`HISTORY_ROUTES`, `parents.ts:17`), fallback `/` | `doc.title` | Static doc | Visitor sees arrow + logo, **never** `"Entrar"`. Signed-in sees bell. |
| `/termos` (`app/termos.tsx` → `LegalDocumentScreen`) | **back-no-signin** (0.7) | Same as `/privacidade` | `doc.title` | Static doc | Same as `/privacidade`. |
| `/contrato` (`app/contrato.tsx` → `LegalDocumentScreen`) | **back-no-signin** (0.7) | Same as `/privacidade` | `doc.title` | Static doc | Same as `/privacidade`. |

### Gates outside/above routes

| Gate / File | Band | Arrow destination | Title (below band) | Particular |
| --- | --- | --- | --- | --- |
| `ShopGate` `wait` / `redirect` (`src/features/shops/ShopGate.tsx:68-70`) | **logo-only** (standalone `AppBandFrame`, no router hooks) | None | Spinner only | Prevents flicker before `not-found`/`error`/`coming-soon`. |
| `ShopGate` `not-found` (`ShopGate.tsx:71`) | **logo-only** (standalone `AppBandFrame`, 0.8) | None | `shopGate.notFoundTitle` | On web, logo uses `<a href={hubUrl(...)}>` or `window.location.assign(hubUrl(...))` without `useRouter` (see Open Question 2). |
| `ShopGate` `error` (`ShopGate.tsx:72`) | **logo-only** (standalone `AppBandFrame`, 0.8) | None | `shopGate.errorTitle` | Same as `not-found`; retry button stays. |
| `ShopGate` `bare` (`ShopGate.tsx:73-75`) | **logo-only** (plain `Wordmark`, staff account) | None | `shopGate.bareTitle` | Staff on bare domain: logo does nothing (0.4). |
| `ShopGate` `coming-soon` (`ShopGate.tsx:77-90`) | **logo-only** (standalone `AppBandFrame`, 0.8) | None | `shopGate.comingSoonTitle` | `LegalFooter` and `staffLogin` / `signOut` stay. |
| `SelfBookingGate tab={true}` (`src/features/shops/SelfBookingOff.tsx:39-52`) | **hub-std** (`TabScreen`) | Hub on web customer/visitor | `tabs.book` | Already implemented. |
| `SelfBookingGate tab={false}` (`SelfBookingOff.tsx:54-65`) | **back-std** (`BandScreen`) | Fixed parent (`useBack()`) | `tabs.book` | Used by `/reschedule` when self-booking is off. |

### Customer routes (26 route files)

| Route / File | Band | Arrow destination | Title (below band) | Loading / Error | Particular |
| --- | --- | --- | --- | --- | --- |
| `/home` (`app/(customer)/(tabs)/home.tsx`) | **hub-std** (`TabScreen`) | Hub (web) | Shop name (`home.tsx` / `ShopProfileView mode="visitor"`) | `SkeletonBlock`, `ErrorRetry`, `EmptyState` | Visitor renders `ShopProfileView mode="visitor"`. |
| `/book` (`app/(customer)/(tabs)/book/index.tsx`) | **hub-std** (`TabScreen`) | Hub (web) | Skeleton only | `!shop` skeleton | Redirects immediately to `/book/professional?shopId=...`. |
| `/book/professional` (`app/(customer)/(tabs)/book/professional.tsx`) | **hub-std** (`TabScreen` + `onSignIn` draft save) | Hub (web) | `book.professionalTitle` | `SkeletonBlock`, `ErrorRetry`, `EmptyState` | Step 1; saves `{ step: "professional", shopId, serviceId? }` on band `"Entrar"` (0.10). |
| `/book/category` (`app/(customer)/(tabs)/book/category.tsx`) | **back-std** (`onSignIn` draft save) | `stepHref("professional", ...)` | `book.categoryTitle` | `SkeletonBlock`; redirects if 0 cards | Saves `{ step: "category", shopId, professionalId }` on band `"Entrar"`. |
| `/book/service` (`app/(customer)/(tabs)/book/service.tsx`) | **back-std** (`onSignIn` draft save) | `stepHref("category" \| "professional", ...)` | `book.serviceTitle` | `SkeletonBlock`, `ErrorRetry`, `EmptyState` | Saves `{ step: "service", shopId, professionalId, categoryId? }` on band `"Entrar"`. |
| `/book/date` (`app/(customer)/(tabs)/book/date.tsx`) | **back-std** (`onSignIn` draft save) | `stepHref("service", ...)` | `book.dateTitle` | Calendar loading inside | Saves `{ step: "date", ..., localDate }` (incl. React state `picked`) on band `"Entrar"`. |
| `/book/time` (`app/(customer)/(tabs)/book/time.tsx`) | **back-std** (`onSignIn` draft save) | `stepHref("date", ...)` | `book.timeTitle` | `SkeletonBlock`, `ErrorRetry`, `EmptyState`, `Toast` | Saves `{ step: "time", ..., localDate, startsAt }` (incl. React state `startsAt`) on band `"Entrar"`. |
| `/book/review` (`app/(customer)/(tabs)/book/review.tsx`) | **back-no-signin** (0.9) | `stepHref("time", ...)` | `book.reviewTitle` | Redirects invalid choice → `/`; lost slot → `/book/time?slotLost=1`; `Toast` | Visitor sees arrow + logo, **NO** `"Entrar"` (page has `"Entrar para confirmar"`). Signed-in customer keeps bell. |
| `/appointments` (`app/(customer)/(tabs)/appointments.tsx`) | **hub-std** (`TabScreen`) | Hub (web) | `tabs.agenda` (or `SignInPrompt` title for visitor) | `SkeletonBlock`, `ErrorRetry`, `EmptyState` | Visitor uses `SignInPrompt` (already `TabScreen`). |
| `/profile` (`app/(customer)/(tabs)/profile.tsx` → `CustomerProfileMenu showHeader={false}`) | **hub-std** (`TabScreen`) | Hub (web) | Profile name (avatar block `pt-4`) | Avatar fallback | Visitor uses `SignInPrompt`. Keeps `menu-hub` row when `shopId && canLeaveBusiness()`. |
| `/business` (`app/(customer)/business.tsx` → `ShopProfileView mode="business"`) | **back-std** | `/home` | `shop.name` | `!shop` skeleton inside same `BandScreen` | Shared with visitor home; `mode="business"` swaps `Screen` → `BandScreen` and drops `onBack`/`backLabel` on `ScreenHeader`. |
| `/reschedule` (`app/(customer)/reschedule.tsx` → `RescheduleFlow`) | **back-std** | Previous step or `/appointments` | `reschedule.{date,time,review}Title` | `OverrideDialog` (off for customer), `Toast` | Wrapped by `SelfBookingGate` (`tab={false}`). Step changes `onBack` via `BandScreen` + `useStepBack`. |
| `/notifications` (`app/(customer)/notifications.tsx` → `NotificationsScreen`) | **back-nobell-signin** (0.5) | Origin where bell was tapped; fallback `/home` | `notifications.title` + right `Trash2` (`notifications-clear`) | `SkeletonBlock`, `ErrorRetry`, `EmptyState`, `Toast` | No bell. Bin icon replaces `X`. Same accessible label `t("notifications.clearAll")`. |
| `/me` (`app/(customer)/me/index.tsx` → `CustomerProfileMenu showHeader`) | **back-no-signin** (0.7) | `onClose` → `/` | `tabs.profile` (in title-only `ScreenHeader`) | Avatar fallback | Inside 420 px `hub-account-panel` on desktop web (`width >= 900`, `hasShop === false`). No `"Entrar"`. Bell when signed in. |
| `/me/account` (`app/(customer)/me/account.tsx` → `AccountDetailsScreen`) | **back-no-signin** (0.7) | `/me` (hub) or `/profile` (shop) | `profile.account.title` | `SkeletonCircle`, `Toast` | `KeyboardAwareScrollView`. |
| `/me/security` (`app/(customer)/me/security.tsx` → `SecurityScreen`) | **back-no-signin** (0.7) | `/me` (hub) or `/profile` (shop) | `profile.security.title` | `ConfirmDialog`, `Toast` | Same component for all 3 roles. |
| `/me/security/password` (`app/(customer)/me/security/password.tsx`) | **back-no-signin** (0.7) | `/me/security` | `profile.security.passwordTitle` | `Toast` | `KeyboardAwareScrollView`. Re-exported by owner & pro. |
| `/me/settings` (`app/(customer)/me/settings.tsx` → `ProfileSettingsScreen`) | **back-no-signin** (0.7) | `/me` (hub) or `/profile` (shop) | `profile.settings.title` | Static | Same component for all 3 roles. |
| `/me/language` (`app/(customer)/me/language.tsx`) | **back-no-signin** (0.7) | `/me/settings` (or role parent) | `profile.settings.language` | Static | Re-exported by owner & pro. |
| `/me/privacy` (`app/(customer)/me/privacy.tsx` → `PrivacyDataScreen`) | **back-no-signin** (0.7) | `/me` (hub) or `/profile` (shop) | `profile.privacy.title` (+ optional `InfoHint` right) | `ConfirmDialog`, `Toast` | Same component for all 3 roles. |
| `/me/about` (`app/(customer)/me/about.tsx`) | **back-no-signin** (0.7) | `/me` (hub) or `/profile` (shop) | `profile.about.title` | Static | Re-exported by owner & pro. |
| `/me/recurrence` (`app/(customer)/me/recurrence.tsx`) | **back-no-signin** (0.7) | Previous step or `/me` / `/profile` | `recurrence.title` | `SkeletonBlock`, `ErrorRetry`, `EmptyState`, `Toast` | Has `BottomActionBar` (`paddingBottom: showBar ? 140 : 24`) and `useStepBack`. |
| `/me/packages` (`app/(customer)/me/packages.tsx`) | **back-no-signin** (0.7) | `/me` (hub) or `/profile` (shop) | `packages.customer.title` | `SkeletonBlock`, `ErrorRetry`, `EmptyState`, `Toast` | `RefreshableScrollView`. |
| `/me/package` (`app/(customer)/me/package.tsx` → `CustomerPackageScreen`) | **back-no-signin** (0.7) | `/me/packages` | `packages.customer.package` | `SkeletonBlock`, `EmptyState` | `RefreshableScrollView`. |
| `/me/package-request` (`app/(customer)/me/package-request.tsx` → `PackageRequestScreen`) | **back-no-signin** (0.7) | Previous step or `/me/packages` | `packages.customer.request` / step title | `SkeletonBlock`, `ErrorRetry`, `EmptyState` | Band now stays visible on error branch (fixes line 51). |
| `/me/package-book` (`app/(customer)/me/package-book.tsx` → `PackageBookScreen`) | **back-no-signin** (0.7) | Previous step or `/me/package?id=...` | `owner.packages.bookNext` / step title | `SkeletonBlock`, `ErrorRetry`, `EmptyState` | Band now stays visible on error branch (fixes line 49). |

### Professional routes (26 route files)

All staff bands show empty spacer on main tabs (`left="hub"` resolves to spacer for staff), plain non-pressable `Wordmark` centered, and `NotificationBell` right (except `professional-notifications`, where `bell={false}`).

| Route / File | Band | Arrow destination | Title (below band) | Loading / Error | Particular |
| --- | --- | --- | --- | --- | --- |
| `/my-agenda` (`app/(professional)/my-agenda.tsx` → `ProfessionalAgenda`) | **hub-std** (`TabScreen`) | None (staff) | `professional.agenda.title` | `SkeletonBlock`, `ErrorRetry`, `EmptyState` | Shared with owner `my-professional-agenda`. |
| `/clients` (`app/(professional)/clients/index.tsx`) | **hub-std** (`TabScreen`) | None (staff) | `tabs.clients` | `SkeletonBlock`, `ErrorRetry`, `EmptyState` | Keeps `<FabAdd />` outside scroll (`paddingBottom: 96`). |
| `/earnings` (`app/(professional)/earnings.tsx`) | **hub-std** (`TabScreen`) | None (staff) | `tabs.earnings` | `SkeletonBlock`, `ErrorRetry`, `EmptyState` | `RefreshableScrollView`. |
| `/my-profile` (`app/(professional)/my-profile/index.tsx`) | **hub-std** (`TabScreen`) | None (staff) | Profile name (`pt-4`) | Avatar fallback | `ScrollView` (no pull-to-refresh). |
| `/professional-notifications` (`app/(professional)/professional-notifications.tsx` → `NotificationsScreen`) | **back-nobell-signin** (0.5) | Origin where bell was tapped; fallback `/my-agenda` | `notifications.title` + right `Trash2` | `SkeletonBlock`, `ErrorRetry`, `EmptyState`, `Toast` | No bell. Bin icon replaces `X`. |
| `/clients/[id]` (`app/(professional)/clients/[id].tsx` → `CustomerRecordView`) | **back-std** | `/clients` | `customer?.fullName ?? t("customers.title")` | `SkeletonBlock`, `EmptyState`, `ErrorRetry` | Nested `clients` Stack. `KeyboardAwareScrollView`. |
| `/clients/new` (`app/(professional)/clients/new.tsx`) | **back-std** | `/clients` | `customers.add` | Form errors + `Toast` | Nested `clients` Stack. `KeyboardAwareScrollView`. |
| `/move-appointment` (`app/(professional)/move-appointment.tsx` → `RescheduleFlow`) | **back-std** | Previous step or `/my-agenda` | `reschedule.{date,time,review}Title` | `SkeletonBlock`, `ErrorRetry`, `EmptyState` | Both early-return and `RescheduleFlow` branches get `BandScreen`. |
| `/professional-book-type` (`app/(professional)/professional-book-type.tsx` → `BookingTypeStep`) | **back-std** | `/my-agenda` | `bookingType.title` | Static | `KeyboardAwareScrollView`. |
| `/professional-book` (`app/(professional)/professional-book.tsx` → `StaffBookingFlow`) | **back-std** | Previous step / `/professional-book-type` / `/clients/new` / `/clients/[id]` / `/my-agenda` | `staffBook.confirm` or `staffBook.titles.{view}` | `SkeletonBlock`, `ErrorRetry`, `EmptyState` | All 3 return branches wrapped in `BandScreen`. |
| `/professional-package-sell` (`app/(professional)/professional-package-sell.tsx` → `PackageSellFlow`) | **back-std** | Previous phase / `/professional-book-type` / `/clients/[id]` / `/clients` | `owner.packages.sellTitles.{phase}` | `SkeletonBlock`, inline error | Passes live `onBack` to `BandScreen` (switches when `addingCustomer` or `phase === "booking"`). |
| `/professional-package-detail` (`app/(professional)/professional-package-detail.tsx` → `PackageDetailScreen`) | **back-std** | `/clients` | `owner.packages.detailTitle` | `SkeletonBlock`, `EmptyState` | `RefreshableScrollView`. |
| `/professional-package-book` (`app/(professional)/professional-package-book.tsx` → `PackageBookScreen`) | **back-std** | Previous step or `/professional-package-detail?id=...` | `owner.packages.bookNext` / step title | `SkeletonBlock`, `ErrorRetry`, `EmptyState` | Error branch gets band now. |
| `/professional-recurrence-manual` (`app/(professional)/professional-recurrence-manual.tsx` → `ManualRecurrenceFlow`) | **back-std** | Previous step / `/professional-book-type` / `/my-profile/recurrence` | `recurrence.manual.{step}Title` | Inline error + `Toast` | `useStepBack` handles steps. |
| `/my-profile/account` (`AccountDetailsScreen`) | **back-std** | `/my-profile` | `profile.account.title` | `SkeletonCircle`, `Toast` | Nested `my-profile` Stack. |
| `/my-profile/availability` | **back-std** | `/my-profile` | `professional.hub.menu.availability` | `SkeletonBlock`, `ErrorRetry`, `Toast` | `KeyboardAwareScrollView`. |
| `/my-profile/compensation` | **back-std** | `/my-profile` | `professional.hub.menu.compensation` | `SkeletonBlock`, `ErrorRetry` | `RefreshableScrollView`. |
| `/my-profile/language` (re-export of `me/language`) | **back-std** | `/my-profile/settings` | `profile.settings.language` | Static | Shared component. |
| `/my-profile/privacy` (`PrivacyDataScreen`) | **back-std** | `/my-profile` | `profile.privacy.title` | `ConfirmDialog`, `Toast` | Shared component. |
| `/my-profile/recurrence` | **back-std** | `/my-profile` | `professional.hub.menu.recurrence` | `SkeletonBlock`, `ErrorRetry`, `Toast` | `KeyboardAwareScrollView`. |
| `/my-profile/security` (`SecurityScreen`) | **back-std** | `/my-profile` | `profile.security.title` | `ConfirmDialog`, `Toast` | Shared component. |
| `/my-profile/security/password` (re-export of `me/security/password`) | **back-std** | `/my-profile/security` | `profile.security.passwordTitle` | `Toast` | Shared component. |
| `/my-profile/services` | **back-std** | `/my-profile` | `professional.myServices.title` | `SkeletonBlock`, `ErrorRetry`, `Toast` | Scroll without pull-to-refresh. |
| `/my-profile/settings` (`ProfileSettingsScreen`) | **back-std** | `/my-profile` | `profile.settings.title` | Static | Shared component. |
| `/my-profile/shop-link` | **back-std** | `/my-profile` | `shopLinkScreen.title` | Static | QR / share card. |
| `/my-profile/about` (re-export of `me/about`) | **back-std** | `/my-profile` | `profile.about.title` | Static | Shared component. |

### Owner routes (43 route files)

All staff bands show empty spacer on main tabs (`left="hub"` resolves to spacer for staff), plain non-pressable `Wordmark` centered, and `NotificationBell` right (except `setup` and `owner-notifications`).

| Route / File | Band | Arrow destination | Title (below band) | Loading / Error | Particular |
| --- | --- | --- | --- | --- | --- |
| `/agenda` (`app/(owner)/agenda.tsx`) | **hub-std** (`TabScreen`) | None (staff) | `t(nav.title)` | `SkeletonBlock`, `ErrorRetry`, `EmptyState` | `RefreshableScrollView as={KeyboardAwareScrollView}`. |
| `/revenue` (`app/(owner)/revenue.tsx`) | **hub-std** (`TabScreen`) | None (staff) | `tabs.revenue` | `SkeletonBlock`, `ErrorRetry`, `EmptyState` | `RefreshableScrollView`. |
| `/manage` (`app/(owner)/manage.tsx`) | **hub-std** (`TabScreen`) | None (staff) | `tabs.manage` | Static menu | `ScrollView`. |
| `/settings` (`app/(owner)/settings.tsx`) | **hub-std** (`TabScreen`) | None (staff) | Profile name (`pt-4`) | Avatar fallback | `ScrollView`. |
| `/setup` (`app/(owner)/setup.tsx`) | **logo-only** (`bottomInset`, 0.8) | None | `setup.title` | `ErrorRetry` branch (line 48) also gets `BandScreen` | Blocking onboarding gate; no bell, no arrow, non-pressable `Wordmark`. |
| `/my-professional-agenda` (`ProfessionalAgenda`) | **hub-std** (`TabScreen`) | None (staff) | `professional.agenda.title` | Same as `/my-agenda` | Main-tab style kept per 0.3. |
| `/owner-notifications` (`NotificationsScreen`) | **back-nobell-signin** (0.5) | Origin where bell was tapped; fallback `/agenda` | `notifications.title` + right `Trash2` | `SkeletonBlock`, `ErrorRetry`, `EmptyState`, `Toast` | No bell. Bin icon replaces `X`. |
| `/owner-move-appointment` (`RescheduleFlow`) | **back-std** | Previous step / `/my-professional-agenda` (`from=mine`) / `/agenda` | `reschedule.{date,time,review}Title` | `SkeletonBlock`, `ErrorRetry`, `EmptyState` | Early return + `RescheduleFlow` both get `BandScreen`. |
| `/book-type` (`BookingTypeStep`) | **back-std** | `/agenda` | `bookingType.title` | Static | `KeyboardAwareScrollView`. |
| `/appointment-form` (`StaffBookingFlow`) | **back-std** | Previous step / `/book-type` / `/customer-detail?id=...` / `/agenda` | `staffBook.confirm` or `staffBook.titles.{view}` | `SkeletonBlock`, `ErrorRetry`, `EmptyState` | All 3 return branches get `BandScreen`. |
| `/packages` | **back-std** | `/manage` | `owner.packages.title` | `SkeletonBlock`, `ErrorRetry`, `EmptyState` | `RefreshableScrollView` + `FabAdd` sibling. |
| `/package-form` | **back-std** | `/packages` | `editTitle` / `newTitle` | `KeyboardAwareScrollView` + `Toast` | Form. |
| `/package-sell` (`PackageSellFlow`) | **back-std** | Previous phase / `/book-type` / `/customer-detail?id=...` / `/packages` | `owner.packages.sellTitles.{phase}` | `SkeletonBlock`, `ErrorRetry`, `EmptyState` | Early return (line 46) + `PackageSellFlow` both get `BandScreen`. |
| `/package-detail` (`PackageDetailScreen`) | **back-std** | `/packages` | `owner.packages.detailTitle` | `SkeletonBlock`, `EmptyState` | `RefreshableScrollView`. |
| `/package-book` (`PackageBookScreen`) | **back-std** | Previous step or `/package-detail?id=...` | `owner.packages.bookNext` / step title | `SkeletonBlock`, `ErrorRetry`, `EmptyState` | Error branch gets band now. |
| `/recurrence-plans` | **back-std** | `/manage` | `owner.plans.title` | `SkeletonBlock`, `ErrorRetry`, `EmptyState` | `FabAdd` sibling. |
| `/recurrence-plan-form` | **back-std** | `/recurrence-plans` | `editTitle` / `newTitle` | `KeyboardAwareScrollView` + `Toast` | Form. |
| `/monthly-customers` | **back-std** | `/manage` | `owner.recurring.title` | `SkeletonBlock`, `ErrorRetry`, `EmptyState` | `KeyboardAwareScrollView`. |
| `/recurrence-conflicts` | **back-std** | `/monthly-customers` | `owner.conflicts.title` + right `InfoHint` (`conflicts-hint`) | `SkeletonBlock`, `ErrorRetry`, `EmptyState` | Keeps custom `backLabel={t("owner.conflicts.back")}`! `RefreshableScrollView`. |
| `/conflict-reschedule` (`RescheduleFlow`) | **back-std** | Previous step or `/recurrence-conflicts` | `reschedule.{date,time,review}Title` | `SkeletonBlock`, `ErrorRetry`, `EmptyState` | Early return + `RescheduleFlow` both get `BandScreen`. |
| `/recurrence-manual` (`ManualRecurrenceFlow`) | **back-std** | Previous step / `/book-type` / `/monthly-customers` | `recurrence.manual.{step}Title` | Inline error + `Toast` | `useStepBack`. |
| `/professionals` | **back-std** | `/manage` | `owner.professionals.title` | `SkeletonBlock`, `ErrorRetry`, `EmptyState` | `RefreshableScrollView` + `FabAdd` sibling. |
| `/professional-new` | **back-std** | `/professionals` | `owner.professionals.newTitle` | `KeyboardAwareScrollView` + `Toast` | Form. |
| `/professional-profile` | **back-std** | `/professionals` | `owner.professionals.profileTitle` | `KeyboardAwareScrollView` + `Toast` | Form with `scrollRef`. |
| `/services` | **back-std** | `/manage` | `owner.services.title` | `SkeletonBlock`, `ErrorRetry`, `EmptyState` | `FabAdd` sibling. |
| `/service-form` | **back-std** | `/services` | `editTitle` / `newTitle` | `KeyboardAwareScrollView` + `Toast` | Form. |
| `/service-categories` | **back-std** | `/services` | `owner.categories.title` | `Modal` rename dialog stays over band | Form/list. |
| `/customers` | **back-std** | `/manage` | `customers.title` | `SkeletonBlock`, `ErrorRetry`, `EmptyState` | `RefreshableScrollView` + `FabAdd` sibling. |
| `/customer-detail` (`CustomerRecordView`) | **back-std** | `/customers` | `customer?.fullName ?? t("customers.title")` | `SkeletonBlock`, `EmptyState`, `ErrorRetry` | `KeyboardAwareScrollView` + `ConfirmDialog` + `Toast`. |
| `/customer-form` | **back-std** | `/customer-detail?id=...` (`from=detail`) or `/customers` | `editTitle` / `newTitle` | `KeyboardAwareScrollView` + `Toast` | Form. |
| `/payouts` | **back-std** | `/manage` | `payouts.title` | `SkeletonBlock`, `ErrorRetry`, `EmptyState` | `RefreshableScrollView` + `PayoutSheet`. |
| `/schedule` | **back-std** | `/manage` | `owner.schedule.title` + right `InfoHint` (`schedule-hint`) | `SkeletonBlock`, `ErrorRetry`, `EmptyState` | `KeyboardAwareScrollView`. |
| `/shop` | **back-std** | `/manage` | `owner.shop.title` | `KeyboardAwareScrollView` + `Toast` | Form. |
| `/shop-profile` | **back-std** | `/manage` | `owner.shopProfile.title` | `KeyboardAwareScrollView` + `Toast` | Form. |
| `/shop-link` | **back-std** | `/manage` | `shopLinkScreen.title` | Static | Keeps `from=setup` `"Ir para a agenda"` button. |
| `/appearance` | **back-std** | `/manage` | `owner.appearance.title` | `KeyboardAwareScrollView` + `Toast` | Theme colors (`AppBand` stays fixed `#171412`). |
| `/language` (re-export of `me/language`) | **back-std** | `/owner-profile/settings` | `profile.settings.language` | Static | Shared component. |
| `/owner-profile/account` (`AccountDetailsScreen`) | **back-std** | `/settings` | `profile.account.title` | `SkeletonCircle`, `Toast` | Nested `owner-profile` Stack. |
| `/owner-profile/security` (`SecurityScreen`) | **back-std** | `/settings` | `profile.security.title` | `ConfirmDialog`, `Toast` | Shared component. |
| `/owner-profile/security/password` (re-export) | **back-std** | `/owner-profile/security` | `profile.security.passwordTitle` | `Toast` | Shared component. |
| `/owner-profile/settings` (`ProfileSettingsScreen`) | **back-std** | `/settings` | `profile.settings.title` | Static | Shared component. |
| `/owner-profile/privacy` (`PrivacyDataScreen`) | **back-std** | `/settings` | `profile.privacy.title` + right `InfoHint` (`owner-privacy-hint`) | `ConfirmDialog`, `Toast` | Shared component. |
| `/owner-profile/about` (re-export) | **back-std** | `/settings` | `profile.about.title` | Static | Shared component. |

**Note on `owner/setup` vs `owner/shop-link?from=setup`:** On `shop-link` after opening the business, Back goes to `/manage` (`parents.ts:127`) as today; `"Ir para a agenda"` leads to `/agenda`.

**Total covered:** 11 layout/`+html` files + **106 route files** (11 root/auth + 26 customer + 26 professional + 43 owner) + **7 gate states** (`ShopGate` × 5, `SelfBookingGate` × 2). Zero routes omitted.

---

## c) 0.10 in detail: resuming booking from any step

### Where choices live today

| Step | URL params | Local React state |
| --- | --- | --- |
| `book/professional` (`app/(customer)/(tabs)/book/professional.tsx:21`) | `shopId`, optional `serviceId` | — |
| `book/category` (`app/(customer)/(tabs)/book/category.tsx:18`) | `shopId`, `professionalId` | — |
| `book/service` (`app/(customer)/(tabs)/book/service.tsx:24`) | `shopId`, `professionalId`, optional `categoryId` | — |
| `book/date` (`app/(customer)/(tabs)/book/date.tsx:23,33`) | `shopId`, `professionalId`, `professionalServiceId`, optional `categoryId`, `serviceId` | `picked` (`localDate`, defaults to today) |
| `book/time` (`app/(customer)/(tabs)/book/time.tsx:32,45`) | `shopId`, `professionalId`, `professionalServiceId`, `localDate`, optional `categoryId`, `serviceId` | `startsAt` |
| `book/review` (`app/(customer)/(tabs)/book/review.tsx:49,80`) | `shopId`, `professionalId`, `professionalServiceId`, `localDate`, `startsAt`, optional `categoryId`, `serviceId` | `notes` |

### Storage: reuse `PENDING_BOOKING_KEY` (`zenc.pendingBooking`)

Extend `src/features/booking/pending-booking.ts` rather than adding a second storage key:

```ts
export type PendingBookingStep = "professional" | "category" | "service" | "date" | "time" | "review";

export type PendingBooking = {
  step?: PendingBookingStep; // omitted on legacy entries → treated as "review"
  shopId: string;
  professionalId?: string;
  professionalServiceId?: string;
  serviceId?: string;
  categoryId?: string;
  localDate?: string;
  startsAt?: string;
  notes?: string; // localStorage / memory only; NEVER put in URL
  savedAt: number;
};
```

- **Backward compatibility:** existing `validateReviewChoice`, `savePendingBooking`, `readPendingBooking`, `buildReviewHref`, and `buildEmailConfirmReviewUrl` continue to work identically when `step` is omitted or `"review"`.
- **New helpers:** `validatePendingBooking(input)`, `buildPendingBookingHref(pending)`, `buildEmailConfirmStepUrl(origin, pending, shopSlug?)`.
- **Validation by step:** UUID check on every ID (`isValidUuid`), `"other"` / `"all"` / UUID on `categoryId`, calendar check on `localDate` (`isValidLocalDate`), ISO check on `startsAt` (`isValidIsoInstant`). Any malformed field clears storage and returns `null`.
- **No personal data in URL:** query strings carry only IDs, `localDate`, and `startsAt`. `notes` stays in `localStorage` / memory only.

### When it is saved & how `AppBand` reads local state

- Save **only on explicit sign-in intent** (never passively on every tap/keystroke):
  1. Register a lightweight focus-scoped getter via `useRegisterBookingDraft(() => PendingBookingDraft)` inside each of the 6 `book/*` screens (module-level variable in `pending-booking.ts`, cleaned up on blur/unmount).
  2. When the visitor taps `"Entrar"` in `AppBand` on a `book/*` screen, `onSignIn` reads the active draft (including `picked` on `date`, `startsAt` on `time`), calls `savePendingBooking(draft)`, and records the login return origin (§e).
  3. On `book/review`, `"Entrar para confirmar"` keeps calling `savePendingBooking({ step: "review", ..., notes })` exactly as today (`app/(customer)/(tabs)/book/review.tsx:169-178`).

### Restoring after login, email-confirm sign-up, and Google later

- **Direct login (password):** `app/index.tsx:26` and `app/_layout.tsx:69` already read `readPendingBookingHref()`. `resolveAuthRedirect` (`src/features/auth/session.ts:86-99`) sends the signed-in customer directly to `buildPendingBookingHref(pending)` — e.g., `/book/date?shopId=...&professionalId=...&professionalServiceId=...`.
  - On `book/date`: restore `picked` once (ref guard) from `readPendingBooking()` if `localDate >= today` and `shopId` matches; clear pending storage once `profile?.role === "customer"`.
  - On `book/time`: restore `startsAt` once (ref guard) if `shopId` matches and `startsAt` is still in `availability.data` (existing check at `time.tsx:66` already drops taken times); clear pending storage once `profile?.role === "customer"`.
  - On `book/review`: exact existing restore of `notes` + `clearPendingBooking()` (`review.tsx:89-95`).
- **Sign-up requiring email confirmation (same or different browser):** extend `buildSignupRedirectUrl` (`pending-booking.ts:175-189`) to call `buildEmailConfirmStepUrl(origin, pending, needsShopParam ? shopSlug : null)` for *any* pending step (not just `review`), omitting `notes`. If the link opens in **another browser**, the step and all IDs/`localDate`/`startsAt` still arrive intact via the URL (`notes` cannot cross browsers without server storage, and must not go in email URLs).
- **Google OAuth (later):** before starting OAuth, `savePendingBooking` has already written to `localStorage` in the same browser. Pass `redirectTo` from the same `buildSignupRedirectUrl` helper so cross-tab/redirect-domain sign-ins also land directly on the saved step.

### Invalid choices, mismatched business, `serviceId`, staff

- **Mismatched business:** `readPendingBookingHref(now, currentShopId)` checks `pending.shopId === currentShopId` (when `currentShopId` is known). A mismatch returns `null` and clears storage so a customer never resumes business A's booking inside business B.
- **No longer valid choice:**
  - `book/review`: existing `availability` check (`review.tsx:116-121`) redirects to `/book/time?...&slotLost=1`.
  - `book/time`: existing `selectedStillFree` check (`time.tsx:66`) clears the selection and leaves the user on `time` to pick another slot.
  - `book/date`: existing clamp (`date.tsx:34`) moves a past `localDate` to `today`.
  - `book/service` / `book/category` / `book/professional`: if `professionalId` is no longer in `public-professionals` or `professionalServiceId` is gone, redirect to `stepHref("professional", { shopId, serviceId })`.
- **`serviceId` flows (pre-selected service from `ShopProfileView`):** `serviceId` is saved and forwarded on `professional`, `date`, `time`, and `review`, so `bookingStepsFor` (`src/features/booking/steps.ts:15-17`) keeps the 5-step flow intact.
- **Staff who sign in:** `resolveAuthRedirect` (`src/features/auth/session.ts:86-87`) skips `pendingReview` for `owner`/`professional`, and `app/_layout.tsx:81` calls `clearPendingBooking()` immediately. Unchanged.

### When saved progress is discarded (fixing the 24 h stale-booking problem)

1. **Tapping `"Entrar"` outside `/book/*`** (on `/home`, `/appointments`, `/profile`, `/business`, or the hub `/`): call `clearPendingBooking()` before navigating to `/login`. A visitor who abandoned a booking and later signs in from another tab goes to `/home`, never back into an old booking.
2. **Tapping Back on `/login` without signing in:** if returning to a non-booking route (`/home`, `/appointments`, `/profile`, `/`), clear it.
3. **Leaving to the hub** (`useOpenHub`): call `clearPendingBooking()`.
4. **Recommendation on TTL:** keep the existing 24 h `PENDING_BOOKING_TTL_MS` (preserves `tests/unit/pending-booking.test.ts:83-88` and email-confirmation links). Clearing on non-booking `"Entrar"`, on `useOpenHub()`, and on leaving `/login` to a non-booking route removes stale resumes without adding a second timestamp field (see Open Question 3).
5. **Booking completed, or resumed signed-in:** cleared as today (`review.tsx:94,156`).

---

## d) 0.5 in detail: Notifications Back origin

### Storing the origin without breaking fixed-parent Back

- Add one tiny helper `src/lib/navigation/return-origin.ts` (shared by `NotificationBell` and `/login` — §e):
  - `safeInternalHref(raw: unknown, blockedPrefixes: readonly string[]): string | null` validates: starts with `"/"`, does not start with `"//"`, does not contain `"://"`, and pathname is not in `blockedPrefixes` (prevents open redirects and self-loops).
  - For **notifications**, pass the origin via query param **`?from=<encoded-href>`** in `NotificationBell.tsx:29`:
    ```ts
    const origin = currentHref(pathname, params); // path + safe query params (no PII)
    const target = notificationsPath(profile.role);
    const href = safeInternalHref(origin, NOTIFICATION_PATHS) ? `${target}?from=${encodeURIComponent(origin)}` : target;
    router.push(href as never);
    ```
  - **Why `?from=` wins over an in-memory variable:**
    1. Survives web page reload and returning from a notification target via browser Back.
    2. Cold links and push notifications (`use-push-registration.ts`) have no `?from=` → automatically fall back to `ROUTE_PARENTS` (`/home`, `/my-agenda`, `/agenda`).
    3. Opening a notification from `NotificationsScreen.tsx:72` pushes `inboxRoute(...)` (`router.push(...)`). That destination screen has **no** `?from=` of its own, so its Back arrow follows its normal fixed parent (`parents.ts`) — never a history loop. If the user returns to `/notifications` via browser Back, `?from=` is still intact, so Back on `/notifications` still returns to where the bell was tapped!
- **All three navigators + Android Back:**
  - In `NotificationsScreen.tsx`:
    ```ts
    const { from } = useLocalSearchParams<{ from?: string }>();
    const origin = safeInternalHref(typeof from === "string" ? from : null, NOTIFICATION_PATHS);
    const goBack = () => {
      if (!origin) return back(); // fixed parent via useBack()
      if (role === "customer") router.dismissTo(origin as never);
      else router.navigate(origin as never);
    };
    useStepBack(Boolean(origin), goBack);
    ```
  - Because `useHardwareBack()` (`src/lib/navigation/use-back.ts:49-65`) subscribes **once** at layout mount while `useStepBack` (`src/lib/navigation/use-step-back.ts:12-44`) subscribes on focus, Android hardware/gesture Back asks `NotificationsScreen`'s `useStepBack` **first**!
    - When `origin` is present → pops to `origin`.
    - When `origin` is absent → returns `false` and `useHardwareBack()` navigates to the fixed parent (`/home`, `/my-agenda`, `/agenda`).
  - **Nested stack safety:** for owner `owner-profile/*` or pro `my-profile/*` / `clients/[id]`, `router.navigate(origin)` switches to the hidden tab and opens that nested route inside its `Stack` (which has `initialRouteName` on `my-profile`). On customer `(customer)/me/*` or `(customer)/(tabs)/*`, `router.dismissTo(origin)` pops cleanly to the mounted screen (keeping half-made booking steps alive!).
- **Band & bin icon:**
  - `NotificationsScreen` renders `<BandScreen backLabel={t("common.back")} bell={false} left="back" onBack={goBack} signIn={false}>` (no bell, no `"Entrar"`).
  - Replace `X` (`NotificationsScreen.tsx:3,92`) with `Trash2` (`lucide-react-native` — the app currently has no trash icon imported anywhere; `grep -rn "Trash" app src` returns zero hits). Keep `testID="notifications-clear"`, `className="h-11 w-11 items-center justify-center"`, `hitSlop={8}`, and `accessibilityLabel={t("notifications.clearAll")}` (existing text: pt `"Limpar notificações"`, en `"Clear all notifications"`, es `"Borrar notificaciones"` — `src/i18n/locales/{pt,en,es}.ts:485-486`).

---

## e) Login's arrow (0.6)

- `app/(auth)/login.tsx` uses `<BandScreen backLabel={t("common.back")} bell={false} left={showBack ? "back" : "none"} logo={false} onBack={goBack} signIn={false}>`.
- **Origin capture:** store `loginOrigin` in `src/lib/navigation/return-origin.ts` (in-memory module variable — works across `router.navigate`, `router.push`, and survives `router.replace("/login")` from `/signup` or `/forgot-password`). Also accept an optional `?from=` param when needed. Block `/login`, `/signup`, `/forgot-password`, `/reset-password` from being recorded as the origin.
- **Behavior by entry point:**

| Entry point | `loginOrigin` | Arrow destination | Notes |
| --- | --- | --- | --- |
| Business band `"Entrar"` (`AppBand.tsx:47`) | Current `href` (e.g. `/home`, `/book/date?...`) | `router.replace(origin)` (or `dismissTo` if same stack) | Restores exact tab or booking step. |
| Hub `"Entrar"` (`HubScreen.tsx:172`) | `"/"` | `router.replace("/")` | Returns to hub. |
| `SignInPrompt` (`SignInPrompt.tsx:17`) | `"/appointments"` or `"/profile"` | `router.replace(origin)` | Returns to the tab prompt. |
| `book/review` `"Entrar para confirmar"` (`review.tsx:179`) | Full `/book/review?...` href | `router.replace(origin)` | Keeps `notes` in `pendingBooking` (restored on mount). |
| `invite.tsx` (`invite-sign-in`, line 70) | `"/invite"` | `router.replace("/invite")` | Clears `inviteEntry`? Leave for existing `invite.tsx` / `_layout.tsx:85` or clear on back so a later sign-in does not jump back to `/invite`. |
| `ShopGate` `coming-soon` (`ShopGate.tsx:85`) | `"/"` | `router.replace("/")` | `closedShopAllows("/", true)` is `false` (`shop-route.ts:47-50`), so `ShopGate` shows the coming-soon message again cleanly. |
| After ended session (`sessionEnded === true`, `session.ts:75`) | Ignored | **Web:** `openHub()` (full load clears `sessionEnded`). **Native:** hide arrow (`showBack = false`). | Going back to a private screen would bounce straight back to `/login`. |
| Opened directly (typed `/login`, bookmark, or after `reset-password` → `/login?notice=password-reset`) | `null` | `hasShop ? "/home" : "/"` | Safe public fallback. |

- **Big logo & hub button:** `<HubLogo className="self-center" />` (`login.tsx:61`, `testID="back-to-hub"`) and `<Button ... testID="login-back-to-hub" />` (`login.tsx:78`) stay **unchanged**.
- **Android hardware Back on `/login`:** `app/(auth)/_layout.tsx` does not mount `useHardwareBack()`, so add `useStepBack(showBack, goBack)` inside `LoginScreen` so hardware Back matches the band arrow even when opened via `router.replace("/login")`.

---

## f) Accidental tap on logo or bell inside a form or flow

**Recommendation: accept it (no confirmation prompt), as on any normal website or app.**
- Tapping the logo (web customer/visitor only) or the bell navigates away immediately and discards unsaved local form state (e.g., typed notes or half-completed staff wizard).
- Note that staff **cannot** tap the logo at all (non-pressable `Wordmark`, 0.4), and on native **no one** can tap the logo (0.4). Only forms where a user can tap the bell (account/password edits, booking review notes) or customer logo are affected.
- Adding "Unsaved changes?" dialogs on every form is complex, noisy, and easy to get wrong on React Navigation tab screens. Accept the default; revisit only if real users report lost edits.

---

## g) Layout, keyboard, small phones, accessibility & platform details

- **Small phones (`320 × 640`):** the fixed band adds **56 px** (`APP_BAND_HEIGHT`) and the title sits **20 px** below it (`p-5`). That adds ~56 px vertical height relative to today's inner screens (previously header started at 0 px + `p-5`). On `320 px` width, customer/visitor band keeps `>= 16 px` gap around `ZENC.` next to the 44×44 arrow and `"Entrar"` / bell (already verified in `tests/e2e/hub-return.web.spec.ts:69-70`). Long titles wrap naturally beside `right` (`flex-1` in `ScreenHeader`) without clipping.
- **Keyboard (`KeyboardAwareScrollView`):** every form keeps `<KeyboardAwareScrollView bottomOffset={24} className="flex-1" keyboardShouldPersistTaps="handled">` as a **child** of `BandScreen` (below `<AppBand />`, inside `flex-1`), so the scroll viewport ends cleanly below the fixed band and `bottomOffset={24}` stays unchanged. On web, `app/+html.tsx:22` already sets `interactive-widget=resizes-content`. Check `login.tsx:58` (`contentContainerStyle={{ flexGrow: 1, justifyContent: "center" }}`) at `320 × 640` with the 56 px band above it.
- **Fixed bottom buttons & FABs:**
  - `FabAdd` (`src/components/ui/FabAdd.tsx:14`: `absolute bottom-6 right-5`) stays a direct child of `BandScreen` after the scroll view on `clients/index`, `customers`, `packages`, `services`, `professionals`, and `recurrence-plans` — unaffected by the top band.
  - `BottomActionBar` (`src/components/domain/BottomActionBar.tsx:10`) on `app/(customer)/me/recurrence.tsx:313` stays pinned to the bottom — unaffected.
- **Sticky headers & pull-to-refresh:** the only sticky element in the app is `HubScreen`'s search bar (`stickyHeaderIndices={[1]}`, `HubScreen.tsx:297`), which is **out** of scope (0.1). Every `RefreshableScrollView` now sits *below* `<AppBand />`, so pull-to-refresh starts cleanly underneath the dark band on both web and native.
- **Scroll restoration:** unaffected on customer tabs (`lazy: false`) and hidden staff tabs (React Navigation keeps them mounted).
- **Desktop width (`1280 px`):** `#171412` background spans 100% viewport width; inner band row (`mx-auto w-full max-w-[460px] px-5`) aligns its arrow/spacer and right button to the `max-w-[420px]` content column below. Exception: `LegalDocumentScreen.tsx:20` uses `max-w-[560px]` — band stays `max-w-[460px]` (consistent with the rest of the app) or allow an optional `wide` prop later (see Open Question 4). Exception 2: `hub-account-panel` (`width: 420`) clips the band cleanly to the panel width.
- **Demo banner (`DemoFrame`, `src/components/domain/DemoBanner.tsx:11-29`):** sits *above* the app, takes its own layout height, and sets `insets.top = 0` for descendants. `AppBand` sits directly below it with zero double padding, and `useBandStatusLight()` returns `false` in demo builds.
- **Long titles in pt-BR, en, es at large fonts:** band labels keep `maxFontSizeMultiplier={1.3}` (existing `AppBand.tsx:43,47`); page titles below the band scale freely with the system font size and wrap onto multiple lines (with `flex-1` when an `InfoHint` or bin icon sits beside them).
- **Focus order & headings (screen readers):**
  - Tab order in band: back/hub arrow → logo link (when pressable) → bell / `"Entrar"`.
  - One page `accessibilityRole="header"` per screen, rendered **below** the band (`ScreenHeader`), matching main tabs. Decorative `Wordmark` inside `HubLogo` stays `aria-hidden`; non-pressable `Wordmark` keeps `accessibilityRole="image"`.
- **Browser & Android Back:** unchanged for every screen (`useBack` / `useHardwareBack` / `useStepBack` / `stepHistory`), with the two explicit additions in §d (Notifications `?from=` via `useStepBack`) and §e (Login arrow via `useStepBack`).

---

## h) Existing unit and e2e tests that will change

Keep `testID`s wherever possible: **`back`** stays on the arrow that goes to the parent (`left="back"` in `AppBand`), **`shop-hub-band`**, **`hub-band-back`**, **`back-to-hub`**, **`visitor-sign-in`**, **`notification-bell`**, **`notifications-clear`**, and **`login-back-to-hub`** all stay unchanged!

### Unit tests

| File (`line`) | What changes |
| --- | --- |
| `tests/unit/app-band.test.ts` | Add tests for `left="back"` (`testID="back"`, `onBack`, `backLabel`), `logo={false}` (`login`), `logoLink={false}`, `signIn={false}`, `onSignIn`, and `AppBandFrame` standalone (no router context). |
| `tests/unit/profile-components.test.ts:80-88` | `ScreenHeader` is now title-only (no `onBack`/`backLabel` arrow assertion). |
| `tests/unit/visitor-home.test.ts:187` | `ShopProfileView mode="business"` now **renders** `shop-hub-band` (was `toBeNull()`). |
| `tests/unit/customer-profile-menu.test.ts:70` | `/me` (`showHeader: true`) now **renders** `shop-hub-band` with `back` and no `visitor-sign-in` (was `toBeNull()`). |
| `tests/unit/self-booking-customer.test.ts:73` | `SelfBookingGate` (`tab: false`) now **renders** `shop-hub-band` with `back` (was `toBeNull()`). |
| `tests/unit/pull-to-refresh-screens.test.ts` | Add `useFocusEffect` to `expo-router` mock (line 8) because `CustomerPackageScreen` now renders `AppBand`. |
| `tests/unit/pending-booking.test.ts` | Add step-aware `validatePendingBooking`, `buildPendingBookingHref`, `buildEmailConfirmStepUrl`, and shop-mismatch clearing. |
| `tests/unit/auth-redirect.test.ts` | Add mid-flow step resume (`/book/date`, `/book/time`, etc.) and staff ignoring mid-flow drafts. |
| `tests/unit/use-unread.test.ts` / `tests/unit/notifications-no-shop.test.ts` / `tests/unit/confirm-dialogs-finance.test.ts` | Update icon/mock assertions for `BandScreen` + `Trash2` (`notifications-clear` testID unchanged). |
| All unit tests mocking `expo-router` for converted `ScreenHeader` screens | Add `useFocusEffect` (and `usePathname` / `useGlobalSearchParams` where `NotificationBell` renders) to `expo-router` mock; mock `useCurrentShop` / `supabase.rpc` if absent (same pattern as [2026-12-31-app-band.md](../plans/2026-12-31-app-band.md) Tasks 3–5). |

### E2E tests (Playwright)

| File (`line`) | What changes |
| --- | --- |
| `tests/e2e/app-band.web.spec.ts:147,151,206,215,224` | Flip assertions: `/me`, `business`, `book/service`, `clients/new`, and `shop-profile` now **show** `shop-hub-band` + `back` (+ bell when signed in, title 20 px below band). |
| `tests/e2e/hub.web.spec.ts:253-270` | `/login` keeps **both** `login-back-to-hub` and `back-to-hub` (big page logo); add check that band on `/login` has `back` and no second logo. |
| `tests/e2e/notifications-clear.web.spec.ts:39-60` | Update test title (`X` → bin icon); **`box.y` check (line 48)** may shift by ~56 px now that the band sits above the title (`box.y < 120` → adjust threshold to `< 180`!). `notifications-clear` testID stays unchanged. |
| `tests/e2e/profile.web.spec.ts:28,61,193`, `owner-setup.web.spec.ts:79`, `owner-shell.web.spec.ts:87` | `back` testID is unchanged; verify selectors still hit the active screen's band arrow (use `:not([aria-hidden="true"] *)` if multiple screens stay mounted). |

*(Verify green without changes: `back-navigation.web.spec.ts`, `hub-return.web.spec.ts`, `notifications.web.spec.ts`, `visitor.web.spec.ts`, `smoke.spec.ts`, `owner-profile.web.spec.ts`, `professional-profile.web.spec.ts`, `hub-hosted-dev.web.spec.ts`.)*

---

## i) Tests to write, by level

### Unit (Jest + RNTL)
- `AppBand` + `AppBandFrame` matrix: `left="hub" | "back" | "none"`, `logo`, `logoLink`, `bell`, `signIn`, `onSignIn`, standalone mode (no router/navigation provider).
- `BandScreen` + title-only `ScreenHeader`: title renders `text-3xl leading-[44px] font-display-bold text-ink`, `right` slot stays aligned, no double `insets.top`.
- `universal-band.test.ts` static guard across all `app/` routes (see §a).
- `pending-booking.test.ts`: every step (`professional`..`review`), URL never contains `notes`, email-confirm URL with/without `?shop=`, invalid IDs/dates, shop mismatch, clearing on non-booking `"Entrar"` and `useOpenHub`.
- `return-origin.test.ts`: safe path validation (rejects `//evil`, `https://`, loops into `/notifications` or `/login`), bell origin preservation across notification open/return.
- `NotificationsScreen`: `Trash2` icon with `accessibilityLabel={t("notifications.clearAll")}`, `?from=` overrides fixed parent, missing `?from=` falls back to fixed parent, no bell.
- `LoginScreen`: arrow only (no logo in band), returns to each origin in §e table, `sessionEnded` behavior on web vs native, big logo & `login-back-to-hub` preserved.

### E2E (Playwright, web) — 4 widths: **`320`, `360`, `390`, `1280`**
- **Geometry at 320, 360, 390, 1280 px:** representative inner screen (`book/service`, `business`, `notifications`, `shop-profile`, `clients/new`, `/me`), `login` (arrow only, no logo in band), `signup` / `forgot-password` (arrow + logo, no bell/`Entrar`), `privacidade` / `invite` (visitor: no `"Entrar"`), `accept-terms` / `setup` / `ShopGate coming-soon` (logo only). Verify: `#171412` background full width, `>= 16 px` gap around centered logo at 320 px, title `20 px ± 2 px` below band, `44×44` touch boxes, single heading per page, zero overlap with `InfoHint` or bin icon.
- **0.9:** visitor on `book/review` sees arrow + logo and NO `"Entrar"`, while `book/professional..time` show `"Entrar"`.
- **0.10:** visitor picks professional → service → date → taps `"Entrar"` in band → signs in → lands back on `book/date` with picked date intact; repeat on `book/time`; repeat tapping `"Entrar"` on `/home` after abandoning a booking → lands on `/home`.
- **0.5:** customer opens `/notifications` from `/profile` (and owner from `/revenue`, pro from `/earnings`), taps Back → returns to `/profile` (`/revenue`, `/earnings`); cold load `/notifications` → Back goes to `/home` (`/agenda`, `/my-agenda`); bin icon clears all after confirm.
- **0.6:** `/login` opened from business band, hub, and direct URL → arrow returns to exact origin.
- **Desktop hub panel (`1280 px`):** `/me` and `/me/account` inside 420 px side panel show band scoped to panel width, not covering `HubScreen`.
- **Fixed band on scroll:** inner long list (`services` or `notifications`) keeps band pinned at `y = 0` while title and content scroll beneath it.

### What only a real phone can show
- Native `insets.top` edge-to-edge behavior (iOS notch / Dynamic Island, Android gesture bar, Expo Go `insets.top === 0` keeping dark status-bar icons).
- Zero dark flicker on status-bar icons while navigating between tabs and inner screens or during customer tab swipe.
- `KeyboardAwareScrollView` scrolling inputs cleanly above the software keyboard below the fixed 56 px band (especially `login`, `signup`, `book/review`, and `schedule` on small Android phones).
- Android hardware/gesture Back priority (`useStepBack` on Notifications origin, Login arrow, and multi-step flows).
- Native push notification cold-open landing on `/notifications` without `?from=` (falling back to fixed parent).
- Demo build (`EXPO_PUBLIC_APP_ENV=dev`) showing `DemoBanner` above `AppBand` with zero double top padding.

---

## j) Parallel work split (disjoint file sets)

| Part | Owner / scope | Files touched | Depends on |
| --- | --- | --- | --- |
| **Part 1: Core band & helpers (sequential foundation)** | `AppBandFrame`, `AppBand` props, `BandScreen`, `TabScreen` alias, title-only `ScreenHeader`, `return-origin.ts`, `pending-booking.ts` extension | `src/components/domain/AppBand.tsx`, `BandScreen.tsx`, `TabScreen.tsx`, `ScreenHeader.tsx`, `index.ts`, `src/lib/navigation/return-origin.ts`, `src/features/booking/pending-booking.ts`, `tests/unit/app-band.test.ts`, `profile-components.test.ts`, `pending-booking.test.ts` | — |
| **Part 2: Root, Auth, Legal, Invite, Setup, `ShopGate`** | 0.6, 0.7 (public), 0.8 + `session.ts` / `_layout.tsx` | `app/(auth)/*`, `app/reset-password.tsx`, `app/accept-terms.tsx`, `app/invite.tsx`, `app/index.tsx`, `app/(owner)/setup.tsx`, `app/_layout.tsx`, `src/features/auth/session.ts`, `src/features/legal/LegalDocumentScreen.tsx`, `src/features/shops/ShopGate.tsx` | Part 1 |
| **Part 3: Customer tabs, booking 0.9/0.10, `/business`, `/me/*`** | `book/*` draft registration + `review` `signIn={false}`, `CustomerProfileMenu`, `ShopProfileView`, `SelfBookingOff`, `me/*` | `app/(customer)/(tabs)/book/*`, `app/(customer)/me/*`, `src/features/account/CustomerProfileMenu.tsx`, `src/features/shops/ShopProfileView.tsx`, `src/features/shops/SelfBookingOff.tsx`, `src/features/packages/customer/*`, `app/(customer)/reschedule.tsx` | Part 1 |
| **Part 4: Notifications (0.5) & Bell origin** | `Trash2` icon, `?from=` origin, `useStepBack` | `src/components/domain/NotificationBell.tsx`, `src/features/notifications/NotificationsScreen.tsx`, notification unit tests | Part 1 |
| **Part 5: Shared Staff/Account flows & components** | Shared multi-role screens (`ScreenHeader` migration) | `src/features/account/{AccountDetails,PrivacyData,ProfileSettings,Security}Screen.tsx`, `src/features/appointments/{RescheduleFlow,staff-book/StaffBookingFlow}.tsx`, `src/features/booking-type/BookingTypeStep.tsx`, `src/features/customers/CustomerRecordView.tsx`, `src/features/packages/{PackageBookScreen,PackageDetailScreen,PackageSellFlow,BookingSteps}.tsx`, `src/features/recurrence/ManualRecurrenceFlow.tsx` | Part 1 |
| **Part 6: Owner inner screens** | All `app/(owner)/*.tsx` inner screens (except `setup.tsx` in Part 2) | `app/(owner)/{appearance,conflict-reschedule,customer-form,customers,monthly-customers,owner-move-appointment,package-form,package-sell,packages,payouts,professional-new,professional-profile,professionals,recurrence-conflicts,recurrence-plan-form,recurrence-plans,schedule,service-categories,service-form,services,shop,shop-link,shop-profile}.tsx` | Part 1 |
| **Part 7: Professional inner screens** | All `app/(professional)/**/*.tsx` inner screens | `app/(professional)/move-appointment.tsx`, `app/(professional)/clients/new.tsx`, `app/(professional)/my-profile/{availability,compensation,recurrence,services,shop-link}.tsx` | Part 1 |
| **Part 8: Guard test & E2E suite** | Static coverage check + Playwright specs across 320/360/390/1280 | `tests/unit/universal-band.test.ts`, `tests/e2e/{app-band,hub,notifications-clear,profile,owner-setup,owner-shell}.web.spec.ts` (+ new specs for 0.5, 0.6, 0.9, 0.10) | Parts 2–7 |

*(Parts 2–7 touch strictly disjoint file sets and can run in parallel once Part 1 lands.)*

---

## Reused text (no new i18n keys needed)

All labels reuse existing keys verified in `src/i18n/locales/{pt,en,es}.ts`:

| Key | pt-BR | en | es |
| --- | --- | --- | --- |
| `notifications.clearAll` (bin icon `accessibilityLabel`, line 485/486) | Limpar notificações | Clear all notifications | Borrar notificaciones |

*(Existing `common.back`, `owner.conflicts.back`, `hub.backToHub`, `hub.logoLinkLabel`, `common.appName`, `visitor.signIn`, and `notifications.bellLabel` are reused unchanged.)*

---

## Open questions for the product owner

1. **Logo link on `/accept-terms` (0.4 vs 0.8):** If a signed-in customer on the web taps the ZENC logo on `/accept-terms`, `resolveAuthRedirect` (`src/features/auth/session.ts:93-95`) immediately redirects them right back to `/accept-terms` — even on the bare hub. **Recommendation:** make the logo non-pressable (`logoLink={false}`) on `/accept-terms` so there is no dead bounce loop.
2. **Logo link on `ShopGate` `not-found`, `error`, and `coming-soon` (0.4 vs 0.8):** Because `ShopGate` renders above `<Stack>`, it cannot use `useRouter()`. On web, clicking the logo can still navigate with `window.location.assign(hubUrl(...))` so visitors escape a broken/closed address. **Recommendation:** allow logo-to-hub on web for `not-found`, `error`, and `coming-soon` (non-pressable on `bare` because that user is staff, and on native).
3. **Mid-booking resume TTL on password login (0.10):** Clearing on non-booking `"Entrar"` and on `useOpenHub()` handles most abandoned bookings. What if a visitor leaves the browser tab open on `book/date` overnight and taps `"Entrar"` the next day? **Recommendation:** keep the existing 24 h `PENDING_BOOKING_TTL_MS` for simplicity (and email-confirm compatibility); revisit only if stale resumes actually bother users.
4. **Band inner width on legal pages (`LegalDocumentScreen.tsx:20`):** Legal documents use `max-w-[560px]` on desktop while every other screen uses `max-w-[420px]`. **Recommendation:** keep the band row at `max-w-[460px]` everywhere for visual consistency across screens, or accept the slight alignment offset on legal pages (no extra prop).
5. **Login arrow on native after `sessionEnded`:** On web, the arrow reloads the hub (`openHub()`), clearing `sessionEnded`. On native, `canLeaveBusiness()` is `false` and going back to any private route bounces straight back to `/login`. **Recommendation:** hide the arrow on native while `sessionEnded` is `true` until native hub switching exists.
