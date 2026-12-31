# Block 4 Plan — My Details, Owner Lunch Break, App Words & Leftovers

Date: 2026-12-30 · Spec: `docs/superpowers/specs/2026-12-30-details-leftovers-design.md` (Section 0 wins) · Model: `docs/superpowers/plans/2026-12-30-staff-booking.md`
Scope: Part 0 (locales + wording tests, runs first and alone), then Parts A–D in parallel in separate worktrees on top of Part 0, then merge + dead-key cleanup + Playwright.
Rules: simple English; reuse existing components; strict lint; no new dependency; no DB migration; avoid `barbearia`/`barber` outside `directory.*`; EN uses `customer`, `email`, `business`. Run Jest as `npx jest --maxWorkers=2`.

---

## 0. Rulings That Win Over Spec Body (`spec §0`)

1. My details Save button: **"Salvar" / "Save" / "Guardar"** (`profile.save`) in all three roles.
2. `LunchBreakCard` uses the same `typed` state pattern as My details — late refetches never replace text being typed.
3. `owner.revenue.shopIncome` keeps PT **"Receita do estabelecimento"** (net after payouts). EN becomes **"Business income"**.
4. `legal.gate` is legal text: untouched, including EN `"e-mail"`.
5. `ProfileHubHeader` (`P53`) is **left out**. The `asProfessional` toggle card in `app/(owner)/settings.tsx` stays in (converted to `<Card variant="outlined">`).
6. `P26` (`CustomerPicker` `showLabel`) and `P60` (`app/(owner)/language.tsx` path) need no change. `P29` gets a comment only.
7. Part 0 leaves the repo green alone by updating **every** existing unit and e2e test asserting an old text across `pt`/`en`/`es`. Keys still read by Parts A–D stay until the final cleanup commit.
8. Parts A, B, C, D run concurrently in separate worktrees branched from Part 0. Join, cleanup, and Playwright belong to the orchestrator.
9. Q1: `owner.agenda.scopeStore` = **"Equipe" / "Team" / "Equipo"**. Q3: keep `app/(owner)/professional-new.tsx` inline status + 1500 ms timer (`P66`). Pro plans (`my-profile/recurrence.tsx`) get `"Pedidos"` / `"Ativos"` tabs (`P37`) with `recurring-manual` on top of `"Ativos"` (`P38`).
10. Q2 icons (replaces `Sparkles` everywhere): Services menu rows (`owner/manage.tsx`, `my-profile/index.tsx`) → **`ClipboardList`**; serving-as-professional rows in `owner/settings.tsx` (`:53`, `:67`) → **`BriefcaseBusiness`**; `ServiceCard` → **no icon** (remove icon + gap only, keep layout untouched); `EmptyState` default and `AppointmentCard` → **`Calendar`**. Zero `Scissors` left in `app/` or `src/`.

---

## Ownership Table (One Part Per File — Zero Overlap Among A–D)

| Part | Owned files |
| --- | --- |
| **0 — Texts (first, alone)** | `src/i18n/locales/pt.ts`, `src/i18n/locales/en.ts`, `src/i18n/locales/es.ts`; unit tests: `tests/unit/locale-parity.test.ts`, `tests/unit/owner-calendar-label.test.ts`, `tests/unit/email-reminders-switch.test.ts`, `tests/unit/owner-professional-resend.test.ts`, `tests/unit/staff-time-step.test.ts`, `tests/unit/closed-dates-card.test.ts`, `tests/unit/error-retry-customer.test.ts`, `tests/unit/zenc-links-customer.test.ts`, `tests/unit/profile-components.test.ts`; e2e tests updated for wording only: `tests/e2e/i18n.web.spec.ts`, `tests/e2e/schedule.spec.ts` (`:105`), `tests/e2e/profile.web.spec.ts` (`:19`), `tests/e2e/customer-lifecycle.web.spec.ts` (`:174`), `tests/e2e/owner-profile.web.spec.ts` (`:222`), `tests/e2e/professional-profile.web.spec.ts` (`:116`), `tests/e2e/recurrence-request.web.spec.ts` (`:123`), `tests/e2e/self-booking-off.web.spec.ts` (`:45`), `tests/e2e/booking-window.web.spec.ts` (`:66,93,111`), `tests/e2e/owner-shop.web.spec.ts` (`:93`), `tests/e2e/owner-revenue.web.spec.ts` (`:376`), `tests/e2e/owner-own-agenda.web.spec.ts` (`:66` title) |
| **A — My details** | `src/features/account/use-avatar-upload.ts` (new), `src/features/account/AccountDetailsScreen.tsx` (new), `app/(owner)/owner-profile/account.tsx`, `app/(professional)/my-profile/account.tsx`, `app/(customer)/me/account.tsx`, `tests/unit/account-details-screen.test.ts` (new), `tests/e2e/owner-profile.web.spec.ts` (`:106,118-122`), `tests/e2e/professional-profile.web.spec.ts` (`:158,165-169`) |
| **B — Lunch break** | `src/features/schedule/LunchBreakCard.tsx` (new), `app/(owner)/schedule.tsx`, `app/(professional)/my-profile/availability.tsx`, `tests/unit/lunch-break-card.test.ts` (new), `tests/e2e/schedule.spec.ts` (new lunch test) |
| **C — Cards & icons** | `src/components/domain/EmptyState.tsx`, `src/components/domain/ServiceCard.tsx` (icon + gap only), `src/components/domain/AppointmentCard.tsx` (icon only), `src/components/domain/AgendaCard.tsx`, `src/features/appointments/PricePrompt.tsx`, `src/features/booking-type/BookingTypeStep.tsx`, `src/features/shops/ShopLinkCard.tsx`, `src/features/packages/BookingSteps.tsx`, `src/features/packages/PackageDetail.tsx`, `src/features/services/ServiceAssignments.tsx`, `app/(owner)/settings.tsx`, `app/(owner)/manage.tsx`, `app/(owner)/recurrence-plan-form.tsx`, `app/(professional)/my-profile/index.tsx`, `app/(professional)/my-profile/shop-link.tsx`, `app/(professional)/my-profile/services.tsx`, `tests/unit/empty-state-icons.test.ts` (new) |
| **D — Leftovers** | `src/features/reports/PeriodControls.tsx` (new), `app/(owner)/revenue.tsx`, `app/(professional)/earnings.tsx`, `app/(professional)/my-profile/recurrence.tsx`, `app/(owner)/monthly-customers.tsx`, `tests/unit/period-controls.test.ts` (new), `tests/unit/professional-recurrence-tabs.test.ts` (new) |

