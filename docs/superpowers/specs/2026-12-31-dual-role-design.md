# Dual-Role Accounts (Staff as Customers) — Design Spec

Status: Draft for review · Scope: Web + DB + Edge Functions (native keeps single-business lock per 0.13) · Migrations: `0125+` · PRs: 2

All paths are repo-relative. Live database references point to `.review-tmp/functions.sql`, `.review-tmp/policies.txt`, and `.review-tmp/triggers.txt` (trusted over older migrations).

---

## 0. Product Owner Decisions (wins over everything)

- **0.1** Owners, partners, and professionals use Zenc like any customer, with the **same account**: they browse the hub, open any business, book, reschedule, cancel, and use packages and plans, both elsewhere and at the business where they work. **No mode switch**: the **address** decides. At the address of their own business: the panel, as today. On the hub and at any other business: a regular customer.
- **0.2** `zencpro.app` opens the hub for staff too, with a card **"Meu trabalho"** under the search: the business's name and the person's role, which opens the panel. Customers who are not staff see no card.
- **0.3** Owner's Conta and professional's Perfil get two rows on top: **"Agendar para mim"** (opens the hub) and **"Ver meu estabelecimento"** (the public page of their own business, as the customer sees it; from there they book where they work). The ZENC logo of the band leads to the hub for staff too, on the web. The arrow still does not show on the staff's main tabs.
- **0.4** Viewing their own business as a customer, the band's arrow returns to the panel, not to the hub. At another business everything uses the customer's screens, and their Perfil has **"Meu trabalho"** too. No text says "another business": the title is the business's own name, as today.
- **0.5** Signing in: at the business's address, the panel; on the hub, the hub; in the middle of a booking elsewhere, the same step (as `pending-booking` does for a customer).
- **0.6** One personal agenda, with the bookings of every business. Joining or leaving a team loses nothing on the customer side. (Today anyone who accepts an invite can no longer see or cancel their own bookings: that ends.)
- **0.7** Nobody books with themself: at their own business the person is not in the list of professionals when booking as a customer (enforced in the database too).
- **0.8** Booking as a customer at one's own business follows the customer's rules (one booking a day, 90 minutes to cancel or move, booking window, online booking off), including for the owner. Actions performed as staff in the panel keep the staff's rules.
- **0.9** A person never sees, as a customer or as staff, notes the business wrote about them; and never edits their own record as if it were a client's.
- **0.10** When someone who serves books elsewhere at the time of an appointment they serve, the app warns and lets them continue.
- **0.11** Notifications: work and personal notifications are separated. In the panel: work notifications. On the hub and at other businesses: personal notifications.
- **0.12** Staff can provide a phone in "Meus dados": they need it as customers. It stays private, and is not shown on their public card.
- **0.13** **Out of scope**: one account working in two businesses; the installed native app leaving its single business; Google; WhatsApp; a general review of notifications.

---

## Orchestrator's rulings (after the review; they win over sections a to l, section 0 wins over them)

D1. **Business agreement only at the own address.** With `atOwnShop` inside `useSetupPending`, an owner still in the setup would be asked for the business agreement on the hub and at other businesses (`usePendingLegal(!setupPending)`, `app/_layout.tsx:52`). `requiredKinds` asks for `business` only when `atOwnShop && !setupPending`. Terms and privacy are asked everywhere.
D2. **The arrow of the own business seen as a customer goes to the tab where the row lives**, `/settings` (owner) or `/my-profile` (professional), always. No `from=panel`. Open question 1 is closed.
D3. **Work or personal is decided in ONE place of the database:** a function `notification_audience(kind)` used by a trigger for every kind; only the two kinds that serve both (`appointment_cancelled`, `appointment_rescheduled`) are given by who creates them. A test lists every kind that exists and fails for one that is not classified.
D4. **Functions that are dropped and made again lose their grants:** each migration grants and revokes again, exactly as before, and a test proves it (`anon` and `authenticated`), for the old and the new way of calling.
D5. **What staff write on a booking** can be read today by the customer through the API, not on any screen (`authenticated` may select `appointments.notes`). It is not born here and it concerns every customer, so it gets its own small pull request, right after this block: the note of the staff in a column that customers cannot read. PR 1 only stops exporting it. Open question 4 is closed.
D6. The words for the roles are the ones the app already uses (`owner.roles.*`): no second set of keys. No new empty texts for notifications: `notifications.empty` serves.
D7. Open questions 2, 3, 5 and 6: as recommended.
D8. Sentences in the tables that think aloud ("Wait:", "No,") are not decisions: the "After" column and these rulings are.

---

## a) Source of Truth: `profiles.role`

**Recommendation:** Keep `profiles.role` (`owner` | `professional` | `customer`, created in `supabase/migrations/0002_enums_and_helpers.sql:1`) strictly as **"what this person is at work"** (kept in sync by `create_shop`, `accept_team_invite`, `promote_professional_to_partner`, `demote_partner`, `expel_partner`, `remove_staff_access`, and `invite-professional`). **Never** read `profiles.role` to answer "can this person be a customer?" or "is this notification/action personal?". For business-scoped authorization, continue using `is_shop_owner(shop_id)` (`.review-tmp/functions.sql:3766`), `is_shop_professional(shop_id)` (`.review-tmp/functions.sql:3777`), and `is_own_professional(professional_id)` (`.review-tmp/functions.sql:3724`).

To avoid exposing `professionals.user_id` (not granted to `anon`/`authenticated`; `supabase/migrations/0005_professionals.sql:17`, `0047_public_professional_avatar.sql:2`) and to serve 0.2, 0.4, 0.7, and 0.10 in one cached call, add a read-only RPC **`get_my_work_place()`** returning 0 or 1 row: `(shop_id uuid, slug text, shop_name text, role text, professional_id uuid)` where `role` is `'owner'` if `shops.owner_user_id = auth.uid()`, `'partner'` for another row in `shop_members`, else `'professional'` if active non-archived in `professionals`, and `professional_id` is the caller's active `professionals.id` in that shop if any (including an owner/partner who serves as a professional). Leave `get_my_shop()` (`.review-tmp/functions.sql:3138`) unchanged so running old clients keep working.

### Every place that reads `profiles.role`

#### Database (`.review-tmp/functions.sql`)

| Function / Trigger | Line | Today | After | Why |
|---|---|---|---|---|
| `account_by_contact` | `:97` | Filters `p.role = 'customer'` | Drop `p.role = 'customer'` | 0.6/0.12: staff booking elsewhere must match their Zenc account by confirmed email or phone (returns only UUID internally; callers return `partial_name`, never work info) |
| `claim_my_records` | `:933` | Throws `42501` if `role <> 'customer'` | Check only `actor is null` | 0.6: staff claim walk-in customer records on sign-in and phone update (`update_my_profile:8434` already calls it!) |
| `ensure_my_customer` | `:2363` | Throws `42501` if `role <> 'customer'` | Check only `actor is null` | 0.1/0.6: staff need a `customers` row to book at any business (including own) |
| `find_or_create_customer_internal` | `:2674` | Joins `profiles p ... and p.role = 'customer'` | Drop `p.role = 'customer'` | 0.6: business A entering staff B's email links to B's account cleanly (shows only `has_account` / `partial_name`) |
| `link_for_staff` | `:3862, :3866` | Filters `p.role = 'customer'` (email & phone) | Drop `p.role = 'customer'` | 0.6: staff-side booking links walk-in records belonging to someone who works elsewhere |
| `accept_legal_documents` | `:22, :30` | `role = 'owner'` required for `kind = 'business'` | **Keep** | Work-role gate: only owners/partners sign the business agreement |
| `create_shop` | `:1440-1442` | Refuses `role = 'professional'` (+ checks `professionals`, `shops`, `shop_members`) | **Keep** | 0.13: one account cannot work in two businesses |
| `prepare_account_deletion` | `:5825-5826` | Allows `role in ('customer', 'professional')`; blocks owners (`42501`) | **Keep** role check (owners must leave/transfer first); see Section h for checks on both sides | Still protects shops from losing their sole owner; customer checks already run for professionals (lines `:5832-5840`) |
| `claim_notification_batch` | `:953, :990` | Returns `profiles.role::text as recipient_role` | **Keep** column in return signature (additive safety for old worker), stop using it in `dispatch.ts` | Prevents breaking old Edge Function during rollout; Section g switches routing to `event_type` |
| `accept_team_invite`, `demote_partner`, `expel_partner`, `promote_professional_to_partner`, `remove_staff_access` | `:71, :78, :1794, :2503, :6114, :6629` | Write `profiles.role` | **Keep** | Keeps `profiles.role` accurate as the person's work role |
| `export_my_data` | `:2513-2548` | Does not check `role`; exports `profile`, `customers`, `professionals`, `appointments`, `recurrence_series`, `consents`, `notification_tokens` | **Keep** (also strip `appointments.notes` when `source <> 'customer'` per Section e!) | Already exports both work and personal data; note leak fix in Section e |
| `enqueue_notification_reminders` | `:2159-2248` | Does not check `role`; sends push + email reminders to `customers.user_id` | **Keep** (already personal!) | 0.11: reminders are for the recipient's personal bookings |
| `sync_account_to_customers`, `copy_account_to_confirmed_customer`, `update_my_profile`, `set_email_reminders` | `:8209, :1177, :8374, :7490` | Do not check `role` | **Keep** (allow staff to call `update_my_profile` for phone per 0.12) | `update_my_profile` saves `profiles.phone` and triggers `sync_account_to_customers` + `claim_my_records` |
| `notifications_set_shop` | `:5394-5407` | Does not check `role`; guesses `shop_id` from `shop_members`/`professionals` when null | **Fix** (see Section g): only fill from `appointment_id`; never stamp personal `records_found` with work `shop_id` | Prevents personal notices from being misclassified as work |

