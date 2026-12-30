# Block 2 Design — Actions, Warnings, Feedback & Agenda Day Picker

Date: 2026-12-30
Status: APPROVED by the product owner on 2026-12-30. Section 0 wins.
Model: `docs/superpowers/specs/2026-12-30-clients-screens-design.md`
Audit findings covered: P10, P11, P12, P13, P14, P15, P16, P17, P18, P31, P33, P34 (errors only), P36, P39 (empty states only), P41, P45, P46, P48, P50 (rent removal + invalid date note), P51, P52a, C1, C6, C7, C8.

---

## 0. Orchestrator's review (wins over everything below)

1. **Dots: no chunk logic, one function for both roles.** `list_my_future_appointment_dates`, `list_owner_agenda_dates` and `agenda-chunks.ts` are replaced by
   `public.list_agenda_dates(target_shop uuid, range_start date, range_end date) returns setof date` in `0124_agenda_dates.sql`: distinct local dates
   with an appointment that is not cancelled. `target_shop` null = the caller's own appointments as a professional; not null = the whole business, owners
   and partners only. Range up to 366 days, else `P0014`. The app asks per calendar year (`["agenda-dates", scope, year]`), so the answer is at most
   366 dates: no pages, no missing dots (closes Q3). The professional always loads this year and the next: that is also how the app learns of
   appointments beyond the window (the window is at most 365 days).
2. **Lists.** The owner's day view asks for the selected day, with today's pagination. The professional's agenda asks for the calendar month of the
   selected day (within the 31-day limit), so a tap inside the month is instant as it is today; every page is loaded, not only the first 100 rows.
3. **The appointment sheet's confirmation is rendered INSIDE the sheet's `Modal`** (two sibling modals do not open together on iPhone). "Voltar" returns to
   the sheet. So `AppointmentSheet` owns this dialog; the parent keeps the mutation and the toast (section 10 said otherwise).
4. **Texts that promised something else.** Deactivating a plan (`set_recurrence_series_active`) stops new appointments but KEEPS those already booked, while
   ending it (`end_recurrence_series`) cancels them. Deactivate, body: "Os agendamentos já marcados continuam. Novos deixam de ser criados até você
   reativar o plano." End, body: "Os agendamentos futuros dele serão cancelados." Cancel by staff, body: "O horário fica livre. Se o cliente tiver conta,
   ele é avisado."
5. **The customer's name leaves both addresses**: `/move-appointment` and `/conflict-reschedule` (pushed by `recurrence-conflicts.tsx:95`) load the names by
   id. Both files, and `recurrence-conflicts.tsx`, are in scope.
6. The latest `reschedule_appointment` is in `0117_customer_links.sql:638`, not 0111. It accepts the owner (checked in the database).
7. Settled: Q2 yes (the rule was already decided); Q4 as recommended (no dialog for one notification; yes for reopening a date); Q5 yes.
9. **Product owner's decisions (2026-12-30), after an interactive mock-up.** Order on both agendas: "Agendar", (owner: Dia / Semana / Mês), the STRIP of
   days, and BELOW it the date box, exactly today's `DateField` box with the arrows inside. No "Hoje" beside the box: a small centred text button
   "Voltar para hoje" below the box, only when another day is selected (en "Back to today", es "Volver a hoy"). The selected day is always scrolled to
   the middle of the strip, smoothly; scrolling the strip alone does not change the day; with a mouse the strip can be dragged. This replaces the
   drawings and the "Hoje" pill in section 6. "Minha agenda" of the owner shows "Agendar" (Q1 yes).
8. A failed load of the dots never hides the agenda: the strip stays, without dots, and nothing red appears; only a failed LIST shows `ErrorRetry`.

## 1. Goal & Out of Scope

**Goal:** Every destructive action uses the shared `ConfirmDialog` (never instant, never two-tap on the same button); every load error uses `ErrorRetry` and empty lists use `EmptyState` (with pull to refresh where the twin screen has it); the owner can move appointments and send WhatsApp reminders from both agendas; owner agenda mutations show the same toasts as the professional and refresh one shared set of queries; both agendas share one day picker with the real `booking_window_days` limit and dots for booked days.

**Out of scope:** Booking flow refactor/parity (block 3); My details, vocabulary/old words, owner lunch-break editor, card shells and duplicated helpers (block 4); accounts with two roles. Where a line touched here contains an old word (e.g. `"loja"`/`"shop"`), leave that word unchanged.

---

## 2. Confirmations

Rule: every action that deletes, ends, cancels or deactivates a persisted record opens `ConfirmDialog` (`src/components/domain/ConfirmDialog.tsx:20`). Never instant on first tap; never a second tap on the same button; never inline stacked confirm buttons.