*Sequential note:* Part 0 lands **before** A–D branch, so edits in `owner-profile.web.spec.ts`, `professional-profile.web.spec.ts`, and `schedule.spec.ts` in Part 0 never run concurrently with Parts A/B. No two parallel parts (A, B, C, D) share any file.

**Renamed / replaced keys and who updates each caller:**
- `professional.hub.menu.account` → `profile.account.title` / `profile.menu.account`: **Part A** (`my-profile/account.tsx:98`) and **Part C** (`my-profile/index.tsx:31,44`).
- `owner.profile.save` / `professional.profile.save` → `profile.save`: **Part A** (via `AccountDetailsScreen`).
- `shopLinkScreen.titleProfessional` → `shopLinkScreen.title`: **Part C** (`my-profile/shop-link.tsx:18`).
- `owner.schedule.closedDay` / `professional.availability.closed` → `schedule.closed`: **Part B** (`schedule.tsx:218`, `availability.tsx:165`).
- `professional.availability.lunchTitle` → `schedule.lunchTitle`: **Part B** (`schedule.tsx:223`, `availability.tsx:174`, `LunchBreakCard.tsx`).
- `professional.agenda.{confirm,complete,noShow,priceTag,setPriceAndConfirm}` → `agendaCard.*`: **Part C** (`AgendaCard.tsx:53,64-66` and `PricePrompt.tsx:46`).
- `owner.plans.quickMonthly` → `owner.plans.quickWeekly`: **Part C** (`recurrence-plan-form.tsx:111`).
- `owner.recurring.endSeries` → `recurrence.endPlan`: **Part D** (`monthly-customers.tsx:231`).

---

## Part 0 — Texts & Wording Tests (First, Alone)

### Ready-to-paste locale contract (`src/i18n/locales/{pt,en,es}.ts`)

**New keys added (keep all old keys until final cleanup):**
| Key | pt-BR | en | es |
| --- | --- | --- | --- |
| `agendaCard.confirm` | `Confirmar` | `Confirm` | `Confirmar` |
| `agendaCard.complete` | `Marcar concluído` | `Mark completed` | `Marcar completada` |
| `agendaCard.noShow` | `Marcar falta` | `Mark no-show` | `Marcar ausencia` |
| `agendaCard.priceTag` | `A combinar` | `On request` | `A convenir` |
| `agendaCard.setPriceAndConfirm` | `Definir valor e confirmar` | `Set price and confirm` | `Definir valor y confirmar` |
| `schedule.closed` | `Fechado` | `Closed` | `Cerrado` |
| `schedule.lunchTitle` | `Pausa para almoço` | `Lunch break` | `Pausa para el almuerzo` |
| `owner.plans.quickWeekly` | `Semanal` | `Weekly` | `Semanal` |

**Changed keys (in place):**
| Key (`pt`/`en`/`es` line) | pt-BR | en | es |
| --- | --- | --- | --- |
| `tabs.revenue` (`pt:97,es:97`) | `Faturamento` | `Revenue` (keep) | `Facturación` |
| `tabs.calendar` (`en:97`) | `Agenda` (keep) | `Agenda` | `Agenda` (keep) |
| `profile.save` (`pt:535`) | `Salvar` | `Save` | `Guardar` |
| `profile.menu.account` & `profile.account.title` (`en:495,497`) | `Meus dados` (keep) | `My details` | `Mis datos` (keep) |
| `owner.services.title` (`en:1060`) | `Serviços` (keep) | `Services` | `Servicios` (keep) |
| `owner.schedule.title` (`en:1150`) | `Horários` (keep) | `Schedule` | `Horarios` (keep) |
| `owner.agenda.scopeStore` (`pt:825,en:826,es:825`) | `Equipe` | `Team` | `Equipo` |
| `owner.recurring.active` / `inactive` (`pt:1081,1093`) | `Ativo` / `Inativo` | keep | keep |
| `book.continueToCheckout` (`pt:233,en:234,es:233`) | `Continuar` | `Continue` | `Continuar` |
| `book.reviewTitle` (`pt:250,en:251,es:250`) | `Revisar agendamento` | `Review booking` | `Revisar reserva` |
| `staffOverride.manyBadge` (`en:212`) | keep | `{{count}} customers` | keep |
| `common.noShop` (`en:80`) | keep | `No business found.` | keep |
| `book.noShops` (`en:247`) / `book.shopsError` (`en:255`) | keep | `No businesses available` / `Unable to load businesses.` | keep |
| `recurrence.cancelDialogBody` (`pt:292,en:293,es:292`) | `O estabelecimento vai confirmar. Seu plano continua ativo até lá.` | `The business will confirm it. Your plan stays active until then.` | `El establecimiento lo confirmará. Tu plan sigue activo hasta entonces.` |
| `recurrence.noPlansShop` (`pt:296,en:297,es:296`) | `O estabelecimento ainda não tem planos de recorrência.` | `The business has no recurrence plans yet.` | `El establecimiento aún no tiene planes de recurrencia.` |
| `links.lockedBody` (`pt:544`) | `Marcado pelo estabelecimento. Para mudar, fale com o estabelecimento.` | keep | keep |
| `profile.deleteWarning` (`en:531`) | keep | `...in the business's records...contact the business...` | keep |
| `shop.contactToChange` (`en:544`) | keep | `To change this appointment, contact the business.` | keep |
| `owner.shop.closedConfirmTitle` (`pt:716,en:717,es:716`) | `Fechar o estabelecimento?` | `Close the business?` | `¿Cerrar el establecimiento?` |
| `owner.shop.closedConfirmBody` (`pt:717,en:718,es:717`) | `O estabelecimento ficará fechado em {{date}} para todos os profissionais. Os clientes não poderão agendar nesse dia.` | `The business will be closed on {{date}} for every professional. Customers will not be able to book that day.` | `El establecimiento estará cerrado el {{date}} para todos los profesionales. Los clientes no podrán reservar ese día.` |
| `owner.shop.closedConfirm` (`pt:718,en:719,es:718`) | `Fechar o estabelecimento` | `Close the business` | `Cerrar el establecimiento` |
| `owner.shop.closedAdded` (`en:722`) | keep | `Business closed on that date.` | keep |
| `owner.shop.saved` / `saveError` (`en:735-736`) | keep | `Business details saved.` / `Could not save the business details.` | keep |
| `owner.profile.shopHoursCopied` (`en:749`) | keep | `We copied the business hours for you.` | keep |
| `owner.revenue.colShopShare` (`en:791`) | keep | `Business share` | keep |
| `owner.revenue.shopIncome` (`en:812`) | **keep `"Receita do estabelecimento"`** | `Business income` | keep |
| `owner.schedule.copyShopHours` (`en:1129`) | keep | `Copy the business hours` | keep |
| `professional.compensation.ownerHint` (`en:1264`) | keep | `Set by the business owner.` | keep |
| `professional.account.nameHint` (`en:1268`) | keep | `Your public name is set by the business owner.` | keep |
| `professional.myServices.empty` (`en:1271`) | keep | `The business has no services yet.` | keep |
| `professional.availability.hoursNote` (`en:1292`) | keep | `Your weekly hours are set by the business owner. Ask them to change them.` | keep |
| `errors.codes.REPORT_FORBIDDEN` (`en:1489`) | keep | `Only the business owner can see this report.` | keep |
| `errors.codes.ACCOUNT_DELETION_BLOCKED` (`en:1516`) | keep | `Cancel your upcoming appointments (or contact the business about your recurring schedule) before deleting your account.` | keep |
| `errors.codes.DAILY_BOOKING_LIMIT` (`en:1529`) | keep | `You already have an appointment on this local business date.` | keep |
| EN `"e-mail"` → `"email"` / `"E-mail"` → `"Email"` (`en:55,485,487-491,545,546,624,846,1481`) | keep PT `"e-mail"` | replace `e-mail`/`E-mail`/`e-mails` → `email`/`Email`/`emails` (**skip `legal.gate` `en:669`**) | keep |
| `examples.bio` (`pt/en/es:9`) | `Atendimento personalizado desde 2015` | `Personalised care since 2015` | `Atención personalizada desde 2015` |
| `examples.description` (`pt/en/es:13`) | `Atendimento completo, 30 min` | `Full session, 30 min` | `Sesión completa, 30 min` |
| `examples.note` (`pt/en/es:19`) | `Prefere atendimento silencioso` | `Prefers a quiet session` | `Prefiere una sesión tranquila` |
| `examples.planTitle` (`pt/en/es:27`) | `Plano mensal` | `Monthly plan` | `Plan mensual` |
| `owner.shopProfile.descriptionExample` (`pt/en/es:693`) | `Ex.: Atendimento com hora marcada.` | `E.g. Care by appointment.` | `Ej.: Atención con cita.` |
| `professional.clients.notePlaceholder` (`pt/en/es:1220`) | `Preferências, alergias, detalhes do atendimento…` | `Preferences, allergies, session details…` | `Preferencias, alergias, detalles de la sesión…` |

