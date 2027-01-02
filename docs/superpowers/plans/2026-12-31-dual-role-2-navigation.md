# Dual-Role Accounts — PR 2: Navigation & Screens Implementation Plan

> **For agentic workers:** Use subagent-driven development or executing-plans task-by-task. Steps use checkbox (`- [ ]`) syntax. Follow TDD strictly: failing test first, watch it fail, minimal code, verify green.

**Goal:** Enable owners, partners, and professionals to browse the Zenc hub, book at any business (including their own), keep one personal agenda/inbox separated from work notifications, manage a private phone in "Meus dados", and see non-blocking cross-business conflict warnings.

**Architecture:** Additive frontend changes on top of PR 1 (`get_my_work_place()`, `my_work_conflict(p_starts_at, p_ends_at)`, `p_as_customer` on cancel/reschedule, `p_audience` on notification RPCs, error `P0073 SELF_BOOKING_NOT_ALLOWED`). At a staff member's own address the **route group pathname** decides work (`(owner)`/`(professional)`) vs customer (`(customer)`). No mode switch, cookie, or query flag. Four parallel parts (2A–2D) share zero files (tests included); Part 2E runs alone after joining.

**Tech Stack:** Expo SDK 58, React Native + Web, expo-router, NativeWind, TanStack React Query v5, Supabase JS, i18next (`pt`/`en`/`es`), Jest + RNTL, Playwright (orchestrator only).

**Spec:** `docs/superpowers/specs/2026-12-31-dual-role-design.md` (Section 0 wins over Rulings D1–D8, which win over sections a–l). Live DB reference: `.review-tmp/functions.sql`, `.review-tmp/policies.txt`, `.review-tmp/triggers.txt`.

## Orchestrator's rulings on this plan (they win over every task below)

N1. **Everything a customer's screen lists is asked for the person, not left to the policies:** an owner may read every customer (and more) of the own business. Each query and function used by the screens of `(customer)`, the hub and the notices is checked one by one, with a test that signs in as the owner of that business: agenda, history, packages, plans, requests, records, recents. The plan found `listMyCustomers`; look for others.
N2. The texts of Contract 12 are committed BEFORE the four parallel parts start, so that each part compiles and tests the real texts.
N3. "Agendar para mim" stays visible during the setup; "Ver meu estabelecimento" does not.
N4. The role on the card is written as the app writes it on Conta (`settings.tsx`), same style.
N5. `isWorkPath` is not a list kept by hand in two places: a test reads the folders of `app/(owner)` and `app/(professional)` and fails when a route is missing.
N7. **Already done and committed (the base):** Contracts 1, 2, 3 and 12 (`my-shop.ts`, `use-owner-shop-id.ts`, `resolve-slug.ts`, `work-path.ts` with `isWorkPath`, the texts, the error code) and their tests. Read them as they are. "Meu trabalho" has one key, `hub.myWork.title`. `getMyShop` and `useMyShop` are the old names; new code uses `getMyWorkPlace` and `useMyWorkPlace`.
N6. Commands: `npx eslint app src tests` (never a path with parentheses).

---

## Global Constraints

- **Scope (0.13):** Web gets full dual-role navigation. Installed native app stays locked to its single configured business (`canLeaveBusiness()` is `Platform.OS === "web"`). No Google/WhatsApp/two-business-staff changes.
- **Role names (D6):** Reuse `owner.roles.*` (`account`, `owner`, plus new `partner`, `professional`). No second key set under `hub.myWork.role*`.
- **Empty inbox copy (D6):** Reuse `notifications.empty`. No `notifications.audience.*Empty` keys.
- **Back arrow on `/business` (D2):** Always returns to `/settings` (owner/partner) or `/my-profile` (professional) when viewing own business as a customer. No `?from=panel`.
- **Business legal agreement (D1):** `useSetupPending()` checks `atOwnShop`. `requiredKinds` asks for `business` only when `atOwnShop && !setupPending`; `terms` and `privacy` are asked everywhere.
- **Static export hydration:** In `app/_layout.tsx`, keep `ToastHost`, `ShopGate`, `NotificationsPromptGate`, and `Stack` **after** `if (isLoading || legal.isLoading || !fontsLoaded)` so the exported HTML (rendered without session) hydrates cleanly with zero mismatch.
- **Offline resilience:** A failed `get_my_work_place()` (`workPlaceState === "error"`) must **never** throw an owner or professional out of their panel or lock them behind a spinner.
- **Hosted dev site (`?shop=`):** One origin serves hub and all shops; `sessionStorage["zenc.shop"]` remembers the shop per tab. `shopUrl` strips any existing `?shop=` before appending the target `shop=`.
- **Copy:** All new strings in `pt`, `en`, and `es`; English uses **customer**.
- **Commands:** Agents run `npx jest --maxWorkers=2 <files>`, `npx tsc --noEmit`, `npx eslint app src tests`. Orchestrator runs Playwright and pgTAP only.

---

## Contracts (exact, ready to paste)

### 1. Work-place RPC contract (`src/features/shops/my-shop.ts`)

```ts
export type WorkRole = "owner" | "partner" | "professional";
export type MyWorkPlace = {
  professionalId: string | null;
  role: WorkRole;
  shopId: string;
  shopName: string;
  slug: string;
};
export type MyShop = MyWorkPlace;
export type WorkPlaceState = "none" | "loading" | "ready" | "error";

export async function getMyWorkPlace(supabase: Pick<SupabaseClient, "rpc">): Promise<MyWorkPlace | null>;
export const getMyShop: typeof getMyWorkPlace; // alias
export function useMyWorkPlace(): UseQueryResult<MyWorkPlace | null>; // queryKey: ["my-work-place", profile?.userId], retry: false, staleTime: 5 * 60_000
export const useMyShop: typeof useMyWorkPlace; // alias keeping 7 existing mocked tests intact
```

`workPlaceState` derivation (used in `ShopGate`, `RootNavigator`, `app/index.tsx`):

```ts
export function toWorkPlaceState(staff: boolean, query: { data?: MyWorkPlace | null; isError: boolean; isPending: boolean }): WorkPlaceState {
  if (!staff) return "none";
  if (query.data !== undefined) return query.data ? "ready" : "none";
  if (query.isError) return "error";
  return "loading";
}
```

### 2. Deep-link URL helper (`src/features/shops/resolve-slug.ts`)

```ts
export function withShopPath(pathname: string, search: string): string {
  const params = new URLSearchParams(search);
  params.delete("shop");
  const qs = params.toString();
  return `${pathname || "/"}${qs ? `?${qs}` : ""}`;
}

export function shopUrl(
  slug: string,
  baseDomain: string,
  location: { hostname: string; port: string; protocol: string },
  path = "/",
): string {
  const port = location.port ? `:${location.port}` : "";
  const normalized = path.startsWith("/") ? path : `/${path}`;
  if (isUnderBaseDomain(location.hostname, baseDomain)) {
    return `${location.protocol}//${slug}.${baseDomain}${port}${normalized}`;
  }
  const sep = normalized.includes("?") ? "&" : "?";
  return `${location.protocol}//${location.hostname}${port}${normalized}${sep}shop=${slug}`;
}
```

### 3. Work-route classifier (shared rule in `src/features/shops/shop-route.ts`)

Routes across `(customer)`, `(owner)`, `(professional)`, `(auth)` are strictly disjoint.

```ts
export function isWorkPath(pathname: string): boolean; // matches all (owner) & (professional) paths
export function isWorkGroup(group: string | null | undefined): boolean {
  return group === "(owner)" || group === "(professional)";
}
```

Owner paths: `/agenda`, `/appearance`, `/appointment-form`, `/book-type`, `/conflict-reschedule`, `/customer-detail`, `/customer-form`, `/customers`, `/language`, `/manage`, `/monthly-customers`, `/my-professional-agenda`, `/owner-move-appointment`, `/owner-notifications`, `/package-book`, `/package-detail`, `/package-form`, `/package-sell`, `/packages`, `/payouts`, `/professional-new`, `/professional-profile`, `/professionals`, `/recurrence-conflicts`, `/recurrence-manual`, `/recurrence-plan-form`, `/recurrence-plans`, `/revenue`, `/schedule`, `/service-categories`, `/service-form`, `/services`, `/settings`, `/setup`, `/shop`, `/shop-link`, `/shop-profile`, and prefix `/owner-profile`.

Professional paths: `/earnings`, `/move-appointment`, `/my-agenda`, `/professional-book`, `/professional-book-type`, `/professional-notifications`, `/professional-package-book`, `/professional-package-detail`, `/professional-package-sell`, `/professional-recurrence-manual`, prefixes `/clients`, `/my-profile`.

### 4. `resolveShopRoute` (`src/features/shops/shop-route.ts`)

```ts
export type ShopRoute =
  | { kind: "app" }
  | { kind: "wait" }
  | { kind: "not-found" }
  | { kind: "error" }
  | { kind: "bare" }
  | { kind: "coming-soon" }
  | { kind: "redirect"; slug: string; preservePath?: boolean };

