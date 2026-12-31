# App Band & `TabScreen` Design

Date: 2026-12-31. Status: APPROVED by the product owner (items 7 and 8 of [2026-12-31-hub-return-design.md](../../../docs/superpowers/specs/2026-12-31-hub-return-design.md), plus approved mock-up). Do not reopen.

## 1. Goal & Scope

Make the dark `#171412` top band the shared pattern of every **main tab** across all three roles (customer/visitor, owner, professional) via two domain components: `AppBand` (renamed/moved from `ShopHubBand`) and `TabScreen`. Remove `ScreenTopBar`.

**Out of scope:** inner screens with `ScreenHeader` back arrows (including `book/category`, `service`, `date`, `time`, `review`, and `business.tsx`); accounts with two roles (owners/professionals leaving to the hub); native app hub switching (`canLeaveBusiness()` stays `Platform.OS === "web"`); `app/(auth)/login.tsx` (§0.5); new dependencies; migrations.

## 2. Main Tab Audit (Before → After)

All main tabs sit inside tab bars that own `edges={["bottom", "left", "right"]}` (`app/(customer)/(tabs)/_layout.tsx:36`, `app/(owner)/_layout.tsx:42`, `app/(professional)/_layout.tsx:76`). Common title style kept: `text-3xl leading-[44px] font-display-bold text-ink` (`accessibilityRole="header"`).