| Screen (`file:line`) | Action | Today | After | Title (pt) | Body (pt) | Confirm / Cancel (pt) |
| --- | --- | --- | --- | --- | --- | --- |
| `src/components/domain/AppointmentSheet.tsx:114-121` (P17 — owner & pro) | Cancel appointment | Two-tap danger button (`cancelConfirm`) | `ConfirmDialog` | `Cancelar este agendamento?` | `O horário será liberado e o cliente poderá ser avisado.` | `Cancelar horário` / `Voltar` |
| `app/(customer)/(tabs)/appointments.tsx:159-169` (C1) | Cancel appointment | Inline stacked buttons (`confirmCancel` + `keep`) | `ConfirmDialog` | `Cancelar este agendamento?` | `O horário será liberado e o estabelecimento será avisado.` | `Cancelar horário` / `Voltar` |
| `src/features/payouts/owner/PayoutHistory.tsx:22-28` (P17) | Delete payout | Two-tap button (`confirmDelete`) | `ConfirmDialog` | `Apagar este repasse?` | `O valor volta para o saldo em aberto do profissional.` | `Apagar` / `Cancelar` |
| `app/(owner)/revenue.tsx:378-385` (P50) | Remove rent payment | Two-tap danger button (`removeConfirm`) | `ConfirmDialog` | `Remover este pagamento?` | `O valor deixa de constar nos pagamentos de aluguel do período.` | `Remover` / `Cancelar` |
| `app/(owner)/schedule.tsx:193` | Remove working period | Instant delete (`deleteWorkingPeriod`) | `ConfirmDialog` | `Remover este período?` | `{{weekday}} · {{start}}–{{end}} deixa de valer toda semana.` | `Remover` / `Cancelar` |
| `app/(owner)/schedule.tsx:231` (P33) | Remove block or extra opening | Instant delete (`deleteScheduleOverride`) | `ConfirmDialog` | `Remover esta exceção?` | `{{date}} · {{kind}} · {{time}} deixa de valer na agenda.` | `Remover` / `Cancelar` |
| `app/(professional)/my-profile/availability.tsx:185` (P33) | Remove absence block | Instant delete (`deleteScheduleOverride`) | `ConfirmDialog` | `Remover esta ausência?` | `{{date}} · {{time}} deixa de bloquear sua agenda.` | `Remover` / `Cancelar` |
| `app/(professional)/my-profile/availability.tsx:172` | Remove lunch break | Instant (`setMyLunchBreak(null)`) | `ConfirmDialog` | `Remover pausa para almoço?` | `Os horários desse intervalo voltam a ficar livres para agendamento.` | `Remover` / `Cancelar` |
| `app/(owner)/monthly-customers.tsx:203` (P36) | End plan series | Instant danger button (`endSeries`) | `ConfirmDialog` | `Encerrar este plano?` | `Os agendamentos futuros dele serão cancelados e o cliente deixa de ter o plano.` (reuses `recurrence.endPlan*`) | `Encerrar plano` / `Cancelar` |
| `app/(owner)/monthly-customers.tsx:201` | Deactivate plan series | Instant outline button | `ConfirmDialog` | `Desativar este plano?` | `O plano deixa de gerar novos agendamentos até ser reativado.` | `Desativar` / `Cancelar` |
| `app/(owner)/monthly-customers.tsx:202` | Cancel single occurrence | Instant outline button | `ConfirmDialog` | `Cancelar ocorrência?` | `O agendamento de {{date}} deste plano será cancelado.` | `Cancelar ocorrência` / `Voltar` |
| `app/(customer)/me/recurrence.tsx:180` | Cancel pending plan request | Instant outline button | `ConfirmDialog` | `Cancelar pedido de plano?` | `O pedido pendente será cancelado e não aparecerá mais para o estabelecimento.` | `Cancelar pedido` / `Voltar` |
| `app/(owner)/service-form.tsx:150` | Deactivate service | Instant danger button (`service-toggle-*`) | `ConfirmDialog` on deactivate; activate stays direct | `Desativar este serviço?` | `Ele deixa de aparecer para novos agendamentos. O histórico fica salvo.` | `Desativar` / `Cancelar` |
| `app/(owner)/package-form.tsx:219` | Deactivate package | Instant danger button (`package-toggle`) | `ConfirmDialog` on deactivate; activate stays direct | `Desativar este pacote?` | `Ele deixa de ser oferecido para venda. Pacotes já vendidos seguem ativos.` | `Desativar` / `Cancelar` |
| `app/(owner)/recurrence-plan-form.tsx:105` | Deactivate recurrence plan | Instant danger button (`plan-toggle`) | `ConfirmDialog` on deactivate; activate stays direct | `Desativar este plano?` | `Ele deixa de ser oferecido para novos pedidos. Planos já ativos continuam.` | `Desativar` / `Cancelar` |
| `app/(owner)/professional-profile.tsx:148` | Deactivate professional | Instant danger button (`professional-toggle`) | `ConfirmDialog` on deactivate; activate stays direct | `Desativar este profissional?` | `Ele deixa de aparecer para novos agendamentos. O histórico fica salvo.` | `Desativar` / `Cancelar` |
| `src/features/account/PrivacyDataScreen.tsx:62-69` | Delete account | Inline stacked buttons | `ConfirmDialog` | `Excluir sua conta?` | Reuses `profile.deleteWarning` | `profile.deleteConfirm` / `profile.keep` |
| `src/features/recurrence/RequestCard.tsx:36` | Reject plan request | Instant danger button | `ConfirmDialog` | `Recusar este pedido?` | `O pedido será encerrado e o cliente será avisado.` | `Recusar` / `Cancelar` |
| `src/features/recurrence/CancellationCard.tsx:24` | Accept plan cancellation | Instant danger button | `ConfirmDialog` | `Aceitar cancelamento?` | `Os agendamentos futuros serão cancelados e o cliente deixa de ter o plano.` | `Aceitar cancelamento` / `Voltar` |
| `src/components/domain/NotificationActionSheet.tsx:22` | Delete one notification | Action sheet button (1 tap after long press) | `ConfirmDialog` (optional; see Q4) | `Apagar esta notificação?` | `Esta notificação será removida da sua caixa.` | `Apagar` / `Cancelar` |
| `src/features/shops/ClosedDatesCard.tsx:37` | Reopen closed date | Instant outline button | `ConfirmDialog` (see Q4) | `Reabrir esta data?` | `{{date}} volta a aceitar agendamentos conforme os horários da equipe.` | `Reabrir` / `Cancelar` |

**Already using `ConfirmDialog` (no change):** `app/(owner)/customer-detail.tsx:102` (deactivate/activate), `app/(owner)/service-categories.tsx:170` (delete category), `app/(professional)/my-profile/recurrence.tsx:134` (end plan), `app/(customer)/me/recurrence.tsx:309` (request cancellation), `src/features/packages/PackageDetailScreen.tsx:72` (end package), `src/features/notifications/NotificationsScreen.tsx:132` (clear all), `src/features/account/SecurityScreen.tsx:51` (end sessions), `src/features/team/PartnersSection.tsx:112`, `src/features/team/PendingInvites.tsx:82`, `src/features/team/TeamAccess.tsx:50`, `src/features/shops/ClosedDatesCard.tsx:55` (close date), `src/features/account/RefuseItem.tsx:33`. Note: `app/(owner)/shop.tsx:210` (`removeBreak`) edits an **unsaved** form draft and stays instant.

**New-block conflict warning (P33 — `app/(owner)/schedule.tsx:104-117`):** When `overrideKind === "block"`, before calling `createScheduleOverride`, fetch `listOwnerAgenda(supabase, { limit: 100, offset: 0, rangeEnd: localDate, rangeStart: localDate, shopId })`, filter `item.professionalId === selectedProfessionalId`, and run existing `appointmentsInAbsence(items, [localDate], showOverrideTimes ? overrideStartTime : null, showOverrideTimes ? overrideEndTime : null)` (`src/features/schedule/absence-range.ts:19`). If `affected.length > 0`, show the same inline red warning + `"Adicionar mesmo assim"` confirmation button as `app/(professional)/my-profile/availability.tsx:90-115,197-203` (resetting whenever date, kind or times change). No new RPC needed. Also note: `ConfirmDialog` has `testID="confirm-dialog"` / `confirm-dialog-confirm` / `confirm-dialog-cancel` (`ConfirmDialog.tsx:26,30,34`).

---

## 3. Errors, Empty Lists & Pull to Refresh

Rule: every failed load shows `ErrorRetry` (`src/components/domain/ErrorRetry.tsx:8`, never bare red `<Text>`); every query error on a screen is surfaced; every empty list shows `EmptyState` (`src/components/domain/EmptyState.tsx:17`). Reference: `app/(customer)/(tabs)/appointments.tsx:244-248`.