export type ResolveShopRouteInput = {
  canRedirect: boolean;
  currentSlug: string | null;
  mySlug: string | null | undefined;
  role: AppRole | null;
  shopReady?: boolean;
  signedIn: boolean;
  status: CurrentShopStatus;
  workPath?: boolean; // true when pathname is inside (owner) or (professional)
  workPlaceError?: boolean; // true when get_my_work_place failed (offline)
};
```

Decision order:
1. `staff = signedIn && (role === "owner" || role === "professional")`.
2. If `staff && mySlug === undefined && !workPlaceError` → `{ kind: "wait" }`.
3. If `canRedirect && staff && mySlug && workPath && currentSlug !== mySlug` → `{ kind: "redirect", slug: mySlug, preservePath: true }`.
4. If `status === "loading"` → `{ kind: "wait" }`.
5. If `status === "no-slug"` → `canRedirect ? { kind: "app" } : (staff ? { kind: "bare" } : { kind: "app" })` (web opens hub for everyone; native with no `devSlug` keeps `bare` for staff).
6. If `status === "not-found"` → `{ kind: "not-found" }`.
7. If `status === "error"` → `{ kind: "error" }`.
8. If `shopReady === false && !(staff && (mySlug === currentSlug || workPlaceError))` → `{ kind: "coming-soon" }`.
9. Else `{ kind: "app" }`.

| # | Who | Where | `status` | `workPath` | `mySlug` / err | `canRedirect` | `shopReady` | Expected |
|---|---|---|---|---|---|---|---|---|
| 1 | Visitor | Hub | `no-slug` | false | null | true | — | `{ kind: "app" }` |
| 2 | Plain customer | Hub | `no-slug` | false | null | true | — | `{ kind: "app" }` |
| 3 | Owner / Partner | Hub | `no-slug` | false | `"alfa"` | true | — | `{ kind: "app" }` |
| 4 | Professional | Hub | `no-slug` | false | `"alfa"` | true | — | `{ kind: "app" }` |
| 5 | Owner / Partner | Own `/` | `ready` | false | `"alfa"` | true | true | `{ kind: "app" }` |
| 6 | Professional | Own `/` | `ready` | false | `"alfa"` | true | true | `{ kind: "app" }` |
| 7 | Owner / Partner | Other `/home` | `ready` | false | `"alfa"` | true | true | `{ kind: "app" }` |
| 8 | Professional | Other `/home` | `ready` | false | `"alfa"` | true | true | `{ kind: "app" }` |
| 9 | Owner / Partner | Other `/agenda` | `ready` | true | `"alfa"` | true | true | `{ kind: "redirect", slug: "alfa", preservePath: true }` |
| 10 | Professional | Hub `/my-agenda` | `no-slug` | true | `"alfa"` | true | — | `{ kind: "redirect", slug: "alfa", preservePath: true }` |
| 11 | Owner / Partner | Own `/business` | `ready` | false | `"alfa"` | true | true | `{ kind: "app" }` |
| 12 | Professional | Own `/book/review` | `ready` | false | `"alfa"` | true | true | `{ kind: "app" }` |
| 13 | Staff | Loading workPlace | `ready` | false | `undefined` | true | true | `{ kind: "wait" }` |
| 14 | Staff (offline) | Own `/agenda` | `ready` | true | `null`, err=true | true | true | `{ kind: "app" }` |
| 15 | Staff (offline) | Own closed shop | `ready` | true | `null`, err=true | true | false | `{ kind: "app" }` |
| 16 | Visitor | Unknown slug | `not-found` | false | null | true | — | `{ kind: "not-found" }` |
| 17 | Owner | Unknown slug `/home` | `not-found` | false | `"alfa"` | true | — | `{ kind: "not-found" }` |
| 18 | Owner | Unknown slug `/agenda` | `not-found` | true | `"alfa"` | true | — | `{ kind: "redirect", slug: "alfa", preservePath: true }` |
| 19 | Visitor | Closed shop | `ready` | false | null | true | false | `{ kind: "coming-soon" }` |
| 20 | Customer | Closed shop | `ready` | false | null | true | false | `{ kind: "coming-soon" }` |
| 21 | Owner | Own closed shop | `ready` | false | `"alfa"` | true | false | `{ kind: "app" }` |
| 22 | Owner | Other closed shop | `ready` | false | `"alfa"` | true | false | `{ kind: "coming-soon" }` |
| 23 | Professional | Own closed shop | `ready` | false | `"alfa"` | true | false | `{ kind: "app" }` |
| 24 | Native owner | Other shop `/agenda` | `ready` | true | `"alfa"` | false | true | `{ kind: "app" }` (guarded by `resolveAuthRedirect` → `/`) |
| 25 | Native owner | No `devSlug` | `no-slug` | false | `"alfa"` | false | — | `{ kind: "bare" }` |

### 5. `resolveAuthRedirect` (`src/features/auth/session.ts`)

```ts
export type ResolveAuthRedirectInput = {
  hasShop?: boolean;
  inviteEntry?: boolean;
  isOwnShop?: boolean; // default true when omitted by existing unit tests
  ownerSetupPending?: boolean;
  pendingBookingHref?: string | null;
  pendingLegal?: boolean;
  profileRole: AppRole | null;
  segments: string[];
  session: Session | null;
  sessionEnded?: boolean;
  workPlaceError?: boolean; // true when get_my_work_place failed offline
};
```

Rules changed:
- Remove `!isStaff` guard on `pendingReview`: `const pendingReview = pendingBookingHref ?? null;` (applies to every signed-in role on `/login` and `/accept-terms`).
- `(customer)` group: **any** signed-in user is allowed (returns `null`).
- `(owner)` group: allowed iff `profileRole === "owner" && (isOwnShop || workPlaceError)`; check `ownerSetupPending` only when `isOwnShop`. Otherwise redirect to `HOME_ROUTE` (`/`).
- `(professional)` group: allowed iff `profileRole === "professional" && (isOwnShop || workPlaceError)`. Otherwise redirect to `HOME_ROUTE` (`/`).
- Wait: if `profileRole === "professional"` and `isOwnShop` and entering `(owner)` → redirect to `PROFESSIONAL_HOME_ROUTE` (`/my-agenda`); if `isOwnShop === false` → redirect to `HOME_ROUTE` (`/`).

| # | Role | `isOwnShop` | `workPlaceError` | `segments` | `pendingBookingHref` | `ownerSetupPending` | Expected |
|---|---|---|---|---|---|---|---|
| 1 | `null` (visitor) | — | — | `[]` (`hasShop: false`) | null | false | `null` |
| 2 | `null` (visitor) | — | — | `[]` (`hasShop: true`) | null | false | `"/home"` |
| 3 | `owner` | false | false | `["(auth)", "login"]` | `/book/review?...` | false | `"/book/review?..."` |
| 4 | `professional` | false | false | `["(auth)", "login"]` | `/book/review?...` | false | `"/book/review?..."` |
| 5 | `owner` | true | false | `["(auth)", "login"]` | `/book/review?...` | false | `"/book/review?..."` |
| 6 | `owner` | true | false | `["accept-terms"]` | `/book/review?...` | false | `"/book/review?..."` |
| 7 | `owner` | true | false | `["(customer)", "(tabs)", "home"]` | null | false | `null` |
| 8 | `owner` | false | false | `["(customer)", "(tabs)", "home"]` | null | true | `null` |
| 9 | `professional` | true | false | `["(customer)", "business"]` | null | false | `null` |
| 10 | `professional` | false | false | `["(customer)", "(tabs)", "book", "review"]` | null | false | `null` |
| 11 | `owner` | true | false | `["(owner)", "agenda"]` | null | false | `null` |
| 12 | `owner` | true | false | `["(owner)", "agenda"]` | null | true | `"/setup"` |
| 13 | `owner` | false | false | `["(owner)", "agenda"]` | null | false | `"/"` |
| 14 | `owner` | false | true | `["(owner)", "agenda"]` | null | false | `null` |
| 15 | `professional` | true | false | `["(professional)", "my-agenda"]` | null | false | `null` |
| 16 | `professional` | false | false | `["(professional)", "my-agenda"]` | null | false | `"/"` |
| 17 | `professional` | false | true | `["(professional)", "my-agenda"]` | null | false | `null` |
| 18 | `professional` | true | false | `["(owner)", "agenda"]` | null | false | `"/my-agenda"` |
| 19 | `professional` | false | false | `["(owner)", "agenda"]` | null | false | `"/"` |
| 20 | `customer` | false | false | `["(owner)", "agenda"]` | null | false | `"/"` |

### 6. `parentOf` (`src/lib/navigation/parents.ts`) — ruling D2

```ts
export type ParentOptions = {
  hasShop?: boolean;
  ownPanel?: "/agenda" | "/my-agenda" | null; // set ONLY when signed-in staff view their OWN shop's customer side
};
export function parentOf(pattern: string, params: RouteParams = {}, options: ParentOptions = {}): string | null;
```

| `pattern` | `hasShop` | `ownPanel` | Expected |
|---|---|---|---|
| `/business` | true | `"/agenda"` | `"/settings"` |
| `/business` | true | `"/my-agenda"` | `"/my-profile"` |
| `/business` | true | `null` | `"/home"` |
| `/home`, `/appointments`, `/profile`, `/book` | true | `"/agenda"` | `"/agenda"` |
| `/home`, `/appointments`, `/profile`, `/book` | true | `"/my-agenda"` | `"/my-agenda"` |
| `/home`, `/appointments`, `/profile`, `/book` | true | `null` | `null` |
| `/book/review` | true | `"/agenda"` | `stepHref("time", bookingIds(params))` |
| `/me/account` | true | `"/my-agenda"` | `"/profile"` |
| `/me/account` | false | `null` | `"/me"` |

### 7. `AppBand` matrix (`src/components/domain/AppBand.tsx`)

| Person × Place | Left arrow | Center logo (web) | Center logo (native) | Bell / right slot |
|---|---|---|---|---|
| Visitor @ any shop | `hub` (`hub-band-back`) | Links to hub | Static `Wordmark` | `Entrar` |
| Plain customer @ any shop | `hub` (`hub-band-back`) | Links to hub | Static `Wordmark` | Personal bell |
| Staff @ own panel main tab (`left="none"`) | None | Links to hub | Static `Wordmark` | Work bell (`audience="work"`) |
| Staff @ own panel sub-screen (`left="back"`) | `back` → panel parent | Links to hub | Static `Wordmark` | Work bell or none |
| Staff @ own customer tab/screen (`left="hub"` or `"back"`) | `back` → `useBack()` (panel; `/settings` or `/my-profile` from `/business`) | Links to hub | Static `Wordmark` | Personal bell (`audience="personal"`) |
| Staff @ other business | `hub` (`hub-band-back`) | Links to hub | Static `Wordmark` | Personal bell (`audience="personal"`) |
| Gate / Error / Not-found (`ShopGate`) | None | Links to hub (`logoLink={true}` on web for staff too!) | Static `Wordmark` | None |
| Signed-in, profile loading (`profile === null`) | None | Static `Wordmark` | Static `Wordmark` | None (no flash of `Entrar`) |

### 8. Loading states & offline matrix

| Condition | What shows | Redirect? |
|---|---|---|
| `isLoading` (session/profile) or `legal.isLoading` or `!fontsLoaded` | Centered `<ActivityIndicator />` (no `ToastHost`/`ShopGate`/`Stack` yet — preserves static export hydration) | No |
| `staff && workPlaceState === "loading"` | `<ActivityIndicator />` in `ShopGate` and wait in `RootNavigator` | No |
| `shopStatus === "loading" && hasPendingBooking()` | Wait before redirecting (any role) | No |
| `workPlaceState === "error"` (offline) | Allow current panel/screen; do not kick staff out or show spinner | No |
| Static export first render (`window === undefined`, no session) | `shopStatus = "no-slug"`, `staff = false`, `resolveShopRoute = { kind: "app" }`, no hydration diff | No |

### 9. Notifications API & audience (`src/features/notifications/`)

```ts
export type NotificationAudience = "work" | "personal";
export function routeAudience(groupOrPath: string): NotificationAudience; // "(owner)"/"(professional)" or work path -> "work"; else "personal"