#### Edge Functions (`supabase/functions/`)

| File | Line | Today | After | Why |
|---|---|---|---|---|
| `dispatch-notifications/dispatch.ts` | `:91` | `asCustomer = row.recipient_role !== "owner" && row.recipient_role !== "professional"` | Always `true` for `appointment.reminder_email` | 0.11/0.6: reminder emails are personal; staff must get the link/button to view/cancel/reschedule |
| `dispatch-notifications/dispatch.ts` | `:106` | `notificationPath(row.event_type, row.recipient_role)` | `notificationPath(row.event_type)` (audience derived from `event_type`) | 0.11: customer push for a staff member must open `/appointments`, not `/agenda` or `/my-agenda` |
| `_shared/notification-path.ts` | `:8-15` | Picks path table by `role` | Map `event_type` directly to path; keep optional ignored 2nd arg during rollout if desired | Same event never belongs to both audiences (`staff.*` vs `appointment.*`, `recurrence.requested` vs `recurrence.accepted`) |
| `invite-professional/handler.ts` | `:235` | Sets `profiles.role` for new invited account | **Keep** | Sets work role |
| `delete-account/index.ts` | `:49` | Calls `prepare_account_deletion` (no role read here) | **Keep** | DB enforces rule |

#### App (`app/` and `src/`)

| File | Line | Today | After | Why |
|---|---|---|---|---|
| `src/features/shops/shop-route.ts` | `:29-39` | Redirects staff to `mySlug` on hub & other shops; returns `{ kind: "bare" }` on hub | Redirect **only** when entering a work route group on wrong host (Section b); allow hub and other shops | 0.1, 0.2, 0.4 |
| `src/features/shops/ShopGate.tsx` | `:56-65` | Computes `staff` and passes to `resolveShopRoute`; hides hub logo link for staff | Pass `isWorkRoute` / `pathname`; keep `logoLink={true}` on web error/not-found for staff too; remove `{ kind: "bare" }` dead screen on web | 0.2, 0.3, 0.4 |
| `src/features/auth/session.ts` | `:86, :104, :113, :118` | Blocks staff from `(customer)`; ignores `pendingBookingHref` for staff; redirects staff out of `(customer)` | Allow any signed-in user in `(customer)`; allow `pendingBookingHref` on any shop; keep work-group (`(owner)`/`(professional)`) checks strictly by work role AND `atOwnShop` | 0.1, 0.4, 0.5 |
| `app/_layout.tsx` | `:49, :63, :73, :85` | Ignores & clears `pendingBooking` when `role !== "customer"` | Remove `role !== "customer"` guard on `waitingForShop`, `pendingBookingHref`, and `clearPendingBooking()` effect | 0.5 |
| `app/index.tsx` | `:23-28` | Hub only if `!profile \|\| role === "customer"`; staff always redirect to panel | On `status === "no-slug"`: render `<HubScreen />` for **everyone**. On a shop host: if `pendingBookingHref` for this shop exists, redirect there; else if `atOwnShop` and `owner`/`professional`, redirect to `/agenda`/`/my-agenda`; else `/home` | 0.1, 0.2, 0.5 |
| `src/features/hub/HubScreen.tsx` | `:50` | `isCustomer = Boolean(session) && profile?.role === "customer"` (gates recents, `PhoneTakenNotice`, `RecordsFoundNotice`) | Use `Boolean(session)` for all three; render "Meu trabalho" card when `workPlace` is non-null | 0.2, 0.6, 0.12 |
| `src/features/shops/my-shop.ts` | `:22` | `enabled: staff` | Call `get_my_work_place()` when `staff` (keep `getMyShop` for compat or delegate) | Supplies `shopId`, `slug`, `shopName`, `role`, `professionalId` |
| `src/features/setup/use-setup-pending.ts` | `:9` | `profile?.role === "owner" && shop?.ready === false` | Add `atOwnShop`: `owner && atOwnShop && shop?.ready === false` | Prevents false setup/business-agreement gate when owner visits another business |
| `src/features/legal/use-pending-legal.ts` | `:26` | Passes `profile.role` to `requiredKinds` | **Keep** (with fixed `setupPending`, owner accepts `business` agreement once) | Legal rule stays tied to work role |
| `src/components/domain/AppBand.tsx` | `:93` | `showHubLink = canLeaveBusiness() && (isVisitor \|\| profile?.role === "customer")` | On web, logo always links to hub (`canLeaveBusiness() && logoLink`). Left arrow: on staff main tabs -> `"none"`; on customer screens at own shop for staff -> `"back"` to panel; on customer screens elsewhere or visitor -> `"hub"` | 0.3, 0.4 |
| `src/components/domain/NotificationBell.tsx` | `:27` | `notificationsPath(profile.role ?? "customer")` | Derive audience from current route group (`(owner)`/`(professional)` -> work; else personal `/notifications`) | 0.11 |
| `src/features/notifications/use-unread.ts` | `:11` | `everywhere = profile?.role === "customer"` | `audience = isWorkRoute ? "work" : "personal"`; `shopId = audience === "work" ? current : null` | 0.11 |
| `src/features/notifications/NotificationsScreen.tsx` | `:49, :87-89, :109, :144` | Uses `profile.role` for scope, mark-read, delete, route, subtitle | Derive `audience` from route group (`(owner)` -> owner/work, `(professional)` -> professional/work, `(customer)` -> customer/personal) | 0.11 |
| `src/features/notifications/RecordsFoundNotice.tsx` | `:16` | `enabled: profile?.role === "customer"` | `enabled: Boolean(profile)` (passes `audience: "personal"`) | 0.6, 0.11 |
| `app/(customer)/_layout.tsx` | `:28, :32` | `usePushRegistration` and `claimMyRecords` gated on `profile?.role === "customer"` | Gate both on `Boolean(profile)` | 0.6, 0.11 |
| `app/(owner)/_layout.tsx` | `:32` | `usePushRegistration(profile?.role === "owner")` | **Keep** (work panel registers push for owner) | Same push token receives both audiences |
| `app/(professional)/_layout.tsx` | `:39` | `getMyProfessionalProfile` gated on `profile?.role === "professional"` | **Keep** (work layout guard) | Unchanged |
| `src/features/booking/use-spend-pending-booking.ts` | `:11` | Clears pending booking only if `profile?.role === "customer"` | Clear whenever `Boolean(profile)` | 0.5 |
| `app/(customer)/(tabs)/book/review.tsx` | `:94, :127, :237` | Guards clear/submit/`RecordsFoundNotice` on `profile?.role === "customer"` | Guard on `Boolean(session && profile)` (and `shopId`) | 0.1, 0.5, 0.6 |
| `src/features/appointments/ProfessionalAgenda.tsx` | `:229` | `profile?.role === "owner"` for `shouldAskPackagePaid` | **Keep** (panel-only) | Work permission |
| `app/(owner)/settings.tsx` | `:42` | Role label on Conta screen | **Keep**, add top rows "Agendar para mim" + "Ver meu estabelecimento" | 0.3 |
| `app/(professional)/my-profile/index.tsx` | `:39` | Role label on Perfil screen | **Keep**, add top rows "Agendar para mim" + "Ver meu estabelecimento" | 0.3 |
| `app/(owner)/owner-profile/account.tsx` & `app/(professional)/my-profile/account.tsx` | `:21`, `:32` | Owner calls `updateMyStaffProfile` (no phone); pro calls `updateMyProfessionalProfile` (bio/avatar only); `AccountDetailsScreen.tsx:121-251` hides `PhoneInput` unless `role === "customer"` | Show `PhoneInput` + `profile.account.phonePrivateHint` for staff too; owner saves via `update_my_profile`; pro saves `phone` via `update_my_profile` (passing stored `fullName`/`nickname` when changed) and `bio` via `update_my_professional_profile`. `professionals` has no `phone` column, so it never appears on their public card. | 0.12 |
| `src/features/auth/api.ts` | `:35` | Maps `row.role` to `Profile.role` | **Keep** | Needed for work-panel checks |