| Screen | Query / Feedback | Today (`file:line`) | After |
| --- | --- | --- | --- |
| `app/(owner)/agenda.tsx` (P12) | `shop.error ?? agenda.error` | Bare `<Text>` (`:171`) | `ErrorRetry` retrying whichever failed (`shop.refetch` / `agenda.refetch`) |
| `src/features/appointments/ProfessionalAgenda.tsx` (P12) | `agenda.error`, `pendingAgenda.error`, `slots.error` | `agenda.error` bare `<Text>` (`:238-240`); `pendingAgenda.error` and `slots.error` hidden | `ErrorRetry` for `agenda.error`, `pendingAgenda.error` and `slots.error` (each retries its own query; `pending` section stays shown on error) |
| `app/(owner)/services.tsx` (P31) | `shop.error ?? catalog.error`, empty list | Bare `<Text>` (`:69`); no `EmptyState` when `services.length === 0` (`:76`) | `ErrorRetry` + `EmptyState` (`owner.services.empty`) when `catalog.data && services.length === 0` |
| `app/(professional)/my-profile/services.tsx` (P31) | `options.error` | Bare `<Text>` (`:51-53`); already has `EmptyState` (`:54`) | `ErrorRetry` (`options.refetch`) |
| `app/(owner)/schedule.tsx` (P34) | `shop.error ?? data.error`, `lunches.error` | Bare `<Text>` (`:139`); `lunches.error` hidden | `ErrorRetry` (`shop` / `data` / `lunches` refetch) |
| `app/(professional)/my-profile/availability.tsx` (P34) | `periods.error`, `professional.error`, `lunch.error`, `absences.error` | `periods.error` bare `<Text>` (`:144`); other 3 hidden | `ErrorRetry` for each section (`periods`, `lunch`, `absences`; `professional.error` shown at top) |
| `app/(owner)/monthly-customers.tsx` (P39, P41) | `shop.error ?? data.error`, `requests.error`, `cancellations.error`, empty `Active` tab | `loadError` bare `<Text>` (`:140`); `requests.error` and `cancellations.error` hidden; no `EmptyState` when `activeSeries.length === 0 && endedSeries.length === 0` (`:160-210`) | `ErrorRetry` per failing query (tab-appropriate); `EmptyState` on `Active` tab when both groups are empty |
| `app/(professional)/my-profile/recurrence.tsx` (P39, P41) | `professional.error`, `requests.error`, `cancellations.error`, `plans.error`, empty state | `requests.error` bare `<Text>` (`:100`); other 3 hidden; `EmptyState` shows even when `activePlans.length > 0` (`:101`) | `ErrorRetry` per failing query; `EmptyState` only when requests + cancellations + active plans are all empty |
| `app/(owner)/payouts.tsx` (P45) | `overview.error`, `history.error`, empty overview, feedback | Inline `<Text testID="payouts-feedback">` (`:66`); `overview.error` bare `<Text>` (`:68`); `history.error` hidden; plain `<Text>` for `payouts.empty` (`:69`) | `Toast` for feedback; `ErrorRetry` for `overview.error` and `history.error`; `EmptyState` for `overview.data?.length === 0` |
| `app/(professional)/my-profile/compensation.tsx` (P45, P46) | `professional.error`, pull to refresh | Bare `<Text>` (`:30-32`); plain `ScrollView` (`:25`) | `ErrorRetry` (`professional.refetch`) + `RefreshableScrollView` + `useRefreshAll()` (twin: `payouts.tsx:62`) |
| `app/(owner)/revenue.tsx` (P51) | `current.error`, `before.error`, `payments.error`, `payouts.error`, `payoutOverview.error` | `current.error` bare `<Text>` (`:211`); others silently hidden | `ErrorRetry` for `current.error` (blocking) and compact `ErrorRetry` for `payments.error` (rent section); keep `before`/`payouts`/`payoutOverview` non-blocking with inline retry only if failed |
| `app/(professional)/earnings.tsx` (P48, P51) | `current.error`, `exportFailed` | `current.error` bare `<Text>` (`:119`); inline red `<Text>` for CSV error (`:117`) | `ErrorRetry` for `current.error`; `Toast` for CSV export error (matches `revenue.tsx:128,395`) |
| `src/features/notifications/NotificationsScreen.tsx` (P52a) | `items.error` | Bare `<Text>` (`:101`) | `ErrorRetry` (`items.refetch`) — fixes all 3 roles |
| `app/(customer)/(tabs)/book/service.tsx` (C6) | `services.error` | Bare `<Text>` (`:50-52`) | `ErrorRetry` (`services.refetch`) |
| `app/(customer)/(tabs)/book/time.tsx` (C6) | `availability.error` | Bare `<Text>` (`:92`) | `ErrorRetry` (`availability.refetch`) |
| `app/(customer)/me/packages.tsx` (C7) | `offers.error`, `mine.error`, pull to refresh | Bare `<Text>` (`:51,61`); plain `ScrollView` (`:43`) | `ErrorRetry` per section + `RefreshableScrollView` + `useRefreshAll()` (twin: `owner/packages.tsx`, `CustomerPackageScreen`) |
| `app/(customer)/me/recurrence.tsx` (C8) | `requests.error`, `professionals.error`, pull to refresh | Both errors hidden; plain `ScrollView` (`:198`) | `ErrorRetry` for `requests.error` (list step) and `professionals.error` (plan step) + `RefreshableScrollView` + `useRefreshAll()` |

**Existing test note:** `tests/unit/pull-to-refresh-screens.test.ts:52` explicitly asserts `app/(professional)/my-profile/compensation.tsx` has **no** pull-to-refresh. Move it from `REMOVED` to `KEEP` to satisfy P46. Also note `app/(owner)/revenue.tsx:116` shows `owner.revenue.invalidDate` (`"Informe a data como AAAA-MM-DD."`) even though `DateInput` is masked — unrelated to confirmations, noted in Section 7 so it can be replaced with `payouts.form.dateInvalid` in the same PR.

---

## 4. Owner Actions From the Agenda (P14)

**Database verification:** `public.reschedule_appointment(appointment_id uuid, new_starts_at timestamptz, target_override boolean DEFAULT false)` (latest definition: `supabase/migrations/0111_staff_override_moves_plans.sql:6-143`, granted to `authenticated` at `:143`) **already accepts the owner**: `owner_actor := public.is_shop_owner(target.shop_id)` (`:41`) sets `staff_actor := owner_actor or ...` (`:43`), bypassing the 90-minute lock, daily limit, and customer slot check while supporting `target_override`. **No migration needed for move.**

**WhatsApp reminder:** `ProfessionalAgenda.tsx:128-130,305` **already computes and passes `remindUrl`** in `mode="owner"` (for future appointments with a phone). Only `app/(owner)/agenda.tsx:212-238` is missing it. Extract a small helper `reminderWhatsappUrl(t, appointment, shopName)` (or reuse the inline expression from `ProfessionalAgenda.tsx:128-130` in `src/features/appointments/agenda-reminder.ts`) and pass `remindUrl` on `agenda.tsx` too.