| Screen (`file:line`) | Before (top / bell / edges / pad / scroll / FAB) | States today (load / error / empty / no shop) | After | Why |
| --- | --- | --- | --- | --- |
| Customer home `app/(customer)/(tabs)/home.tsx:69-93` | `ShopHubBand mode="customer"` (fixed); bell in band; `edges={["left","right"]}`; `p-5` (20 px); `RefreshableScrollView`; no FAB; `Toast` | `SkeletonBlock`, `ErrorRetry`, `EmptyState`, `shop` optional | `<TabScreen>` (band via session/role); same `RefreshableScrollView`, `p-5`, title, `Toast` | Unified wrapper, removes hardcoded `mode="customer"` |
| Visitor home `src/features/shops/ShopProfileView.tsx:76-107` (`mode="visitor"`) | `ShopHubBand mode="visitor"`; `Entrar` in band; `edges={["left","right"]}`; `p-5` (20 px); `RefreshableScrollView` + `scrollRef`; no FAB | `!shop` branch (line 78) already renders band + `SkeletonBlock` | `<TabScreen>` in both `!shop` and loaded branches; `mode="business"` untouched (`edges={["top","left","right"]}` + `ScreenHeader`) | Keeps band fixed during load; business inner screen unchanged |
| Book redirect `app/(customer)/(tabs)/book/index.tsx:14-19` | No band; no bell; `edges={["top","left","right"]}`; `p-5`; no scroll; redirects immediately when `shop` loads | `!shop` renders `SkeletonBlock` only | `<TabScreen>` around `!shop` loading view; redirect unchanged | Prevents top jump before redirecting to `/book/professional` |
| Book step 1 `app/(customer)/(tabs)/book/professional.tsx:49-105` | No band; no bell; `edges={["top","left","right"]}`; `p-5` (20 px); `RefreshableScrollView`; no FAB | `SkeletonBlock`, `ErrorRetry`, `EmptyState` inside same `Screen` | `<TabScreen>`; keeps title, `StepIndicator`, `RefreshableScrollView`, `p-5` | First visible screen of `Agendar` tab has no back arrow |
| Customer agenda `app/(customer)/(tabs)/appointments.tsx:42-44,191-274` | Signed-in: no band, no bell, `edges={["top","left","right"]}`, `p-5` (20 px), `RefreshableScrollView`, `ConfirmDialog` + `Toast`. Visitor: `SignInPrompt` (`edges={["top","left","right"]}`, centered) | `SkeletonBlock`, `ErrorRetry`, `EmptyState` inside scroll | Both branches wrapped in `<TabScreen>` (via `SignInPrompt` for visitor); keeps `ConfirmDialog`, `Toast`, `RefreshableScrollView` | Consistent band on `Agenda` tab signed in and out |
| Customer profile `app/(customer)/(tabs)/profile.tsx:11-15` & `src/features/account/CustomerProfileMenu.tsx:29-74` | Signed-in: no band, no bell, `edges={["top","left","right"]}`, `p-5` + `pt-4` avatar (20 px to `InstallPrompt`, 36 px to `Avatar`), `ScrollView`. Visitor: `SignInPrompt` | Avatar fallback `name=""`; `menu-hub` only if `shopId && canLeaveBusiness()` | Signed-in (`showHeader=false`): `<TabScreen>`. Bare hub `/me` (`showHeader=true`): keeps `<Screen edges={["top","left","right"]}>` + `<ScreenHeader>`, NO band. Visitor: `SignInPrompt` in `<TabScreen>` | Matches items 7, 8, and §4 (`/me` bare hub unchanged) |
| Owner agenda `app/(owner)/agenda.tsx:216-342` | `ScreenTopBar` (44 px strip + bell) inside `p-5` → title **64 px** from top; `edges={["top","left","right"]}`; `RefreshableScrollView as={KeyboardAwareScrollView}`; no FAB; sheets + `Toast` | `SkeletonBlock`, `ErrorRetry`, `EmptyState` (incl. `shop.data === null` `"common.noShop"`) inside scroll | `<TabScreen>`; drop `ScreenTopBar`, render plain `Text` title (`t(nav.title)`) with `text-3xl leading-[44px] font-display-bold text-ink`; keep `AgendaScopeSwitch`, keyboard scroll, sheets, `Toast` | Bell moves to band; removes 44 px extra gap so title starts at **20 px** |
| Owner own agenda `app/(owner)/my-professional-agenda.tsx:5-7` & `ProfessionalAgenda.tsx:249-421` | `ScreenTopBar` (44 px strip + bell) inside `p-5` → title **64 px** from top; `edges={["top","left","right"]}`; `RefreshableScrollView as={KeyboardAwareScrollView}`; no FAB; sheets + `Toast` | `profileError`, `pendingAgenda.error`, `SkeletonBlock`, `ErrorRetry`, `EmptyState` inside scroll | `<TabScreen>`; drop `ScreenTopBar`, wrap title `Text` (`t("professional.agenda.title")`) in `w-full max-w-[420px]`; keep `header` (`AgendaScopeSwitch`), keyboard scroll, sheets, `Toast` | Shared component updates both owner "Minha agenda" and pro "Agenda"; title starts at **20 px** |
| Owner revenue `app/(owner)/revenue.tsx:186-398` | No band; no bell; `edges={["top","left","right"]}`; `p-5` (20 px); `RefreshableScrollView`; `ConfirmDialog` + `Toast` | `SkeletonBlock`, `ErrorRetry`, `EmptyState` inside scroll | `<TabScreen>`; keeps `RefreshableScrollView`, `p-5`, title, `ConfirmDialog`, `Toast` | Gains band + bell without changing charts or scroll |
| Owner manage `app/(owner)/manage.tsx:20-51` | No band; no bell; `edges={["top","left","right"]}`; `p-5` (20 px); `ScrollView` (no pull); no FAB | Static menu + `HubMissingNotice` | `<TabScreen>`; keeps `ScrollView`, `p-5`, title | Gains band + bell; keeps pull-to-refresh off |
| Owner account `app/(owner)/settings.tsx:32-86` | No band; no bell; `edges={["top","left","right"]}`; `p-5` + `pt-4` avatar (20 px to `InstallPrompt`, 36 px to `Avatar`); `ScrollView`; `Toast`s | Avatar fallback; `OwnerProfessionalGuide` when active & incomplete | `<TabScreen>`; keeps `ScrollView`, `InstallPrompt` before `Avatar`, `OwnerProfessionalGuide`, `Toast`s | Gains band + bell; preserves `profile-hubs-consistency` |
| Pro agenda `app/(professional)/my-agenda.tsx:3-5` | Same as `ProfessionalAgenda` row above | Same as above | `<TabScreen>` via `ProfessionalAgenda` | Shared fix with owner "Minha agenda" |
| Pro clients `app/(professional)/clients/index.tsx:59-112` | No band; no bell; `edges={["top","left","right"]}`; `p-5` (20 px); `RefreshableScrollView` (`paddingBottom: 96`); `<FabAdd />` sibling outside scroll | `SkeletonBlock`, `ErrorRetry`, `EmptyState` inside scroll | `<TabScreen>`; `<FabAdd />` remains direct child after `RefreshableScrollView` | Keeps FAB pinned above tab bar; gains band + bell |
| Pro earnings `app/(professional)/earnings.tsx:91-179` | No band; no bell; `edges={["top","left","right"]}`; `p-5` (20 px); `RefreshableScrollView`; `Toast` | `SkeletonBlock`, `ErrorRetry`, `EmptyState` inside scroll | `<TabScreen>`; keeps `RefreshableScrollView`, `p-5`, title, `Toast` | Gains band + bell; keeps pull-to-refresh |
| Pro profile `app/(professional)/my-profile/index.tsx:24-68` | No band; no bell; `edges={["top","left","right"]}`; `p-5` + `pt-4` avatar (20 px to `InstallPrompt`, 36 px to `Avatar`); `ScrollView` | Avatar fallback | `<TabScreen>`; keeps `ScrollView`, `InstallPrompt` before `Avatar` | Gains band + bell; preserves `pull-to-refresh-screens` |
| Pro layout gates `app/(professional)/_layout.tsx:48-68` | No band; `Screen` default edges (`all`); `ErrorRetry` (`!data` or `PROFESSIONAL_NOT_LINKED`) / `SkeletonBlock` | Layout-level loading & unlinked-error before tabs mount | `<TabScreen>` with inner `<Screen className="flex-1" edges={["bottom"]}>` | Band stays fixed while pro profile loads or errors; no jump |