---

## b) Routing & Navigation

**Path disjointness check:** Verified from `find app -type f`: every route in `(customer)`, `(owner)`, `(professional)`, and `(auth)` is strictly disjoint (zero collisions):
- `(customer)`: `/home`, `/appointments`, `/profile`, `/book`, `/book/{category,date,professional,review,service,time}`, `/business`, `/notifications`, `/reschedule`, `/me`, `/me/{about,account,language,package,package-book,package-request,packages,privacy,recurrence,security,security/password,settings}`.
- `(owner)`: `/agenda`, `/appearance`, `/appointment-form`, `/book-type`, `/conflict-reschedule`, `/customer-detail`, `/customer-form`, `/customers`, `/language`, `/manage`, `/monthly-customers`, `/my-professional-agenda`, `/owner-move-appointment`, `/owner-notifications`, `/package-{book,detail,form,sell}`, `/packages`, `/payouts`, `/professional-{new,profile}`, `/professionals`, `/recurrence-{conflicts,manual,plan-form,plans}`, `/revenue`, `/schedule`, `/service-{categories,form}`, `/services`, `/settings`, `/setup`, `/shop`, `/shop-link`, `/shop-profile`, `/owner-profile/{about,account,privacy,security,security/password,settings}`.
- `(professional)`: `/earnings`, `/move-appointment`, `/my-agenda`, `/professional-{book,book-type,notifications,package-book,package-detail,package-sell,recurrence-manual}`, `/clients`, `/clients/[id]`, `/clients/new`, `/my-profile`, `/my-profile/{about,account,availability,compensation,language,privacy,recurrence,security,security/password,services,settings,shop-link}`.
- Shared top-level: `/`, `/accept-terms`, `/contrato`, `/invite`, `/legal`, `/privacidade`, `/reset-password`, `/termos`.

**Recommendation:** At a staff member's own address, **the pathname itself** (whether its route group is `(customer)` vs `(owner)`/`(professional)`) decides whether the screen is customer-side or work-side. No extra query flag, cookie, or local state needed.

### Routing matrix (who × where → what opens)

| Who | Hub (`zencpro.app/`) | Own address (`own.zencpro.app/`) | Other business (`other.zencpro.app/`) | Own address customer path (`/business`, `/home`, `/book/*`, `/appointments`, `/profile`, `/reschedule`, `/notifications`, `/me/*`) | Unknown slug (`nope.zencpro.app`) | Closed business (`ready = false`) | Native app (fixed `devSlug`) |
|---|---|---|---|---|---|---|---|
| Visitor (signed out) | Hub (no card) | `/home` (`ShopProfileView mode="visitor"`) | `/home` (`ShopProfileView`) | Customer visitor routes allowed; private routes -> `/login` | `not-found` (hub logo on web) | `coming-soon` (`staff-login` + legal + `/invite`) | Configured shop visitor `/home` |
| Plain customer | Hub (no card) | `/home` (signed-in customer) | `/home` (signed-in customer) | Customer screens; work paths (`(owner)`/`(professional)`) -> `/` -> `/home` | `not-found` (hub logo on web) | `coming-soon` (`sign-out` + legal + `/invite`) | Configured shop customer `/home` |
| Owner / Partner | Hub + **"Meu trabalho"** card (links to `own.zencpro.app/`) | Panel (`/agenda`, or `/setup` if not ready); `pendingBooking` for `own` wins | Customer `/home`; Perfil (`/profile`) shows **"Meu trabalho"**; work paths redirect to `own` host preserving path+query | Customer screens; band arrow -> panel (`/agenda`, or `/settings` if `?from=panel` on `/business`); logo -> hub (web); bell = personal | `not-found` (hub logo on web) | Own: panel `/setup`. Other: `coming-soon` (`sign-out` + legal + `/invite`) | Configured shop: if own -> panel (and `/business` via row, no hub link); if other -> customer (no hub link) |
| Professional | Hub + **"Meu trabalho"** card (links to `own.zencpro.app/`) | Panel (`/my-agenda`); `pendingBooking` for `own` wins | Customer `/home`; Perfil (`/profile`) shows **"Meu trabalho"**; work paths redirect to `own` host preserving path+query | Customer screens; band arrow -> panel (`/my-agenda`, or `/my-profile` if `?from=panel` on `/business`); logo -> hub (web); bell = personal | `not-found` (hub logo on web) | Own: `coming-soon` unless `staffEntry` (only owner opens setup; same as today). Other: `coming-soon` | Configured shop: if own -> panel (no hub link); if other -> customer (no hub link) |

**Bare address:** Same as Hub on web (`status === "no-slug"`). Native with no `devSlug` still shows `ShopGate` `bare` message (`src/features/shops/ShopGate.tsx:83-85`) because native holds one business (0.13).

### Specific routing cases

- **Signed-in owner still in setup (`setupPending = true`):** `useSetupPending()` (`src/features/setup/use-setup-pending.ts:9`) must check `atOwnShop && profile?.role === "owner" && shop?.ready === false`. On `own`: `resolveAuthRedirect` keeps panel roots -> `/setup`. On hub: opens hub with "Meu trabalho" card (opens `own` -> `/setup`). On `other`: customer freely (no forced `business` legal gate). On `own`'s Conta, hide "Ver meu estabelecimento" while `setupPending` (and `book_appointment` already refuses `P0044 SHOP_NOT_READY`, `.review-tmp/functions.sql:291-296`).
- **Signing in (0.5):**
  1. On `/login` from `other` (or `own`) after tapping "Entrar para confirmar" on a booking step: `pendingBookingHref` matches `shop.id`, so `resolveAuthRedirect` and `app/index.tsx` send **any role** straight back to that exact step (same as a customer today).
  2. On `/login` on hub (no shop): `resolveAuthRedirect` returns `/`, which renders `<HubScreen />` for any role.
  3. On `/login` at `own` (no pending booking for `own`): `/` redirects owner -> `/agenda`, professional -> `/my-agenda`.
  4. On `/login` at `other` (no pending booking): `/` redirects **any role** -> `/home`.
  5. Note: `resolveAuthRedirect` receives `isOwnShop` (boolean, true when `mySlug && currentSlug && mySlug === currentSlug`). Work groups `(owner)`/`(professional)` return `null` only when `profileRole === requiredRole && isOwnShop`; otherwise redirect to `/` (or `ShopGate` redirects to `mySlug` on web).
- **Notification or email link at the wrong address:**
  - *Customer link for staff at own address* (e.g. `own.zencpro.app/appointments` or `/me/recurrence`): allowed directly on customer side (no redirect to panel).
  - *Customer link for staff at another business* (e.g. `other.zencpro.app/appointments`): allowed directly on customer side.
  - *Work link opened on hub or another business* (e.g. `other.zencpro.app/agenda?date=2026-12-31&open=123`): `ShopGate` checks `isWorkPath(pathname)` and redirects via `shopUrl(mySlug, shopBaseDomain(), window.location)` **updated** (`src/features/shops/resolve-slug.ts:51-57`) to preserve `pathname + search` for work-link redirects (so the deep link still opens the right appointment!).
  - *Native*: cannot leave its shop (0.13); mismatched work link redirects to `/`.
