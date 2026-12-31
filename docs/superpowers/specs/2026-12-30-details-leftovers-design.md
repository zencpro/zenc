# Block 4 Design — My Details, Owner Lunch Break, App Words & Leftovers

Date: 2026-12-30
Status: APPROVED by the product owner on 2026-12-30 (last block of role consistency work).
Models: `docs/superpowers/specs/2026-12-30-staff-booking-design.md`, `docs/superpowers/specs/2026-12-30-actions-warnings-design.md`
Audit source: `docs/superpowers/specs/2026-12-30-role-consistency-audit.md` (written before blocks 1–3 merged).

---

## 0. Review (wins over everything below)

1. The Save button of My details says "Salvar" / "Save" / "Guardar" in the three roles. Sections 3 and 5 disagreed.
2. The lunch break card never replaces what is being typed with data that arrives late, the same rule as My details.
3. `owner.revenue.shopIncome` keeps "Receita do estabelecimento": it is what is left after the payouts, not the turnover.
4. The legal gate text (`legal.gate`) is legal text: untouched, also its "e-mail" in English.
5. `ProfileHubHeader` (P53) is left out: three short blocks that work. The toggle card in `settings.tsx` stays in.
6. P26 and P60 need no change. P29 gets a comment, nothing else.
7. The list of tests in section 8 is not complete for the words of section 5: whoever changes a text looks for the old one in `tests/`, all three languages.
8. Each part runs in its own worktree on top of Part 0. Playwright and the join are the orchestrator's.
9. Product owner, 2026-12-30: APPROVED, with these answers. Q1: "Equipe" / "Team" / "Equipo". Q3: keep. The professional's plans get the tabs "Pedidos" and
   "Ativos" (P37), with the button on top of "Ativos" (P38).
10. Q2, icons (this replaces Sparkles everywhere below): the Services menu rows of the owner and of the professional use `ClipboardList`; what is about
    serving as a professional in the owner's `settings.tsx` uses `BriefcaseBusiness`; `ServiceCard` has NO icon (remove the icon and its gap, nothing else of
    the layout); `EmptyState` and `AppointmentCard` use `Calendar`. No `Scissors` is left in `app/` or `src/`.

---

## 1. Goal & Out of Scope

**Goal:** Finish the role consistency work with four pieces: (1) one shared **My details** screen and one avatar helper for owner, professional, and customer (Save right below its own fields, Change e-mail in its own card below, skeleton while loading, never overwriting what the user already typed); (2) **lunch break editor** on `owner/schedule.tsx` for an owner who also serves; (3) **app wording cleanup** (`Faturamento` tab, `estabelecimento`/`business`, no `checkout`, EN `customer`, PT `e-mail` / EN `email`, neutral examples, dead/misleading keys); (4) **cards, neutral icons, and real small leftovers** from blocks 1–3.

**Out of scope (queued elsewhere or taste):** customer's way back to the hub; `ServiceCard` long-name price overflow (leave `ServiceCard` layout alone — change only its icon); accounts with two roles; Google sign-in; customer booking flow beyond its words (C4); moving `app/(owner)/language.tsx` (deep links); legal documents (`src/features/legal`) and e-mail templates (`supabase/templates`, `supabase/functions/dispatch-notifications/email.ts`) — listed in Section 5, untouched.

---

## 2. All Audit Findings Status (`P1`–`P66`, `C1`–`C11`)

Every finding checked directly against the code merged here (after blocks 1–3).