### Steps (tests first)
1. Update the unit tests listed below to expect the new strings, and update the e2e assertions below.
2. Add the 8 new keys (`agendaCard.*`, `schedule.*`, `owner.plans.quickWeekly`) and edit all changed keys in `pt.ts`, `en.ts`, `es.ts`. Do **not** delete any old key yet.
3. Confirm `locale-parity.test.ts` and `field-examples.test.ts` pass.

### Existing tests changed in Part 0 (file, line, why)
- `tests/unit/owner-calendar-label.test.ts:4,7` — EN `tabs.calendar` `"Calendar"` → `"Agenda"` (update test title + assertion; `owner.agenda.title*` unchanged).
- `tests/unit/email-reminders-switch.test.ts:36` — `"E-mail reminders"` → `"Email reminders"`.
- `tests/unit/owner-professional-resend.test.ts:81` — `/Too many e-mails/` → `/Too many emails/` (keep mock `DomainError` message unchanged or update too).
- `tests/unit/staff-time-step.test.ts:79` — `"2 clients"` → `"2 customers"`.
- `tests/unit/closed-dates-card.test.ts:58` — `"The shop will be closed..."` → `"The business will be closed..."`.
- `tests/unit/error-retry-customer.test.ts:403` — `queryByText("A loja ainda não tem planos de recorrência.")` → `"O estabelecimento ainda não tem planos de recorrência."`.
- `tests/unit/zenc-links-customer.test.ts:67` — `"...fale com a loja."` → `"...fale com o estabelecimento."`.
- `tests/unit/profile-components.test.ts:46` — sample label `"My data"` → `"My details"` (optional).
- `tests/e2e/i18n.web.spec.ts:105,148` — `"Ir para o checkout"` → `"Continuar"`; `tab-revenue` `aria-label` `"Receita"` → `"Faturamento"`.
- `tests/e2e/schedule.spec.ts:105` — heading `"Owner schedule"` → `"Schedule"`.
- `tests/e2e/profile.web.spec.ts:19` — `"My data"` → `"My details"`.
- `tests/e2e/customer-lifecycle.web.spec.ts:174` — heading `"My data"` → `"My details"`.
- `tests/e2e/owner-profile.web.spec.ts:222` — `"We copied the shop hours for you."` → `"We copied the business hours for you."`.
- `tests/e2e/professional-profile.web.spec.ts:116` — `"Set by the shop owner."` → `"Set by the business owner."`.
- `tests/e2e/recurrence-request.web.spec.ts:123` — `"The shop has no recurrence plans yet."` → `"The business has no recurrence plans yet."`.
- `tests/e2e/self-booking-off.web.spec.ts:45`, `tests/e2e/booking-window.web.spec.ts:66,93,111`, `tests/e2e/owner-shop.web.spec.ts:93` — `"Shop details saved."` → `"Business details saved."`.
- `tests/e2e/owner-revenue.web.spec.ts:376` — `"Shop income"` → `"Business income"`.
- `tests/e2e/owner-own-agenda.web.spec.ts:66` — title only (`Loja` → `Equipe`); no assertion changes (only `agenda-scope-store` testID is asserted).

**Must NOT change:** `legal.gate` (`en:669`, `pt`, `es`); PT `owner.revenue.shopIncome` (`"Receita do estabelecimento"`, so `tests/unit/owner-revenue-screen.test.ts:149` stays green); `src/features/legal/**`, `supabase/templates/**`, `supabase/functions/dispatch-notifications/email.ts`; `directory.categories.barber` / `directory.terms.barber`; `common.allDay` / `absenceAllDay` (`P34`); `professional.profile.saved` (`"Profile saved."` — pinned by `professional-profile.web.spec.ts:81`); `owner.agenda.title*` (`Day/Week/Month calendar`); `tests/e2e/shop-closed.web.spec.ts:46` (uses `common.email` `"E-mail"` in PT).