- **Browser Back & Android Back (`src/lib/navigation/parents.ts`, `src/lib/navigation/use-back.ts`):**
  - `parentOf(pattern, params, { hasShop, ownPanel })`:
    - When `ownPanel` is `"/agenda"` or `"/my-agenda"` (staff viewing own business on customer side):
      - `/business`: `params.from === "panel"` -> `ownPanel === "/agenda" ? "/settings" : "/my-profile"`, else `ownPanel`.
      - `/home`, `/appointments`, `/profile`, `/book`: return `ownPanel` (so both the band arrow and Android Back return to the panel, not the hub and not exiting the app!).
      - Sub-screens (`/book/professional`, `/me/account`, `/reschedule`, `/notifications`, etc.): keep existing customer parents so Back walks up to `/home` / `/profile` / `/appointments`, then one more tap returns to the panel.
    - At another business (`ownPanel` is `null`): unchanged (`ROUTE_PARENTS` as today; `/home`, `/appointments`, `/profile`, `/book` are root routes with hub arrow on web).
  - **Staff main tabs** (`/agenda`, `/revenue`, `/manage`, `/settings`, `/my-agenda`, `/clients`, `/earnings`, `/my-profile`): `left="none"` (no arrow, per 0.3).
  - **`useOpenHub`** (`src/features/shops/use-open-hub.ts:9-17`): unchanged on web; works for staff too because `ShopGate` no longer bounces staff off the hub.
  - **`canLeaveBusiness`** (`src/features/shops/can-leave-business.ts:4`): unchanged (`Platform.OS === "web"`). Native keeps single business (0.13).
  - **AppBand logo** (`src/components/domain/AppBand.tsx:93`): `showLogoLink = canLeaveBusiness() && logoLink` (for staff too, on web!). `showBackToHub = canLeaveBusiness() && !isStaffAtOwnShop` (when `left="hub"` and `isStaffAtOwnShop`, render `left="back"` calling panel return).
- **Two tabs open:**
  - Different origins (`own.zencpro.app` vs `zencpro.app` / `other.zencpro.app`): separate React Query caches and `localStorage`; shared auth cookies. Zero interference.
  - Same origin (`own.zencpro.app/agenda` vs `own.zencpro.app/home`): separate in-memory React Query caches, disjoint URL paths; `pendingBooking` is already scoped by `shopId` (`src/features/booking/pending-booking.ts:14`). On hosted dev worker (single origin with `?shop=`), `sessionStorage` `zenc.shop` is already per-tab!
- **Hub account panel (`src/features/hub/account-panel.ts:4-8`):** Works unchanged for staff on `zencpro.app/me/*` (wide screens open the right-hand panel over the hub).

---

## c) Own Business as a Customer

- **Tabs shown:** The four customer tabs from `app/(customer)/(tabs)/_layout.tsx:19-24` (`Início`, `Agendar`, `Agenda`, `Perfil`), rendered automatically because the path is inside `(customer)/(tabs)`.
- **How the person knows they are on the customer side (without confusing text or mode labels):**
  1. Distinct customer bottom tab bar (`Início` / `Agendar` / `Agenda` / `Perfil` vs staff `Agenda` / `Receita` or `Ganhos` / `Gerenciar` or `Clientes` / `Conta` or `Perfil`).
  2. Band back arrow is visible on top-left (`left="back"`, returning to panel), whereas staff main tabs never have an arrow (0.3).
  3. On `/business`, the title is just the business's own name (0.4); no "customer mode" or "another business" label.
  4. On `/profile` (and `/me` on the hub), the **"Meu trabalho"** row appears at the top (0.2, 0.4), matching the visual cue at every other business.
- **Profile there (`/profile` -> `CustomerProfileMenu.tsx`):** Shows **"Meu trabalho"** row on top (business name + role) that opens the panel (`router.replace(ownPanel)` at own shop; `window.location.assign(shopUrl(...))` on hub/other business). Same row appears on `/me` (hub) and `/profile` (other business).
- **Bell (`NotificationBell.tsx`):** Because the screen is in `(customer)`, shows only **personal** unread count and opens `/notifications` (personal inbox, spanning every business including personal bookings at own business).
- **Theme:** Same shop theme via `ShopThemeProvider` (`src/features/shops/ShopThemeProvider.tsx:22`), because the theme follows the host slug — literally "as the customer sees it" (0.3).

---

## d) Rules 0.7 and 0.8 in the Database

### Rule 0.7 — Nobody books with themself

1. **New error code:** `P0073` / `'SELF_BOOKING_NOT_ALLOWED'` (next unused after `P0072` in `.review-tmp/functions.sql:875`).
2. **`book_appointment_internal`** (`.review-tmp/functions.sql:312-494`): After resolving `target` (line `:388`), add:
   ```sql
   if target_source = 'customer' and exists (
     select 1 from public.professionals b
     where b.id = target.professional_id and b.user_id = target.customer_user_id
   ) then
     raise exception using errcode = 'P0073', message = 'SELF_BOOKING_NOT_ALLOWED';
   end if;
   ```
   Also covers `book_package_item` (`:569`, always sets `booking_source := 'customer'` when `pkg.customer_user_id = actor_id` at `:537-538`) and `request_package` (`:6722`, passes `'customer'`).
3. **`request_recurrence`** (`.review-tmp/functions.sql:6732-6789`): Add the same check against `bs.professional_id` and `auth.uid()` before inserting into `recurrence_requests`.
4. **`reschedule_appointment`**: Cannot change `professional_id`, so self-booking cannot be introduced there.
5. **UI filtering (without exposing `professionals.user_id`):** Filter out `professional.id === workPlace?.professionalId` in all 3 customer pickers:
   - `app/(customer)/(tabs)/book/professional.tsx:42-46`
   - `app/(customer)/me/recurrence.tsx:91-97`
   - `src/features/packages/customer/use-customer-booking-choices.ts:29-34`
   - Also hide/disable the "Agendar" tap on the person's own card in `ShopProfileView.tsx:180-195` (keep card visible in the public "Equipe" section so they see their public page as a customer sees it!).

### Rule 0.8 — Customer rules when acting as a customer at own business

**Recommendation:** Use **`target_source`** for inserts (already trusted and validated per role), and add an optional parameter **`p_as_customer boolean default false`** on `cancel_appointment` and `reschedule_appointment`, plus a transaction-local GUC **`zenc.acting_as = 'customer'`** for the `enforce_self_booking` trigger. Default `false` keeps old running web clients working unchanged during deploy; PR 2 passes `p_as_customer: true` from every `(customer)` screen.

| Function / Trigger | Line | Today | After | How it knows & attacker check |
|---|---|---|---|---|
| `book_appointment_internal` (daily limit) | `:433` | `not (owner_actor or target_source = 'professional')` (exempts owner even with `source = 'customer'`!) | `target_source = 'customer'` | Source is checked strictly (`'owner'` requires `is_shop_owner`, `'professional'` requires `is_own_professional`). Customer cannot spoof staff source (`P0008`). Owner using panel legitimately uses `'owner'`. |
| `book_appointment_internal` (override & free slots) | `:446, :450` | Already checks `target_source` (`'customer'` must use `get_available_slots`, cannot override) | **Keep** | Owner/pro cannot override via `source = 'customer'`. |
| `book_appointment` | `:298` | `link_for_staff` only for `'owner'`/`'professional'` | **Keep** | Safe. |
| `enforce_booking_window` trigger | `:2046-2059` | No staff exemption (enforces window on everyone except `'recurrence'`) | **Keep** | Already enforces booking window on owners, pros, and customers. |
| `enforce_self_booking` trigger | `:2065-2088` | INSERT checks `new.source <> 'customer'`. UPDATE exempts `is_shop_owner` / `is_own_professional`! | On UPDATE, check `coalesce(current_setting('zenc.acting_as', true), '') = 'customer'` **before** exempting `is_shop_owner`/`is_own_professional` | Owner rescheduling as customer while `self_booking_enabled = false` now fails with `P0057 SELF_BOOKING_OFF`. Panel keeps staff exemption. |
| `cancel_appointment` | `:653-709` | Exempts `is_shop_owner` and own `professionals` unconditionally | Add `p_as_customer boolean default false`. If `p_as_customer`, force `staff_actor := false` (requires `customer_user_id = actor_id`, enforces 90-min lock & `link_restricted`). Also **always** ignore `professionals` exemption when `customer_user_id = actor_id`? No — panel cancels keep staff rules (0.8). | Non-staff passing `p_as_customer = false` still get `staff_actor = false` (`P0010` / `P0011`). Owner cancelling from customer UI passes `true` and hits 90-min lock. (Attacker note: an owner calling RPC directly with `false` already has that exact power in the panel, per 0.8.) |
| `reschedule_appointment` | `:6882-7006` | Exempts `is_shop_owner` and own `professionals` unconditionally | Add `p_as_customer boolean default false`. If `p_as_customer`, force `staff_actor := false` and `set_config('zenc.acting_as', 'customer', true)` before updating (`reset` after). Enforces 90-min lock, daily limit, package expiry, `get_available_slots`, no override, and `self_booking_enabled`. | Same attacker analysis as `cancel_appointment`. |
| `book_package_item` | `:537-543` | Picks `'customer'` first when `pkg.customer_user_id = actor_id` | **Keep** (also gains 0.7 & 0.8 via `book_appointment_internal`) | Staff cannot dodge customer rules on their own package. |
| `set_my_appointment_status` | `:7529` | Checks `is_own_professional(target.professional_id)` | Refuse `P0010` if `exists (select 1 from customers c where c.id = target.customer_id and c.user_id = auth.uid())` | Stops marking legacy self-bookings completed/no-show (prevents inflating own commission/payouts). |
| `set_owner_appointment_status` | `:7696` | Checks `is_shop_owner(target.shop_id)` | Keep allowed for owner booking with a *colleague* (see Open Question 2 if owner should be barred from marking their own booking). | Colleague/other partner can always mark it. |
| `set_appointment_price` | `:7437` | Checks `is_shop_owner` or `is_own_professional` | Same as above: refuse self-pricing by professional on legacy self-booking; owner with colleague allowed (see Open Question 2). | Note: there is no discount column today; `service_price_cents_snapshot` is fixed at booking except `price_on_request` (`>= 0`). |