**Note on top spacing (20 px rule):** Every titled tab keeps `p-5` (20 px) directly under the band (`owner/agenda.tsx` and `ProfessionalAgenda.tsx` drop the 44 px `ScreenTopBar` strip so their title moves from 64 px to 20 px). On the three profile hubs (`CustomerProfileMenu`, `owner/settings.tsx`, `professional/my-profile/index.tsx`), `p-5` puts `InstallPrompt` at 20 px when visible and `pt-4` gives the centered `Avatar` 36 px breathing room when `InstallPrompt` is hidden; all three match.

## 3. Component Shape

### `src/components/domain/AppBand.tsx` (moved/renamed from `src/features/shops/ShopHubBand.tsx`)

- **Props:** none (`export function AppBand()`). Derives state from `useSupabaseSession()`, `canLeaveBusiness()`, and `useSafeAreaInsets()`.
- **Outer view:** `style={{ backgroundColor: DEFAULT_COLORS.ink, paddingTop: insets.top, width: "100%" }}` with `testID="shop-hub-band"` (kept to avoid unnecessary e2e churn). Fixed `#171412`, not themeable `bg-ink`.
- **Inner row:** `mx-auto min-h-14 w-full max-w-[460px] flex-row items-center justify-between px-5` — matches the `max-w-[420px]` content column on desktop and phone.
- **Who sees the hub link (arrow + logo link):**
  `const showHubLink = canLeaveBusiness() && (!session || profile?.role === "customer");`
  - Web visitor or web signed-in customer: left `Pressable` (`testID="hub-band-back"`, `accessibilityRole="link"`, `accessibilityLabel={t("hub.backToHub")}`, 44×44, chevron shifted `marginLeft: -8`); centered `HubLogo` (`testID="back-to-hub"`, `accessibilityLabel={t("hub.logoLinkLabel")}`, `scheme="dark"`, `size={24}`, `maxFontSizeMultiplier={1.3}`).
  - Owner, professional, or native (or signed-in session whose `profile` is still null): empty `h-11 w-11` spacer on the left; centered non-pressable `Wordmark` (`scheme="dark"`, `size={24}`, `maxFontSizeMultiplier={1.3}`).
- **Right slot:**
  - Visitor (`!session`): `<HubSignInButton compact maxFontSizeMultiplier={1.3} onPress={() => router.navigate("/login")} testID="visitor-sign-in" />`.
  - Signed in (`Boolean(session)`): `<NotificationBell maxFontSizeMultiplier={1.3} tone="dark" />` (returns `null` if `!profile`).
- **Delete:** `src/features/shops/ShopHubBand.tsx`, `src/components/domain/ScreenTopBar.tsx`, and `ScreenTopBar` export in `src/components/domain/index.ts`. Export `AppBand` and `TabScreen` from `src/components/domain/index.ts`.

### `src/components/domain/TabScreen.tsx`

```tsx
export type TabScreenProps = PropsWithChildren<{ testID?: string }>;

export function TabScreen({ children, testID }: TabScreenProps) {
  return (
    <Screen className="flex-1 bg-canvas" edges={["left", "right"]} testID={testID}>
      <AppBand />
      {children}
    </Screen>
  );
}
```

No built-in scroll view: each screen passes its own `RefreshableScrollView`, `RefreshableScrollView as={KeyboardAwareScrollView}`, or `ScrollView` directly, and keeps `FabAdd`, `ConfirmDialog`, `AppointmentSheet`, and `Toast` siblings untouched. `Screen` handles `left`/`right` insets; `AppBand` handles `top`; the bottom tab bar handles `bottom`.

## 4. Special Cases