**Done when:** `npx jest --maxWorkers=2 tests/unit/locale-parity.test.ts tests/unit/field-examples.test.ts tests/unit/owner-calendar-label.test.ts tests/unit/email-reminders-switch.test.ts tests/unit/owner-professional-resend.test.ts tests/unit/staff-time-step.test.ts tests/unit/closed-dates-card.test.ts tests/unit/error-retry-customer.test.ts tests/unit/zenc-links-customer.test.ts tests/unit/profile-components.test.ts tests/unit/owner-revenue-screen.test.ts` · `npx tsc --noEmit` · `npx eslint src/i18n/locales/pt.ts src/i18n/locales/en.ts src/i18n/locales/es.ts`

---

## Part A — My Details (`P54`–`P57`, `C10`)

### Exact behaviour required (line by line from today's 3 `account.tsx` files)
| Behaviour | Owner (`owner-profile/account.tsx`) | Professional (`my-profile/account.tsx`) | Customer (`me/account.tsx`) |
| --- | --- | --- | --- |
| Queries | `useMyProfile()` | `useMyProfile()` + `["my-professional-profile", sessionProfile?.userId]` | `useMyProfile()` + `["my-customers", shopId]` (`enabled: Boolean(shopId)`) |
| Loading | `profile.isLoading` | `profile.isLoading \|\| professional.isLoading` | `profile.isLoading` (customers query enriches name/phone) |
| Load error | `profile.error` | `profile.error ?? professional.error` | `profile.error` (customer lookup failure does not block account edits) |
| Fields & edit | `fullName` (`owner-full-name`, `maxLength={100}`), `nickname` (`owner-nickname`, `autoCapitalize="words"`) | `name` read-only (`professional-name`, `professional.account.nameHint`), `bio` multiline (`professional-bio`, `professional.account.bioHint`) | `fullName` (`profile-name`, `maxLength={100}`), `nickname` (`profile-nickname`), `phone` (`PhoneInput`, `profile-phone`, `returnKeyType="done"`, `onSubmitEditing` submits when `!save.isPending && ready`) |
| Field chain | `useFieldChain(2)` | none (single multiline `bio`) | `useFieldChain(3)` |
| Stored source | `fullName = profile.data?.fullName ?? ""`, `nickname = profile.data?.nickname ?? ""` | `bio = professional.data?.bio ?? ""` | `storedPhone = phoneDigits(profile.data?.phone ?? customer?.phone ?? "")` (shop record fills a phone the account lacks — `??`, never `\|\|`); `storedFullName = profile.data?.fullName \|\| customer?.fullName \|\| ""`; `storedNickname = profile.data?.nickname ?? ""` |
| Phone rule | — | — | `if (phone && phone !== storedPhone && !normalizeBrPhone(phone)) return setPhoneError(true);` — odd stored number sent back unchanged is left to server; typing clears `phoneError` |
| Save RPC | `updateMyStaffProfile(supabase, { fullName, nickname })` | `updateMyProfessionalProfile(supabase, { avatarUrl: professional.data?.avatarUrl ?? null, bio })` (never wipes `avatarUrl`) | `updateMyProfile(supabase, { fullName, nickname: nickname.trim() \|\| null, phone: phone.trim() \|\| null })` |
| Save disabled | `save.isPending \|\| !profile.data \|\| fullName.trim().length === 0` | `save.isPending \|\| !professional.data` | `save.isPending \|\| !profile.data` |
| Save feedback | `profile.saved` / `profile.saveError` | `professional.profile.saved` / `professional.profile.saveError` | `profile.saved` / `profile.saveError` |
| Save invalidates | `[["my-profile"]]` | `[["my-professional-profile"]]` | `[["my-customers"], ["my-profile"]]` |
| Photo avatar | `name={profile.data?.fullName}`, `uri={profile.data?.avatarUrl}` | `name={professional.data?.name}`, `uri={profile.data?.avatarUrl ?? professional.data?.avatarUrl}` | `name={fullName}`, `uri={profile.data?.avatarUrl}` |
| Photo extra step | none | `getPublicUrl(path)` → `updateMyProfessionalProfile(supabase, { avatarUrl: publicUrl, bio: professional.data?.bio ?? null })` (keeps **server** `bio`, not unsaved draft) | none |
| Photo invalidates | `[["my-profile"]]` | `[["my-profile"], ["my-professional-profile"]]` | `[["my-profile"]]` |
| E-mail card | Separate `<Card variant="outlined" testID="account-email-card">` **below** `<Card testID="profile-fields-card">` containing Save | Same | Same |
| Keyboard/Save guard | `inFlightRef` guards same-frame double tap on Save (`onSettled` resets `inFlightRef.current = false`) | Same | Same (also guards `onSubmitEditing`) |

### Ready-to-paste contracts

`src/features/account/use-avatar-upload.ts`:
```ts
export type AvatarUploadOptions = {
  avatarPath: string | null | undefined;
  invalidateKeys?: readonly (readonly string[])[];
  onError: (caught: unknown, fallback: string) => void;
  onInvalid: (message: string) => void;
  onUploaded?: (publicUrl: string) => Promise<void>;
};
// Calls launchImageLibraryAsync -> manipulateAsync (512 px JPEG, base64, compress 0.8) -> base64ToArrayBuffer
// -> validateAvatar({ size, type: "image/jpeg" }) -> uploadMyAvatar -> onUploaded(publicUrl) if set
// -> invalidates ["my-profile"] + invalidateKeys on "saved".
```