### Commission, discounts, and reports for a team member's booking

- There is no discount field in the schema today; prices come from `service_price_cents_snapshot` (`.review-tmp/functions.sql:417-430`).
- `get_shop_report` (`:3417-3485`), `get_my_professional_report` (`:3073-3135`), and `payout_commission_cents` (`:5633-5641`) count every `completed` appointment equally. So when an owner or teammate books with a colleague at regular price, the colleague earns their normal commission and revenue counts it like any other customer. If a `price_on_request` service is set to `0`, revenue and commission are `0` (already permitted). No schema change needed.

---

## e) Rule 0.9: Notes and Editing Own Record

### Every place that stores, reads, or shows notes

| Location | Source | Today | After |
|---|---|---|---|
| `professional_customer_notes` table | `supabase/migrations/0037_professional_clients.sql:1-12` | No direct grants/policies; read only by `get_my_customer` (`:2974`), written by `set_my_customer_note` (`:7602-7604`) | Refuse `get_my_customer` and `set_my_customer_note` with `P0007 CUSTOMER_UNAVAILABLE` when `customers.user_id = auth.uid()` |
| `customer_phone_history` (`field = 'note'`, `reason = 'merge'`) | `.review-tmp/functions.sql:5279-5282` | No direct grants/policies (`0115_zenc_account.sql:56`) | **Keep** (internal audit only; never returned by any RPC) |
| `appointments.notes` in `AppointmentSheet.tsx:116` | `app/(owner)/agenda.tsx:297`, `ProfessionalAgenda.tsx:372` | Shown to staff in agenda sheet (not shown on customer `AppointmentCard` or `appointments.tsx`) | When `source in ('owner', 'professional')` and `customer.user_id = auth.uid()`, do not expose it via customer RLS or export |
| `appointments.notes` via direct SELECT (`appointments_select_self`) | `.review-tmp/policies.txt:1`, `0014_appointment_lifecycle.sql:1` | **Leak!** A customer (staff or not) can SELECT `appointments.notes` written by staff (`source in ('owner', 'professional')`)! | **Fix** cleanly in `src/features/appointments/api.ts:34` + `revoke select (notes)`? Wait: PostgREST `select=*` would break old clients if revoked! Instead: keep `appointments_select_self`, add a generated/computed helper or stop returning staff notes in `export_my_data` (`:2526-2531`: `case when a.source = 'customer' then to_jsonb(a) else to_jsonb(a) - 'notes' end`), and plan `notes` column separation if strict RLS protection is required (see Open Question 4). Note: in the UI, customer screens never render `notes` after booking. |
| `export_my_data()` | `.review-tmp/functions.sql:2513-2548` | Returns `to_jsonb(a)` including staff-written `notes` | Strip `notes` when `a.source in ('owner', 'professional', 'recurrence')` |
| `src/features/customers/CustomerRecordView.tsx` | `app/(professional)/clients/[id].tsx:47-54` | Only `role === "professional"` renders `noteSlot` | **Keep**; server refuses self-record so `noteSlot` never loads for self |

### What a colleague and an owner see of a teammate's record vs their own

| Viewer | Target record | Can read record? | Can see notes? | Can edit/deactivate? |
|---|---|---|---|---|
| Self (owner or partner) | Own `customers` row (`user_id = auth.uid()`) | **No** in panel (`get_owner_customer` returns `P0007`; hidden from `owner-customers` list & `search_shop_customers` for self). Sees own customer view via `/profile` & `/me/account`. | **No** | **No** — `customers_update_owner` policy tightened to `is_shop_owner(shop_id) and user_id is distinct from (select auth.uid())` |
| Self (professional) | Own `customers` row | **No** (`get_my_customer` returns `P0007`; hidden from `list_my_customers` & `search_shop_customers` for self) | **No** (`set_my_customer_note` returns `P0007`) | **No** |
| Owner / Partner | Another teammate's `customers` row (confirmed) | **Yes** (same as any customer: name, email, phone, stats, history; `guard_customer_account_fields` already prevents editing confirmed account name/email/phone) | No (only the serving professional has `professional_customer_notes`) | Only deactivate/reactivate (account fields locked by `P0067 ACCOUNT_OWNED`) |
| Colleague (professional) | Another teammate's `customers` row they served (`is_my_client`) | **Yes** (same as any customer; `find_customers_by_name` masks phone as `•••• 1234` for non-serving colleagues, `.review-tmp/functions.sql:2599-2603`) | Yes (their own private note about that customer, just like any customer) | Notes only (no record edits) |

---

## f) Rule 0.10: Cross-Business Conflict Warning

- **Where the check lives:**
  - New RPC **`my_work_conflict(p_starts_at timestamptz, p_ends_at timestamptz)`** (`SECURITY DEFINER`, `STABLE`, granted to `authenticated` only).
  - Returns `(has_conflict boolean, starts_at timestamptz, ends_at timestamptz)` for the caller's active `professionals` row(s) overlapping `[p_starts_at, p_ends_at)` against `appointments` where `status in ('scheduled', 'confirmed')` and `a.starts_at < p_ends_at and a.ends_at > p_starts_at` (limit 1, ordered by `a.starts_at`).
  - Uses `a.ends_at` (not `occupied_until`) so the warning triggers strictly for an actual appointment overlap, not buffer time.
  - Client hook `useWorkConflict(startsAt, durationMinutes)` enabled **only** when `workPlace?.professionalId` is non-null (zero extra queries for plain customers and non-serving owners).
  - Shown as a **non-blocking** warning card (`WarningMark` or neutral warning card) on:
    1. `app/(customer)/(tabs)/book/review.tsx` (above Confirm button)
    2. `app/(customer)/reschedule.tsx` / `RescheduleFlow.tsx` (review step)
    3. `src/features/packages/BookingSteps.tsx` (review step — covers both `package-request` and `package-book`)
    4. `app/(customer)/me/recurrence.tsx` (review step, for the first occurrence)
  - Confirm button stays **enabled** ("warns and lets them go on").
- **Privacy:** Called **only** by the signed-in user about their own `auth.uid()`. Returns nothing to the other business, stores nothing on the booking, and sends no signal to business B's staff or database reads. Business B never learns that the customer works elsewhere or has a conflict.
- **Cost:** One `EXISTS`/`LIMIT 1` lookup on existing index `appointments_professional_starts_at_idx` (`supabase/migrations/0010_appointments_core.sql:61`). Zero cost for plain customers and owners who do not serve. No travel-time buffer in v1.

---

## g) Rule 0.11: Separating Work and Personal Notifications

**Problem in live DB:** `shop_id` alone cannot separate work from personal (when a staff member books at their own business, both share `shop_id`). `kind` alone cannot separate them either (`appointment_cancelled` and `appointment_rescheduled` are used for both!). Worse, in `add_inbox_notification` (`.review-tmp/functions.sql:138`), `inbox_key := format('%s:%s:%s%s', appt.id, target_kind, target_user, key_suffix)` **collides** when an owner cancels/is notified as both `customer_user` and `owner_user` for the same appointment, silently dropping the work row! And `notifications_set_shop()` (`.review-tmp/functions.sql:5394-5407`) wrongly stamps personal `records_found` rows with the staff member's work `shop_id`!