| ID | Status | Evidence / Reason |
| --- | --- | --- |
| P1 | done | `app/(professional)/clients/index.tsx:104-110` uses `FabAdd` → `app/(professional)/clients/new.tsx`. |
| P2 | done | `app/(professional)/clients/index.tsx:60-62` keeps `text-3xl` tab title + `paddingBottom: 96`. |
| P3 | done | `app/(owner)/customers.tsx:88-89` has empty & search-empty states. Server paging/lapsed stays pro-only. |
| P4 | done | `ErrorRetry` at `app/(owner)/customers.tsx:78`, `app/(professional)/clients/index.tsx:70`. |
| P5 | done | `app/(owner)/customers.tsx:92-97` opens `/customer-detail`; `ConfirmDialog` at `customer-detail.tsx:102`. |
| P6 | done | `app/(owner)/customer-detail.tsx:1-138` shares `CustomerRecordView` with pro; note stays pro-private. |
| P7 | done | `customers.title`, `customers.searchLabel`, `customers.add` shared (`owner/customers.tsx:74,75,114`, `clients/index.tsx:62,64,105`). |
| P8 | done | `NewCustomerForm.tsx:70` reuses `customers.noEmailHint`; `bookNoEmailHint` deleted. |
| P9 | done | `app/(professional)/clients/new.tsx:94-103` renders own screen inside `Card` (matches `customer-form.tsx`). |
| P10 | done | Shared `AgendaDayPicker` (`owner/agenda.tsx:230`, `ProfessionalAgenda.tsx`). |
| P11 | done | `owner/agenda.tsx:219` and `ProfessionalAgenda.tsx` wrap `ScreenTopBar` inside `max-w-[420px]`. |
| P12 | done | `ErrorRetry` at `owner/agenda.tsx:240` and `ProfessionalAgenda.tsx:259,268,310-325`. |
| P13 | done | Owner agenda toast on status/cancel/move (Block 2, `owner/agenda.tsx:338`). |
| P14 | done | `owner/agenda.tsx:310-320` passes `onMove` (`/owner-move-appointment`) and `remindUrl`. |
| P15 | **this block** | `owner.agenda.complete` removed; `AgendaCard.tsx:64-66` still reads `professional.agenda.{complete,noShow,confirm,priceTag}` and EN `tabs.calendar` is `"Calendar"` vs `"Agenda"`. Move shared keys to `agendaCard.*`. |
| P16 | done | `invalidateAgendaEffects` in `src/features/appointments/agenda-query-keys.ts` (used in Block 2 & 3). |
| P17 | done | `AppointmentSheet.tsx:147-157` and `PayoutHistory.tsx:32` use `ConfirmDialog`. |
| P18 | done | Both agendas put full-width `"Agendar"` above picker (`owner/agenda.tsx:222`). |
| P19 | done | `BookingTypeStep.tsx:1-43` cleanly shared; presets stay pro-only (intended). |
| P20 | done | Shared `src/features/appointments/staff-book/StaffBookingFlow.tsx` replaces both flows. |
| P21 | done | Shared `StaffBookingFlow` includes optional notes input (500-char limit) for both roles. |
| P22 | done | Shared `StaffBookingFlow` has `inFlight` ref + inline `StepError` for both roles. |
| P23 | done | Shared `StaffBookingFlow` shows duration and price in owner's service step too. |
| P24 | done | Shared `StaffBookingFlow` shows Duration + Price on `<Card variant="flat">` review; `owner.appointmentForm.*` and `professionalBook.*` removed. |
| P25 | done | `useFreshOnFocus` + `key` at `owner/appointment-form.tsx:10,13` and `professional-book.tsx:10,15`. |
| P26 | **this block** | `CustomerPicker.tsx:89` keeps `showLabel` (`"Telefone do cliente"`) while list screens hide label (`owner/customers.tsx:75`). Small consistency tweak (Section 7). |
| P27 | done | `RescheduleFlow.tsx:63,115-116` takes `edges` prop + uses `KeyboardAwareScrollView`. |
| P28 | done | `RescheduleFlow.tsx:145` uses `<Card variant="flat">`. |
| P29 | **this block** | `list_my_service_options` (`0035_standard_services.sql:51`) returns no `price_on_request`; `my-profile/services.tsx:65` calls `priceText(t, service.priceCents)` (works via `priceCents === null`, document invariant or pass flag — Section 7). |
| P30 | **this block** | `owner.services.title` in `en.ts:1060` is still `"Owner services"` → `"Services"` (Section 5). |
| P31 | done | `owner/services.tsx:71,86` and `my-profile/services.tsx:53,55` have `ErrorRetry` and `EmptyState`. |
| P32 | **this block** | Owner can't edit own lunch break in `schedule.tsx:222` (read-only); duplicate `closedDay` / `closed` and cross-role `professional.availability.lunchTitle` key (Sections 4 & 5). |
| P33 | done | `owner/schedule.tsx:136-144,251,310` has conflict warning + `ConfirmDialog`; `availability.tsx:231-249` has `ConfirmDialog`. |
| P34 | **this block** | `ErrorRetry` is done (`schedule.tsx:186,195`, `availability.tsx:143,152,172,186`), **still open:** `en.ts:1150` `"Owner schedule"` → `"Schedule"` and `common.allDay` vs `absenceAllDay` capitalization (Section 5). |
| P35 | out | Intended: `availability.tsx` plain note explains read-only hours; `schedule.tsx` `InfoHint` explains editing. |
| P36 | done | `owner/monthly-customers.tsx:246-259` uses `ConfirmDialog` for end/deactivate/cancel-occurrence. |
| P37 | **this block** | `my-profile/recurrence.tsx:100-140` still uses one long scroll vs `monthly-customers.tsx:142-145` `Requests`/`Active` tabs (Section 7). |
| P38 | **this block** | `my-profile/recurrence.tsx:138` puts `recurring-manual` at bottom vs `monthly-customers.tsx:181` at top of Active tab (Section 7). |
| P39 | **this block** | Empty states are done (`monthly-customers.tsx:183`, `my-profile/recurrence.tsx:103`). **Still open:** PT `owner.recurring.active` `"Ativa"` / `inactive` `"Inativa"` (feminine) and `endSeries` `"Encerrar série"` vs `"Encerrar plano"` (Section 5). |
| P40 | **this block** | `owner.plans.quickMonthly` holds `"Semanal"` / `"Weekly"` (`pt.ts:930`, `en.ts:931`, `es.ts:930`) — rename key to `quickWeekly`. Also `recurrence-plan-form.tsx:107-115` bare fields → `Card` (Sections 5 & 6). |
| P41 | done | `ErrorRetry` on all queries in `monthly-customers.tsx:148,162,170` and `my-profile/recurrence.tsx:100,102,110,121`. |
| P42 | done | `ManualRecurrenceFlow` already shared with `Card` summary. |
| P43 | done | `PackageDetailScreen.tsx` uses shared cache invalidation (Block 2). |
| P44 | **this block** | Hand-rolled boxes in `PackageDetail.tsx:52,68` and `package-form.tsx:145` (Section 6). |
| P45 | done | `owner/payouts.tsx:70-77` uses `ErrorRetry`, `EmptyState`, and `Toast`. |
| P46 | done | `my-profile/compensation.tsx:29,34` uses `RefreshableScrollView` and `ErrorRetry`. Role labels (`Repasses` vs `Remuneração`) are intended. |
| P47 | **this block** | `Period` + `rangeFor` duplicated in `owner/revenue.tsx:48-55` and `professional/earnings.tsx:36-43`; period buttons also duplicated (`revenue.tsx:201-210`, `earnings.tsx:105-114`) (Section 7). |
| P48 | done | `professional/earnings.tsx:194` uses `Toast` (`earnings-export-toast`). |
| P49 | **this block** | Owner tab `tabs.revenue` is `"Receita"` (`pt.ts:97`) while title is `"Faturamento"` (`pt.ts:814`). Decided: tab becomes `"Faturamento"` (Section 5). |
| P50 | done | `revenue.tsx:116,401-411` uses `payouts.form.dateInvalid` and `ConfirmDialog`; `owner.revenue.invalidDate` is already removed. |
| P51 | done | `ErrorRetry` at `revenue.tsx:216,223,304,305,376` and `earnings.tsx:120`. |
| P52 | done | `NotificationsScreen.tsx:99` uses `ErrorRetry`. Single-notification delete stays behind long-press sheet (decided in Block 2 Q4). |
| P53 | **this block** | `owner/settings.tsx:51` hand-rolls toggle card instead of `<Card variant="outlined">`; profile hub header duplicated across 3 files (Sections 6 & 7). |
| P54 | **this block** | `en.ts:495,497` `"My data"` vs `en.ts:1304` `"My details"`. Decided: EN `"My details"` for all 3 roles (Section 5). |
| P55 | **this block** | Avatar picker + email change duplicated across `owner-profile/account.tsx:53-77,104-125`, `my-profile/account.tsx:49-80,120-144`, `me/account.tsx:76-102,135-162` (Section 3). |
| P56 | **this block** | Save order/chaining/guard/label differ across the 3 `account.tsx` files. Decided: Save right below fields; Change e-mail in own `Card` below (Section 3). |
| P57 | **this block** | No `SkeletonBlock` while profile loads in any of the 3 `account.tsx` files (Section 3). |
| P58 | **this block** | `my-profile/shop-link.tsx:18` uses `shopLinkScreen.titleProfessional` (`"Link do estabelecimento"`) vs owner `"Link e QR code"` (Section 5). |
| P59 | **this block** | `ShopLinkCard.tsx:43` hand-rolls QR box instead of `<Card variant="outlined">` (Section 6). |
| P60 | out | `app/(owner)/language.tsx` root path kept to avoid breaking deep links/bookmarks. |
| P61 | **this block** | EN `"client"` remains in `en.ts:212` (`staffOverride.manyBadge: "{{count}} clients"`). Rest already says `"customer"`. Fix in Section 5. |
| P62 | **this block** | PT `"loja"` (`pt.ts:292,296,544,716-718,825`), EN `"shop"` (`en.ts:80,247,255,293,297,531,544,717-719,722,735-736,749,791,812,826,1129,1264,1268,1271,1292,1489,1516,1529`), ES `"tienda"` (`es.ts:292,296,716-718,825`) (Section 5). |
| P63 | **this block** | Barber-specific examples (`pt.ts:9,13,19,27,693,1220`, matching `en`/`es`) and `Scissors` default in `EmptyState.tsx:18`, plus `ServiceCard.tsx:42` and `AppointmentCard.tsx:61` (Section 6). |
| P64 | **this block** | EN uses `"e-mail"` (`en.ts:55,485-491,545,546,624,846,1481`) vs `"email"`. PT is already `"e-mail"` across all user-facing strings (Section 5). |
| P65 | **this block** | Hand-rolled card boxes listed in Section 6 (replaces duplicates from audit). |
| P66 | **this block** | `owner/professional-new.tsx:83,98` uses inline status + 1500 ms `setTimeout` (pinned by tests — Section 7 / Q3). |
| C1 | done | `app/(customer)/(tabs)/appointments.tsx` uses `ConfirmDialog` (Block 2). |
| C2 | out | Intended: simple inline expanding card list suits customer agenda. |
| C3 | done | Customer `appointments.tsx` already matches reference layout and `ErrorRetry`. |
| C4 | out | Customer URL-driven booking flow is out of scope; only wording (`checkout`, C5) is in scope. |
| C5 | **this block** | `pt.ts:233` `"Ir para o checkout"`, `en.ts:234` `"Continue to checkout"`, `en.ts:251` `"Checkout"`, `es.ts:233` `"Ir al pago"` (Section 5). |
| C6 | done | `ErrorRetry` on `book/service.tsx` and `book/time.tsx` (Block 2). |
| C7 | done | `app/(customer)/me/packages.tsx:47` uses `RefreshableScrollView` + `ErrorRetry`. |
| C8 | done | `app/(customer)/me/recurrence.tsx:206` uses `RefreshableScrollView` + `ErrorRetry`. |
| C9 | done | `CustomerProfileMenu` already cleanly shared. |
| C10 | **this block** | Merged with P55/P56: `me/account.tsx` uses shared screen & Save/e-mail card layout (Section 3). |
| C11 | done | `ErrorRetry` adopted across owner, professional, and customer screens (Block 2). |