export async function listNotifications(supabase: Client, shopId: string | null, limit = 50, audience: NotificationAudience = "personal"): Promise<InboxItem[]>;
export async function countUnread(supabase: Pick<SupabaseClient, "rpc">, shopId: string | null, audience: NotificationAudience = "personal"): Promise<number>;
export async function markRead(supabase: Pick<SupabaseClient, "rpc">, ids?: string[], shopId?: string, audience?: NotificationAudience): Promise<number>;
export async function deleteNotifications(supabase: Pick<SupabaseClient, "rpc">, ids?: string[], shopId?: string, audience?: NotificationAudience): Promise<number>;
```

- `listNotifications`: `.eq("audience", audience)`; when `audience === "work"` and `shopId`, also `.eq("shop_id", shopId)`.
- `countUnread` / `markRead` / `deleteNotifications`: always pass `p_audience: audience ?? "personal"`.
- `NotificationsScreen` props: `{ audience?: NotificationAudience; role?: "customer" | "owner" | "professional" }` (defaults: `"personal"`, `"customer"`).
  - `app/(owner)/owner-notifications.tsx` renders `<NotificationsScreen audience="work" role="owner" />`.
  - `app/(professional)/professional-notifications.tsx` renders `<NotificationsScreen audience="work" role="professional" />`.
  - `app/(customer)/notifications.tsx` renders `<NotificationsScreen audience="personal" role="customer" />`.

### 10. Lifecycle & Conflict RPC contracts

```ts
export function cancelAppointment(supabase: Pick<LifecycleSupabaseClient, "rpc">, appointmentId: string, asCustomer = false);
export function rescheduleAppointment(supabase: Pick<LifecycleSupabaseClient, "rpc">, appointmentId: string, newStartsAt: string, override = false, asCustomer = false);
// Passes p_as_customer: true ONLY when asCustomer === true (keeps staff RPC calls identical).