`src/features/account/AccountDetailsScreen.tsx`:
```ts
export type AccountDraft = { bio?: string; fullName: string; nickname?: string; phone?: string };
export type AccountDetailsProps = {
  avatarName: string;
  avatarPath: string | null | undefined;
  avatarUri: string | null | undefined;
  invalidateKeys: readonly (readonly string[])[];
  isLoading: boolean;
  loadError: unknown;
  onAvatarUploaded?: (publicUrl: string) => Promise<void>;
  onRetry: () => void;
  onSave: (draft: AccountDraft) => Promise<void>;
  ready: boolean; // owner/customer: Boolean(profile.data); professional: Boolean(professional.data)
  role: "customer" | "owner" | "professional";
  savedMessageKey: "professional.profile.saved" | "profile.saved";
  saveErrorKey: "professional.profile.saveError" | "profile.saveError";
  stored: AccountDraft;
  testPrefix: "owner" | "professional" | "profile";
};
```
- **Late data & typing:** `const [typed, setTyped] = useState<Partial<AccountDraft>>({})`. Displayed values = `typed.field ?? stored.field`. For `role === "owner"`, disable Save when `fullName.trim().length === 0` (evaluated on the *effective* `fullName`, not `stored`). On `save.onSuccess`: show toast, `await Promise.all(invalidateKeys.map((queryKey) => queryClient.invalidateQueries({ queryKey })))`, **then** `setTyped({})` so old server data never flashes back and late refetches never clobber edits.
- **Loading state:** `isLoading` renders `<ScreenHeader>` + `<SkeletonCircle size={88} />` + `<SkeletonBlock height={180} width={320} />` inside `profile-fields-card`; Save disabled. `EmailChangeCard` (local private component in `AccountDetailsScreen.tsx`) still shows `session?.user.email` or skeleton while loading.
- **Error state:** `loadError` renders `<ErrorRetry onRetry={onRetry} />` above the card (never clears already-typed text if a refetch fails).
- **Layout order:** `ScreenHeader` (`t("profile.account.title")`) → Avatar + Change photo → `<Card testID="profile-fields-card">` (role fields + Save button labeled `t("profile.save")`, testID `${testPrefix}-save`) → `<Card variant="outlined" testID="account-email-card">` (`account-email`, `account-change-email`, expandable `account-new-email` + `account-send-link` + Cancel) → single `<Toast>`.
- **Field testIDs kept:** `owner-full-name`, `owner-nickname`, `owner-save`; `professional-name`, `professional-bio`, `professional-save`; `profile-name`, `profile-nickname`, `profile-phone`, `profile-save`; `account-avatar`, `account-email`, `account-change-email`, `account-new-email`, `account-send-link`.

### Steps (tests first)
1. Write `tests/unit/account-details-screen.test.ts`:
   - *loading shows skeleton and disables Save* — avatar + fields skeletons visible, Save disabled.
   - *load error renders ErrorRetry and calls onRetry*.
   - *late server data never overwrites typing (all 3 roles)* — type into field, rerender with new `stored`, typed text stays.
   - *save waits for invalidations before clearing typed* — deferred invalidation promise keeps typed text until resolved, then follows updated `stored`.
   - *double tap / same-frame Enter calls onSave once* (`inFlightRef`, including customer `profile-phone` `onSubmitEditing`).
   - *Save button renders inside `profile-fields-card` above `account-email-card`* for all 3 roles; button label is `"Salvar"`.
   - *owner save disabled when `fullName.trim()` is empty; invalidates `["my-profile"]` only*.
   - *professional `name` is read-only, `save` sends server `avatarUrl` + typed `bio` and invalidates `["my-professional-profile"]`*.
   - *professional avatar upload calls `onAvatarUploaded(publicUrl)` and invalidates `["my-profile"]` + `["my-professional-profile"]`; invalid size/type shows `profile.account.photoInvalid` and does not upload*.
   - *customer phone: shop record fills missing `profile.phone`, does not overwrite present `profile.phone`; odd stored number sent back unchanged calls `onSave`; edited invalid number sets `phoneError` without calling `onSave`; save invalidates `["my-customers"]` + `["my-profile"]`*.
   - *e-mail card validates address, disables `account-send-link` when invalid, shows `emailSent` and closes form on success*.
2. Create `src/features/account/use-avatar-upload.ts` and `src/features/account/AccountDetailsScreen.tsx`.
3. Rewrite the 3 route files (`owner-profile/account.tsx`, `my-profile/account.tsx`, `me/account.tsx`) as thin adapters (~20–30 lines each).
4. Update `tests/e2e/owner-profile.web.spec.ts:106,118-122` (`save.y < sendLink.y`, title `"My details"`, label `"Save"`) and `tests/e2e/professional-profile.web.spec.ts:158,165-169` (`save.y < sendLink.y`, label `"Save"`).

**Must NOT change:** `use-my-profile.ts`, `src/features/account/api.ts`, `src/features/account/avatar.ts`, `src/features/account/CustomerProfileMenu.tsx` (no `ProfileHubHeader` per §0.5), `tests/unit/enter-submit-customer.test.ts` (must pass unchanged).

**Done when:** `npx jest --maxWorkers=2 tests/unit/account-details-screen.test.ts tests/unit/enter-submit-customer.test.ts tests/unit/staff-profile.test.ts tests/unit/avatar.test.ts` · `npx tsc --noEmit` · `npx eslint src/features/account/use-avatar-upload.ts src/features/account/AccountDetailsScreen.tsx app/(owner)/owner-profile/account.tsx app/(professional)/my-profile/account.tsx app/(customer)/me/account.tsx`

---

## Part B — Owner's Own Lunch Break (`P32`)

### What `availability.tsx` does today (line by line)
- `:29` `const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;`; `:39-40` `lunchStart`/`lunchEnd` state.
- `:50` `lunch = useQuery({ queryFn: () => getMyLunchBreak(supabase), queryKey: ["my-lunch", profile?.userId] })`.
- `:57-60` `useEffect` resets `lunchStart`/`lunchEnd` whenever `lunch.data` changes (**replace with `typed` state in `LunchBreakCard` per §0.2!**).
- `:69` `lunchValid = TIME.test(lunchStart) && TIME.test(lunchEnd) && lunchStart < lunchEnd`.
- `:70-78` `saveLunch` calls `setMyLunchBreak(supabase, value)`; `onError` → `t("professional.availability.lunchError")`; `onSuccess` → `t("professional.availability.lunchSaved")` + invalidates `["my-lunch"]`, `["professional-slots"]`.
- `:135,231-240` `lunchConfirm = useConfirmation<true>(saveLunch.isPending)` opens `ConfirmDialog` (`confirm.removeLunch.*`) before calling `saveLunch.mutate(null, { onSettled: lunchConfirm.cancel })`.
- `:174-185` heading `lunchTitle`, `ErrorRetry` (`availability-lunch-retry`), `<Card variant="outlined">` with `lunchHint`, `lunch-start`/`lunch-end` `TimeInput`s, `lunch-save`, and conditional `lunch-remove` (only when `lunch.data` is non-null).

### How `owner/schedule.tsx` knows the professional on screen is the owner
- `list_owner_professionals` (`supabase/migrations/0099_fixed_salary.sql:702-736`) returns `user_id`, mapped to `OwnerProfessional.userId: string | null` (`src/features/professionals/types.ts:25`, `api.ts:75`).
- Today `app/(owner)/schedule.tsx:49` only destructures `{ supabase }` from `useSupabaseSession()`. Change to `{ session, supabase } = useSupabaseSession()`.
- Owner-is-selected guard: **`const isSelf = Boolean(session?.user.id) && selectedProfessional?.userId === session?.user.id;`**.
- **Safety:** `set_my_lunch_break` (`0048_professional_lunch_break.sql:19-38`) always updates `where user_id = auth.uid() and active`. Show `LunchBreakCard` **only** when `isSelf` is true; for every other professional keep the read-only `schedule-lunch` line (`:223`). No DB migration needed.