---

## 3. My Details — One Shared Screen & Photo Helper (`P54`–`P57`, `C10`)

**Product owner decision:** Same screen structure for all three roles. **"Salvar"** sits right below the fields it saves. **"Alterar e-mail"** sits in a `Card` of its own, with its own button, below. Fields wait for initial data (`SkeletonBlock`), and what the user already typed is **never** replaced by data that arrives late (keep the `typed` pattern from `app/(customer)/me/account.tsx:39-75`). EN title/menu: **"My details"** for all three.

### Files
- **New `src/features/account/use-avatar-upload.ts`:** encapsulates `ImagePicker.launchImageLibraryAsync` → `ImageManipulator.manipulateAsync` (512 px JPEG, base64) → `validateAvatar` → `uploadMyAvatar` → optional `onUploaded(publicUrl)` callback (professional passes `updateMyProfessionalProfile` so `professionals.avatar_url` stays synced). Invalidates `["my-profile"]` (and `["my-professional-profile"]` when provided).
- **New `src/features/account/AccountDetailsScreen.tsx`:** shared screen body + `EmailChangeCard` (local private component inside the file — no extra file needed).
- **Changed (thin routes, ~15–25 lines each):**
  - `app/(owner)/owner-profile/account.tsx`
  - `app/(professional)/my-profile/account.tsx`
  - `app/(customer)/me/account.tsx`

### Component shape
```ts
export type AccountDetailsProps = {
  /** Role-specific field values/save adapter. */
  role: "customer" | "owner" | "professional";
  /** True while the initial profile (or professional/customer) query has no data yet. */
  isLoading: boolean;
  loadError: unknown;
  onRetry: () => void;
  /** Photo header props. */
  avatarName: string;
  avatarUri: string | null | undefined;
  avatarPath: string | null | undefined;
  /** Optional extra step after upload (professional syncs professionals.avatar_url). */
  onAvatarUploaded?: (publicUrl: string) => Promise<void>;
  /** Extra query keys invalidated on avatar upload or profile save. */
  invalidateKeys?: readonly (readonly string[])[];
  /** Stored values from the server (null while loading). */
  stored: {
    bio?: string;
    fullName: string;
    nickname?: string;
    phone?: string;
  };
  /** Saves only the fields owned by the role; throws on server error. */
  onSave: (draft: { bio?: string; fullName: string; nickname?: string; phone?: string }) => Promise<void>;
  /** Validation / testID / copy differences (kept minimal). */
  canSave?: boolean; // default true
  testPrefix: "owner" | "professional" | "profile";
};
```
**Why `typed` state beats `useEffect` (keeps the recent customer fix):**
- State: `const [typed, setTyped] = useState<Partial<Draft>>({})`.
- Effective value: `const fullName = typed.fullName ?? stored.fullName;` (same for `nickname`, `phone`, `bio`).
- On `save.onSuccess`: `await Promise.all(keysToInvalidate.map(...))`, **then** `setTyped({})` so old server data never flashes back and late initial/refetch responses never overwrite in-progress typing.
- `inFlightRef` guards same-frame double taps on Save in **all three** roles (fixes owner & pro missing guard).
- `useFieldChain` chains keyboard Next/Done in all three roles: customer (3: name → nickname → phone), owner (2: name → nickname), pro (1: bio, multiline).
- **Save button label:** unified `profile.save` (`"Salvar alterações"` / `"Save changes"` / `"Guardar cambios"`), or `"Salvar"` — see Section 5.
- **Role differences (only these):**