**Owner move route:** Add **`app/(owner)/owner-move-appointment.tsx`** (declared in `AGENDA_SCREENS` at `app/(owner)/_layout.tsx:16`, keeping the Agenda tab highlighted). Do **not** name it `app/(owner)/move-appointment.tsx`: Expo Router groups share one flat URL namespace and it would collide with `app/(professional)/move-appointment.tsx`. Follows the existing `owner-notifications.tsx` prefix convention.

**No personal data in URL:** Pass only non-PII params:
- `appointmentId`, `date` (`YYYY-MM-DD` of the appointment's current local start), `from` (`"agenda" | "mine"`).
- `owner-move-appointment.tsx` loads the appointment via `listOwnerAgenda(supabase, { limit: 100, offset: 0, rangeEnd: date, rangeStart: date, shopId })` (or `listMyProfessionalAgenda` when `from === "mine"`), finding `appointmentId`. Works cleanly on browser refresh and puts zero customer name, phone or e-mail in the URL.
- Also fix the existing PII leak in `ProfessionalAgenda.tsx:294`: stop passing `customerName` in the URL to `/move-appointment` (same lookup or `date` param, plus `useQuery` against `listMyProfessionalAgenda` for that day).

**Navigation & returns (`src/lib/navigation/parents.ts`):**
- `"/owner-move-appointment": (params) => (text(params.from) === "mine" ? "/my-professional-agenda" : "/agenda")`.
- **Back / Keep:** returns to `/my-professional-agenda` when `from=mine`, otherwise `/agenda`.
- **Success (`onMoved`):** calls `invalidateAgendaEffects` (Section 5), then `router.navigate({ pathname: from === "mine" ? "/my-professional-agenda" : "/agenda", params: { moved: "1", date: newLocalDate } })`. Both agendas read `?moved=1` once and show `professional.agenda.appointmentMoved` via `Toast`.

---

## 5. Feedback & Shared Query Keys (P13, P15, P16)

**Toasts (owner `agenda.tsx` matches `ProfessionalAgenda.tsx:148,166`):**
- Confirm, complete, no-show → `Toast` `"Agendamento atualizado."` (`professional.agenda.updated`, variant `"success"`).
- Cancel → `Toast` `"Agendamento cancelado."` (`professional.agenda.appointmentCancelled`, variant `"success"`).
- Moved (returning with `?moved=1` from `/owner-move-appointment`) → `Toast` `"Agendamento remarcado."` (`professional.agenda.appointmentMoved`, variant `"success"`), then clears param.
- Errors → existing `Toast` with `errorMessage(...)` (variant `"error"`).

**Shared query-key list:** Create `src/features/appointments/agenda-query-keys.ts` as the single source of truth:
```ts
export const AGENDA_INVALIDATION_KEYS = [
  ["owner-agenda"],
  ["professional-agenda"],
  ["available-slots"],
  ["professional-slots"],
  ["owner-report"],
  ["professional-report"],
  ["payout-overview"],
  ["payout-history"],
] as const;

export function invalidateAgendaEffects(queryClient: QueryClient, customerId?: string | null) {
  for (const queryKey of AGENDA_INVALIDATION_KEYS) void queryClient.invalidateQueries({ queryKey: [...queryKey] });
  if (customerId) {
    void queryClient.invalidateQueries({ queryKey: ["owner-customer", customerId] });
    void queryClient.invalidateQueries({ queryKey: ["my-client", customerId] });
  }
}
```
Callers replacing hand-written lists: `app/(owner)/agenda.tsx:103-107,112-115,117`, `src/features/appointments/ProfessionalAgenda.tsx:139-141,149-151,155-159,172`, `app/(owner)/owner-move-appointment.tsx`, `app/(professional)/move-appointment.tsx:50-53`, and `src/features/packages/PackageDetailScreen.tsx:33-37` (fixes stale pro/client caches after package changes).

**Dead key (P15):** Remove unused `owner.agenda.complete` (`pt.ts:818`, `en.ts:819`, `es.ts:818`). `AgendaCard.tsx:64-66` keeps calling its existing label keys in this block (moving keys to `agendaCard.*` is vocabulary cleanup in block 4).

---

## 6. Shared Agenda Day Picker (P10, P11, P18)

**Reuse decision:** Create **one small component**, `src/components/domain/AgendaDayPicker.tsx`, composing:
- Existing **`DateField`** (`src/components/ui/DateField.tsx:28`) — add optional `hideLabel?: boolean` (removes `"Data local"` on agendas while keeping it in `app/(owner)/schedule.tsx:201`) and `markedDates?: readonly string[]` (forwarded to `CalendarPopup`).
- Existing **`CalendarPopup`** (`src/components/domain/CalendarPopup.tsx:12`) — add optional `markedDates?: readonly string[]` to render a small dot under days that have appointments (when loaded). Do **not** reuse `MonthCalendar` (`src/components/domain/MonthCalendar.tsx:99`): it is swipe-only and strictly clamped to `today..today+maxDaysAhead`, whereas agendas need unlimited past days and direct month jumps.
- Existing **`CalendarStrip`** (`src/components/domain/CalendarStrip.tsx:17`) — reused unchanged for the horizontal strip of days with dots below `DateField`.

**`"Agendar"` placement (P18):** Full-width primary `Button`, directly **below** `ScreenTopBar` / `AgendaScopeSwitch` and **above** `AgendaDayPicker` (and above `Pendentes de fechamento` when present) on **both** agendas. Why: matches today's owner `agenda.tsx:161`, stays above the fold on narrow phones even with pending closures, and gives identical muscle memory across roles. `owner/agenda.tsx` keeps `testID="owner-new-appointment"`; `ProfessionalAgenda.tsx` keeps `testID="professional-new-booking"` (hidden in `mode="owner"` unless Q1 changes it).

**Layout drawings (both roles):**

```text
Owner — "Dia" view (agenda.tsx)              Professional / Owner "Minha agenda"
+--------------------------------+           +--------------------------------+
| Agenda do dia            [🔔]  |           | Minha agenda             [🔔]  |
| [ Loja ]  [ Minha agenda ]     | (if dual) | [ Loja ]  [ Minha agenda ]     | (owner only)
| [         Agendar          ]   |           | [         Agendar          ]   | (pro only)
| [Dia] [Semana] [Mês]           |           | Pendentes de fechamento (if >0)|
| <   30/12/2026  >   [ Hoje ]   |           | <   30/12/2026  >   [ Hoje ]   |
| [28] [29] [30*] [31] [01] ...  |           | [28] [29] [30*] [31] [01] ...  |
|  ·         ·     ·             |           |  ·         ·     ·             |
| (appointment cards / empty)    |           | (DaySummaryCard)               |
+--------------------------------+           | (appointments + free slots)    |
                                             +--------------------------------+
Owner — "Semana" / "Mês" views keep today's DateField (with label removed) + range line.
```

- **Sync:** `DateField` and `CalendarStrip` share the same `selectedDate` state; tapping an arrow, picking from `CalendarPopup`, tapping a strip day, or tapping `"Hoje"` updates `selectedDate` and scrolls the strip so the selected day is visible.
- **No `"Data local"` label (P10/P11):** `hideLabel` hides the visible label on `AgendaDayPicker` (and on `DateField` in owner Week/Month views); `accessibilityLabel` keeps a localized label (`agenda.datePickerLabel`). `ScreenTopBar` stays inside `<View className="w-full max-w-[420px] gap-4">` on both agendas (fixes P11).
- **Responsive widths:** On narrow phones (360 px, `p-5` = 320 px inner), ~5 strip pills fit (`56 px + 8 px` gap) and scroll horizontally edge-to-edge. On desktop (`>= 460 px`), `DateField`, `"Hoje"`, and the strip align inside `max-w-[420px]` (`~6` pills visible, centered with the rest of the screen). `"Hoje"` pill hides (or disables softly) when `selectedDate === today`.

**Ranges:**
- **Owner (`agenda.tsx`, day view):** No `min` and no `max` on `DateField` / `CalendarPopup`.
- **Professional (`ProfessionalAgenda`, both modes):** `min` = `undefined` (all past days allowed, own appointments only). `max` = `max(addLocalDays(today, windowDays), latestBeyondWindowDate ?? today)`, where `windowDays = useBookingWindowDays()` (`src/features/availability/booking-window.ts:7`, replacing fixed `DAYS_AHEAD = 30` at `ProfessionalAgenda.tsx:49`). Days between `addLocalDays(today, windowDays) + 1` and `max` are selectable only if they are in `beyondWindowDates` (passed via `disabledDates` on `CalendarPopup` / dimmed without dot on the strip), so a shortened window or a 90-day recurrence plan stays reachable without opening empty unbookable future days.

**Loading dots & 31-day API cap:**
- Both `list_my_professional_agenda` (`0094_price_on_request.sql:790`) and `list_owner_agenda` (`0094_price_on_request.sql:703`) reject `range_end - range_start > 31` (`P0014`).
- **Chunking:** Partition dates into fixed 31-day chunks anchored at `today` (chunk `0` = `[today, today+30]`, chunk `-1` = `[today-31, today-1]`, chunk `+1` = `[today+31, today+61]`, etc.). Whenever `selectedDate` changes:
  1. Ensure the chunk containing `selectedDate` is fetched (1 RPC call, cached by React Query under `["professional-agenda", "chunk", chunkStart, chunkEnd]` or `["owner-agenda", "chunk", shopId, chunkStart, chunkEnd]`).
  2. When `selectedDate` is within 7 days of a chunk edge, prefetch the adjacent chunk (if inside the allowed range).
  3. Strip renders `[selectedDate - 14 .. selectedDate + 14]` (clipped to `[min, max]`) — at most 2 chunks are ever active on screen.
  4. **While loading:** Day pills render immediately with no dot (never block navigation or hide the date); once the chunk resolves, dots appear. If a chunk fails, show `ErrorRetry` above the list (strip stays usable).
  5. **Owner 100-row caveat:** `list_owner_agenda` returns at most 100 rows per call (`page_limit <= 100`). For the owner day view, the day's list still queries `rangeStart = selectedDate, rangeEnd = selectedDate` (with existing pagination); the 31-day chunk feeds **only** the dots (if a chunk hits 100 rows, treat dots as partial — no extra loops; see Q3).

**Migration `0124_professional_future_appointment_dates.sql` (needed):**
- **Why:** `public.appointments` has NO SELECT policy for professionals (only `appointments_select_self`, `0117_customer_links.sql:549`). The only beyond-window RPC is `count_appointments_beyond_window` (`0093_booking_window.sql:47`), which is owner-only and returns only a count. Without `0124`, the app cannot know which dates past `today + booking_window_days` have an existing appointment (e.g. a 90-day recurrence plan when the window is 30 days, or appointments booked before the owner lowered the window).
- **What:**
  ```sql
  create or replace function public.list_my_future_appointment_dates()
  returns setof date
  language sql stable security definer
  set search_path = pg_catalog, public, pg_temp
  as $$
    select distinct (a.starts_at at time zone s.timezone)::date
    from public.appointments a
    join public.professionals p on p.id = a.professional_id and p.shop_id = a.shop_id
    join public.shops s on s.id = a.shop_id
    where p.user_id = auth.uid()
      and p.active
      and a.status in ('scheduled', 'confirmed')
      and (a.starts_at at time zone s.timezone)::date > (clock_timestamp() at time zone s.timezone)::date + s.booking_window_days
    order by 1;
  $$;
  revoke all on function public.list_my_future_appointment_dates() from public, anon;
  grant execute on function public.list_my_future_appointment_dates() to authenticated;
  ```
- Covered by existing index `appointments_professional_starts_at_idx (professional_id, starts_at)` (`0010_appointments_core.sql:62`). Returns only dates (no customer data, no other professionals).

**States on past days and beyond-window days:**

| Feature | Past day (`selectedDate < today`) | Today (`selectedDate === today`) | Inside window (`<= today + windowDays`) | Beyond window (`> today + windowDays`, has appointment) |
| --- | --- | --- | --- | --- |
| **Pendentes de fechamento** | Always loaded for `[today-30, today]` (unchanged); still shown at top regardless of `selectedDate` | Same | Same | Same |
| **"Hoje" button** | Visible — jumps to `today` | Hidden (or subtle disabled) | Visible — jumps to `today` | Visible — jumps to `today` |
| **Free slots** | **Do not fetch / do not show** (`buildDayTimeline` already drops past slots at `day-slots.ts:13`); empty day shows `EmptyState` (`professional.agenda.noAppointmentsDay`) | Shown (future only) | Shown | **Do not fetch / do not show** (`get_available_slots` at `0120_visitor_availability.sql:107-203` does NOT enforce `booking_window_days`, only trigger `enforce_booking_window` at `0093_booking_window.sql:31` does). Show `professional.agenda.beyondWindowHint` instead. |
| **Earned today (`DaySummaryCard`)** | Shown (unchanged `showEarned = selectedDate <= today`) | Shown | Hidden | Hidden |

---

## 7. Texts (pt / en / es)

No string uses `"barbearia"`, `"barber"`, or `"loja"`. English uses `"customer"`.

| Key | pt | en | es |
| --- | --- | --- | --- |
| `agenda.today` *(new)* | Hoje | Today | Hoy |
| `agenda.datePickerLabel` *(new, a11y only)* | Data da agenda | Agenda date | Fecha de la agenda |
| `professional.agenda.noAppointmentsDay` *(new)* | Nenhum agendamento neste dia. | No appointments on this day. | No hay citas este día. |
| `professional.agenda.beyondWindowHint` *(new)* | Fora da janela de agendamento — apenas horários já marcados. | Outside the booking window — existing appointments only. | Fuera de la ventana de reservas — solo citas ya marcadas. |
| `owner.services.empty` *(new)* | Nenhum serviço cadastrado ainda. | No services yet. | Aún no hay servicios. |
| `owner.recurring.emptyActive` *(new)* | Nenhum plano ativo ou encerrado ainda. | No active or ended plans yet. | Aún no hay planes activos ni finalizados. |
| `confirm.cancelAppointment.title` *(new)* | Cancelar este agendamento? | Cancel this appointment? | ¿Cancelar esta cita? |
| `confirm.cancelAppointment.bodyStaff` *(new)* | O horário será liberado e o cliente poderá ser avisado. | The time slot will be freed and the customer may be notified. | El horario quedará libre y el cliente podrá ser avisado. |
| `confirm.cancelAppointment.bodyCustomer` *(new)* | O horário será liberado e o estabelecimento será avisado. | The time slot will be freed and the business will be notified. | El horario quedará libre y el establecimiento será avisado. |
| `confirm.deletePayout.title` / `.body` *(new)* | Apagar este repasse? / O valor volta para o saldo em aberto do profissional. | Delete this payout? / The amount returns to the professional's open balance. | ¿Eliminar este pago? / El importe vuelve al saldo pendiente del profesional. |
| `confirm.removeRent.title` / `.body` *(new)* | Remover este pagamento? / O valor deixa de constar nos pagamentos de aluguel do período. | Remove this payment? / It will be removed from this period's rent payments. | ¿Quitar este pago? / Dejará de aparecer en los pagos de alquiler del período. |
| `confirm.removePeriod.title` / `.body` *(new)* | Remover este período? / {{weekday}} · {{start}}–{{end}} deixa de valer toda semana. | Remove this period? / {{weekday}} · {{start}}–{{end}} will stop applying weekly. | ¿Quitar este período? / {{weekday}} · {{start}}–{{end}} dejará de aplicarse cada semana. |
| `confirm.removeOverride.title` / `.body` *(new)* | Remover esta exceção? / {{date}} · {{kind}} · {{time}} deixa de valer na agenda. | Remove this override? / {{date}} · {{kind}} · {{time}} will stop applying to the agenda. | ¿Quitar esta excepción? / {{date}} · {{kind}} · {{time}} dejará de aplicarse en la agenda. |
| `confirm.removeAbsence.title` / `.body` *(new)* | Remover esta ausência? / {{date}} · {{time}} deixa de bloquear sua agenda. | Remove this absence? / {{date}} · {{time}} will stop blocking your agenda. | ¿Quitar esta ausencia? / {{date}} · {{time}} dejará de bloquear tu agenda. |
| `confirm.removeLunch.title` / `.body` *(new)* | Remover pausa para almoço? / Os horários desse intervalo voltam a ficar livres para agendamento. | Remove lunch break? / Times in this range become available for booking again. | ¿Quitar pausa para almorzar? / Los horarios de ese intervalo vuelven a estar disponibles. |
| `confirm.deactivateSeries.title` / `.body` *(new)* | Desativar este plano? / O plano deixa de gerar novos agendamentos até ser reativado. | Deactivate this plan? / It will stop creating new appointments until reactivated. | ¿Desactivar este plan? / Dejará de generar nuevas citas hasta reactivarse. |
| `confirm.cancelOccurrence.title` / `.body` *(new)* | Cancelar ocorrência? / O agendamento de {{date}} deste plano será cancelado. | Cancel occurrence? / The {{date}} appointment of this plan will be cancelled. | ¿Cancelar fecha? / La cita del {{date}} de este plan será cancelada. |
| `confirm.cancelRequest.title` / `.body` *(new)* | Cancelar pedido de plano? / O pedido pendente será cancelado e não aparecerá mais para o estabelecimento. | Cancel plan request? / The pending request will be cancelled and removed for the business. | ¿Cancelar solicitud de plan? / La solicitud pendiente se cancelará y dejará de aparecer para el establecimiento. |
| `confirm.deactivateService.title` / `.body` *(new)* | Desativar este serviço? / Ele deixa de aparecer para novos agendamentos. O histórico fica salvo. | Deactivate this service? / It will no longer appear for new bookings. History is kept. | ¿Desactivar este servicio? / Dejará de aparecer para nuevas citas. El historial se conserva. |
| `confirm.deactivatePackage.title` / `.body` *(new)* | Desativar este pacote? / Ele deixa de ser oferecido para venda. Pacotes já vendidos seguem ativos. | Deactivate this package? / It will no longer be offered for sale. Sold packages stay active. | ¿Desactivar este paquete? / Dejará de ofrecerse. Los paquetes vendidos siguen activos. |
| `confirm.deactivatePlan.title` / `.body` *(new)* | Desativar este plano? / Ele deixa de ser oferecido para novos pedidos. Planos já ativos continuam. | Deactivate this plan? / It will no longer be offered for new requests. Active plans continue. | ¿Desactivar este plan? / Dejará de ofrecerse. Los planes activos continúan. |
| `confirm.deactivateProfessional.title` / `.body` *(new)* | Desativar este profissional? / Ele deixa de aparecer para novos agendamentos. O histórico fica salvo. | Deactivate this professional? / They will no longer appear for new bookings. History is kept. | ¿Desactivar este profesional? / Dejará de aparecer para nuevas citas. El historial se conserva. |
| `confirm.deleteAccount.title` *(new)* | Excluir sua conta? | Delete your account? | ¿Eliminar tu cuenta? |
| `confirm.rejectRequest.title` / `.body` *(new)* | Recusar este pedido? / O pedido será encerrado e o cliente será avisado. | Decline this request? / The request will be closed and the customer will be notified. | ¿Rechazar esta solicitud? / La solicitud se cerrará y el cliente será avisado. |
| `confirm.acceptCancellation.title` / `.body` *(new)* | Aceitar cancelamento? / Os agendamentos futuros serão cancelados e o cliente deixa de ter o plano. | Accept cancellation? / Future appointments will be cancelled and the customer will leave the plan. | ¿Aceptar cancelación? / Las citas futuras se cancelarán y el cliente dejará el plan. |
| `confirm.reopenDate.title` / `.body` *(new)* | Reabrir esta data? / {{date}} volta a aceitar agendamentos conforme os horários da equipe. | Reopen this date? / {{date}} will accept bookings again per team hours. | ¿Reabrir esta fecha? / {{date}} volverá a aceptar citas según el horario del equipo. |
| `owner.revenue.invalidDate` *(change — P50)* | Reuse `payouts.form.dateInvalid` (`"Informe uma data válida."`) | `"Enter a valid date."` | `"Introduce una fecha válida."` |
| `owner.agenda.complete` *(remove — P15)* | Dead key | Dead key | Dead key |
| `payouts.confirmDelete` *(remove — P17)* | Replaced by `ConfirmDialog` | Replaced by `ConfirmDialog` | Replaced by `ConfirmDialog` |
| `owner.revenue.removeConfirm` *(remove — P50)* | Replaced by `ConfirmDialog` | Replaced by `ConfirmDialog` | Replaced by `ConfirmDialog` |
| `professional.agenda.cancelConfirm` *(remove — P17)* | Replaced by `ConfirmDialog` | Replaced by `ConfirmDialog` | Replaced by `ConfirmDialog` |

---

## 8. Existing Tests That Pin Today's Behaviour

| Test file | Lines | What changes on purpose |
| --- | --- | --- |
| `tests/e2e/owner-agenda.web.spec.ts` | 76–79 | Second tap on `owner-cancel-appt-1` → click `confirm-dialog-confirm` + assert toast |
| `tests/e2e/professional-booking.web.spec.ts` | 205–208 | Second tap on `professional-cancel-appt-1` → click `confirm-dialog-confirm` |
| `tests/e2e/owner-own-agenda.web.spec.ts` | 98 | Expects `professional-move-appt-1` count 0 → now visible and opens `/owner-move-appointment` |
| `tests/e2e/owner-revenue.web.spec.ts` | 119–122 | Second tap on `rent-remove-pay-1` → click `confirm-dialog-confirm` |
| `tests/e2e/customer-lifecycle.web.spec.ts` | 49–52, 236 | `appointment-cancel-confirm-*` & `profile-delete-confirm` → `confirm-dialog-confirm` |
| `tests/e2e/self-booking-off.web.spec.ts` | 98 | `appointment-cancel-confirm-*` → `confirm-dialog-confirm` |
| `tests/unit/zenc-screens.test.ts` | 100 | `appointment-cancel-confirm-a2` → `confirm-dialog-confirm` |
| `tests/e2e/owner-recurring.web.spec.ts` | 148, 151 | `series-cancel-*` and `series-end-*` now open `ConfirmDialog` |
| `tests/e2e/recurrence-request.web.spec.ts` | 103 | `my-request-cancel-rq1` now opens `ConfirmDialog` |
| `tests/e2e/schedule.spec.ts` | 114, 124 | `period-remove-*` and `override-remove-*` now open `ConfirmDialog` |
| `tests/unit/owner-schedule-toasts.test.ts` | 69, 75 | `period-remove-wp1` and `override-remove-ov1` now open `ConfirmDialog` |
| `tests/e2e/owner-services.web.spec.ts` | 172 | `service-toggle-*` (deactivate) now opens `ConfirmDialog` |
| `tests/e2e/owner-professionals.web.spec.ts` | 130 | `professional-toggle` (deactivate) now opens `ConfirmDialog` |
| `tests/e2e/owner-recurrence-plans.web.spec.ts` | 109 | `plan-toggle` (deactivate) now opens `ConfirmDialog` |
| `tests/unit/post-save-confirmations.test.ts` | 146 | `package-toggle` (deactivate) now opens `ConfirmDialog` |
| `tests/unit/pull-to-refresh-screens.test.ts` | 52 | Move `app/(professional)/my-profile/compensation.tsx` from `REMOVED` to `KEEP` |
| `tests/unit/route-parents-coverage.test.ts` | auto | Checks `/owner-move-appointment` is in `src/lib/navigation/parents.ts` |
| `tests/unit/owner-layout-declares-screens.test.ts` | auto | Checks `"owner-move-appointment"` is in `app/(owner)/_layout.tsx` |
| `tests/unit/locale-parity.test.ts` | auto | Checks all added/removed keys match in `pt.ts`, `en.ts`, `es.ts` |

*(No change needed for `packages-owner.web.spec.ts:191`: it activates `PK2`, not deactivates.)*

---

## 9. Tests to Add

- **pgTAP `supabase/tests/113_professional_future_appointment_dates.sql`** (next free after `112_owner_customer_detail.sql`):
  - Returns distinct future dates beyond `booking_window_days` for the caller's active professional, ignoring cancelled/completed/no-show and dates inside the window.
  - Excludes other professionals' and other shops' appointments; `anon` denied execute.
- **Unit:**
  - `tests/unit/agenda-day-picker.test.ts`: strip ↔ `DateField` ↔ `CalendarPopup` stay in sync; `"Hoje"` hides on today and jumps back from past/future; `beyondWindowDates` selectable while other beyond-window days are disabled; chunk boundary prefetch & loading renders pills without dots.
  - `tests/unit/agenda-query-keys.test.ts`: `invalidateAgendaEffects` invalidates every key in `AGENDA_INVALIDATION_KEYS` plus `owner-customer` and `my-client` when `customerId` is passed.
  - `tests/unit/owner-agenda-feedback.test.ts`: owner confirm/complete/no-show/cancel show `Toast` and call `invalidateAgendaEffects`; `owner/schedule.tsx` warns with `appointmentsInAbsence` when adding a conflicting block.
  - `tests/unit/confirm-dialogs-block2.test.ts`: cancel leaves record untouched, confirm invokes mutation for `AppointmentSheet`, `PayoutHistory`, `revenue` rent removal, `schedule` period/override, `availability` absence/lunch, `monthly-customers` end/deactivate/cancel-occurrence, `service-form`/`package-form`/`plan-form`/`professional-profile` deactivate, `PrivacyDataScreen` delete, `RequestCard`, `CancellationCard`.
  - `tests/unit/error-retry-empty-block2.test.ts`: `ErrorRetry` + retry calls refetch on P12, P31, P34, P41, P45, P51, P52a, C6, C7, C8; empty states on `owner/services.tsx`, `owner/monthly-customers.tsx` Active tab, `owner/payouts.tsx`.
- **Playwright:**
  - Owner moves appointment from `/agenda` and from `/my-professional-agenda` via `/owner-move-appointment` (no PII in URL), hard-refreshes `/owner-move-appointment`, returns with `?moved=1` toast; WhatsApp reminder visible in `agenda.tsx`.
  - Professional agenda with `booking_window_days = 14` and a plan appointment on day +45: strip reaches past days, stops window at +14, allows jumping to +45, hides free slots on past days and on +45.

---

## 10. Parallel Split (Disjoint Files) & Shared Contracts

**Commit first (shared contracts — single small PR before fanning out):**
1. `supabase/migrations/0124_professional_future_appointment_dates.sql` + `supabase/tests/113_professional_future_appointment_dates.sql`
2. `src/features/appointments/agenda-query-keys.ts` (`AGENDA_INVALIDATION_KEYS`, `invalidateAgendaEffects`)
3. `src/features/appointments/agenda-reminder.ts` (`reminderWhatsappUrl`)
4. `src/features/appointments/agenda-chunks.ts` (chunk math helper: `chunkForDate`, `adjacentChunk`, `stripRange`)
5. `src/i18n/locales/pt.ts`, `src/i18n/locales/en.ts`, `src/i18n/locales/es.ts` (all keys in Section 7; dead/removed keys dropped only after parts land, or together if coordinated)
6. **Contracts frozen:**
   - Test IDs: `confirm-dialog`, `confirm-dialog-confirm`, `confirm-dialog-cancel` (existing); `agenda-day-picker`, `agenda-today`, `owner-new-appointment`, `professional-new-booking`; `owner-move-*`, `owner-remind-*`.
   - URL params: `/owner-move-appointment?appointmentId=<uuid>&date=<YYYY-MM-DD>&from=agenda|mine`; return `/agenda?moved=1&date=<YYYY-MM-DD>` or `/my-professional-agenda?moved=1&date=<YYYY-MM-DD>`. **Never name/phone/e-mail in URL.**
   - Toast ownership: each screen renders its own single `<Toast>`; `owner-move-appointment` and `move-appointment` do **not** show success toasts — the destination agenda does on `?moved=1`. `AppointmentSheet` and `PayoutHistory` emit callbacks only; parent owns `ConfirmDialog` + `Toast`.

**Disjoint parallel parts (zero overlapping files):**

| Part | Owned files |
| --- | --- |
| **A — Shared picker & calendar UI** | `src/components/domain/CalendarPopup.tsx`, `src/components/ui/DateField.tsx`, `src/components/domain/AgendaDayPicker.tsx` (new), `tests/unit/agenda-day-picker.test.ts` |
| **B — Owner agenda, move & feedback** | `app/(owner)/agenda.tsx`, `app/(owner)/owner-move-appointment.tsx` (new), `app/(owner)/_layout.tsx`, `src/lib/navigation/parents.ts`, `tests/e2e/owner-agenda.web.spec.ts`, `tests/e2e/owner-own-agenda.web.spec.ts` |
| **C — Professional agenda & move** | `src/features/appointments/ProfessionalAgenda.tsx`, `app/(professional)/move-appointment.tsx`, `src/features/appointments/professional-agenda.ts`, `src/features/packages/PackageDetailScreen.tsx`, `tests/e2e/professional-booking.web.spec.ts` |
| **D — Schedule, availability & staff forms** | `app/(owner)/schedule.tsx`, `app/(professional)/my-profile/availability.tsx`, `app/(owner)/services.tsx`, `app/(professional)/my-profile/services.tsx`, `app/(owner)/service-form.tsx`, `app/(owner)/package-form.tsx`, `app/(owner)/recurrence-plan-form.tsx`, `app/(owner)/professional-profile.tsx`, `src/features/shops/ClosedDatesCard.tsx`, `tests/unit/owner-schedule-toasts.test.ts`, `tests/unit/post-save-confirmations.test.ts`, `tests/e2e/schedule.spec.ts`, `tests/e2e/owner-services.web.spec.ts`, `tests/e2e/owner-professionals.web.spec.ts`, `tests/e2e/owner-recurrence-plans.web.spec.ts` |
| **E — Recurrence, payouts, reports & notifications** | `app/(owner)/monthly-customers.tsx`, `app/(professional)/my-profile/recurrence.tsx`, `src/features/recurrence/RequestCard.tsx`, `src/features/recurrence/CancellationCard.tsx`, `app/(owner)/payouts.tsx`, `src/features/payouts/owner/PayoutHistory.tsx`, `app/(professional)/my-profile/compensation.tsx`, `app/(owner)/revenue.tsx`, `app/(professional)/earnings.tsx`, `src/features/notifications/NotificationsScreen.tsx`, `src/components/domain/NotificationActionSheet.tsx`, `tests/unit/pull-to-refresh-screens.test.ts`, `tests/e2e/owner-revenue.web.spec.ts`, `tests/e2e/owner-recurring.web.spec.ts` |
| **F — Shared sheet & customer screens** | `src/components/domain/AppointmentSheet.tsx`, `app/(customer)/(tabs)/appointments.tsx`, `app/(customer)/(tabs)/book/service.tsx`, `app/(customer)/(tabs)/book/time.tsx`, `app/(customer)/me/packages.tsx`, `app/(customer)/me/recurrence.tsx`, `src/features/account/PrivacyDataScreen.tsx`, `tests/unit/zenc-screens.test.ts`, `tests/e2e/customer-lifecycle.web.spec.ts`, `tests/e2e/self-booking-off.web.spec.ts`, `tests/e2e/recurrence-request.web.spec.ts` |

*(Part A merges before Parts B & C run their full integration/e2e tests; B & C can still be written concurrently against Part A's prop contract.)*

---

## 11. Open Questions for the Product Owner

| # | Question | Options | Recommendation |
| --- | --- | --- | --- |
| Q1 | In `ProfessionalAgenda` `mode="owner"` (`my-professional-agenda.tsx`), should the full-width `"Agendar"` button stay hidden (as today at `ProfessionalAgenda.tsx:225`) or be shown? | (a) Show it (opens `/book-type`); (b) Keep hidden | **(a) Show it** — matches owner's business agenda and the professional's own agenda; the owner can already book for themselves. |
| Q2 | Should `schedule.tsx` working-period / override removals and `availability.tsx` absence removals use `ConfirmDialog` even though adding them back takes one step? | (a) Yes, `ConfirmDialog` everywhere (per rule); (b) Only for blocks with appointments | **(a) Yes** — matches the rule decided in Block 2 and avoids accidental taps deleting weekly hours. |
| Q3 | In the owner's day-view strip, when a business has >100 appointments inside a 31-day chunk, `list_owner_agenda` truncates at 100 rows so later days in that chunk may miss a dot. Accept that or add a lightweight `list_owner_agenda_dates` RPC in `0124`? | (a) Add `list_owner_agenda_dates(shop_id, from, to)` in `0124`; (b) Accept 100-row cap for now | **(a) Add it in `0124`** — ~15 lines of SQL, eliminates false "empty" days for busy shops, same index. |
| Q4 | Should single-notification delete (already behind a long-press `NotificationActionSheet`) and reopening a closed shop date (`ClosedDatesCard.tsx:37`) also open `ConfirmDialog`? | (a) Yes for both; (b) Skip both | **(b) Skip notification delete** (low-stakes, already 2 steps via long-press sheet); **yes for reopening a closed date** (changes bookable availability). |
| Q5 | On `app/(owner)/revenue.tsx:378-385`, besides rent removal (`ConfirmDialog`), should `owner.revenue.invalidDate` (`"AAAA-MM-DD"`) be replaced with `payouts.form.dateInvalid` in this PR? | (a) Yes; (b) Leave for block 4 | **(a) Yes** — it's a one-line bug in a file Part E already edits. |