### Ready-to-paste contract — `src/features/schedule/LunchBreakCard.tsx`
```ts
export type LunchBreakCardProps = {
  busy?: boolean;
  lunch: { end: string; start: string } | null;
  onFeedback: (message: string, variant: "error" | "success") => void;
  testID?: string; // e.g. "owner-schedule-lunch" on owner/schedule.tsx
};
```
- Uses `typed` state (`{ end?: string; start?: string }`), never `useEffect`: `start = typed.start ?? lunch?.start ?? ""`, `end = typed.end ?? lunch?.end ?? ""`.
- `lunchValid = TIME.test(start) && TIME.test(end) && start < end`.
- `saveLunch` calls `setMyLunchBreak(supabase, value)`; on success shows `t("professional.availability.lunchSaved")`, awaits invalidation of **`["my-lunch"]`, `["owner-lunch"]`, `["professional-slots"]`, `["available-slots"]`**, then `setTyped({})`.
- Remove button shown only when `lunch !== null`; opens its own `ConfirmDialog` reusing `confirm.removeLunch.*`.
- Renders heading `t("schedule.lunchTitle")` + `<Card variant="outlined" testID={testID}>` with `lunch-start`, `lunch-end`, `lunch-save`, `lunch-remove`.
- Both `schedule.tsx` and `availability.tsx` switch `owner.schedule.closedDay` / `professional.availability.closed` → `schedule.closed`, and `professional.availability.lunchTitle` → `schedule.lunchTitle`.

### Steps (tests first)
1. Write `tests/unit/lunch-break-card.test.ts`:
   - *late `lunch` prop update does not overwrite typed `start`/`end`*; *clears `typed` only after invalidations settle on save*.
   - *save validates `HH:MM` and `start < end`, calls `setMyLunchBreak`, invalidates `my-lunch`, `owner-lunch`, `professional-slots`, `available-slots`*.
   - *remove opens `ConfirmDialog` (`confirm.removeLunch.*`), confirms with `setMyLunchBreak(supabase, null)`*.
   - *`owner/schedule.tsx` renders `owner-schedule-lunch` when `selectedProfessional.userId === session.user.id` and hides read-only `schedule-lunch`*.
   - *`owner/schedule.tsx` hides editor and shows read-only `schedule-lunch` when viewing another professional (even if owner serves)*.
   - *`owner/schedule.tsx` hides editor completely when owner does not serve (no pro has `userId === session.user.id`)*.
2. Create `src/features/schedule/LunchBreakCard.tsx`.
3. Update `app/(professional)/my-profile/availability.tsx` to render `<LunchBreakCard>` and use `schedule.closed`.
4. Update `app/(owner)/schedule.tsx` to read `session`, compute `isSelf`, render `<LunchBreakCard testID="owner-schedule-lunch">` inside `isSelf` branch (and read-only line otherwise), and use `schedule.closed` + `schedule.lunchTitle`.
5. Add Playwright check to `tests/e2e/schedule.spec.ts`: owner serving edits own lunch break, switches to another professional, sees read-only lunch only.

**Must NOT change:** `0048_professional_lunch_break.sql`, `getMyLunchBreak`/`setMyLunchBreak`/`listShopLunchBreaks`, absence conflict flow, `owner-schedule-toasts.test.ts`, `owner-schedule-professionals.test.ts`, and `owner-info-hints.test.ts` (their `useSupabaseSession` mock omits `session`, so `Boolean(session?.user.id)` evaluates safely to `false`).

**Done when:** `npx jest --maxWorkers=2 tests/unit/lunch-break-card.test.ts tests/unit/professional-availability.test.ts tests/unit/owner-schedule-toasts.test.ts tests/unit/owner-schedule-professionals.test.ts tests/unit/owner-info-hints.test.ts` · `npx tsc --noEmit` · `npx eslint src/features/schedule/LunchBreakCard.tsx app/(owner)/schedule.tsx app/(professional)/my-profile/availability.tsx`

---

## Part C — Cards, Icons & Shared Card Keys (`P15`, `P29`, `P40`, `P44`, `P53`, `P58`, `P59`, `P63`, `P65`)

### Steps (tests first)
1. Write `tests/unit/empty-state-icons.test.ts`:
   - *`EmptyState` default icon renders `Calendar` (not `Scissors`)*; *accepts custom `icon` prop*.
   - *`ServiceCard` renders no `Scissors` icon (and no extra icon gap) while keeping name, duration, price*.
   - *`AppointmentCard` renders no `Scissors` icon*.
2. **Icons (§0.10 — zero `Scissors` left anywhere in `app/` or `src/`):**
   - `src/components/domain/EmptyState.tsx:3,18`: `Scissors` → `Calendar`.
   - `src/components/domain/AppointmentCard.tsx:3,61`: remove `Scissors` import; render `<Calendar color={colors.neutral[600]} size={16} />` (already imported).
   - `src/components/domain/ServiceCard.tsx:2,41-43`: remove `Scissors` import, remove `<Scissors ... />`, remove wrapping `<View className="flex-row items-center gap-2">` **gap only** (leave inner name/clock `<View>` and right price `<Text>` layout untouched — overflow fix is out of scope).
   - `app/(owner)/manage.tsx:2,29`: `Scissors` → `ClipboardList`.
   - `app/(professional)/my-profile/index.tsx:3,51`: `Scissors` → `ClipboardList`; `:31,44` switch `professional.hub.menu.account` → `profile.menu.account`.
   - `app/(owner)/settings.tsx:2,53,67`: `Scissors` → `BriefcaseBusiness`; `:51` wrap toggle section in `<Card variant="outlined">`.
3. **Cards:**
   - `src/features/booking-type/BookingTypeStep.tsx:29`: wrap option content in `<Card variant="outlined">` inside `Pressable` (keep `testID={\`booking-type-${type}\`}`).
   - `src/features/shops/ShopLinkCard.tsx:43`: replace hand-rolled QR box with `<Card variant="outlined"><View className="items-center gap-4">...</View></Card>`.
   - `app/(owner)/recurrence-plan-form.tsx:107-115`: wrap plan fields inside `<Card>`. Line `:111` switch `owner.plans.quickMonthly` → `owner.plans.quickWeekly`.
   - `src/features/packages/BookingSteps.tsx:160`: `<Card testID={\`${testIDPrefix}-summary\`} variant="flat">`.
   - `src/features/packages/PackageDetail.tsx:52`: `<Card variant="flat">` with inner row `<View className="flex-row items-center justify-between gap-3">`; `:68` `<Card variant="outlined">`.
   - `src/features/services/ServiceAssignments.tsx:73`: `<Card variant="outlined">`.