| Role | Fields shown | Editable? | Save RPC | Avatar sync |
| --- | --- | --- | --- | --- |
| **Owner** | `fullName`, `nickname` | Both | `updateMyStaffProfile` | `set_my_avatar` only |
| **Professional** | `name` (read-only + `nameHint`), `bio` (multiline + `bioHint`) | `bio` only | `updateMyProfessionalProfile` | `set_my_avatar` + `professionals.avatar_url` |
| **Customer** | `fullName`, `nickname`, `phone` (`PhoneInput` + BR validation) | All 3 | `updateMyProfile` | `set_my_avatar` only |

### States & layout
- **Initial loading (`isLoading`):** `ScreenHeader` + `<SkeletonBlock height={88} width={88} />` (avatar placeholder) + `<SkeletonBlock height={180} width={320} />` (fields card); Save disabled; `EmailChangeCard` still shows current session e-mail or skeleton while loading.
- **Load error (`loadError`):** `ErrorRetry` (`onRetry`) above the card.
- **Success/error feedback:** single `<Toast>` on the screen (photo invalid/error, save success/error, email link sent/error).

```text
Owner                          Professional                   Customer
+--------------------------+   +--------------------------+   +--------------------------+
| <  Meus dados            |   | <  Meus dados            |   | <  Meus dados            |
|        ( Avatar )        |   |        ( Avatar )        |   |        ( Avatar )        |
|       Alterar foto       |   |       Alterar foto       |   |       Alterar foto       |
| +----------------------+ |   | +----------------------+ |   | +----------------------+ |
| | Nome completo        | |   | | Nome completo (ro)   | |   | | Nome completo        | |
| | Como quer ser chamado| |   | | [dono define o nome] | |   | | Como quer ser chamado| |
| | [ Salvar alterações ]| |   | | Sobre você (multi)   | |   | | Telefone (opcional)  | |
| +----------------------+ |   | | [ Salvar alterações ]| |   | | [ Salvar alterações ]| |
| +----------------------+ |   | +----------------------+ |   | +----------------------+ |
| | E-mail               | |   | +----------------------+ |   | +----------------------+ |
| | ana@exemplo.com      | |   | | E-mail               | |   | | E-mail               | |
| | [ Alterar e-mail ]   | |   | | ana@exemplo.com      | |   | | ana@exemplo.com      | |
| +----------------------+ |   | | [ Alterar e-mail ]   | |   | | [ Alterar e-mail ]   | |
+--------------------------+   +--------------------------+   +--------------------------+
```

---

## 4. Owner's Own Lunch Break (`P32`, `D6`)

**Product owner decision:** An owner who also serves edits their **own** lunch break on `app/(owner)/schedule.tsx`, reusing what `my-profile/availability.tsx` already has. An owner who does **not** serve sees nothing of it.

**Database verification (`supabase/migrations/0048_professional_lunch_break.sql` — latest definition; no later migration redefines these functions):**
- `get_my_lunch_break()` (`0048:9-17`): `select b.lunch_start, b.lunch_end from public.professionals b where b.user_id = auth.uid() and b.active;` — granted to `authenticated` (`:62`).
- `set_my_lunch_break(new_start time, new_end time)` (`0048:19-38`): updates `public.professionals` `where user_id = auth.uid() and active;`, raises `P0020 LUNCH_INVALID` if only one is null or `start >= end`, raises `P0019 PROFESSIONAL_NOT_LINKED` if no active row matches `auth.uid()` — granted to `authenticated` (`:63`).
- `list_shop_lunch_breaks(target_shop_id uuid)` (`0048:40-57`): checks `public.is_shop_owner(target_shop_id)` — granted to `authenticated` (`:64`).
- **Result: NO migration needed.** An owner who serves (`useOwnerAsProfessional().active === true`, `use-owner-as-professional.ts:14`) has an active `professionals` row with `user_id = auth.uid()`, so they can already call `get_my_lunch_break` and `set_my_lunch_break` for themselves. **Safety rule:** `set_my_lunch_break` only touches the caller's own row, so `schedule.tsx` must show the editor **only** when `selectedProfessional.userId === session?.user.id` (never when viewing another team member — they keep the existing read-only lunch summary line at `schedule.tsx:222`).

**Reuse:** Extract `src/features/schedule/LunchBreakCard.tsx` from `app/(professional)/my-profile/availability.tsx:69-78,169-182,231-240` (self-contained `Card variant="outlined"` with `TimeInput` start/end, validation `TIME.test` & `start < end`, Save button, Remove button opening `ConfirmDialog` reusing `confirm.removeLunch.*`).
- Props: `busy?: boolean`, `lunch: { start: string; end: string } | null`, `onFeedback`, `onSaved` (invalidates `["my-lunch"]`, `["owner-lunch"]`, `["professional-slots"]`, `["available-slots"]`).
- Used by **both** `app/(professional)/my-profile/availability.tsx` and `app/(owner)/schedule.tsx` (only when `selectedProfessional.userId === session?.user.id`).
- Deduplicate `closed` / `closedDay` and `lunchTitle` into `schedule.closed` and `schedule.lunchTitle` (Section 5).
- **Edge case:** if the same user somehow had active `professionals` rows in two shops, `set_my_lunch_break` updates both (multi-role/multi-shop accounts are out of scope).

---

## 5. Words (`P7`, `P15`, `P30`, `P32`, `P34`, `P39`, `P40`, `P49`, `P54`, `P58`, `P61`–`P64`, `C5`)

Rules: pt-BR first, with en and es; never `barbearia` or `barber` outside `directory.categories.barber` / `directory.terms.barber`; keys keep their names unless lying (`quickMonthly` → `quickWeekly`, P40).