export type WorkConflict = { endsAt: string | null; hasConflict: boolean; startsAt: string | null };
export async function getMyWorkConflict(supabase: Pick<SupabaseClient, "rpc">, startsAt: string, endsAt: string): Promise<WorkConflict>;
export function useWorkConflict(startsAt: string | null, durationMinutes: number | null): UseQueryResult<WorkConflict>;
// enabled: Boolean(workPlace.data?.professionalId && startsAt && durationMinutes && durationMinutes > 0)
```

### 11. React Query keys audit (same person as staff + customer of one business)

| Key | Change | Reason |
|---|---|---|
| `["my-work-place", userId]` | Replaces `["my-shop", userId]` in `my-shop.ts` + `use-owner-shop-id.ts` | Single RPC call serves Gate, Hub, Menu, Pickers, Conflict |
| `["notifications", userId, audience, workShopId]` | Add `audience` (`"work" \| "personal"`) | Staff bell and personal bell at own shop must not collide |
| `["notifications-unread", userId, audience, workShopId]` | Add `audience` (`workShopId = audience === "work" ? shopId : null`) | `ErrorRetry.tsx:21` still matches `queryKey[0] !== "notifications-unread"` |
| `["my-customers", userId, shopId]` | Add `userId` + `.eq("user_id", userId)` in `listMyCustomers` | Prevents owner RLS `customers_select_owner` leaking all shop customers into `/home`, `/profile`, `/me/account` |
| `["public-professionals", shopId]` | Add `.eq("active", true).is("archived_at", null)` | Prevents owner RLS showing archived professionals on own `/business` or booking |
| `["public-services", shopId]` | Add `.eq("active", true)` (`listOwnerServices` queries separately) | Prevents owner RLS showing inactive services on own `/business` |
| `["public-service-offerings", shopId]` | Add `.eq("active", true)` + active pro/service filter | Prevents owner RLS showing inactive offerings |
| `["public-professional-services", proId]` | Add `.eq("active", true)` | Prevents owner RLS showing inactive assignments in review |
| `["customer-booking-choices", shopId]` | Add `.eq("active", true)` | Prevents owner RLS offering inactive package choices |
| `["work-conflict", userId, startsAt, endsAt]` | New | Keyed by user + slot window |
| `["my-profile", userId]` | Unchanged (shared) | Saving private phone updates both staff and customer views |

### 12. Locale keys (added in Part 2E — pt / en / es, honoring D6)

| Key | pt-BR | en | es |
|---|---|---|---|
| `owner.roles.partner` | sócio | partner | socio |
| `owner.roles.professional` | profissional | professional | profesional |
| `hub.myWork.title` | Meu trabalho | My work | Mi trabajo |
| `hub.myWork.openPanel` | Abrir painel | Open dashboard | Abrir panel |
| `staffMenu.bookForMe` | Agendar para mim | Book for myself | Reservar para mí |
| `staffMenu.viewMyBusiness` | Ver meu estabelecimento | View my business | Ver mi negocio |
| `staffMenu.myWork` | Meu trabalho | My work | Mi trabajo |
| `profile.account.phonePrivateHint` | Privado. Usado quando você agenda como cliente e não aparece no seu perfil público. | Private. Used when you book as a customer and not shown on your public card. | Privado. Se usa cuando reservas como cliente y no se muestra en tu perfil público. |
| `book.workConflict.title` | Você já tem um atendimento nesse horário | You already have a work appointment at this time | Ya tienes una cita de trabajo en este horario |
| `book.workConflict.body` | Seu atendimento termina às {{end}}. Você ainda pode confirmar se quiser. | Your work appointment ends at {{end}}. You can still confirm if you want. | Tu cita de trabajo termina a las {{end}}. Aún puedes confirmar si quieres. |
| `errors.codes.SELF_BOOKING_NOT_ALLOWED` | Você não pode agendar com você mesmo. | You cannot book with yourself. | No puedes reservar contigo mismo. |
| `team.invite.acceptBody` | Sua conta passa a fazer parte da equipe de {{shop}}. Você continua podendo agendar e gerenciar seus horários pessoais normalmente. | Your account joins the team of {{shop}}. You can still book and manage your personal appointments as usual. | Tu cuenta pasa a formar parte del equipo de {{shop}}. Sigues pudiendo reservar y gestionar tus citas personales con normalidad. |
| `team.invite.warningBody` | Seus agendamentos, planos e pacotes continuam na sua agenda pessoal. | Your bookings, plans, and packages stay in your personal agenda. | Tus citas, planes y paquetes siguen en tu agenda personal. |

*(Update `team.invite.acceptBody` and `team.invite.warningBody` in place. Omit `hub.myWork.role*` and `notifications.audience.*Empty` per D6.)*

---

## Parallel Parts (ZERO shared files, tests included)

> Parts **2A, 2B, 2C, 2D** run simultaneously in separate worktrees. **2E** runs alone after joining 2A–2D. Note: `tests/unit/team-invite.test.ts`, `tests/unit/zenc-screens-more.test.ts`, and `tests/integration/shop-scoped-lists.test.ts` cross part boundaries, so Part 2E owns them. **Customer-only screen audit (verified against `.review-tmp/functions.sql`):** `list_my_recent_shops` (recents), `list_customer_packages` (packages), `list_my_recurrence_requests` (plans), and `export_my_data` (export, staff notes stripped in PR 1) have no `role = 'customer'` gate; `prepare_account_deletion` blocks owners (`42501`), so Part 2B hides delete on `/me/privacy` for owners. **Typecheck note:** Commit Contract §12 locale keys on the base branch before branching if you want `npx tsc --noEmit` green inside Parts 2B/2C prior to joining 2E.

---

### Part 2A — Routing, Gate, Loading, Offline & AppBand

**Files (code):**
- `src/features/shops/my-shop.ts`
- `src/features/shops/use-owner-shop-id.ts`
- `src/features/shops/resolve-slug.ts`
- `src/features/shops/shop-route.ts`
- `src/features/shops/ShopGate.tsx`
- `src/features/auth/session.ts`
- `src/features/setup/use-setup-pending.ts`
- `app/_layout.tsx`
- `app/index.tsx`
- `src/lib/navigation/parents.ts`
- `src/lib/navigation/use-back.ts`
- `src/components/domain/AppBand.tsx`

**Files (tests — owned exclusively by 2A):**
- Modify: `tests/unit/my-shop.test.ts`, `tests/unit/owner-shop-id.test.ts`, `tests/unit/resolve-shop-slug.test.ts`, `tests/unit/shop-route.test.ts`, `tests/unit/shop-gate.test.ts`, `tests/unit/auth-redirect.test.ts`, `tests/unit/use-setup-pending.test.ts`, `tests/unit/root-layout.test.ts`, `tests/unit/root-index-pending.test.ts`, `tests/unit/route-parents.test.ts`, `tests/unit/use-back.test.ts`, `tests/unit/app-band.test.ts`, `tests/integration/professional-side.test.ts`
- Create: `tests/unit/dual-role-routing.test.ts`

**Tasks:**

- [ ] **Step 1 (2A-1): `get_my_work_place` hook + `useOwnerShopId` + `resolve-slug`**
  - RED: Update `my-shop.test.ts` & `owner-shop-id.test.ts` to expect `get_my_work_place` returning `{ professionalId, role, shopId, shopName, slug }`. Add `withShopPath` & 4th `path` arg tests to `resolve-shop-slug.test.ts` (including stripping existing `?shop=other` on `zenc-dev.workers.dev/agenda?shop=other&open=1`).
  - Verify RED: `npx jest --maxWorkers=2 tests/unit/my-shop.test.ts tests/unit/owner-shop-id.test.ts tests/unit/resolve-shop-slug.test.ts`
  - GREEN: Implement Contract §1 in `my-shop.ts` (keeping `getMyShop`/`useMyShop` aliases), switch `use-owner-shop-id.ts` key to `["my-work-place", profile?.userId]`, implement Contract §2 in `resolve-slug.ts`.
  - Verify GREEN.

- [ ] **Step 2 (2A-2): `isWorkPath` + `resolveShopRoute` + `ShopGate`**
  - RED: Update `shop-route.test.ts` with all 25 rows of Contract §4. Update `shop-gate.test.ts`: staff on bare domain renders `navigator`; `logoLink={true}` on web error/not-found for staff; work path on wrong host calls `window.location.replace` with `withShopPath`; `workPlaceError` on own `/agenda` renders `navigator`.
  - Verify RED.
  - GREEN: Update `shop-route.ts` (Contracts §3–4) and `ShopGate.tsx` (pass `workPath: isWorkPath(pathname)` and `workPlaceError: mine.isError`; pass `withShopPath(...)` on redirect; `logoLink={true}` on web for `not-found`/`error`/`coming-soon`).
  - Verify GREEN.

- [ ] **Step 3 (2A-3): `resolveAuthRedirect` + `useSetupPending` + `app/_layout.tsx` + `app/index.tsx`**
  - RED: Update `auth-redirect.test.ts` (replace `:118-119` staff-denied cases with all 20 rows of Contract §5), `professional-side.test.ts:246-253` (staff allowed in `(customer)`; `(owner)` redirects to `/my-agenda` when own shop, `/` when other shop), `use-setup-pending.test.ts` (false when `currentSlug !== mySlug`), `root-layout.test.ts` (staff keep `pendingBooking`, `waitingForShop` works for staff, `waitingForWorkPlace` holds redirect without flashing), `root-index-pending.test.ts` (hub renders for staff on `no-slug`; pending booking wins over panel redirect; staff at other shop redirects to `/home`; offline `workPlaceError` redirects owner → `/agenda`, pro → `/my-agenda`). Create `tests/unit/dual-role-routing.test.ts` testing static-export first render (`window === undefined`, no session) + `toWorkPlaceState`.
  - Verify RED.
  - GREEN: Implement Contract §5 in `session.ts`; update `use-setup-pending.ts` to require `atOwnShop` (D1 — `usePendingLegal(!setupPending)` then asks `business` only when `atOwnShop && !setupPending`); update `app/_layout.tsx` (remove `role !== "customer"` guards on `waitingForShop`, `pendingBookingHref`, and `clearPendingBooking()` effect; wait while `staff && workPlaceState === "loading"`; keep `ToastHost`/`ShopGate`/`Stack` after loading early return); update `app/index.tsx`.
  - Verify GREEN.

- [ ] **Step 4 (2A-4): `parentOf` (D2) + `useBack` + `AppBand`**
  - RED: Update `route-parents.test.ts` with all rows of Contract §6. Update `use-back.test.ts` (when staff view own shop customer side, `useParentHref` passes `ownPanel` so `/business` → `/settings` or `/my-profile`, `/home` → `/agenda` or `/my-agenda`). Update `app-band.test.ts` (Contract §7: staff on web get `HubLogo` link; staff on own customer tab show `left="back"` returning to panel; staff main tabs keep `left="none"`; native hides hub link; `profile === null` hides `Entrar` and hub link).
  - Verify RED.
  - GREEN: Update `parents.ts` (Contract §6), `use-back.ts` (compute `ownPanel` from `useMyWorkPlace` + `currentSlug` + customer group), and `AppBand.tsx` (`showLogoLink = canLeaveBusiness() && Boolean(session ? profile : true) && logoLink`; `isOwnCustomerScreen` switches `left="hub"` to `left="back"` calling `useBack()`).
  - Verify GREEN.

**Proof commands (2A):**
- `npx jest --maxWorkers=2 tests/unit/my-shop.test.ts tests/unit/owner-shop-id.test.ts tests/unit/resolve-shop-slug.test.ts tests/unit/shop-route.test.ts tests/unit/shop-gate.test.ts tests/unit/auth-redirect.test.ts tests/unit/use-setup-pending.test.ts tests/unit/root-layout.test.ts tests/unit/root-index-pending.test.ts tests/unit/route-parents.test.ts tests/unit/use-back.test.ts tests/unit/app-band.test.ts tests/unit/dual-role-routing.test.ts tests/integration/professional-side.test.ts`
- `npx eslint src/features/shops/my-shop.ts src/features/shops/use-owner-shop-id.ts src/features/shops/resolve-slug.ts src/features/shops/shop-route.ts src/features/shops/ShopGate.tsx src/features/auth/session.ts src/features/setup/use-setup-pending.ts app/_layout.tsx app/index.tsx src/lib/navigation/parents.ts src/lib/navigation/use-back.ts src/components/domain/AppBand.tsx`

---

### Part 2B — Hub "Meu trabalho", Profile Entry Rows, Staff Phone & Hub Privacy

**Files (code):**
- Create: `src/features/hub/MyWorkCard.tsx`
- Modify: `src/features/hub/HubScreen.tsx`
- Modify: `src/features/account/CustomerProfileMenu.tsx`
- Modify: `src/features/account/AccountDetailsScreen.tsx`
- Modify: `app/(owner)/settings.tsx`
- Modify: `app/(professional)/my-profile/index.tsx`
- Modify: `app/(owner)/owner-profile/account.tsx`
- Modify: `app/(professional)/my-profile/account.tsx`
- Modify: `app/(customer)/me/privacy.tsx`
- Modify: `app/(customer)/me/account.tsx`
- Modify: `app/(customer)/(tabs)/home.tsx`
- Modify: `src/features/customers/api.ts`

**Files (tests — owned exclusively by 2B):**
- Modify: `tests/unit/hub-screen.test.ts`, `tests/unit/customer-profile-menu.test.ts`, `tests/unit/profile-hubs-consistency.test.ts`, `tests/unit/account-details-screen.test.ts`, `tests/unit/staff-profile.test.ts`, `tests/unit/customer-profile-order.test.ts`
- Create: `tests/unit/my-work-card.test.ts`, `tests/unit/owner-privacy-hub.test.ts`

**Tasks:**

- [ ] **Step 1 (2B-1): `MyWorkCard` + `HubScreen` (0.2, 0.6)**
  - RED: Create `tests/unit/my-work-card.test.ts` (renders title, `shopName`, `t("owner.roles." + role)`, pressing opens `shopUrl(slug, baseDomain, location)` on web). Update `hub-screen.test.ts`: signed-in staff see `MyWorkCard`, `recentQuery` runs, `PhoneTakenNotice` and `RecordsFoundNotice` render; plain customer sees no `MyWorkCard`.
  - Verify RED.
  - GREEN: Create `MyWorkCard.tsx`. In `HubScreen.tsx`: replace `isCustomer = Boolean(session) && profile?.role === "customer"` with `isSignedIn = Boolean(session)`; read `useMyWorkPlace()`; render `<MyWorkCard />` at top of `chipsAndRecents` (immediately below the sticky search bar) when `workPlace.data` is non-null.
  - Verify GREEN.

- [ ] **Step 2 (2B-2): Entry rows on Conta, Perfil, and `CustomerProfileMenu` (0.3, 0.4, D2, D6)**
  - RED: Update `customer-profile-menu.test.ts`: staff see top "Meu trabalho" row (`menu-my-work`) showing business name + `owner.roles.*`; at own shop calls `router.replace(ownPanel)`; on hub/other shop calls `window.location.assign(shopUrl(...))`; hidden on native when `currentSlug !== workPlace.slug`; hidden for plain customers. Update `profile-hubs-consistency.test.ts` to check top rows (`book-for-me` web-only, `view-my-business` hidden while `setupPending`) keep `<InstallPrompt />` before `<Avatar` and `settings`/`privacy`/`about` order intact.
  - Verify RED.
  - GREEN: Add top `MenuBlock` to `app/(owner)/settings.tsx` (rows: `book-for-me` via `openHub()` if `canLeaveBusiness()`, `view-my-business` via `router.push("/business")` if `!setupPending`), `app/(professional)/my-profile/index.tsx` (same two rows, no `setupPending` check needed since pros only open when shop is ready), and `CustomerProfileMenu.tsx` (`my-work` row on top when `workPlace.data` is present).
  - Verify GREEN.

- [ ] **Step 3 (2B-3): Private phone in staff "Meus dados" (0.12)**
  - RED: Update `account-details-screen.test.ts`: `PhoneInput` + `profile.account.phonePrivateHint` render for `owner`, `professional`, and `customer`; invalid phone is blocked for all 3 roles; owner saves via `updateMyProfile` (not `updateMyStaffProfile`); professional saves phone via `updateMyProfile` using `profile.data.fullName`/`profile.data.nickname` (never clobbering with `professionals.name`), **before** `updateMyProfessionalProfile` so `PHONE_TAKEN` aborts cleanly; editing only bio skips `updateMyProfile` (preserves `phone_attempts` quota). Update `staff-profile.test.ts` if asserting owner account calls `updateMyStaffProfile` (keep `updateMyStaffProfile` function unit tests passing).
  - Verify RED.
  - GREEN: Update `AccountDetailsScreen.tsx` (`useFieldChain`: 3 for owner/customer, 1 for pro; show `PhoneInput` + `helperText={t("profile.account.phonePrivateHint")}` for all roles; validate phone for all roles). Update `app/(owner)/owner-profile/account.tsx` (`stored.phone = phoneDigits(profile.data?.phone ?? "")`, `onSave` calls `updateMyProfile`). Update `app/(professional)/my-profile/account.tsx` (`INVALIDATE_KEYS = [["my-professional-profile"], ["my-profile"]]`, `ready = Boolean(profile.data && professional.data)`, call `updateMyProfile` only if `phone` changed and run it before `updateMyProfessionalProfile`).
  - Verify GREEN.

- [ ] **Step 4 (2B-4): `listMyCustomers` owner-RLS leak + hub `/me/privacy` owner guard**
  - RED: Create `tests/unit/owner-privacy-hub.test.ts`: owner opening `app/(customer)/me/privacy.tsx` gets `allowDelete={false}`, `showBusiness={true}`, and `note={t("owner.profile.privacyNote")}`; customer and professional get `allowDelete={true}`. Update `customer-profile-menu.test.ts` / `customer-profile-order.test.ts` to expect `listMyCustomers` called with `userId` and query key `["my-customers", userId, shopId]`.
  - Verify RED.
  - GREEN: In `src/features/customers/api.ts`, add optional 3rd arg `userId?: string` to `listMyCustomers(supabase, shopId, userId?)` adding `.eq("user_id", userId)` when provided (keeps `tests/integration/shop-scoped-lists.test.ts` green until 2E). Pass `session?.user.id` and include it in queryKey in `CustomerProfileMenu.tsx`, `app/(customer)/me/account.tsx`, and `app/(customer)/(tabs)/home.tsx`. Update `app/(customer)/me/privacy.tsx` to check `profile?.role === "owner"`.
  - Verify GREEN.

**Proof commands (2B):**
- `npx jest --maxWorkers=2 tests/unit/my-work-card.test.ts tests/unit/owner-privacy-hub.test.ts tests/unit/hub-screen.test.ts tests/unit/customer-profile-menu.test.ts tests/unit/profile-hubs-consistency.test.ts tests/unit/account-details-screen.test.ts tests/unit/staff-profile.test.ts tests/unit/customer-profile-order.test.ts`
- `npx eslint src/features/hub/MyWorkCard.tsx src/features/hub/HubScreen.tsx src/features/account/CustomerProfileMenu.tsx src/features/account/AccountDetailsScreen.tsx app/(owner)/settings.tsx app/(professional)/my-profile/index.tsx app/(owner)/owner-profile/account.tsx app/(professional)/my-profile/account.tsx app/(customer)/me/privacy.tsx app/(customer)/me/account.tsx app/(customer)/(tabs)/home.tsx src/features/customers/api.ts`

---

### Part 2C — Customer Booking, Self-Exclusion, Public RLS Filters & Conflict Warning

**Files (code):**
- Create: `src/features/account/use-work-conflict.ts`, `src/components/domain/WorkConflictNotice.tsx`
- Modify: `src/lib/errors/domain-errors.ts`
- Modify: `src/features/appointments/lifecycle.ts`
- Modify: `src/features/booking/use-spend-pending-booking.ts`
- Modify: `src/features/professionals/api.ts`
- Modify: `src/features/services/api.ts`
- Modify: `src/features/services/service-offerings.ts`
- Modify: `src/features/services/use-professional-services.ts`
- Modify: `src/features/packages/customer/use-customer-booking-choices.ts`
- Modify: `src/features/packages/BookingSteps.tsx`
- Modify: `src/features/appointments/RescheduleFlow.tsx`
- Modify: `src/features/shops/ShopProfileView.tsx`
- Modify: `app/(customer)/_layout.tsx`
- Modify: `app/(customer)/(tabs)/appointments.tsx`
- Modify: `app/(customer)/(tabs)/book/professional.tsx`
- Modify: `app/(customer)/(tabs)/book/review.tsx`
- Modify: `app/(customer)/reschedule.tsx`
- Modify: `app/(customer)/me/recurrence.tsx`

**Files (tests — owned exclusively by 2C):**
- Modify: `tests/integration/lifecycle.test.ts`, `tests/unit/book-review-visitor.test.ts`, `tests/unit/public-professionals.test.ts`, `tests/unit/services-api.test.ts`, `tests/unit/service-offerings.test.ts`, `tests/unit/services-hooks.test.ts`, `tests/unit/staff-override-api.test.ts`, `tests/unit/professional-agenda-booking.test.ts`
- Create: `tests/unit/work-conflict.test.ts`, `tests/unit/book-self-exclusion.test.ts`

**Tasks:**

- [ ] **Step 1 (2C-1): `SELF_BOOKING_NOT_ALLOWED` + `p_as_customer` (0.7, 0.8)**
  - RED: Update `tests/integration/lifecycle.test.ts` (verify `cancelAppointment(s, id, true)` sends `p_as_customer: true`; `cancelAppointment(s, id)` omits it; same for `rescheduleAppointment`). Add `P0073` → `SELF_BOOKING_NOT_ALLOWED` expectation. Verify `staff-override-api.test.ts` and `professional-agenda-booking.test.ts` still pass (panel calls omit `p_as_customer`).
  - Verify RED.
  - GREEN: Add `"SELF_BOOKING_NOT_ALLOWED"` and `case "P0073":` to `src/lib/errors/domain-errors.ts`. Update `lifecycle.ts` (Contract §10). Pass `true` as `asCustomer` in `app/(customer)/(tabs)/appointments.tsx:89` and `app/(customer)/reschedule.tsx:56`.
  - Verify GREEN.

- [ ] **Step 2 (2C-2): Public catalog filters against owner RLS**
  - Why: When an owner views their own shop's customer screens, `professionals_select_owner_all`, `services_select_owner_all`, and `professional_services_select_owner_all` return inactive/archived rows.
  - RED: Update `public-professionals.test.ts` (expects `.eq("active", true)` and `.is("archived_at", null)`), `services-api.test.ts` (`listPublicServices` filters `.eq("active", true)`; `listOwnerServices` does NOT), `service-offerings.test.ts` and `services-hooks.test.ts` (expect `.eq("active", true)`).
  - Verify RED.
  - GREEN: Apply those filters in `professionals/api.ts`, `services/api.ts` (split `listOwnerServices` from `listPublicServices`), `service-offerings.ts`, `use-professional-services.ts`, and `use-customer-booking-choices.ts` (also check `row.active`).
  - Verify GREEN.

- [ ] **Step 3 (2C-3): Customer gates + self-exclusion in pickers (0.1, 0.5, 0.6, 0.7)**
  - RED: Create `tests/unit/book-self-exclusion.test.ts` asserting `workPlace.data.professionalId` is excluded from: `book/professional.tsx`, `me/recurrence.tsx`, `use-customer-booking-choices.ts`, and non-pressable (`onPress === undefined`) while still visible on `ShopProfileView.tsx`. Update `book-review-visitor.test.ts`: signed-in `owner` and `professional` can restore notes, submit booking, and see `RecordsFoundNotice`.
  - Verify RED.
  - GREEN: Remove `role === "customer"` guards in `app/(customer)/_layout.tsx` (`Boolean(profile)` for push registration + `claimMyRecords`), `use-spend-pending-booking.ts` (`Boolean(profile)`), and `book/review.tsx` (`Boolean(session && profile)`). Filter out `professional.id === myProId` **before** computing `matching`/`noMatch` in `book/professional.tsx` (so self never reappears in fallback), and exclude `myProId` in `me/recurrence.tsx` and `use-customer-booking-choices.ts`. In `ShopProfileView.tsx`, pass `onPress={undefined}` for the caller's own card (keeps card visible on public "Equipe"!).
  - Verify GREEN.

- [ ] **Step 4 (2C-4): Non-blocking cross-business conflict warning (0.10)**
  - RED: Create `tests/unit/work-conflict.test.ts`: `useWorkConflict` is disabled when `professionalId === null` (zero RPC calls for plain customers/non-serving owners); calls `my_work_conflict` with `[startsAt, startsAt + durationMinutes]` when serving; `WorkConflictNotice` renders `title` + formatted `end` time and leaves Confirm button **enabled** on `book/review.tsx`, `RescheduleFlow.tsx` (via optional `warning?: ReactNode` slot used by `app/(customer)/reschedule.tsx`), `BookingSteps.tsx` (via optional `reviewWarning?: ReactNode` when `!staff`), and `me/recurrence.tsx` (review step, first occurrence).
  - Verify RED.
  - GREEN: Create `src/features/account/use-work-conflict.ts` and `src/components/domain/WorkConflictNotice.tsx`. Wire into all 4 customer review steps above.
  - Verify GREEN.

**Proof commands (2C):**
- `npx jest --maxWorkers=2 tests/integration/lifecycle.test.ts tests/unit/book-review-visitor.test.ts tests/unit/public-professionals.test.ts tests/unit/services-api.test.ts tests/unit/service-offerings.test.ts tests/unit/services-hooks.test.ts tests/unit/staff-override-api.test.ts tests/unit/professional-agenda-booking.test.ts tests/unit/work-conflict.test.ts tests/unit/book-self-exclusion.test.ts`
- `npx eslint src/lib/errors/domain-errors.ts src/features/account/use-work-conflict.ts src/components/domain/WorkConflictNotice.tsx src/features/appointments/lifecycle.ts src/features/booking/use-spend-pending-booking.ts src/features/professionals/api.ts src/features/services/api.ts src/features/services/service-offerings.ts src/features/services/use-professional-services.ts src/features/packages/customer/use-customer-booking-choices.ts src/features/packages/BookingSteps.tsx src/features/appointments/RescheduleFlow.tsx src/features/shops/ShopProfileView.tsx app/(customer)/_layout.tsx app/(customer)/(tabs)/appointments.tsx app/(customer)/(tabs)/book/professional.tsx app/(customer)/(tabs)/book/review.tsx app/(customer)/reschedule.tsx app/(customer)/me/recurrence.tsx`

---

### Part 2D — Notifications Audience Split & Own-Record Hide in Panel

**Files (code):**
- Modify: `src/features/notifications/inbox-api.ts`
- Modify: `src/features/notifications/inbox-route.ts`
- Modify: `src/features/notifications/use-unread.ts`
- Modify: `src/features/notifications/NotificationsScreen.tsx`
- Modify: `src/features/notifications/RecordsFoundNotice.tsx`
- Modify: `src/components/domain/NotificationBell.tsx`
- Modify: `app/(owner)/owner-notifications.tsx`
- Modify: `app/(professional)/professional-notifications.tsx`
- Modify: `app/(customer)/notifications.tsx`
- Modify: `app/(owner)/customers.tsx`

**Files (tests — owned exclusively by 2D):**
- Modify: `tests/unit/inbox.test.ts`, `tests/unit/use-unread.test.ts`, `tests/unit/notifications-delete.test.ts`, `tests/unit/notifications-no-shop.test.ts`, `tests/unit/notifications-origin.test.ts`, `tests/unit/zenc-links-customer.test.ts`, `tests/unit/payout-inbox.test.ts`, `tests/unit/owner-clients-list.test.ts`
- Create: `tests/unit/dual-role-notifications.test.ts`, `tests/unit/customer-own-record-filter.test.ts`

**Tasks:**

- [ ] **Step 1 (2D-1): `inbox-api.ts` + `inbox-route.ts` (0.11, D6)**
  - RED: Update `inbox.test.ts`, `notifications-delete.test.ts`, `zenc-links-customer.test.ts`, `payout-inbox.test.ts`: `listNotifications` filters `.eq("audience", audience)` (and `.eq("shop_id", shopId)` only when `audience === "work"` and `shopId`); `countUnread`, `markRead`, `deleteNotifications` pass `p_audience`; `routeAudience` returns `"work"` for `(owner)`/`(professional)` and work paths, `"personal"` otherwise.
  - Verify RED.
  - GREEN: Implement Contract §9 in `inbox-api.ts` and `routeAudience` in `inbox-route.ts` (keep `inboxRoute` & `notificationsPath` signatures intact).
  - Verify GREEN.

- [ ] **Step 2 (2D-2): `useUnreadCount` + `NotificationBell` + `NotificationsScreen` + `RecordsFoundNotice` (0.6, 0.11)**
  - RED: Create `tests/unit/dual-role-notifications.test.ts`: owner on `/agenda` gets `audience="work"` badge & opens `/owner-notifications`; owner on `/home` or `/business` gets `audience="personal"` badge & opens `/notifications`; `notifications-unread` query keys differ between work and personal at the **same shop**; `RecordsFoundNotice` runs for signed-in staff too with `audience="personal"`. Update `use-unread.test.ts`, `notifications-no-shop.test.ts`, `notifications-origin.test.ts` for `p_audience` and props.
  - Verify RED.
  - GREEN: Update `use-unread.ts` (derive `audience = routeAudience(pathname)`, `shopId = audience === "work" ? current : null`, key `["notifications-unread", profile?.userId, audience, shopId]`), `NotificationBell.tsx` (use `audience === "work" ? notificationsPath(profile.role === "professional" ? "professional" : "owner") : "/notifications"`), `NotificationsScreen.tsx` (accept `{ audience = "personal", role = "customer" }`, reuse `notifications.empty` per D6, pass `audience` to list/markRead/delete, key `["notifications", profile?.userId, audience, shopId]`), the 3 wrapper files (`owner-notifications.tsx`, `professional-notifications.tsx`, `notifications.tsx`), and `RecordsFoundNotice.tsx` (`enabled: Boolean(profile)`, `audience = "personal"`).
  - Verify GREEN.

- [ ] **Step 3 (2D-3): Hide owner's own customer record from `/customers` (0.9)**
  - RED: Create `tests/unit/customer-own-record-filter.test.ts` and update `owner-clients-list.test.ts`: `app/(owner)/customers.tsx` excludes `customer.userId === session.user.id` so owner never sees or taps their own record (which returns `P0007` from `get_owner_customer`).
  - Verify RED.
  - GREEN: Filter out `customer.userId === userId` in `shown` memo of `app/(owner)/customers.tsx`.
  - Verify GREEN.

**Proof commands (2D):**
- `npx jest --maxWorkers=2 tests/unit/inbox.test.ts tests/unit/use-unread.test.ts tests/unit/notifications-delete.test.ts tests/unit/notifications-no-shop.test.ts tests/unit/notifications-origin.test.ts tests/unit/zenc-links-customer.test.ts tests/unit/payout-inbox.test.ts tests/unit/owner-clients-list.test.ts tests/unit/dual-role-notifications.test.ts tests/unit/customer-own-record-filter.test.ts`
- `npx eslint src/features/notifications/inbox-api.ts src/features/notifications/inbox-route.ts src/features/notifications/use-unread.ts src/features/notifications/NotificationsScreen.tsx src/features/notifications/RecordsFoundNotice.tsx src/components/domain/NotificationBell.tsx app/(owner)/owner-notifications.tsx app/(professional)/professional-notifications.tsx app/(customer)/notifications.tsx app/(owner)/customers.tsx`

---

### Part 2E — Integration, Locales & E2E (alone, AFTER joining 2A–2D)

**Files:**
- Modify: `src/i18n/locales/pt.ts`, `src/i18n/locales/en.ts`, `src/i18n/locales/es.ts`
- Modify (cross-part tests): `tests/integration/shop-scoped-lists.test.ts`, `tests/unit/zenc-screens-more.test.ts`, `tests/unit/team-invite.test.ts`
- Modify (E2E mocks): `tests/e2e/fixtures.ts` (mock `POST /rest/v1/rpc/get_my_work_place` alongside `get_my_shop`, returning `[{ professional_id: null, role: "owner", shop_id: staffShop.id, shop_name: staffShop.name, slug: staffShop.slug }]` or `[]` when `staffShop` is null)
- Modify (E2E specs): `tests/e2e/app-band.web.spec.ts`, `tests/e2e/universal-band-layout.web.spec.ts`, `tests/e2e/owner-profile.web.spec.ts`, `tests/e2e/professional-profile.web.spec.ts`, `tests/e2e/hub.web.spec.ts`, `tests/e2e/multi-shop.web.spec.ts`, `tests/e2e/notifications.web.spec.ts`, `tests/e2e/owner-setup.web.spec.ts`, `tests/e2e/owner-setup-return.web.spec.ts`, `tests/e2e/owner-own-agenda.web.spec.ts`, `tests/e2e/universal-band-notifications-origin.web.spec.ts`, `tests/e2e/hub-return.web.spec.ts`, `tests/e2e/back-navigation.web.spec.ts`, `tests/e2e/notifications-clear.web.spec.ts`, `tests/e2e/zenc-screens.web.spec.ts`, `tests/e2e/web-push.web.spec.ts`, `tests/e2e/visitor.web.spec.ts`, `tests/e2e/universal-band-booking-resume.web.spec.ts`
- Create: `tests/e2e/dual-role.web.spec.ts`

**Tasks:**

- [ ] **Step 1 (2E-1): Locales (`pt`/`en`/`es`)** — add every key from Contract §12 (and update `team.invite.acceptBody` & `team.invite.warningBody`). Run `npx jest --maxWorkers=2 tests/unit/locale-parity.test.ts tests/unit/no-hardcoded-text.test.ts tests/unit/route-collisions.test.ts tests/unit/route-parents-coverage.test.ts tests/unit/universal-band.test.ts`.
- [ ] **Step 2 (2E-2): Cross-part tests** — update `tests/integration/shop-scoped-lists.test.ts` (`listMyCustomers` optional `userId`, `listNotifications` `eq("audience", ...)`, `countUnread`/`markRead`/`deleteNotifications` `p_audience`), `tests/unit/zenc-screens-more.test.ts` (`p_audience: "personal"`), and `tests/unit/team-invite.test.ts` (updated `acceptBody`/`warningBody` strings). Verify GREEN.
- [ ] **Step 3 (2E-3): Playwright mocks & `dual-role.web.spec.ts`** — update `tests/e2e/fixtures.ts` to answer `get_my_work_place` (keeps ~50 specs green); update the listed specs that check `logoLink`, `p_audience`, top menu rows, phone input, or `get_my_shop`; write `tests/e2e/dual-role.web.spec.ts` covering: hub "Meu trabalho" card; owner/pro "Agendar para mim" & "Ver meu estabelecimento"; booking at own shop hides self; arrow from `/business` returns to `/settings` or `/my-profile`; pending-booking sign-in resume at another business; non-blocking conflict warning; personal vs work bell split; staff saving private phone in "Meus dados".
- [ ] **Step 4 (2E-4): Full verification** — run:
  - `npx tsc --noEmit`
  - `npx eslint app src tests`
  - `npx jest --maxWorkers=2`
  *(Orchestrator runs Playwright and pgTAP after PR 1 + PR 2 join.)*

---

## Must NOT Change

- `get_my_shop()` DB RPC (kept for old running clients).
- `canLeaveBusiness()` (`Platform.OS === "web"`) — native stays single-business (0.13).
- `ShopThemeProvider` (theme stays bound to the host slug).
- `app/(owner)/_layout.tsx` push registration and `app/(professional)/_layout.tsx` work guard.
- `app/(customer)/me/packages.tsx` & `listMyAppointments` RLS semantics (personal rows only, no shop-wide leakage).
- `src/features/customers/CustomerRecordView.tsx` (`noteSlot` still professional-only).
- `src/features/hub/account-panel.ts` (wide-screen `/me/*` panel works unchanged for staff).
- `src/components/domain/ErrorRetry.tsx` (`queryKey[0] !== "notifications-unread"` predicate still matches).
- `appointments.notes` direct SELECT policy (deferred to its own PR per D5).
- No mode switch, cookie, or `?from=panel` query parameter.

## Orchestrator Manual Checklist

1. Sign in as owner at `own` → `/agenda` opens, no arrow on main tabs, ZENC logo opens hub on web.
2. On hub → "Meu trabalho" shows business name + `owner.roles.*`, opens panel; open another business → title is its name, customer tabs, Perfil shows "Meu trabalho".
3. Start booking on another business signed out → sign in as owner/pro → lands on exact review step; overlapping a work booking shows warning and Confirm stays enabled.
4. Owner Conta / pro Perfil → "Ver meu estabelecimento" → `/business` → book with colleague (self absent from list) → arrow returns to `/settings` or `/my-profile` (D2).
5. Cancel a personal booking at own business as colleague → personal bell (hub/other/own customer side) vs work bell (panel) each show only their own row.
6. Confirm reminder email for staff personal booking contains "Ver meus agendamentos".
7. Add/change phone in staff "Meus dados" → verify public card has no phone, duplicate returns `PHONE_TAKEN`, and staff can book cleanly elsewhere.
8. Confirm `/customers` hides owner's own record and direct `get_owner_customer`/`get_my_customer`/`set_my_customer_note` fail with `P0007`.
9. Hosted dev site (`?shop=`): verify redirecting from `/agenda?shop=other&date=...` to own shop strips `shop=other` and opens `/agenda?date=...&shop=own`.
10. Native dev build: stays locked to single shop (no hub link, no "Agendar para mim").

## Doubts

- **Owner still in setup (`setupPending = true`) on `own`:** `app/(owner)/settings.tsx` hides "Ver meu estabelecimento" while `setupPending` is true, and `book_appointment` refuses `P0044 SHOP_NOT_READY`. Confirm whether "Agendar para mim" should remain visible during setup (plan keeps it visible so an owner setting up can still browse the hub).
- **`app/(owner)/owner-profile/account.tsx` & `updateMyStaffProfile`:** Switching owner save to `updateMyProfile` leaves `updateMyStaffProfile` unused in `app/` (kept for `staff-profile.test.ts`). Remove in a later cleanup PR once old clients are gone.
- **`list_owner_customers` / `app/(owner)/customers.tsx` for `partner`:** Partners who serve can see colleagues' customer records they served; `app/(owner)/customers.tsx` filters out `customer.userId === session.user.id` for both owners and partners.
- **Role label casing on `MyWorkCard`:** `owner.roles.owner` is lowercase (`"dono"`) in `pt.ts` today; `MyWorkCard` renders it with CSS capitalization (`capitalize` or `uppercase` matching `settings.tsx:42`).