4. **Shared keys & comment:**
   - `src/components/domain/AgendaCard.tsx:53,64-66`: `professional.agenda.{priceTag,setPriceAndConfirm,confirm,complete,noShow}` → `agendaCard.*`.
   - `src/features/appointments/PricePrompt.tsx:46`: `professional.agenda.setPriceAndConfirm` → `agendaCard.setPriceAndConfirm`.
   - `app/(professional)/my-profile/shop-link.tsx:18`: `shopLinkScreen.titleProfessional` → `shopLinkScreen.title`.
   - `app/(professional)/my-profile/services.tsx:65`: add short comment (`P29`) explaining `list_my_service_options` (`0035_standard_services.sql:51`) omits `price_on_request` and `priceText(t, service.priceCents)` handles `null` as on-request.

**Must NOT change:** `ServiceCard` flex/width/price overflow layout; hand-rolled containers listed in spec §6 (`MenuBlock`, `RadioBlock`, `HubSearchOverlay`, `HubShopCard`, `package-form.tsx:145`, `shop-profile.tsx:153`, `ErrorRetry`, `HubMissingNotice`, `InviteCard`, `ThemePreview`, `ProfessionalCard`, `AppointmentCard` outer container, `StatTile`, `BookingSummary`); `profile-hubs-consistency.test.ts` invariants (`InstallPrompt` before `Avatar`, `Lock` on privacy, no `UserCog`).

**Done when:** `npx jest --maxWorkers=2 tests/unit/empty-state-icons.test.ts tests/unit/empty-state.test.ts tests/unit/service-card.test.ts tests/unit/appointment-card.test.ts tests/unit/booking-type-step.test.ts tests/unit/package-detail.test.ts tests/unit/package-booking-steps.test.ts tests/unit/service-assignments.test.ts tests/unit/shop-link-card.test.ts tests/unit/profile-hubs-consistency.test.ts` · `npx tsc --noEmit` · `npx eslint` on changed files (plus check zero `Scissors` matches in `app/` and `src/`).

---

## Part D — Leftovers: Shared Report Periods & Pro Recurrence Tabs (`P37`, `P38`, `P39`, `P47`)

### Ready-to-paste contract — `src/features/reports/PeriodControls.tsx`
```ts
import { useTranslation } from "react-i18next";
import { View } from "react-native";

import { Button } from "../../components/ui/Button";
import { addLocalDays } from "../../lib/dates/calendar-strip-days";

export type ReportPeriod = "month" | "quarter" | "week";
const PERIOD_KEYS = ["week", "month", "quarter"] as const;
const LABELS: Record<ReportPeriod, string> = {
  month: "professional.reports.periodMonth",
  quarter: "professional.reports.periodQuarter",
  week: "professional.reports.periodWeek",
};

export function rangeForPeriod(period: ReportPeriod, today: string) {
  if (period === "week") return { end: today, start: addLocalDays(today, -6) };
  if (period === "quarter") return { end: today, start: addLocalDays(today, -89) };
  return { end: today, start: `${today.slice(0, 8)}01` };
}

export function PeriodButtons({ onChange, period, testPrefix }: {
  onChange: (period: ReportPeriod) => void;
  period: ReportPeriod;
  testPrefix: "earnings" | "revenue";
}) {
  const { t } = useTranslation();
  return (
    <View className="w-full max-w-[420px] flex-row flex-wrap gap-2">
      {PERIOD_KEYS.map((key) => (
        <Button key={key} label={t(LABELS[key])} onPress={() => onChange(key)} size="sm" testID={`${testPrefix}-period-${key}`} variant={period === key ? "dark" : "outline"} />
      ))}
    </View>
  );
}
```

### Steps (tests first)
1. Write `tests/unit/period-controls.test.ts`:
   - *`rangeForPeriod` returns exact 7-day (`week`), month-to-date (`month`), and 90-day (`quarter`) ranges*.
   - *`PeriodButtons` renders `week`/`month`/`quarter` with `${testPrefix}-period-${key}`, highlights active (`variant="dark"`), calls `onChange`*.
2. Write `tests/unit/professional-recurrence-tabs.test.ts`:
   - *default tab is `requests` (`recurring-tab-requests`); shows requests + cancellations, hides `activePlans` and `recurring-manual`*.
   - *switching to `active` (`recurring-tab-active`) shows `recurring-manual` **above** active plan cards, shows empty state when no active plans*.
   - *coming back with `?created=1` switches to `active` tab and shows `owner.recurring.saved` toast once*.
3. Create `src/features/reports/PeriodControls.tsx`.
4. Replace local `Period`, `rangeFor`, and inline period buttons in `app/(owner)/revenue.tsx:48-55,201-210` (`testPrefix="revenue"`) and `app/(professional)/earnings.tsx:36-43,105-114` (`testPrefix="earnings"`).
5. Add `type Tab = "active" | "requests"` tabs (`recurring-tab-requests` / `recurring-tab-active`, labels `recurrence.requestsTab` / `recurrence.activeTab`) to `app/(professional)/my-profile/recurrence.tsx`, move `recurring-manual` to top of `active` tab, switch to `active` when `created` param arrives (mirror `monthly-customers.tsx:54-63,142-183`).
6. In `app/(owner)/monthly-customers.tsx:231`, switch `owner.recurring.endSeries` → `recurrence.endPlan`.

**Must NOT change:** `revenue.tsx` calculations/charts/rent/payouts; `earnings.tsx` salary/CSV toast; ended/reactivate stays owner-only; `owner/professional-new.tsx` (`P66`); `app/(owner)/language.tsx` (`P60`); `CustomerPicker.tsx` (`P26`).

**Done when:** `npx jest --maxWorkers=2 tests/unit/period-controls.test.ts tests/unit/professional-recurrence-tabs.test.ts tests/unit/owner-revenue-screen.test.ts tests/unit/earnings-salary.test.ts tests/unit/recurrence-my-series.test.ts tests/unit/recurrence-reactivate.test.ts` · `npx tsc --noEmit` · `npx eslint src/features/reports/PeriodControls.tsx app/(owner)/revenue.tsx app/(professional)/earnings.tsx app/(professional)/my-profile/recurrence.tsx app/(owner)/monthly-customers.tsx`

---

## Join, Cleanup, Playwright & 360 px Manual Check