| Key (file:line in `pt` / `en`) | Before (pt / en / es) | After (pt / en / es) |
| --- | --- | --- |
| `tabs.revenue` (`pt:97`) | Receita / Revenue / Ingresos | **Faturamento** / Revenue / **Facturación** *(matches `owner.revenue.title`; route `/revenue` unchanged — P49)* |
| `tabs.calendar` (`en:97`) | Agenda / Calendar / Agenda | Agenda / **Agenda** / Agenda *(P15)* |
| `common.noShop` (`en:80`) | Nenhum estabelecimento encontrado. / No shop found. / ... | ... / **No business found.** / ... *(P62)* |
| `book.noShops` (`en:247`) | ... / No shops available / ... | ... / **No businesses available** / ... *(P62)* |
| `book.shopsError` (`en:255`) | ... / Unable to load shops. / ... | ... / **Unable to load businesses.** / ... *(P62)* |
| `book.continueToCheckout` (`pt:233`, `en:234`, `es:233`) | Ir para o checkout / Continue to checkout / Ir al pago | **Continuar** / **Continue** / **Continuar** *(C5)* |
| `book.reviewTitle` (`en:251`) | Finalizar agendamento / Checkout / Finalizar reserva | **Revisar agendamento** / **Review booking** / **Revisar reserva** *(C5)* |
| `recurrence.cancelDialogBody` (`pt:292`, `en:293`, `es:292`) | A loja vai confirmar... / The shop will confirm it... / La tienda lo confirmará... | **O estabelecimento** vai confirmar... / **The business** will confirm it... / **El establecimiento** lo confirmará... *(P62)* |
| `recurrence.noPlansShop` (`pt:296`, `en:297`, `es:296`) | A loja ainda não tem... / The shop has no... / La tienda aún no tiene... | **O estabelecimento** ainda não tem... / **The business** has no... / **El establecimiento** aún no tiene... *(P62)* |
| `profile.menu.account` & `profile.account.title` (`en:495,497`) | Meus dados / My data / Mis datos | Meus dados / **My details** / Mis datos *(P54; pro reuses these, drop `professional.hub.menu.account`)* |
| `profile.save` (`pt:535`) | Salvar alterações / Save changes / Guardar cambios | **Salvar** / **Save** / **Guardar** *(unifies owner/pro/customer account Save — P56)* |
| `shop.contactToChange` (`en:544`) | ... / ...contact the shop. / ... | ... / ...contact the **business**. / ... *(P62)* |
| `links.lockedBody` (`pt:544`) | ...fale com a loja. / ...talk to them. / ... | ...fale com **o estabelecimento**. / ... / ... *(P62)* |
| `privacy.deleteWarning` (`en:531`) | ...shop's records...contact the shop... | ...**business's** records...contact the **business**... *(P62)* |
| `shopLinkScreen.titleProfessional` (`pt:571`) | Link do estabelecimento / Business link / Enlace del establecimiento | Reuse `shopLinkScreen.title` (**Link e QR code** / **Link and QR code** / **Enlace y código QR**); remove `titleProfessional` *(P58)* |
| `owner.shop.closedConfirm*` (`pt:716-718`, `en:717-719`, `es:716-718`) | Fechar a loja? / Close the shop? / ¿Cerrar la tienda? | Fechar o **estabelecimento**? / Close the **business**? / ¿Cerrar el **establecimiento**? *(same in body/confirm/closedAdded — P62)* |
| `owner.shop.saved` / `saveError` (`en:735-736`) | ... / Shop details saved. / Could not save... | ... / **Business** details saved. / Could not save the **business** details. *(P62)* |
| `owner.profile.shopHoursCopied` (`en:749`) | ... / ...shop hours... | ... / ...**business** hours... *(P62)* |
| `owner.revenue.colShopShare` (`en:791`) | ... / Shop share / ... | ... / **Business share** / ... *(P62)* |
| `owner.revenue.shopIncome` (`en:812`) | Receita do estabelecimento / Shop income / ... | Receita do estabelecimento / **Business income** / ... *(P62; keeps PT `"Receita"` for net income after payouts — P49)* |
| `owner.agenda.scopeStore` (`pt:825`, `en:826`, `es:825`) | Loja / Shop / Tienda | **Equipe** / **Team** / **Equipo** *(fits narrow 360 px phones cleanly beside `"Minha agenda"`; `"Estabelecimento"` is 15 chars and wraps — see Q1)* |
| `owner.plans.quickMonthly` → **`quickWeekly`** (`pt:930`, `en:931`, `es:930`) | Semanal / Weekly / Semanal | Same text, **key renamed** *(P40)* |
| `owner.services.title` (`en:1060`) | Serviços / Owner services / Servicios | Serviços / **Services** / Servicios *(P30)* |
| `owner.recurring.active` / `inactive` (`pt:1081,1093`) | Ativa / Inativa | **Ativo** / **Inativo** *(matches `recurrence.status.active` — P39)* |
| `owner.recurring.endSeries` (`pt:1090`) | Encerrar série / End series / ... | Reuse `recurrence.endPlan` (**Encerrar plano** / **End plan** / **Finalizar plan**) *(P39)* |
| `owner.schedule.title` (`en:1150`) | Horários / Owner schedule / Horarios | Horários / **Schedule** / Horarios *(P34)* |
| `owner.schedule.copyShopHours` (`en:1129`) | ... / Copy the shop hours / ... | ... / Copy the **business** hours / ... *(P62)* |
| `professional.compensation.ownerHint` (`en:1264`) | ... / Set by the shop owner. / ... | ... / Set by the **business** owner. / ... *(P62)* |
| `professional.account.nameHint` (`en:1268`) | ... / ...shop owner. / ... | ... / ...**business** owner. / ... *(P62)* |
| `professional.myServices.empty` (`en:1271`) | ... / The shop has no services yet. / ... | ... / The **business** has no services yet. / ... *(P62)* |
| `professional.availability.hoursNote` (`en:1292`) | ... / ...shop owner... / ... | ... / ...**business** owner... / ... *(P62)* |
| `staffOverride.manyBadge` (`en:212`) | ... / {{count}} clients / ... | ... / {{count}} **customers** / ... *(P61)* |
| `errors.codes.REPORT_FORBIDDEN` (`en:1489`) | ... / Only the shop owner... / ... | ... / Only the **business** owner... / ... *(P62)* |
| `errors.codes.ACCOUNT_DELETION_BLOCKED` (`en:1516`) | ... / ...contact the shop... / ... | ... / ...contact the **business**... / ... *(P62)* |
| `errors.codes.DAILY_BOOKING_LIMIT` (`en:1529`) | ... / ...local shop date. / ... | ... / ...local **business** date. / ... *(P62)* |
| `team.partners.email` (`en:55`), `profile.account.*` (`en:485-491`), `links.checkContact` (`en:545`), `staffField.placeholder` (`en:546`), `emailReminders.hint/label` (`en:624`), `owner.professionals.inviteOptional` (`en:846`), `errors.codes.PROFESSIONAL_INVITE_RATE_LIMITED` (`en:1481`) | `"e-mail"` / `"e-mails"` (EN) | **`"email"` / `"emails"`** *(P64; PT keeps `"e-mail"`, already consistent)* |
| `examples.bio` (`pt:9`) | Degradês e cortes clássicos desde 2015 / Fades and classic cuts since 2015 / ... | **Atendimento personalizado desde 2015** / **Personalised care since 2015** / **Atención personalizada desde 2015** *(P63)* |
| `examples.description` (`pt:13`) | Degradê clássico, 30 min / Classic fade, 30 min / ... | **Atendimento completo, 30 min** / **Full session, 30 min** / **Sesión completa, 30 min** *(P63)* |
| `examples.note` (`pt:19`) | Prefere degradê baixo / Prefers a short fade / ... | **Prefere atendimento silencioso** / **Prefers a quiet session** / **Prefiere una sesión tranquila** *(P63)* |
| `examples.planTitle` (`pt:27`) | Corte mensal / Monthly cut / Corte mensual | **Plano mensal** / **Monthly plan** / **Plan mensual** *(P63)* |
| `owner.shopProfile.descriptionExample` (`pt:693`) | Ex.: Corte e barba com hora marcada. / E.g. Haircuts and beard by appointment. / ... | **Ex.: Atendimento com hora marcada.** / **E.g. Care by appointment.** / **Ej.: Atención con cita.** *(P63)* |
| `professional.clients.notePlaceholder` (`pt:1220`) | Preferências, alergias, como gosta do corte… | **Preferências, alergias, detalhes do atendimento…** / **Preferences, allergies, session details…** / **Preferencias, alergias, detalles de la sesión…** *(P63)* |
| Shared `agendaCard.*` *(new, P15)* | Move `professional.agenda.{confirm,complete,noShow,priceTag,setPriceAndConfirm}` | Same values; `AgendaCard.tsx:53,64-66` reads `agendaCard.*` |
| Shared `schedule.closed` & `schedule.lunchTitle` *(new, P32)* | Duplicate `owner.schedule.closedDay` / `professional.availability.closed` | Same values; both screens read `schedule.*` |
| `common.allDay` (`pt:74`) vs `absenceAllDay` | Check capitalization in `schedule.tsx:292` (`common.allDay` inside `overrideLine` is fine mid-sentence; `absenceAllDay` is `"Dia inteiro"` after `·`) | Keep `common.allDay` lowercase mid-sentence; leave `absenceAllDay` capitalized (P34) |