**Recommendation:**
1. Add column **`audience text not null default 'personal' check (audience in ('work', 'personal'))`** to `public.notifications`, plus index `(user_id, audience, read_at) where read_at is null` (and `(user_id, audience, created_at desc)`).
2. Add optional parameter **`target_audience text default 'personal'`** to `add_inbox_notification` and `add_inbox_event`. When `target_audience = 'work'`, append `:work` to `event_key` (eliminates collision with personal rows while keeping existing `event_key` format unchanged for personal rows and old alerts!).
3. **Classification of every notification kind:**
   - **Always `'work'`:** `appointment_awaiting_confirmation`, `appointment_booked`, `recurrence_requested`, `recurrence_cancel_requested`, `payout_due`, `payout_paid`, `team_invite_accepted`, `team_invite_declined`.
   - **Always `'personal'`:** `appointment_confirmed`, `appointment_booked_for_you`, `recurrence_accepted`, `recurrence_rejected`, `recurrence_cancel_accepted`, `recurrence_cancel_declined`, `package_activated`, `package_ended`, `records_found`.
   - **Dual (set explicitly by caller in `appointments_inbox_events`, `:236` vs `:245-248`):** `appointment_cancelled`, `appointment_rescheduled` (`customer_kind` -> `'personal'`, `staff_kind` -> `'work'`).
4. **Backfill existing rows:**
   - Set `audience = 'work'` for always-work kinds.
   - For old `appointment_cancelled` / `appointment_rescheduled` rows: set `audience = 'personal'` if `exists (select 1 from appointments a join customers c on c.id = a.customer_id where a.id = n.appointment_id and c.user_id = n.user_id)` else `'work'`. (Every other row defaults to `'personal'`.)
5. **Fix `notifications_set_shop()` and payout payloads:**
   - Change `notifications_set_shop()` (`.review-tmp/functions.sql:5394-5407`) to populate `shop_id` **only** from `appointment_id` — remove the fallback that guesses `shop_members`/`professionals` shop!
   - Pass `shop_id` explicitly in `enqueue_payout_due_notifications` (`:2300`, `:2303` — also fixes missing `shop_id` in outbox push payload!) and `record_professional_payout` (`:6277`, `:6281` — also fixes missing `shop_id` in outbox push payload!).
   - That keeps personal `records_found` rows `shop_id = NULL` with `audience = 'personal'`.