- **Visitor's tabs:** `home` (`ShopProfileView mode="visitor"`), `appointments` (`SignInPrompt`), `profile` (`SignInPrompt`), and `book/professional` all use `TabScreen`. `SignInPrompt` (`src/features/auth/SignInPrompt.tsx:13`) changes its root from `<Screen edges={["top","left","right"]}>` to `<TabScreen>` so visitors see the band with `Entrar` and hub link on Agenda and Perfil too (no bell, zero auth calls).
- **Bare hub `/me`:** `app/(customer)/me/index.tsx:8` calls `<CustomerProfileMenu onClose={() => router.replace("/")} showHeader />`. When `showHeader` is `true`, `CustomerProfileMenu` renders `<Screen className="flex-1 bg-canvas" edges={["top", "left", "right"]}>` with `<ScreenHeader>` as today — **no `AppBand`**, no `menu-hub`.
- **Owner setup guide (`app/(owner)/setup.tsx`):** When `useSetupPending()` is true (`profile?.role === "owner" && shop?.ready === false`, `src/features/setup/use-setup-pending.ts:9`), `OwnerLayout` hides the tab bar (`app/(owner)/_layout.tsx:41`) and redirects all owner tabs to `/setup`. Today `setup.tsx:48,62` shows plain `Screen` with heading `"Vamos abrir seu estabelecimento"`, checklist cards, and `SignOutButton` (no bell, no band). **Recommendation: keep `/setup` without `AppBand`** — it is a one-time onboarding gate with no tab bar and no open business to notify, matching `login.tsx` (§0.5) and `ShopGate.tsx`. `OwnerProfessionalGuide` inside `settings.tsx` gets the band automatically via `settings.tsx`.
- **Self-booking off (`src/features/shops/SelfBookingOff.tsx:32`):** When `selfBooking === false`, `BookLayout` renders `SelfBookingGate` with `ScreenHeader` and a back arrow instead of `book/professional.tsx`. Kept as-is (inner-style gate, not a normal booking screen); flagged in report doubts if PO wants it wrapped too.
- **Desktop web (> 460 px):** `#171412` background spans 100% viewport width; inner band row uses `mx-auto w-full max-w-[460px] px-5` so arrow/spacer and right button align to the pixel with the `max-w-[420px]` content column below.

## 5. Status Bar (No Flicker Between Tabs)

Today `app/_layout.tsx:123` renders `<StatusBar style="dark" />` and `ShopHubBand.tsx:35` renders its own `<StatusBar style={lightStatus ? "light" : "dark"} />`. With `AppBand` on every main tab — and `app/(customer)/(tabs)/_layout.tsx:30` keeping `lazy: false` — per-band `<StatusBar>` instances fight each other and flicker to dark during tab switches when Tab A blurs before Tab B focuses.

**Fix:** add a tiny ref-counted module `src/components/domain/band-status-bar.ts`:
- `enterBand(): () => void` increments `activeCount` synchronously and notifies subscribers. Its returned cleanup decrements `activeCount` inside `queueMicrotask` (guarded by a `released` boolean so double-cleanup is safe).
- `useBandStatusLight(): boolean` subscribes via `useSyncExternalStore`; returns `activeCount > 0 && !isDemoEnvironment(process.env.EXPO_PUBLIC_APP_ENV)`.
- `AppBand` calls `useFocusEffect(useCallback(() => enterBand(), []))` and renders **no** `<StatusBar>` itself.
- `app/_layout.tsx:123` replaces `<StatusBar style="dark" />` with `<AppStatusBar />`, which renders `<StatusBar style={useBandStatusLight() ? "light" : "dark"} />` (initial state `activeCount === 0` → `"dark"`, keeping `tests/unit/root-layout.test.ts:112-122` green).
- **Tab A → Tab B:** B's focus effect increments `1 → 2` before A's microtask decrements `2 → 1`, so `activeCount` never hits `0` — zero flicker to dark.
- **Tab A → inner screen (no `AppBand`):** A's microtask decrements `1 → 0` — status bar switches to `"dark"`.
- **Demo build (`EXPO_PUBLIC_APP_ENV=dev`):** always `"dark"` (light amber `DemoBanner` owns `insets.top` above the band).

*(Web: `<StatusBar>` is a no-op; `app/+html.tsx:23` already sets `<meta name="theme-color" content="#171412" />`.)*

## 6. Accessibility

- **Links vs non-pressable wordmark:** web customer/visitor gets two distinct links (`hub-band-back` → `t("hub.backToHub")`, `back-to-hub` → `t("hub.logoLinkLabel")`) with `Wordmark` marked `decorative` (`aria-hidden`, `accessible={false}`, `importantForAccessibility="no-hide-descendants"`). Owners, professionals, and native see `Wordmark` alone (`accessibilityRole="image"`, `accessibilityLabel={t("common.appName")}`).
- **Touch targets & scaling:** arrow, logo, `Entrar`, and bell keep `min-h-[44px]` / `min-w-[44px]`; band row uses `min-h-14` (grows with font size); band labels use `maxFontSizeMultiplier={1.3}`.
- **Tab order:** arrow → logo → right control (for customer/visitor on web), or right control alone (for staff/native).
- **Headings:** every titled screen keeps its single page `accessibilityRole="header"` below the band. Removing `ScreenTopBar` leaves the exact same heading node and text on owner and professional agendas.
- **Single visible tab on web:** `expo-router/js-top-tabs` keeps inactive customer tabs mounted with `aria-hidden="true"`, so Playwright selectors must target active panes (`:not([aria-hidden="true"] *)`).