**Untouched legal & e-mail files (inspected per rule 4):**
- `src/features/legal/`: zero occurrences of `loja`, `barbearia`, or `barber`. Only `email` appears in code identifier `DPO_EMAIL` (`company.ts:3`, `documents/privacy.ts:1,72,128`).
- `supabase/templates/`: zero occurrences of `loja` or `barbearia`.
- `supabase/functions/dispatch-notifications/email.ts`: already uses `"seu estabelecimento"` (`:36`) and `"um estabelecimento"` (`:73`).

---

## 6. Cards & Icons (`P44`, `P53`, `P59`, `P63`, `P65`)

**Convert to `<Card>` (identical or cleaner visual result):**
- `src/features/booking-type/BookingTypeStep.tsx:29` → wrap content in `<Card variant="outlined">` inside `Pressable`.
- `src/features/shops/ShopLinkCard.tsx:43` → `<Card variant="outlined">` with `<View className="items-center gap-4">` (P59).
- `app/(owner)/settings.tsx:51` → `<Card variant="outlined">` for `asProfessional` toggle (P53).
- `app/(owner)/recurrence-plan-form.tsx:107-115` → wrap form inputs in `<Card>` (P40).
- `src/features/packages/BookingSteps.tsx:160` → `<Card testID={`${testIDPrefix}-summary`} variant="flat">`.
- `src/features/packages/PackageDetail.tsx:52` → `<Card variant="flat">` (`gap` row inside); `:68` → `<Card variant="outlined">` (P44).
- `src/features/services/ServiceAssignments.tsx:73` → `<Card variant="outlined">`.
- `app/(owner)/shop-profile.tsx:153` → preview card has flush top cover photo; keep hand-rolled (see below).

**Leave as hand-rolled (converting changes padding/borders/purpose or is a layout container):**
- `MenuBlock.tsx:13`, `RadioBlock.tsx:16`, `HubSearchOverlay.tsx:92,118`, `HubShopCard.tsx:58`, `package-form.tsx:145`, `shop-profile.tsx:153`: `overflow-hidden` with flush edge-to-edge dividers or cover photos (`Card` enforces `p-4`).
- `ErrorRetry.tsx:78`, `HubMissingNotice.tsx:17`, `InviteCard.tsx:24`, `ThemePreview.tsx:13,20`, `ProfessionalCard.tsx:29`, `ServiceCard.tsx:38` (out of scope layout!): custom border/selected/semantic colors.
- `AppointmentCard.tsx:51`, `StatTile.tsx:22`: shadow props / flex sizing directly on container.
- `BookingSummary.tsx:27`: customer booking flow (out of scope beyond wording).

**Icons (`P63`):**
- `src/components/domain/EmptyState.tsx:18`: change default `icon: Icon = Scissors` → `icon: Icon = Calendar` (neutral across salons, spas, aesthetics, nails, studios). Screens keep optional `icon` prop to pass their own (e.g. `Users`, `Package`, `Bell` — optional follow-up, not required here).
- `src/components/domain/ServiceCard.tsx:42`: swap `Scissors` → `Sparkles` (**icon import and JSX tag ONLY**; do not touch flex/width/layout — long-name overflow is queued separately).
- `src/components/domain/AppointmentCard.tsx:61`: swap `Scissors` → `Calendar` (already imported at `:3`!).
- Note: `owner/settings.tsx:53,67`, `owner/manage.tsx:29`, `my-profile/index.tsx:51` use `Scissors` as the "Services" menu icon — keep or swap to `Sparkles` (Q2).

---

## 7. Other Leftovers (One Short Paragraph Each)