6. **Counts, read, delete:**
   - Add optional `p_audience text default null` to `count_unread_notifications`, `mark_notifications_read`, and `delete_notifications` (keeping `p_shop_id` for backward compat with old clients).
   - When `p_audience = 'work'`: filter `audience = 'work' and (p_shop_id is null or shop_id = p_shop_id)`.
   - When `p_audience = 'personal'`: filter `audience = 'personal'` (spans every business, including personal rows at own business!).
   - When `p_audience is null` (old clients): keep old behavior (`p_shop_id is null or shop_id is null or shop_id = p_shop_id`).
   - Badge meaning: in the panel, unread count of `'work'` notifications for the work shop; on the hub and every customer screen (including own business's customer side), unread count of `'personal'` notifications across all businesses.
7. **Push & email:**
   - `notification_outbox` already uses distinct `event_type` values (`staff.*` vs `appointment.*`, `recurrence.requested` vs `recurrence.accepted`). Including `:work` in `inbox_key` guarantees `'push:' || inbox_key` does not collide when both personal and work pushes fire for the same appointment.
   - `dispatch.ts:106` & `_shared/notification-path.ts`: route by `event_type`, **not** `recipient_role`:
     - Work (`staff.*`, `recurrence.requested`, `recurrence.cancel_requested`, `recurrence.conflict`, `payout.*`, `team.invite_*`): use work path (Wait: `owner` vs `professional` still differentiates `/agenda` vs `/my-agenda`, `/monthly-customers` vs `/my-profile/recurrence`, `/payouts` vs `/my-profile/compensation` — so use `recipient_role` **only** inside work events, never to decide work vs personal!).
     - Personal (`appointment.*`, `recurrence.accepted`, `recurrence.rejected`, `recurrence.cancel_accepted`, `recurrence.cancel_declined`, `package.*`): always customer path (`/appointments` or `/me/recurrence`).
   - `dispatch.ts:91`: `appointment.reminder_email` **always** uses `asCustomer = true` (includes the "Ver meus agendamentos" button pointing to `<shop>/appointments`).
   - Push registration (`app/(customer)/_layout.tsx:28`): enable for `Boolean(profile)` so staff who first visit via hub/other shop register their token too. (One token per device receives both work and personal pushes; tapping opens the exact URL for that event's audience and shop.)

---

## h) Rule 0.6: History, Team Changes, and Account Deletion

- **People who changed role before this feature:** Their `customers` rows (and `appointments`, `customer_packages`, `recurrence_series`) were never deleted — only hidden behind `ShopGate`/`resolveAuthRedirect` and `profiles.role = 'customer'` gates. Opening those gates immediately restores their entire personal agenda, packages, and plans across all businesses.
- **Accepting an invite (`app/invite.tsx:49-52`):** Remove nothing on the customer side. `accept_team_invite` (`.review-tmp/functions.sql:42-87`) only links `shop_members`/`professionals` and updates `profiles.role`. After accepting, redirect to `/` (which opens the panel on own address, or hub if accepted on hub — with "Meu trabalho" right there). Update **both** `team.invite.acceptBody` (`src/i18n/locales/pt.ts:68`, `en.ts:69`, `es.ts:68` currently say the customer area disappears and bookings stop!) and `team.invite.warningBody` (currently says to call each business to cancel/change).
- **Joining a record by email or phone for someone who is staff elsewhere:** Dropping `p.role = 'customer'` in `account_by_contact`, `link_for_staff`, `find_or_create_customer_internal`, and `claim_my_records` makes linking work identically for staff and non-staff accounts. `check_customer_phone_owner` (`.review-tmp/functions.sql:860`) also benefits automatically because it calls `account_by_contact`. Name-matching (`first_names_match`), `link_restricted`, `record_private`, `zenc_lookups` rate limits, and `partial_name` privacy all apply identically.
- **Leaving the team (`leave_business`, `remove_partner`, `remove_staff_access`, `demote_partner`):** They set `profiles.role = 'customer'` (or `'professional'` on demote) and unlink `shop_members`/`professionals`. All `customers` rows, bookings, packages, and plans (at other businesses AND at the former employer) stay intact.
- **Account deletion (`prepare_account_deletion`, `.review-tmp/functions.sql:5814-5898`):**
  - Already checks **both** sides for professionals: future customer appointments (`:5832-5836`), active customer recurrence series (`:5837-5840`), future work appointments (`:5841-5843`), and active work recurrence series (`:5844-5847`). Blocks with `P0018 ACCOUNT_DELETION_BLOCKED` if any exist.
  - Anonymizes all `customers` rows (`:5879-5883`, handling unconfirmed `record_private` links first at `:5853-5865`) and the `professionals` row (`:5885-5888`).
  - **Fix for owners:** Still blocked with `42501 FORBIDDEN` while in `shop_members` (must leave/transfer ownership first; once removed via `expel_partner`, `role` becomes `'customer'` and deletion works). Note: `delete-account` (`supabase/functions/delete-account/index.ts:49`) needs no change.

---

## i) Security

No RLS policy becomes wider. One policy gets **narrower** (`customers_update_owner`). Business A's data never becomes visible to a customer who works at business B.

| Actor | Resource | Before | After |
|---|---|---|---|
| Customer (not staff) | Hub / any shop / own customer rows | Read hub, own `customers`, own `appointments`, own `notifications` | Unchanged (sees no "Meu trabalho" card; `get_my_work_place()` returns 0 rows) |
| Staff of B | Business A's staff tables (`appointments`, `customers`, `professionals`, notes, reports) | Blocked by `is_shop_owner(A)` / `is_shop_professional(A)` | **Unchanged — blocked** |
| Staff of B | Business A booking/lookup as customer | Blocked by UI + `role='customer'` RPC checks | Allowed as **plain customer** of A only; A's `lookup_contact`/`preview_record` returns only `partial_name`, never B's name or role; `my_work_conflict` never leaks B to A |
| Owner / Partner of A | Own `customers` row in A via panel | Could read via `get_owner_customer` and update `active` / unconfirmed fields via `customers_update_owner` | **Narrower**: `customers_update_owner` adds `and user_id is distinct from (select auth.uid())`; `get_owner_customer` returns `P0007` for self |
| Professional of A | Own `customers` row notes / status | Could read/write own note if legacy self-appointment existed; could mark own legacy appointment | **Narrower**: `get_my_customer` / `set_my_customer_note` return `P0007` for self; `set_my_appointment_status` / `set_appointment_price` return `P0010` for self |
| Owner of A | Booking/cancelling/rescheduling as customer in A | Daily limit bypassed (`owner_actor`); 90-min lock bypassed; `self_booking_enabled=false` bypassed on reschedule; self-booking allowed | **Narrower**: all customer rules enforced when acting as customer; self-booking blocked (`P0073`) |
| Any authenticated user | `professionals.user_id` | Not granted (`0005_professionals.sql:17`) | **Unchanged — not granted** (`get_my_work_place` exposes only caller's own `professional_id`) |
| Any authenticated user | `export_my_data()` | Included staff-written `appointments.notes` | **Narrower**: omits `notes` when `source <> 'customer'` |
| `anon` | All new RPCs (`get_my_work_place`, `my_work_conflict`) | N/A | **Revoked** (`revoke all from public, anon; grant execute to authenticated`) |

### Proving pgTAP tests (new file `supabase/tests/114_dual_role.sql`)

- `dual_role_work_place_returns_owner_and_pro_id_and_empty_for_customer`
- `dual_role_ensure_and_claim_work_for_owner_and_professional`
- `dual_role_account_by_contact_and_link_for_staff_match_staff_elsewhere_without_leaking_shop`
- `dual_role_business_a_cannot_read_business_b_or_staff_role`
- `dual_role_self_booking_blocked_for_pro_and_owner_as_pro_in_book_package_and_recurrence`
- `dual_role_owner_as_customer_enforces_daily_limit_window_and_self_booking_off`
- `dual_role_cancel_and_reschedule_as_customer_enforce_90_min_and_self_booking_off`
- `dual_role_pro_cannot_mark_or_price_own_legacy_appointment`
- `dual_role_owner_cannot_update_own_customer_row_via_rls`
- `dual_role_staff_cannot_read_or_write_own_customer_note_or_detail`
- `dual_role_export_my_data_omits_staff_written_notes`
- `dual_role_work_conflict_detects_overlap_and_ignores_buffer_and_cancelled`
- `dual_role_work_conflict_only_queries_caller_own_schedule`
- `dual_role_notifications_audience_splits_work_and_personal_same_appointment_no_collision`
- `dual_role_notifications_set_shop_keeps_records_found_unscoped`
- `dual_role_payout_notifications_carry_shop_id_and_work_audience`
- `dual_role_anon_denied_new_rpcs_and_professionals_user_id_still_hidden`
- `dual_role_professional_deletion_blocked_by_future_personal_or_work_booking_and_owner_still_blocked`

---

## j) Migrations (starting at `0125`)

All migrations are **additive** and safe to deploy **before** the web (while old browser tabs are still open).

| Migration | Contents | Old web compatibility between PR 1 and PR 2 |
|---|---|---|
| `0125_dual_role_customer_access.sql` | Remove `role = 'customer'` gates in `account_by_contact`, `claim_my_records`, `ensure_my_customer`, `find_or_create_customer_internal`, `link_for_staff`; add `get_my_work_place()` (`revoke` public/anon, `grant` authenticated) | Safe: old web still gates staff in `ShopGate`/`resolveAuthRedirect`; new RPC is unused until PR 2 |
| `0126_dual_role_booking_rules.sql` | Self-booking guard (`P0073 SELF_BOOKING_NOT_ALLOWED`) in `book_appointment_internal` & `request_recurrence`; daily-limit fix (`target_source = 'customer'`); drop old `cancel_appointment(uuid)` & `reschedule_appointment(uuid, timestamptz, boolean)` and recreate with `p_as_customer boolean default false` in the same transaction; `zenc.acting_as` check in `enforce_self_booking`; self-appointment guard in `set_my_appointment_status` & `set_appointment_price`; `my_work_conflict(timestamptz, timestamptz)` | Safe: old 1-arg `cancel_appointment(id)` and 2/3-arg `reschedule_appointment` resolve to default `p_as_customer = false` with identical behavior; no old client passes `source = 'customer'` for staff |
| `0127_dual_role_privacy_and_notes.sql` | Narrow `customers_update_owner` policy (`user_id is distinct from (select auth.uid())`); guard `get_owner_customer`, `get_my_customer`, `set_my_customer_note` against `user_id = auth.uid()`; strip non-customer `notes` in `export_my_data` | Safe: old web never let staff open their own `customers` row on customer side; owner editing a real customer is unaffected |
| `0128_dual_role_notifications.sql` | Add `notifications.audience` (`default 'personal'`) + indexes + backfill; `target_audience` on `add_inbox_notification` & `add_inbox_event` (suffix `:work` on `event_key` for work rows); update `appointments_inbox_events`, `enqueue_payout_due_notifications`, `record_professional_payout` (add `shop_id` too), `notifications_set_shop`; drop old `count_unread_notifications(uuid)`, `mark_notifications_read(uuid[], uuid)`, `delete_notifications(uuid[], uuid)` and recreate with `p_audience text default null` in the same transaction | Safe: old web calls without `p_audience` get old `p_shop_id` behavior; existing `event_key` for personal rows unchanged; new column has `default 'personal'` |

**Note on `dispatch-notifications` Edge Function:** Shipped in PR 1 right after migrations `0125–0128`. Safe with old web because `claim_notification_batch` keeps its exact return columns, and routing by `event_type` + `asCustomer = true` for reminder emails only fixes staff notifications immediately!

---

## k) Tests

### Existing tests that change

- **pgTAP (`supabase/tests/`):**
  - `011_customer_self_service.sql:64` — owner `ensure_my_customer` now succeeds (was asserting `42501`).
  - `095_zenc_account.sql` — keep line `:80` (`anon` refused `claim_my_records()`); no staff-role failure change needed there.
  - `097_customer_links.sql` — keep `link_for_staff` internal check at `:150` and add a check confirming staff elsewhere can be matched.
  - `059_recurrence_notification_shop.sql` — verify `audience` matches work vs personal rows.
  - `029_notifications_inbox.sql` & `044_payout_notifications.sql` — verify `audience` and payout `shop_id`.
- **Unit (`tests/unit/`):**
  - `shop-route.test.ts` — staff on bare domain returns `{ kind: "app" }`; staff on other shop returns `{ kind: "app" }`; staff on closed own shop vs closed other shop; work route on wrong host redirects.
  - `shop-gate.test.ts` — staff on bare domain renders hub; logo link stays active for staff on web; work route on wrong host redirects preserving path+search.
  - `auth-redirect.test.ts` (`:118-119`) — staff with `pendingBookingHref` resume booking step; staff allowed in `(customer)`; work-group checks include `isOwnShop`; `ownerSetupPending` ignored outside own shop.
  - `root-layout.test.ts` — staff no longer clear `pendingBooking` unconditionally; `waitingForShop` works for staff.
  - `root-index-pending.test.ts` — hub renders for staff; pending booking wins over panel redirect.
  - `app-band.test.ts` — web logo links to hub for staff too; staff at own business on customer screen shows `left="back"` returning to panel; staff main tabs keep `left="none"`.
  - `hub-screen.test.ts` — staff see "Meu trabalho" card, recents, `PhoneTakenNotice`, `RecordsFoundNotice`.
  - `customer-profile-menu.test.ts` — "Meu trabalho" row shown for staff (own shop, hub, other shop), hidden for plain customer.
  - `profile-hubs-consistency.test.ts` — verify new top rows on owner Conta and professional Perfil.
  - `use-setup-pending.test.ts` — requires `atOwnShop`.
  - `use-unread.test.ts` & `inbox.test.ts` — audience derived from route group (`"work"` vs `"personal"`).
  - `notification-path.test.ts`, `dispatch.test.ts`, `reminder-email.test.ts`, `package-notifications.test.ts`, `team-notifications.test.ts` — route by `event_type` (ignore `recipient_role` for personal events); reminder email always `asCustomer = true`.
  - `team-invite.test.ts` — updated `acceptBody` / `warningBody` assertions.
  - `book-review-visitor.test.ts` — staff can submit review booking; conflict warning renders non-blocking.
  - `account-details-screen.test.ts` & `staff-profile.test.ts` — phone field enabled in staff "Meus dados" calling `update_my_profile`.
  - `route-parents.test.ts` & `use-back.test.ts` — `/business` and customer tab roots return to panel when `ownPanel` is set.
- **Integration (`tests/integration/`):**
  - `professional-side.test.ts:246-253` — staff allowed in `(customer)` routes; work-group cross-role still blocked.
- **E2E (`tests/e2e/`):**
  - `app-band.web.spec.ts` & `universal-band-layout.web.spec.ts` — logo link for staff on web; arrow still absent on staff main tabs.
  - `owner-profile.web.spec.ts` & `professional-profile.web.spec.ts` — new top rows ("Agendar para mim", "Ver meu estabelecimento") and phone field in "Meus dados".
  - `hub.web.spec.ts` & `multi-shop.web.spec.ts` — signed-in staff open hub with "Meu trabalho" card.
  - `notifications.web.spec.ts` — `p_audience` parameter sent.
  - `fixtures.ts` — mock `get_my_work_place` alongside `get_my_shop` (keeps ~50 specs passing).

### New tests by level

- **pgTAP:** `supabase/tests/114_dual_role.sql` (18 cases listed in Section i).
- **Unit:** `tests/unit/work-place.test.ts`, `tests/unit/work-conflict.test.ts`, `tests/unit/dual-role-routing.test.ts`, `tests/unit/dual-role-notifications.test.ts`, `tests/unit/book-self-exclusion.test.ts`, `tests/unit/customer-own-record-filter.test.ts`.
- **E2E:** `tests/e2e/dual-role.web.spec.ts` covering: hub "Meu trabalho" card; owner/pro "Agendar para mim" & "Ver meu estabelecimento"; booking at own shop hides self; arrow returns to panel; booking at another business with pending-booking sign-in resume; conflict warning non-blocking; personal vs work bell split; staff adding phone in "Meus dados".

### Orchestrator manual checklist

1. Sign in as owner at `own` → panel opens, no arrow on main tabs, logo opens hub on web.
2. On hub: "Meu trabalho" shows business name + role, opens panel; open another business → title is its name, customer tabs, Perfil shows "Meu trabalho".
3. Start booking on another business signed out → sign in as owner/pro → lands on exact review step; if overlapping a work booking, warning shows and Confirm still works.
4. Owner Conta / pro Perfil → "Ver meu estabelecimento" → customer page → book with colleague (self missing from list) → arrow returns to panel.
5. Check personal bell on hub/other business/own customer side vs work bell in panel for the same booking cancelled by colleague.
6. Check reminder email for staff personal booking has the "Ver meus agendamentos" button.
7. Add/change phone in staff "Meus dados" → verify public card has no phone and staff can book cleanly elsewhere.
8. Confirm own customer record cannot be edited or noted in panel.
9. Confirm native dev build stays on single shop (no hub link / "Agendar para mim").

---

## l) Two Pull Requests (parallelizable)

### PR 1 — Database + Edge Functions (zero screen changes)
- **Track 1A** (`supabase/migrations/0125_*.sql`, `0126_*.sql`, `0127_*.sql`): customer access, `get_my_work_place`, `0.7`/`0.8` rules, `my_work_conflict`, `0.9` RLS/guards/export fix.
- **Track 1B** (`supabase/migrations/0128_*.sql`): `notifications.audience`, event_key fix, `notifications_set_shop`, payout `shop_id`, RPC `p_audience`.
- **Track 1C** (`supabase/functions/_shared/notification-path.ts`, `supabase/functions/dispatch-notifications/dispatch.ts`, unit tests for dispatch/notification-path/reminder-email): route by `event_type`, `asCustomer = true` for reminders.
- **Track 1D** (`supabase/tests/114_dual_role.sql` + updated `011`, `029`, `044`, `059`, `095`, `097` pgTAP tests).

### PR 2 — Navigation + Screens
- **Track 2A — Routing & Band** (`src/features/shops/{my-shop.ts,shop-route.ts,ShopGate.tsx,resolve-slug.ts}`, `src/features/auth/session.ts`, `src/features/setup/use-setup-pending.ts`, `app/_layout.tsx`, `app/index.tsx`, `src/lib/navigation/{parents.ts,use-back.ts}`, `src/components/domain/AppBand.tsx` + their unit tests).
- **Track 2B — Hub, Profile Entry Rows & Phone** (`src/features/hub/HubScreen.tsx`, `src/features/hub/MyWorkCard.tsx` [new], `src/features/account/{CustomerProfileMenu.tsx,AccountDetailsScreen.tsx}`, `app/(owner)/settings.tsx`, `app/(professional)/my-profile/index.tsx`, `app/(owner)/owner-profile/account.tsx`, `app/(professional)/my-profile/account.tsx`, `src/features/team/` invite warning text + their unit tests).
- **Track 2C — Customer Booking, Self-Exclusion & Conflict Warning** (`app/(customer)/_layout.tsx`, `app/(customer)/(tabs)/book/{professional.tsx,review.tsx}`, `app/(customer)/me/{recurrence.tsx,packages.tsx}`, `app/(customer)/reschedule.tsx`, `src/features/packages/customer/use-customer-booking-choices.ts`, `src/features/packages/BookingSteps.tsx`, `src/features/appointments/{RescheduleFlow.tsx,lifecycle.ts}`, `src/features/booking/use-spend-pending-booking.ts`, `src/features/shops/ShopProfileView.tsx`, `src/features/account/use-work-conflict.ts` [new], `src/lib/errors/domain-errors.ts` + unit tests).
- **Track 2D — Notifications UI & Own-Record Hide** (`src/components/domain/NotificationBell.tsx`, `src/features/notifications/{inbox-api.ts,inbox-route.ts,use-unread.ts,NotificationsScreen.tsx,RecordsFoundNotice.tsx}`, `app/(owner)/{customers.tsx,customer-detail.tsx,customer-form.tsx}`, `src/features/clients/api.ts` + unit tests).
- **Track 2E — Copy & E2E** (`src/i18n/locales/{pt.ts,en.ts,es.ts}`, `tests/e2e/fixtures.ts`, updated specs, `tests/e2e/dual-role.web.spec.ts`). (Wait for keys locked from Tracks 2B–2D.)

---

## New Copy (pt-BR / en / es)

No occurrences of restricted terms; English uses **customer**.

| Key | pt-BR | en | es |
|---|---|---|---|
| `hub.myWork.title` | Meu trabalho | My work | Mi trabajo |
| `hub.myWork.roleOwner` | Dono | Owner | Propietario |
| `hub.myWork.rolePartner` | Sócio | Partner | Socio |
| `hub.myWork.roleProfessional` | Profissional | Professional | Profesional |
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
| `notifications.audience.workEmpty` | Nenhum aviso de trabalho por aqui. | No work notifications here. | No hay avisos de trabajo aquí. |
| `notifications.audience.personalEmpty` | Nenhum aviso pessoal por aqui. | No personal notifications here. | No hay avisos personales aquí. |

*(Reuse existing keys wherever possible: e.g., `notifications.empty` if separate empty copy is deemed unnecessary.)*

---

## Open Questions for the Product Owner

1. **Band arrow on `/business` when coming from "Ver meu estabelecimento":** Should it return to the **Conta/Perfil tab** they came from (`/settings` or `/my-profile`), or always to the panel's **Agenda tab** (`/agenda` or `/my-agenda`)? *Recommendation:* Return to `/settings` (owner) or `/my-profile` (professional) when opened with `?from=panel`, and to `/agenda` / `/my-agenda` otherwise.
2. **Owner marking/pricing their own booking with a colleague:** Should `set_owner_appointment_status` and `set_appointment_price` block an owner from completing, marking no-show, or changing the price of their *own* personal appointment with a colleague? *Recommendation:* Keep allowed for owners in v1 (small teams often have a single owner; only block a professional acting on their own legacy self-booking).
3. **Owner viewing a teammate's `customers` record:** Should owners still be able to see and deactivate another teammate's customer record (while blocked from their *own*), and should colleagues still see a teammate's phone after serving them (for reminders/contact)? *Recommendation:* Yes for both — teammates are normal customers to colleagues who serve them, and owners need deactivation for duplicate/spam cleanup; private `profiles.phone` never shows on public cards (0.12).
4. **Direct PostgREST read of `appointments.notes`:** `appointments_select_self` currently allows a customer who inspects network calls to read `appointments.notes` written by staff (`source in ('owner', 'professional')`). *Recommendation:* Strip non-customer `notes` in `export_my_data` in PR 1 (additive, zero risk), and defer splitting `staff_notes` into its own column/table to a follow-up migration if strict API-level hiding is required.
5. **Professional already in setup:** Today a professional invited before `setup_completed_at` hits `coming-soon` at their business (only owners bypass it). Keep that as-is? *Recommendation:* Yes — out of scope; they still see "Meu trabalho" on the hub.
6. **Work-conflict warning when `starts_at` changes for a recurring plan:** Warning runs on the first occurrence in `me/recurrence.tsx`, not future occurrences. Acceptable for v1? *Recommendation:* Yes — keeps query count to 1 indexed lookup.