1. **Merge order:** **Part 0** first (verify green alone) → branch **A, B, C, D** from Part 0 → merge in any order (e.g. `C → B → D → A`) since files do not overlap.
2. **Final cleanup commit (only after A–D all merge):**
   - Run `grep` across `app/`, `src/`, `tests/` to confirm zero callers, then delete from `pt.ts`, `en.ts`, `es.ts`:
     - `professional.hub.menu.account`, `shopLinkScreen.titleProfessional`, `owner.schedule.closedDay`, `professional.availability.closed`, `owner.recurring.endSeries`, `owner.plans.quickMonthly`
     - `owner.profile.save`, `professional.profile.save`
     - `professional.agenda.confirm`, `professional.agenda.complete`, `professional.agenda.noShow`, `professional.agenda.priceTag`, `professional.agenda.setPriceAndConfirm`
   - Re-run `npx jest --maxWorkers=2 tests/unit/locale-parity.test.ts`, `npx tsc --noEmit`, `npx eslint .`.
3. **Playwright files to run (orchestrator):** `owner-profile.web.spec.ts`, `professional-profile.web.spec.ts`, `profile.web.spec.ts`, `customer-lifecycle.web.spec.ts`, `schedule.spec.ts`, `owner-schedule-tools.web.spec.ts`, `i18n.web.spec.ts`, `owner-own-agenda.web.spec.ts`, `owner-revenue.web.spec.ts`, `owner-shop.web.spec.ts`, `self-booking-off.web.spec.ts`, `booking-window.web.spec.ts`, `recurrence-request.web.spec.ts`, `professional-recurrence.web.spec.ts`, `owner-recurring.web.spec.ts`, `owner-recurrence-plans.web.spec.ts`, `packages-owner.web.spec.ts`, `packages-professional.web.spec.ts`.
4. **360 px phone manual check:**
   - All 3 `/account` screens: skeleton loads cleanly, Save (`"Salvar"`) sits right below its own fields above `account-email-card`, no clipping, `"My details"` heading in EN.
   - `owner/agenda.tsx` scope switch (`"Equipe"` | `"Minha agenda"`): fits on one line without wrap or clipping.
   - `owner/schedule.tsx`: owner serving edits own lunch break; switching to another pro hides editor and shows read-only line.
   - `ServiceCard` (no icon, no stray left gap, existing price layout intact), `EmptyState` (`Calendar`), `owner/manage.tsx` and `my-profile/index.tsx` (`ClipboardList`), `owner/settings.tsx` (`BriefcaseBusiness` + outlined toggle card).
   - `my-profile/recurrence.tsx`: `"Pedidos"` / `"Ativos"` tabs fit on one line, `recurring-manual` sits at top of `"Ativos"`.
   - `owner/revenue.tsx` + `earnings.tsx`: period buttons wrap/align cleanly; PT owner tab says `"Faturamento"`, stat tile keeps `"Receita do estabelecimento"`.

---

## Where the Spec Does Not Hold in the Code

1. **Missing files in spec §10 ownership table:** `app/(owner)/manage.tsx` (`Scissors`), `app/(professional)/my-profile/index.tsx` (`Scissors` + `professional.hub.menu.account`), `src/features/appointments/PricePrompt.tsx` (`professional.agenda.setPriceAndConfirm`), and `app/(owner)/monthly-customers.tsx` (`owner.recurring.endSeries`) were omitted from §10. Assigned to Parts C and D above.
2. **Incomplete test list in spec §8:** Missed **14** test files asserting old Part 0 texts: `owner-calendar-label.test.ts:7`, `email-reminders-switch.test.ts:36`, `owner-professional-resend.test.ts:81`, `staff-time-step.test.ts:79`, `closed-dates-card.test.ts:58`, `error-retry-customer.test.ts:403`, `zenc-links-customer.test.ts:67`, `recurrence-request.web.spec.ts:123`, `self-booking-off.web.spec.ts:45`, `booking-window.web.spec.ts:66,93,111`, `owner-shop.web.spec.ts:93`, `owner-revenue.web.spec.ts:376`, `owner-profile.web.spec.ts:222`, and `professional-profile.web.spec.ts:116`.
3. **Wrong assertion note for `owner-own-agenda.web.spec.ts:70,127`:** Neither line asserts `"Loja"` or `"Shop"` — they only check testID `agenda-scope-store`. `"Loja"` only appears in the test title at `:66`.
4. **Missing wording keys in spec §5:** `owner.shop.closedAdded` (`en:722`), `owner.shop.saved` (`en:735`), `profile.account.emailLabel` (`en:489` `"E-mail"`), and `emailReminders.label` (`en:624` `"E-mail reminders"`) were missed or only partially listed.
5. **`agendaCard` namespace already exists:** `src/i18n/locales/{pt,en}:36-37` already defines `agendaCard.{professional,close,customer,notes}`; Part 0 extends it rather than creating a new namespace.
6. **Cleanup list in spec §10 was incomplete:** Missed `owner.profile.save`, `professional.profile.save`, and the 5 moved `professional.agenda.{confirm,complete,noShow,priceTag,setPriceAndConfirm}` keys.
7. **Overlap between Part 0 and Parts A/B:** `owner-profile.web.spec.ts`, `professional-profile.web.spec.ts`, and `schedule.spec.ts` each have a wording assertion changed by Part 0 and new layout/lunch assertions in A/B. Resolved by running Part 0 sequentially before A–D branch.
8. **`owner/schedule.tsx` did not destructure `session`:** Line 49 only pulls `{ supabase }`; Part B adds `session` from `useSupabaseSession()` to evaluate `selectedProfessional.userId === session?.user.id` (`user_id` confirmed returned by `list_owner_professionals` in `0099_fixed_salary.sql:702-736`).
9. **Spec §3 vs §0.1 on Save label & §6 vs §0.10 on icons & §7 vs §0.5 on `ProfileHubHeader`:** Resolved strictly in favour of §0 (`"Salvar"`/`"Save"`/`"Guardar"`, `ClipboardList` / `BriefcaseBusiness` / no icon on `ServiceCard` / `Calendar`, no `ProfileHubHeader`).
10. **Spec §3 missed existing customer `onSubmitEditing` Enter-submit test:** `tests/unit/enter-submit-customer.test.ts:72` submits on `profile-phone`; Part A preserves `onSubmitEditing` + `returnKeyType="done"` on customer's phone field.
11. **Spec §3 `onAvatarUploaded` & `save` interaction for professional:** Spec did not call out that `onAvatarUploaded` must pass the **server** `bio` (not unsaved draft) and `save` must preserve server `avatarUrl` (not pass `null`). Both are locked in Part A's table.