- **`CustomerPicker` search label (`P26`):** `src/features/customers/CustomerPicker.tsx:89` sets `showLabel` with `staffField.label` (`"Telefone do cliente"`), while `owner/customers.tsx:75` and `clients/index.tsx:64` hide the label and use placeholder only. Leave `showLabel` in `CustomerPicker` because phone-first lookup is the point of booking; keep placeholder identical (`staffField.placeholder`). No code change needed.
- **`priceOnRequest` on pro services (`P29`):** `list_my_service_options` (`supabase/migrations/0035_standard_services.sql:51`) does not return `price_on_request`; `priceText(t, service.priceCents)` (`my-profile/services.tsx:65`) already treats `null` as `"A combinar"`. Add a short comment documenting the `priceCents === null` invariant (same approach as Block 3 `StaffBookingFlow`); no migration needed.
- **Professional recurrence tabs & manual button (`P37`, `P38`):** `app/(professional)/my-profile/recurrence.tsx:138` puts `recurring-manual` at the bottom after all cards, while `monthly-customers.tsx:181` puts it at the top of the `Active` tab. Add the same `Requests` / `Active` two-tab toggle (`recurrence.requestsTab` / `recurrence.activeTab`) to `my-profile/recurrence.tsx` and move `recurring-manual` to the top of `Active`. Ended/reactivate stays owner-only.
- **Duplicated report period helper (`P47`):** Move `ReportPeriod`, `rangeFor(period, today)`, and `<PeriodButtons period onChange testPrefix />` into `src/features/reports/PeriodControls.tsx` and reuse in `app/(owner)/revenue.tsx:48-55,201-210` and `app/(professional)/earnings.tsx:36-43,105-114` (keeping `revenue-period-*` and `earnings-period-*` testIDs).
- **Profile hub header (`P53`):** Extract optional small `ProfileHubHeader` (`Avatar` + name + e-mail + optional role label) in `src/features/account/ProfileHubHeader.tsx` only if it saves lines cleanly across `owner/settings.tsx:36-42`, `my-profile/index.tsx:29-40`, and `CustomerProfileMenu.tsx:33-43`. Low risk.
- **Owner `language.tsx` path (`P60`):** Leave at `app/(owner)/language.tsx` — moving breaks saved links/bookmarks for zero user gain.
- **`owner/professional-new.tsx` inline status (`P66`):** `app/(owner)/professional-new.tsx:83,98` shows inline `professional-new-status` and navigates after a 1500 ms `setTimeout` so the owner sees the invite outcome before leaving. Keep it (pinned by `owner-professionals.web.spec.ts:287,293,307` and `owner-professional-new-fresh.test.ts:47,53`).
- **Customer `StepIndicator` (`C4`):** Out of scope (only wording `C5` changes).

---

## 8. Existing Tests That Change on Purpose & Test IDs

**Test IDs kept:** `account-avatar`, `account-email`, `account-change-email`, `account-new-email`, `account-send-link`, `owner-full-name`, `owner-nickname`, `owner-save`, `professional-name`, `professional-bio`, `professional-save`, `profile-name`, `profile-nickname`, `profile-phone`, `profile-save`, `lunch-start`, `lunch-end`, `lunch-save`, `lunch-remove`, `revenue-period-*`, `earnings-period-*`, `recurring-manual`, `agenda-scope-store`. *(New: `owner-schedule-lunch` section / `lunch-*` inside owner schedule when viewing self; `profile-fields-card`, `account-email-card`.)*

| Test file | Line(s) | What changes on purpose |
| --- | --- | --- |
| `tests/e2e/owner-profile.web.spec.ts` | 106, 118–122 | Save button is now **above** `account-send-link` (`save.y < sendLink.y`); heading `"My details"`; label `"Save"` |
| `tests/e2e/professional-profile.web.spec.ts` | 158, 165–169 | Save button is now **above** `account-send-link` (`save.y < sendLink.y`); label `"Save"` |
| `tests/e2e/profile.web.spec.ts` | 19 | Menu/heading `"My data"` → `"My details"` |
| `tests/e2e/customer-lifecycle.web.spec.ts` | 174 | Heading `"My data"` → `"My details"` |
| `tests/unit/profile-components.test.ts` | 46 | Sample label `"My data"` → `"My details"` (optional) |
| `tests/e2e/i18n.web.spec.ts` | 105, 148 | `"Ir para o checkout"` → `"Continuar"`; `tab-revenue` `"Receita"` → `"Faturamento"` |
| `tests/e2e/schedule.spec.ts` | 105 | Heading `"Owner schedule"` → `"Schedule"` |
| `tests/e2e/owner-own-agenda.web.spec.ts` | 70, 127 | `agenda-scope-store` text `"Loja"`/`"Shop"` → `"Equipe"`/`"Team"` (if asserted) |
| `tests/unit/locale-parity.test.ts` | auto | Checks renamed/added/removed keys match across `pt.ts`, `en.ts`, `es.ts` |

*(No change to `tests/unit/owner-revenue-screen.test.ts:149`: PT `owner.revenue.shopIncome` stays `"Receita do estabelecimento"`. Also check `owner-schedule-toasts.test.ts` and `owner-info-hints.test.ts:26` when switching `owner/schedule.tsx` to `schedule.lunchTitle` / `schedule.closed`.)*

---

## 9. Tests to Add

- **Unit `tests/unit/account-details-screen.test.ts`:** renders `SkeletonBlock` while loading; late server data does **not** overwrite typed text (all 3 roles); `save` clears `typed` only after invalidations settle; double-tap `inFlightRef` calls `onSave` once; Save card renders above `account-email-card`; `useAvatarUpload` calls `onAvatarUploaded` for pro and validates size/type.
- **Unit `tests/unit/lunch-break-card.test.ts`:** `owner/schedule.tsx` renders `LunchBreakCard` when `selectedProfessional.userId === session.user.id`, hides editor (shows read-only line) for other pros, hides completely when owner does not serve; save calls `setMyLunchBreak` and invalidates `["owner-lunch"]`, `["my-lunch"]`, `["available-slots"]`, `["professional-slots"]`; remove opens `ConfirmDialog`.
- **Unit `tests/unit/empty-state-icons.test.ts`:** `EmptyState` default icon is not `Scissors`; accepts custom `icon` prop.
- **Unit `tests/unit/period-controls.test.ts`:** `rangeFor` returns exact 7-day, month-to-date, and 90-day ranges; `PeriodButtons` emits expected keys and testIDs.
- **Playwright:**
  - Owner serving as professional edits own lunch break on `/schedule`, switches to another professional and sees read-only lunch only.
  - All three `/account` screens on 360 px viewport: Save button above `account-email-card`, no overflow, `"My details"` heading in EN.
  - Owner agenda scope switch on 360 px viewport fits on one line without wrapping or clipping.

---

## 10. Parallel Work Split & Locale File Ownership

**Locale files (`pt.ts`, `en.ts`, `es.ts`) are the single shared bottleneck.** Commit **Part 0 first** (locales + tiny shared helpers only), then fan out Parts A–D simultaneously across separate worktrees with **zero overlapping files**.

| Order | Part | Owned files |
| --- | --- | --- |
| **First (alone)** | **0 — Locales** | `src/i18n/locales/pt.ts`, `src/i18n/locales/en.ts`, `src/i18n/locales/es.ts`, `tests/unit/locale-parity.test.ts`, `tests/e2e/i18n.web.spec.ts` *(all additions, renames, and replacements from Section 5; keep deprecated keys only if a part hasn't merged yet — drop them in a 2-line follow-up commit after A–D merge)* |
| **Parallel** | **A — My details** | `src/features/account/use-avatar-upload.ts` (new), `src/features/account/AccountDetailsScreen.tsx` (new), `src/features/account/ProfileHubHeader.tsx` (new, optional), `app/(owner)/owner-profile/account.tsx`, `app/(professional)/my-profile/account.tsx`, `app/(customer)/me/account.tsx`, `tests/unit/account-details-screen.test.ts`, `tests/e2e/owner-profile.web.spec.ts`, `tests/e2e/professional-profile.web.spec.ts`, `tests/e2e/profile.web.spec.ts`, `tests/e2e/customer-lifecycle.web.spec.ts` |
| **Parallel** | **B — Lunch break** | `src/features/schedule/LunchBreakCard.tsx` (new), `app/(owner)/schedule.tsx`, `app/(professional)/my-profile/availability.tsx`, `tests/unit/lunch-break-card.test.ts`, `tests/e2e/schedule.spec.ts` |
| **Parallel** | **C — Cards & icons** | `src/components/domain/EmptyState.tsx`, `src/components/domain/ServiceCard.tsx` (icon only), `src/components/domain/AppointmentCard.tsx` (icon only), `src/components/domain/AgendaCard.tsx`, `src/features/booking-type/BookingTypeStep.tsx`, `src/features/shops/ShopLinkCard.tsx`, `src/features/packages/BookingSteps.tsx`, `src/features/packages/PackageDetail.tsx`, `src/features/services/ServiceAssignments.tsx`, `app/(owner)/settings.tsx`, `app/(owner)/recurrence-plan-form.tsx`, `app/(professional)/my-profile/shop-link.tsx`, `app/(professional)/my-profile/services.tsx`, `tests/unit/empty-state-icons.test.ts` |
| **Parallel** | **D — Leftovers** | `src/features/reports/PeriodControls.tsx` (new), `app/(owner)/revenue.tsx`, `app/(professional)/earnings.tsx`, `app/(professional)/my-profile/recurrence.tsx`, `tests/unit/period-controls.test.ts`, `tests/e2e/owner-own-agenda.web.spec.ts` |

*(Follow-up cleanup commit after A–D merge: delete dead keys `professional.hub.menu.account`, `shopLinkScreen.titleProfessional`, `owner.schedule.closedDay`, `professional.availability.closed`, `owner.recurring.endSeries`, `owner.plans.quickMonthly`.)*

---

## 11. Risks & Covering Tests

| Risk | Why it matters | Covering test |
| --- | --- | --- |
| **Late profile refetch wipes user typing in My details** | Owner & pro previously used `useEffect` that clobbered drafts on refetch | `tests/unit/account-details-screen.test.ts` (all 3 roles) |
| **Pro avatar stops updating on public booking card** | Customers read `professionals.avatar_url`, not `profiles.avatar_url` | `tests/unit/account-details-screen.test.ts` asserts `onAvatarUploaded` runs for pro |
| **Owner edits another professional's lunch by mistake** | `set_my_lunch_break` always updates `auth.uid()`'s own row; wrong UI would silently edit owner instead | `tests/unit/lunch-break-card.test.ts` + Playwright switching between self and other pro |
| **Removing dead locale keys before A–D merge breaks CI** | Other branches still call old keys | Part 0 keeps old keys temporarily; tiny cleanup commit drops them after merge |
| **Changing `ServiceCard` touches price layout** | Queued overflow fix belongs to separate PR | Code review diff check: only `Scissors` → `Sparkles` import + icon line |
| **Narrow-phone wrap on `AgendaScopeSwitch`** | `"Estabelecimento"` (15 chars) wraps on 360 px next to `"Minha agenda"` | Playwright 360 px check; Q1 recommends `"Equipe"` / `"Team"` / `"Equipo"` |

---

## 12. Open Questions for the Product Owner

| # | Question | Options | Recommendation |
| --- | --- | --- | --- |
| Q1 | What short label should `owner.agenda.scopeStore` use in `AgendaScopeSwitch`? `"Estabelecimento"` (15 chars) wraps on narrow 360 px phones beside `"Minha agenda"`. | (a) `"Equipe"` / `"Team"` / `"Equipo"`; (b) `"Todos"` / `"All"` / `"Todos"`; (c) `"Negócio"` / `"Business"` / `"Negocio"` | **(a) `"Equipe"` / `"Team"` / `"Equipo"`** — 6 chars, clear contrast with `"Minha agenda"`, avoids `"loja"`. |
| Q2 | Menu/toggle items for "Services" (`owner/settings.tsx:53,67`, `owner/manage.tsx:29`, `my-profile/index.tsx:51`) still use the `Scissors` icon. Swap them too? | (a) Swap to `Sparkles` to match `ServiceCard`; (b) Keep `Scissors` for the Services menu row only | **(a) Swap to `Sparkles`** — zero scissors anywhere in non-barber businesses. |
| Q3 | Keep `owner/professional-new.tsx` inline status + 1500 ms auto-leave (`P66`)? | (a) Keep as-is; (b) Navigate immediately with `?saved=1` toast | **(a) Keep as-is** — invite outcome matters more than instant redirect, and tests pin it. |
