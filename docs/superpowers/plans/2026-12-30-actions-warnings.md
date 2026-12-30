# Block 2 Plan — Actions, Warnings, Feedback & Agenda Day Picker

Date: 2026-12-30
Spec: `docs/superpowers/specs/2026-12-30-actions-warnings-design.md` (Section 0 wins over all other sections)
Model: `docs/superpowers/plans/2026-12-30-clients-screens.md`
Execution: **Step 0** first (1 agent, committed green), then **Parts A–F** in parallel worktrees with zero shared files (production, unit tests, and Playwright alike).

---

## 00. Orchestrator's rulings (win over everything below)

1. **The strip does not jump.** `AgendaDayPicker` keeps a stable list of days: 45 before and 45 after an anchor (clipped to min/max). Choosing a day inside
   the list only scrolls to it, smoothly. The list gets a new anchor, without animation, only when the chosen day is outside it or less than 7 days from an
   edge that can still grow. (Section 3 A said a window of 14 days that moves with every tap: the pills would change under the finger.)
2. **"Pendentes de fechamento" stays above the strip** (below "Agendar"), as the approved spec draws it: it is what needs an action.
3. **`allPages`** (step 0) is the only paging loop: the professional's month and pending lists, both move routes, and the conflict check in
   `schedule.tsx` (part D) use it.
4. **Android Back on the sheet** while its confirmation is open closes the confirmation, not the sheet (`onRequestClose`).
5. `recurrence-conflicts.tsx:77` also gets `ErrorRetry` (part B).
6. The owner's Semana and Mês keep `DateField` with `hideLabel` and dots in its calendar.
7. Run Jest as `npx jest --maxWorkers=2` (several agents share this computer); first only your files, the whole suite once at the end.
9. **Arrows and gap days (part A).** `DateField`'s arrows know only min and max. `AgendaDayPicker` wraps `onChange`: a day after `maxDate` that is not in
   `beyondWindowDates` jumps to the nearest allowed day in the direction of the move (forward: the next booked day; back: the previous one or `maxDate`).
8. A confirmation dialog closes when its action ends, well or badly; the button stays locked while it runs (`busy`).

## 0. Key Corrections From Spec §0 (Active Rules)

- **Dots RPC:** One RPC `public.list_agenda_dates(target_shop uuid, range_start date, range_end date) returns setof date` in `0124_agenda_dates.sql`. Replaces `list_my_future_appointment_dates`, `list_owner_agenda_dates`, and `agenda-chunks.ts` (none of which are created). Returns distinct local dates with `status <> 'cancelled'`. Range up to 366 days inclusive, else `P0014`. App queries per calendar year (`["agenda-dates", scope, year]`). Failed dots never hide the agenda or show red — only a failed **list** shows `ErrorRetry`.
- **Lists:** Owner day view queries `selectedDate..selectedDate` with today's pagination (`PAGE_SIZE = 100`). Professional agenda queries the full calendar month of `selectedDate` (`YYYY-MM-01..lastDay`, diff `<= 30`), loading **every** page (`offset += 100` while `page.length === 100`).
- **Sheet confirm:** `AppointmentSheet` owns its `ConfirmDialog` rendered **inside** its `<Modal>` (via new `ConfirmDialog` prop `inline?: boolean`, because two sibling `Modal`s do not open together on iPhone). "Voltar" returns to the sheet. Parent keeps the mutation and toast.
- **No PII in URLs:** `/move-appointment`, `/owner-move-appointment`, and `/conflict-reschedule` (and `recurrence-conflicts.tsx:94-97`) drop `customerName` (and all other customer data) from URL params and load by id.
- **Reschedule RPC:** Latest `public.reschedule_appointment` is `supabase/migrations/0117_customer_links.sql:638` (not `0111`). Already accepts owners (`owner_actor := public.is_shop_owner(target.shop_id)` at `:667`). No migration needed for move.
- **Agenda picker order (§0.9):** `"Agendar"` → (owner: Dia/Semana/Mês) → **STRIP** of days (auto-centered smoothly; mouse drag on web; scrolling does not change day) → **DateField** box (arrows inside, `hideLabel`) → centered text button `"Voltar para hoje"` only when `selectedDate !== today`. `"Minha agenda"` of the owner shows `"Agendar"` (Q1 yes; opens `/book-type`).
- **Settled:** Q2 yes (period/override/absence/lunch confirms); Q4 no dialog for single notification delete (`NotificationActionSheet` unchanged), yes for reopening a closed date (`ClosedDatesCard`); Q5 yes (`revenue.tsx:114` uses `payouts.form.dateInvalid`).
- **Corrected texts:** `confirm.deactivateSeries.body`, `recurrence.endPlanBody`, `confirm.cancelAppointment.bodyStaff`, and `agenda.backToToday` (see Step 0).
- **Commands:** Agents run `npx tsc --noEmit`, `npx eslint .`, `npx jest`; only Step 0 runs pgTAP via `scratch-db.sh` (never `npm run test:db`). Old text keys are removed only at Joining.

---

## 1. Contracts (Read by Every Agent)

### 1.1 Query keys — who reads, who invalidates

| Query key | Reader(s) | Invalidated by |
| --- | --- | --- |
| `["agenda-dates", shopId \| "mine", year]` | Owner `agenda.tsx` (`shopId`), `ProfessionalAgenda.tsx` (`"mine"`) | `invalidateAgendaEffects` (contains `["agenda-dates"]`) |
| `["owner-agenda", shopId, rangeStart, rangeEnd, offset]` | `app/(owner)/agenda.tsx` | `invalidateAgendaEffects`, `PackageDetailScreen`, `monthly-customers`, `recurrence-conflicts`, `conflict-reschedule` |
| `["professional-agenda", monthStart, monthEnd]` | `ProfessionalAgenda.tsx` (all pages) | `invalidateAgendaEffects`, `availability.tsx`, `my-profile/recurrence.tsx` |
| `["professional-agenda", "pending", pendingStart, today]` | `ProfessionalAgenda.tsx` (all pages) | `invalidateAgendaEffects` (prefix `["professional-agenda"]`) |
| `["available-slots", ...]` / `["professional-slots", ...]` | `book/time.tsx`, `RescheduleFlow`, `ProfessionalAgenda.tsx` | `invalidateAgendaEffects` |
| `["owner-report", ...]` / `["professional-report", ...]` | `revenue.tsx`, `earnings.tsx`, `ProfessionalAgenda.tsx` | `invalidateAgendaEffects`, `payouts.tsx`, `revenue.tsx` |
| `["payout-overview"]` / `["payout-history", ...]` | `payouts.tsx`, `revenue.tsx` | `invalidateAgendaEffects`, `payouts.tsx` |
| `["owner-customer", customerId]` / `["my-client", customerId]` | Record views | `invalidateAgendaEffects(qc, customerId)` when `customerId` passed |
| `["owner-sold-packages"]` | Packages lists | `markPaid` / `paid` on both agendas, `PackageDetailScreen` |
| `["professional-earnings"]` | Earnings | `ProfessionalAgenda` `setStatus` (add to `ProfessionalAgenda` directly or keep) |
| `["owner-recurrence-conflicts", shopId]` | `recurrence-conflicts.tsx`, `conflict-reschedule.tsx` | `recurrence-conflicts.tsx`, `conflict-reschedule.tsx` |

### 1.2 Shared component props & types

```ts
// src/components/domain/ConfirmDialog.tsx (Step 0 adds `inline`)
export type ConfirmDialogProps = { /* existing props */ inline?: boolean }; // true -> overlay View/Pressable inside parent Modal (no <Modal>)

// src/components/domain/CalendarPopup.tsx (Step 0 adds `markedDates`, `selectableDates`)
export type CalendarPopupProps = { /* existing */ markedDates?: readonly string[]; selectableDates?: readonly string[] };
// Day enabled if (within min..max OR in selectableDates) AND NOT in disabledDates. Dot rendered when markedDates.includes(date).

// src/components/ui/DateField.tsx (Step 0 adds `hideLabel`, `markedDates`, `selectableDates`)
export type DateFieldProps = { /* existing */ hideLabel?: boolean; markedDates?: readonly string[]; selectableDates?: readonly string[] };
// hideLabel keeps accessibilityLabel={label} and hides the visible <Text>. Forwards markedDates & selectableDates to CalendarPopup.

// src/components/domain/CalendarStrip.tsx (Part A extends, backward compatible)
export type CalendarStripProps = {
  autoCenter?: boolean; disabledDates?: readonly string[]; dragScroll?: boolean;
  days: CalendarStripDay[]; onSelectDate: (date: string) => void; selectedDate: string; testID?: string;
};

// src/components/domain/AgendaDayPicker.tsx (Part A implements Step 0 stub)
export type AgendaDayPickerProps = {
  beyondWindowDates?: readonly string[]; // dates > max allowed only because they already have appointments
  markedDates?: readonly string[];       // YYYY-MM-DD with non-cancelled appointments (empty on load/error)
  maxDate?: string;                      // undefined = unlimited (owner)
  minDate?: string;                      // undefined = unlimited past (both roles)
  onChange: (date: string) => void;
  selectedDate: string;
  testID?: string;                       // forwarded to DateField (e.g. "owner-agenda-date")
  today: string;
};

// src/components/domain/AppointmentSheet.tsx (Part A updates)
// Same AppointmentSheetProps. Owns `confirmingCancel`; renders <ConfirmDialog inline ... /> inside its <Modal>.
// Cancel confirmation: title=confirm.cancelAppointment.title, body=confirm.cancelAppointment.bodyStaff,
// confirmLabel=confirm.cancelAppointment.confirm, cancelLabel=confirm.cancelAppointment.keep, onConfirm calls onCancel().
// "Voltar" sets confirmingCancel=false (stays on sheet). onClose / appointment?.id change resets confirmingCancel.
```

### 1.3 Test IDs
- Existing (unchanged): `confirm-dialog`, `confirm-dialog-confirm`, `confirm-dialog-cancel`, `owner-new-appointment`, `professional-new-booking`, `owner-agenda-date`, `owner-agenda-date-prev`, `owner-agenda-date-next`, `owner-view-day|week|month`, `owner-move-*`, `professional-move-*`, `owner-cancel-*`, `professional-cancel-*`, `professional-remind-*`, `date-picker`, `date-picker-day-<YYYY-MM-DD>`, `calendar-strip-day-<YYYY-MM-DD>`, `calendar-strip-day-<YYYY-MM-DD>-dot`.
- New: `agenda-day-picker`, `agenda-today` (`"Voltar para hoje"`), `owner-remind-<id>`, `date-picker-day-<YYYY-MM-DD>-dot`, `owner-agenda-retry`, `professional-agenda-retry`, `professional-pending-retry`, `professional-slots-retry`, `owner-schedule-retry`, `owner-override-conflict`, `owner-override-confirm`, `availability-periods-retry`, `availability-lunch-retry`, `availability-absences-retry`, `services-retry`, `my-services-retry`, `recurring-retry`, `payouts-retry`, `payouts-history-retry`, `revenue-retry`, `revenue-payments-retry`, `earnings-retry`, `notifications-retry`, `book-service-retry`, `book-time-retry`, `packages-offers-retry`, `packages-mine-retry`, `recurrence-requests-retry`, `recurrence-plans-retry`.

### 1.4 URL params & screen behavior for `moved`, `created`, `booked`, `date`
- **To owner move:** `/owner-move-appointment?appointmentId=<uuid>&date=<YYYY-MM-DD>&from=agenda|mine` (no name, phone, email).
- **To pro move:** `/move-appointment?appointmentId=<uuid>&date=<YYYY-MM-DD>` (no name, phone, email).
- **To conflict reschedule:** `/conflict-reschedule?conflictId=<uuid>` (no name, phone, email).
- **Return from moves:**
  - `owner-move-appointment` (`from=agenda`): `router.navigate({ pathname: "/agenda", params: { moved: "1", date: newLocalDate } })`.
  - `owner-move-appointment` (`from=mine`): `router.navigate({ pathname: "/my-professional-agenda", params: { moved: "1", date: newLocalDate } })`.
  - `move-appointment`: `router.navigate({ pathname: "/my-agenda", params: { moved: "1", date: newLocalDate } })`.
  - `conflict-reschedule`: `router.navigate({ pathname: "/recurrence-conflicts", params: { done: "rescheduled" } })`.
- **Param consumption (once, then `router.setParams` clears):**
  - `app/(owner)/agenda.tsx`: `created` → toast `owner.appointmentForm.created`; `moved` → toast `professional.agenda.appointmentMoved`; `date` (with or without `open`) → `setView("day"); setOffset(0); setLocalDate(date)`; `open` → `setOpenId(open)`.
  - `ProfessionalAgenda.tsx`: `booked` → toast `professional.agenda.bookSuccess`; `moved` → toast `professional.agenda.appointmentMoved`; `date` → `setPickedDate(date)`; `open` → `setOpenId(open)`.

### 1.5 Toast ownership (strictly single owner per flow)
- `owner-move-appointment`, `move-appointment`, and `conflict-reschedule` do **NOT** show success toasts — the destination screen does on `?moved=1` / `?done=rescheduled`.
- `AppointmentSheet`, `PayoutHistory`, `RequestCard`, `CancellationCard`, and `ClosedDatesCard` own their `ConfirmDialog` (so two-tap/instant actions are impossible for any caller) and emit `onCancel`/`onDelete`/`onDecide`/`onReopen` only after confirmation. Parents own mutations and `<Toast>`.
- `owner/agenda.tsx` matches `ProfessionalAgenda.tsx`: confirm/complete/no-show → `Toast` `professional.agenda.updated` (success); cancel → `professional.agenda.appointmentCancelled` (success); moved → `professional.agenda.appointmentMoved` (success); errors → `Toast` error.

---

## 2. Step 0 (One Agent First, Committed Green)

Files:
1. `supabase/migrations/0124_agenda_dates.sql` (new)
2. `supabase/tests/113_agenda_dates.sql` (new)
3. `src/features/appointments/agenda-dates.ts` (new)
4. `src/features/appointments/agenda-query-keys.ts` (new)
5. `src/features/appointments/agenda-reminder.ts` (new), `src/features/appointments/all-pages.ts` (new)
6. `src/i18n/locales/pt.ts`, `src/i18n/locales/en.ts`, `src/i18n/locales/es.ts` (add all keys below + update `recurrence.endPlanBody`; **do NOT remove old keys yet**)
7. `src/lib/navigation/parents.ts` (add `"/owner-move-appointment"`)
8. `app/(owner)/_layout.tsx` (add `"owner-move-appointment"` to `AGENDA_SCREENS`)
9. `tests/unit/route-parents.test.ts` (add `/owner-move-appointment` cases)
10. `src/components/domain/ConfirmDialog.tsx` (add `inline?: boolean`)
11. `src/components/domain/CalendarPopup.tsx` (add `markedDates?: readonly string[]`, `selectableDates?: readonly string[]`)
12. `src/components/ui/DateField.tsx` (add `hideLabel?: boolean`, `markedDates?: readonly string[]`, `selectableDates?: readonly string[]`)
13. Stubs returning `null` (no hardcoded text): `app/(owner)/owner-move-appointment.tsx`, `src/components/domain/AgendaDayPicker.tsx`

### 2.1 `supabase/migrations/0124_agenda_dates.sql` (ready to paste)
```sql
-- Distinct local dates with at least one non-cancelled appointment inside [range_start, range_end] (up to 366 days).
-- target_shop is null -> the caller's own active professional row (removed/inactive gets 0 rows).
-- target_shop is not null -> the whole business, owners and partners only via is_shop_owner.
create or replace function public.list_agenda_dates(target_shop uuid, range_start date, range_end date)
returns setof date
language plpgsql
stable
security definer
set search_path = pg_catalog, public, pg_temp
as $function$
declare
  my_professional_id uuid;
  target_timezone text;
begin
  if auth.uid() is null then
    raise exception using errcode = 'P0010', message = 'APPOINTMENT_FORBIDDEN';
  end if;

  if range_start is null or range_end is null or range_end < range_start or (range_end - range_start) >= 366 then
    raise exception using errcode = 'P0014', message = 'AGENDA_INVALID_RANGE';
  end if;

  if target_shop is null then
    select p.id, s.timezone
    into my_professional_id, target_timezone
    from public.professionals p
    join public.shops s on s.id = p.shop_id
    where p.user_id = auth.uid() and p.active
    limit 1;

    if my_professional_id is null then
      return;
    end if;

    return query
    select distinct (a.starts_at at time zone target_timezone)::date
    from public.appointments a
    where a.professional_id = my_professional_id
      and a.status <> 'cancelled'
      and a.starts_at >= range_start::timestamp at time zone target_timezone
      and a.starts_at < (range_end + 1)::timestamp at time zone target_timezone
    order by 1;
    return; -- `return query` does not leave the function
  end if;

  if not coalesce(public.is_shop_owner(target_shop), false) then
    raise exception using errcode = 'P0010', message = 'APPOINTMENT_FORBIDDEN';
  end if;

  select s.timezone into target_timezone from public.shops s where s.id = target_shop;
  if target_timezone is null then
    return;
  end if;

  return query
  select distinct (a.starts_at at time zone target_timezone)::date
  from public.appointments a
  where a.shop_id = target_shop
    and a.status <> 'cancelled'
    and a.starts_at >= range_start::timestamp at time zone target_timezone
    and a.starts_at < (range_end + 1)::timestamp at time zone target_timezone
  order by 1;
end;
$function$;

revoke all on function public.list_agenda_dates(uuid, date, date) from public, anon;
grant execute on function public.list_agenda_dates(uuid, date, date) to authenticated;
```

### 2.2 `supabase/tests/113_agenda_dates.sql` (ready to paste, modeled on `112_owner_customer_detail.sql`)
```sql
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

create function pg_temp.u(n integer) returns uuid language sql as $$ select ('a1130000-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid $$;
create function pg_temp.id(kind integer, n integer) returns uuid language sql as $$ select ('a113' || kind || '000-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid $$;
create function pg_temp.as_user(who uuid) returns void language sql as $$
  select set_config('role', 'authenticated', true), set_config('request.jwt.claim.role', 'authenticated', true), set_config('request.jwt.claim.sub', who::text, true)
$$;
create function pg_temp.as_anon() returns void language sql as $$
  select set_config('role', 'anon', true), set_config('request.jwt.claim.role', 'anon', true), set_config('request.jwt.claim.sub', '', true)
$$;
create function pg_temp.run(sql text) returns text language plpgsql as $$
begin execute sql; return 'ok'; exception when others then return sqlstate; end $$;
create function pg_temp.signup(n integer, name text) returns void language sql as $$
  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, last_sign_in_at, created_at, updated_at, raw_user_meta_data,
    confirmation_token, recovery_token, email_change, email_change_token_new, email_change_token_current, phone_change, phone_change_token, reauthentication_token)
  values ('00000000-0000-0000-0000-000000000000', pg_temp.u(n), 'authenticated', 'authenticated', 't113-' || n || '@example.com', 'x', now(), now(), now(), now(),
    jsonb_build_object('full_name', name), '', '', '', '', '', '', '', '')
$$;

-- 1 owner A, 2 partner A, 3 ex-partner A, 4 pro A1 (active), 5 pro A2 (inactive), 6 owner B, 7 customer
select pg_temp.signup(1, 'Owner A'), pg_temp.signup(2, 'Partner A'), pg_temp.signup(3, 'Ex Partner'),
  pg_temp.signup(4, 'Pro A1'), pg_temp.signup(5, 'Pro A2'), pg_temp.signup(6, 'Owner B'), pg_temp.signup(7, 'Cust');
update public.profiles set role = 'owner' where user_id in (pg_temp.u(1), pg_temp.u(2), pg_temp.u(3), pg_temp.u(6));
update public.profiles set role = 'professional' where user_id in (pg_temp.u(4), pg_temp.u(5));

insert into public.shops (id, name, slug, owner_user_id, timezone, setup_completed_at) values
  (pg_temp.id(1, 1), 'Shop A', 't113-a', pg_temp.u(1), 'America/Sao_Paulo', now()),
  (pg_temp.id(1, 2), 'Shop B', 't113-b', pg_temp.u(6), 'America/Sao_Paulo', now());
insert into public.shop_members (shop_id, user_id, created_at) values
  (pg_temp.id(1, 1), pg_temp.u(2), now() + interval '1 second'),
  (pg_temp.id(1, 1), pg_temp.u(3), now() + interval '2 seconds');
select pg_temp.as_user(pg_temp.u(3));
select lives_ok($$ select public.leave_business() $$, 'ex-partner leaves shop A');
reset role;

insert into public.professionals (id, shop_id, user_id, name, active) values
  (pg_temp.id(2, 1), pg_temp.id(1, 1), pg_temp.u(4), 'Pro A1', true),
  (pg_temp.id(2, 2), pg_temp.id(1, 1), pg_temp.u(5), 'Pro A2', false),
  (pg_temp.id(2, 3), pg_temp.id(1, 2), null, 'Pro B1', true);
insert into public.services (id, shop_id, name, duration_minutes, price_cents) values
  (pg_temp.id(3, 1), pg_temp.id(1, 1), 'Cut', 30, 5000),
  (pg_temp.id(3, 2), pg_temp.id(1, 2), 'Style', 30, 5000);
delete from public.professional_services where shop_id in (pg_temp.id(1, 1), pg_temp.id(1, 2));
insert into public.professional_services (id, shop_id, professional_id, service_id) values
  (pg_temp.id(4, 1), pg_temp.id(1, 1), pg_temp.id(2, 1), pg_temp.id(3, 1)),
  (pg_temp.id(4, 2), pg_temp.id(1, 1), pg_temp.id(2, 2), pg_temp.id(3, 1)),
  (pg_temp.id(4, 3), pg_temp.id(1, 2), pg_temp.id(2, 3), pg_temp.id(3, 2));
insert into public.customers (id, shop_id, user_id, full_name) values
  (pg_temp.id(5, 1), pg_temp.id(1, 1), pg_temp.u(7), 'Cust A'),
  (pg_temp.id(5, 2), pg_temp.id(1, 2), null, 'Cust B');

-- Pro A1: 2026-03-01 (2x non-cancelled -> dedup), 2026-03-02 (cancelled -> excluded), 2026-03-03 (01:00 UTC = 2026-03-02 local Sao Paulo!), 2027-02-10 (next year).
-- Pro A2 (inactive): 2026-04-10 (visible to owner A, NOT to inactive pro A2).
-- Shop B: 2026-05-01 (never visible to Shop A).
insert into public.appointments (
  id, shop_id, professional_id, customer_id, professional_service_id, service_id, starts_at, ends_at, occupied_until, status,
  service_name_snapshot, service_duration_minutes_snapshot, service_price_cents_snapshot, professional_buffer_minutes_snapshot)
values
  (pg_temp.id(6, 1), pg_temp.id(1, 1), pg_temp.id(2, 1), pg_temp.id(5, 1), pg_temp.id(4, 1), pg_temp.id(3, 1), '2026-03-01 13:00+00', '2026-03-01 13:30+00', '2026-03-01 13:30+00', 'completed', 'Cut', 30, 5000, 0),
  (pg_temp.id(6, 2), pg_temp.id(1, 1), pg_temp.id(2, 1), pg_temp.id(5, 1), pg_temp.id(4, 1), pg_temp.id(3, 1), '2026-03-01 15:00+00', '2026-03-01 15:30+00', '2026-03-01 15:30+00', 'no_show', 'Cut', 30, 5000, 0),
  (pg_temp.id(6, 3), pg_temp.id(1, 1), pg_temp.id(2, 1), pg_temp.id(5, 1), pg_temp.id(4, 1), pg_temp.id(3, 1), '2026-03-02 15:00+00', '2026-03-02 15:30+00', '2026-03-02 15:30+00', 'cancelled', 'Cut', 30, 5000, 0),
  (pg_temp.id(6, 4), pg_temp.id(1, 1), pg_temp.id(2, 1), pg_temp.id(5, 1), pg_temp.id(4, 1), pg_temp.id(3, 1), '2026-03-03 01:00+00', '2026-03-03 01:30+00', '2026-03-03 01:30+00', 'scheduled', 'Cut', 30, 5000, 0),
  (pg_temp.id(6, 5), pg_temp.id(1, 1), pg_temp.id(2, 1), pg_temp.id(5, 1), pg_temp.id(4, 1), pg_temp.id(3, 1), '2027-02-10 13:00+00', '2027-02-10 13:30+00', '2027-02-10 13:30+00', 'confirmed', 'Cut', 30, 5000, 0),
  (pg_temp.id(6, 6), pg_temp.id(1, 1), pg_temp.id(2, 2), pg_temp.id(5, 1), pg_temp.id(4, 2), pg_temp.id(3, 1), '2026-04-10 13:00+00', '2026-04-10 13:30+00', '2026-04-10 13:30+00', 'confirmed', 'Cut', 30, 5000, 0),
  (pg_temp.id(6, 7), pg_temp.id(1, 2), pg_temp.id(2, 3), pg_temp.id(5, 2), pg_temp.id(4, 3), pg_temp.id(3, 2), '2026-05-01 13:00+00', '2026-05-01 13:30+00', '2026-05-01 13:30+00', 'confirmed', 'Style', 30, 5000, 0);

-- catalog & grants
select is((select prosecdef from pg_proc where oid = 'public.list_agenda_dates(uuid,date,date)'::regprocedure), true, 'security definer');
select is((select provolatile::text from pg_proc where oid = 'public.list_agenda_dates(uuid,date,date)'::regprocedure), 's', 'stable');
select ok(exists (select 1 from pg_proc where oid = 'public.list_agenda_dates(uuid,date,date)'::regprocedure and 'search_path=pg_catalog, public, pg_temp' = any (proconfig)), 'pins search_path');
select is(has_function_privilege('anon', 'public.list_agenda_dates(uuid,date,date)', 'execute'), false, 'anon denied');
select is(has_function_privilege('authenticated', 'public.list_agenda_dates(uuid,date,date)', 'execute'), true, 'authenticated granted');

-- owner & partner see all pros in shop A, local dates, deduped, no cancelled, no Shop B
select pg_temp.as_user(pg_temp.u(1));
select results_eq($$ select * from public.list_agenda_dates(pg_temp.id(1, 1), '2026-01-01', '2026-12-31') $$,
  $$ values ('2026-03-01'::date), ('2026-03-02'::date), ('2026-04-10'::date) $$, 'owner gets shop A local dates');
select lives_ok($$ select * from public.list_agenda_dates(pg_temp.id(1, 1), '2024-01-01', '2024-12-31') $$, 'leap year 366 days allowed');
select throws_ok($$ select * from public.list_agenda_dates(pg_temp.id(1, 1), '2024-01-01', '2025-01-01') $$, 'P0014', 'AGENDA_INVALID_RANGE', '367 days rejected');
select throws_ok($$ select * from public.list_agenda_dates(pg_temp.id(1, 1), '2026-05-02', '2026-05-01') $$, 'P0014', 'AGENDA_INVALID_RANGE', 'reversed range rejected');
select throws_ok($$ select * from public.list_agenda_dates(pg_temp.id(1, 2), '2026-01-01', '2026-12-31') $$, 'P0010', 'APPOINTMENT_FORBIDDEN', 'owner A cannot read shop B');
select pg_temp.as_user(pg_temp.u(2));
select results_eq($$ select * from public.list_agenda_dates(pg_temp.id(1, 1), '2026-01-01', '2026-12-31') $$,
  $$ values ('2026-03-01'::date), ('2026-03-02'::date), ('2026-04-10'::date) $$, 'partner gets same shop A dates');

-- active pro sees only own; inactive pro and ex-partner get nothing (or forbidden for shop)
select pg_temp.as_user(pg_temp.u(4));
select results_eq($$ select * from public.list_agenda_dates(null, '2026-01-01', '2026-12-31') $$,
  $$ values ('2026-03-01'::date), ('2026-03-02'::date) $$, 'active pro sees own 2026 dates only');
select results_eq($$ select * from public.list_agenda_dates(null, '2027-01-01', '2027-12-31') $$,
  $$ values ('2027-02-10'::date) $$, 'active pro sees next year dates');
select throws_ok($$ select * from public.list_agenda_dates(pg_temp.id(1, 1), '2026-01-01', '2026-12-31') $$, 'P0010', 'APPOINTMENT_FORBIDDEN', 'pro cannot query whole shop');
select pg_temp.as_user(pg_temp.u(5));
select is((select count(*)::int from public.list_agenda_dates(null, '2026-01-01', '2026-12-31')), 0, 'inactive pro gets nothing');
select pg_temp.as_user(pg_temp.u(3));
select throws_ok($$ select * from public.list_agenda_dates(pg_temp.id(1, 1), '2026-01-01', '2026-12-31') $$, 'P0010', 'APPOINTMENT_FORBIDDEN', 'ex-partner forbidden');
select pg_temp.as_user(pg_temp.u(7));
select is((select count(*)::int from public.list_agenda_dates(null, '2026-01-01', '2026-12-31')), 0, 'customer gets nothing for null shop');
select throws_ok($$ select * from public.list_agenda_dates(pg_temp.id(1, 1), '2026-01-01', '2026-12-31') $$, 'P0010', 'APPOINTMENT_FORBIDDEN', 'customer forbidden for shop');
select pg_temp.as_anon();
select is(pg_temp.run($$ select * from public.list_agenda_dates(null, '2026-01-01', '2026-12-31') $$), '42501', 'anon denied');
select set_config('role', 'authenticated', true), set_config('request.jwt.claim.role', 'authenticated', true), set_config('request.jwt.claim.sub', '', true);
select throws_ok($$ select * from public.list_agenda_dates(null, '2026-01-01', '2026-12-31') $$, 'P0010', 'APPOINTMENT_FORBIDDEN', 'null uid forbidden');

select * from finish();
rollback;
```

### 2.3 Helpers (ready to paste)
```ts
// src/features/appointments/agenda-dates.ts
import type { SupabaseClient } from "@supabase/supabase-js";
import { toDomainError } from "../../lib/errors/domain-errors";

export const agendaDatesQueryKey = (scope: string, year: number) => ["agenda-dates", scope, year] as const;

export async function listAgendaDates(
  supabase: Pick<SupabaseClient, "rpc">,
  input: { targetShop: string | null; year: number },
): Promise<string[]> {
  const { data, error } = await supabase.rpc("list_agenda_dates", {
    range_end: `${input.year}-12-31`,
    range_start: `${input.year}-01-01`,
    target_shop: input.targetShop,
  });
  if (error) throw toDomainError(error);
  return (data ?? []) as string[];
}

// Years the picker may show: its strip reaches 45 days each way (the professional always loads this year and the next).
export function agendaDateYears(selectedDate: string, today: string, alwaysNextYear = false): number[] {
  const thisYear = Number(today.slice(0, 4));
  const years = [addLocalDays(selectedDate, -45), addLocalDays(selectedDate, 45)].map((date) => Number(date.slice(0, 4)));
  return [...new Set(alwaysNextYear ? [...years, thisYear, thisYear + 1] : years)].sort((a, b) => a - b);
}

// src/features/appointments/all-pages.ts
// The agenda functions answer at most 100 rows: asks for the next page until one comes back short.
export async function allPages<T>(fetchPage: (offset: number) => Promise<T[]>, size = 100): Promise<T[]> {
  const rows: T[] = [];
  for (;;) {
    const page = await fetchPage(rows.length);
    rows.push(...page);
    if (page.length < size) return rows;
  }
}

// src/features/appointments/agenda-query-keys.ts
import type { QueryClient } from "@tanstack/react-query";

export const AGENDA_INVALIDATION_KEYS = [
  ["agenda-dates"],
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

// src/features/appointments/agenda-reminder.ts
import type { TFunction } from "i18next";
import { whatsappUrl } from "../clients/format";

export function reminderWhatsappUrl(
  t: TFunction,
  appointment: { customerName: string; customerPhone: string | null; serviceNameSnapshot: string; startsAt: string },
  local: { localDate: string; localTime: string },
  now = new Date(),
): string | null {
  if (new Date(appointment.startsAt) <= now) return null;
  return whatsappUrl(appointment.customerPhone, t("professional.agenda.remindMessage", {
    date: local.localDate, name: appointment.customerName, service: appointment.serviceNameSnapshot, time: local.localTime,
  }));
}
```

### 2.4 `parents.ts` and `app/(owner)/_layout.tsx`
- `src/lib/navigation/parents.ts` (under `// owner`, line ~96):
  `"/owner-move-appointment": (params) => (text(params.from) === "mine" ? "/my-professional-agenda" : "/agenda"),`
- `app/(owner)/_layout.tsx:16`:
  `const AGENDA_SCREENS = ["book-type", "my-professional-agenda", "owner-move-appointment", "owner-notifications"] as const;`

### 2.5 Locale keys (`pt.ts`, `en.ts`, `es.ts` — add all; update `recurrence.endPlanBody`)
| Key | pt | en | es |
| --- | --- | --- | --- |
| `agenda.backToToday` | Voltar para hoje | Back to today | Volver a hoy |
| `agenda.datePickerLabel` | Data da agenda | Agenda date | Fecha de la agenda |
| `professional.agenda.noAppointmentsDay` | Nenhum agendamento neste dia. | No appointments on this day. | No hay citas este día. |
| `professional.agenda.beyondWindowHint` | Fora da janela de agendamento — apenas horários já marcados. | Outside the booking window — existing appointments only. | Fuera de la ventana de reservas — solo citas ya marcadas. |
| `owner.services.empty` | Nenhum serviço cadastrado ainda. | No services yet. | Aún no hay servicios. |
| `owner.recurring.emptyActive` | Nenhum plano ativo ou encerrado ainda. | No active or ended plans yet. | Aún no hay planes activos ni finalizados. |
| `recurrence.endPlanBody` *(update)* | Os agendamentos futuros dele serão cancelados. | Future appointments will be cancelled. | Sus citas futuras serán canceladas. |
| `confirm.cancelAppointment.title` | Cancelar este agendamento? | Cancel this appointment? | ¿Cancelar esta cita? |
| `confirm.cancelAppointment.bodyStaff` | O horário fica livre. Se o cliente tiver conta, ele é avisado. | The time slot is freed. If the customer has an account, they are notified. | El horario queda libre. Si el cliente tiene cuenta, se le avisa. |
| `confirm.cancelAppointment.bodyCustomer` | O horário será liberado e o estabelecimento será avisado. | The time slot will be freed and the business will be notified. | El horario quedará libre y el establecimiento será avisado. |
| `confirm.cancelAppointment.confirm` | Cancelar horário | Cancel appointment | Cancelar cita |
| `confirm.cancelAppointment.keep` | Voltar | Back | Volver |
| `confirm.deletePayout.title` | Apagar este repasse? | Delete this payout? | ¿Eliminar este pago? |
| `confirm.deletePayout.body` | O valor volta para o saldo em aberto do profissional. | The amount returns to the professional's open balance. | El importe vuelve al saldo pendiente del profesional. |
| `confirm.removeRent.title` | Remover este pagamento? | Remove this payment? | ¿Quitar este pago? |
| `confirm.removeRent.body` | O valor deixa de constar nos pagamentos de aluguel do período. | It will be removed from this period's rent payments. | Dejará de aparecer en los pagos de alquiler del período. |
| `confirm.removePeriod.title` | Remover este período? | Remove this period? | ¿Quitar este período? |
| `confirm.removePeriod.body` | {{weekday}} · {{start}}–{{end}} deixa de valer toda semana. | {{weekday}} · {{start}}–{{end}} will stop applying weekly. | {{weekday}} · {{start}}–{{end}} dejará de aplicarse cada semana. |
| `confirm.removeOverride.title` | Remover esta exceção? | Remove this override? | ¿Quitar esta excepción? |
| `confirm.removeOverride.body` | {{date}} · {{kind}} · {{time}} deixa de valer na agenda. | {{date}} · {{kind}} · {{time}} will stop applying to the agenda. | {{date}} · {{kind}} · {{time}} dejará de aplicarse en la agenda. |
| `confirm.removeAbsence.title` | Remover esta ausência? | Remove this absence? | ¿Quitar esta ausencia? |
| `confirm.removeAbsence.body` | {{date}} · {{time}} deixa de bloquear sua agenda. | {{date}} · {{time}} will stop blocking your agenda. | {{date}} · {{time}} dejará de bloquear tu agenda. |
| `confirm.removeLunch.title` | Remover pausa para almoço? | Remove lunch break? | ¿Quitar pausa para almorzar? |
| `confirm.removeLunch.body` | Os horários desse intervalo voltam a ficar livres para agendamento. | Times in this range become available for booking again. | Los horarios de ese intervalo vuelven a estar disponibles. |
| `confirm.deactivateSeries.title` | Desativar este plano? | Deactivate this plan? | ¿Desactivar este plan? |
| `confirm.deactivateSeries.body` | Os agendamentos já marcados continuam. Novos deixam de ser criados até você reativar o plano. | Appointments already booked stay. New ones stop being created until you reactivate the plan. | Las citas ya reservadas se mantienen. Dejarán de crearse nuevas hasta que reactives el plan. |
| `confirm.cancelOccurrence.title` | Cancelar ocorrência? | Cancel occurrence? | ¿Cancelar fecha? |
| `confirm.cancelOccurrence.body` | O agendamento de {{date}} deste plano será cancelado. | The {{date}} appointment of this plan will be cancelled. | La cita del {{date}} de este plan será cancelada. |
| `confirm.cancelOccurrence.confirm` | Cancelar ocorrência | Cancel occurrence | Cancelar fecha |
| `confirm.cancelRequest.title` | Cancelar pedido de plano? | Cancel plan request? | ¿Cancelar solicitud de plan? |
| `confirm.cancelRequest.body` | O pedido pendente será cancelado e não aparecerá mais para o estabelecimento. | The pending request will be cancelled and removed for the business. | La solicitud pendiente se cancelará y dejará de aparecer para el establecimiento. |
| `confirm.cancelRequest.confirm` | Cancelar pedido | Cancel request | Cancelar solicitud |
| `confirm.deactivateService.title` | Desativar este serviço? | Deactivate this service? | ¿Desactivar este servicio? |
| `confirm.deactivateService.body` | Ele deixa de aparecer para novos agendamentos. O histórico fica salvo. | It will no longer appear for new bookings. History is kept. | Dejará de aparecer para nuevas citas. El historial se conserva. |
| `confirm.deactivatePackage.title` | Desativar este pacote? | Deactivate this package? | ¿Desactivar este paquete? |
| `confirm.deactivatePackage.body` | Ele deixa de ser oferecido para venda. Pacotes já vendidos seguem ativos. | It will no longer be offered for sale. Sold packages stay active. | Dejará de ofrecerse. Los paquetes vendidos siguen activos. |
| `confirm.deactivatePlan.title` | Desativar este plano? | Deactivate this plan? | ¿Desactivar este plano? |
| `confirm.deactivatePlan.body` | Ele deixa de ser oferecido para novos pedidos. Planos já ativos continuam. | It will no longer be offered for new requests. Active plans continue. | Dejará de ofrecerse. Los planes activos continúan. |
| `confirm.deactivateProfessional.title` | Desativar este profissional? | Deactivate this professional? | ¿Desactivar este profesional? |
| `confirm.deactivateProfessional.body` | Ele deixa de aparecer para novos agendamentos. O histórico fica salvo. | They will no longer appear for new bookings. History is kept. | Dejará de aparecer para nuevas citas. El historial se conserva. |
| `confirm.deleteAccount.title` | Excluir sua conta? | Delete your account? | ¿Eliminar tu cuenta? |
| `confirm.rejectRequest.title` | Recusar este pedido? | Decline this request? | ¿Rechazar esta solicitud? |
| `confirm.rejectRequest.body` | O pedido será encerrado e o cliente será avisado. | The request will be closed and the customer will be notified. | La solicitud se cerrará y el cliente será avisado. |
| `confirm.acceptCancellation.title` | Aceitar cancelamento? | Accept cancellation? | ¿Aceptar cancelación? |
| `confirm.acceptCancellation.body` | Os agendamentos futuros serão cancelados e o cliente deixa de ter o plano. | Future appointments will be cancelled and the customer will leave the plan. | Las citas futuras se cancelarán y el cliente dejará el plan. |
| `confirm.reopenDate.title` | Reabrir esta data? | Reopen this date? | ¿Reabrir esta fecha? |
| `confirm.reopenDate.body` | {{date}} volta a aceitar agendamentos conforme os horários da equipe. | {{date}} will accept bookings again per team hours. | {{date}} volverá a aceptar citas según el horario del equipo. |

**Old keys left in place until Joining (removed by orchestrator):**
`owner.agenda.complete` (`pt:818, en:819, es:818`), `payouts.confirmDelete` (`pt:326, en:327, es:326`), `owner.revenue.removeConfirm` (`pt:793, en:794, es:793`), `professional.agenda.cancelConfirm` (`pt:1331, en:1332, es:1331`), `owner.revenue.invalidDate` (`pt:797, en:798, es:797`).

---

## 3. Parallel Parts (6 Disjoint Parts — Zero Shared Files)

### Part A — Picker, Strip & Sheet UI
- **Files:** `src/components/domain/AgendaDayPicker.tsx` (replaces stub), `src/components/domain/CalendarStrip.tsx`, `src/components/domain/AppointmentSheet.tsx`, `tests/unit/agenda-day-picker.test.ts` (new), `tests/unit/agenda-query-keys.test.ts` (new), `tests/unit/price-on-request-ui.test.ts`, `tests/unit/calendar-strip.test.ts`, `tests/unit/calendar-popup.test.ts`, `tests/unit/date-field.test.ts`, `tests/unit/confirm-dialog.test.ts`.
- **Changes:**
  - `CalendarStrip.tsx:17-55`: add optional `autoCenter`, `disabledDates`, `dragScroll`. On `selectedDate` / container-width change when `autoCenter`, compute offset `(index * 64 + 28) - width / 2` (clamped `>= 0`) and call `scrollRef.current?.scrollTo({ x, animated })` (first mount `animated: false`, subsequent `animated: true`). On web when `dragScroll`, handle `onPointerDown/Move/Up/Leave` to pan `scrollLeft` and swallow tap only if moved `> 6px`. Scrolling never calls `onSelectDate`. Dim pills in `disabledDates` (`disabled`, `opacity-40`, no dot).
  - `AgendaDayPicker.tsx`: compose `CalendarStrip` (window `[selectedDate - 14 .. selectedDate + 14]` clipped to `[minDate, maxDate]`, `autoCenter`, `dragScroll`, `hasAppointment = markedSet.has(d)`), **below it** `<DateField hideLabel markedDates={markedDates} selectableDates={beyondWindowDates} label={t("agenda.datePickerLabel")} max={effectiveMax} min={minDate} onChange={onChange} testID={testID ?? "agenda-date"} value={selectedDate} />` where `effectiveMax` = `max(maxDate, last(beyondWindowDates))`, and **below it** centered text button `testID="agenda-today"` (`t("agenda.backToToday")`) only when `selectedDate !== today`.
  - `AppointmentSheet.tsx:50-124`: replace two-tap label (`cancelConfirm`) with `ConfirmDialog inline` rendered inside the `<Modal>` (`visible={confirmingCancel}`). First tap on `${testPrefix}-cancel-${id}` opens it; `"Voltar"` (`confirm-dialog-cancel`) closes it returning to sheet; confirm (`confirm-dialog-confirm`) calls `onCancel()`. Reset `confirmingCancel` on `appointment?.id` or `onClose`.
- **Tests to write first:** `agenda-day-picker.test.ts` (strip↔DateField↔CalendarPopup sync, `"Voltar para hoje"` hidden on today and visible otherwise, past days open, `windowDays=1` & `windowDays=365`, `beyondWindowDates` selectable while gap days disabled, empty dots on load/error, auto-center call, web drag pan >6px doesn't fire `onSelectDate`); `agenda-query-keys.test.ts` (`invalidateAgendaEffects` hits all 9 keys incl. `["agenda-dates"]` + customer keys when passed); `confirm-dialog.test.ts` (`inline` renders no `<Modal>`); `calendar-popup.test.ts` (`markedDates` dot & `selectableDates`); `date-field.test.ts` (`hideLabel`); `price-on-request-ui.test.ts` (two-tap replaced by `confirm-dialog-confirm` inside sheet).
- **Existing assertions changing:** None break; new assertions added in the 5 existing UI test files above.
- **Done when:** `tsc`, `eslint`, and all Part A Jest tests pass.

### Part B — Owner Agenda, Both Move Routes & Conflicts (No PII in URLs)
- **Files:** `app/(owner)/agenda.tsx`, `app/(owner)/owner-move-appointment.tsx` (replaces stub), `app/(professional)/move-appointment.tsx`, `app/(owner)/recurrence-conflicts.tsx`, `app/(owner)/conflict-reschedule.tsx`, `tests/unit/owner-agenda-feedback.test.ts` (new), `tests/unit/reschedule-fresh.test.ts`, `tests/e2e/owner-agenda.web.spec.ts`, `tests/e2e/owner-conflicts.web.spec.ts`.
- **Changes:**
  - `app/(owner)/agenda.tsx`:
    - Use `useNow()` for `today` so leaving the screen open past midnight refreshes `today` (if user never manually picked another day, follow `today`).
    - Load dots via `useQueries` for `agendaDateYears(localDate, today)` calling `listAgendaDates(supabase, { targetShop: shopId, year })`; ignore dot query errors silently (§0.8).
    - Picker order (§0.9): `"Agendar"` (`:161`) → Dia/Semana/Mês (`:162-166`) → on `view === "day"`, `<AgendaDayPicker markedDates={dots} onChange={d => { setLocalDate(d); setOffset(0); }} selectedDate={localDate} testID="owner-agenda-date" today={today} />`; on week/month, `<DateField hideLabel markedDates={dots} ... />`.
    - `:170`: bare `<Text>` → `<ErrorRetry testID="owner-agenda-retry" message={...} onRetry={() => void (shop.error ? shop.refetch() : agenda.refetch())} />`.
    - `:99-107`: confirm/complete/no-show → `setFeedback(t("professional.agenda.updated"), "success")`; cancel → `setFeedback(t("professional.agenda.appointmentCancelled"), "success")`; call `invalidateAgendaEffects(queryClient, customerId)`.
    - `:74-78`: handle `moved` param → `setFeedback(t("professional.agenda.appointmentMoved"), "success")`, clear `{ moved: undefined }`.
    - `:212-238`: pass `remindUrl={openAppointment && openStart ? reminderWhatsappUrl(t, openAppointment, openStart) : null}` and `onMove={() => { setOpenId(null); router.push({ pathname: "/owner-move-appointment", params: { appointmentId: openAppointment.id, date: openStart.localDate, from: "agenda" } }); }}`.
  - `app/(owner)/owner-move-appointment.tsx`: params `{ appointmentId, date, from }`. Fetch day's appointments (looping `offset += 100` while `page.length === 100`) from `listOwnerAgenda` (`from !== "mine"`) or `listMyProfessionalAgenda` (`from === "mine"`), find `appointmentId`. `useFreshOnFocus` key. `ErrorRetry` on load failure; `EmptyState` if missing. `RescheduleFlow` calls `rescheduleAppointment`, on success `invalidateAgendaEffects(qc, appt.customerId)` and navigates to `from === "mine" ? "/my-professional-agenda" : "/agenda"` with `{ moved: "1", date: newLocalDate }`. No toast here.
  - `app/(professional)/move-appointment.tsx:21-65`: params `{ appointmentId, date }` (drop `customerName`, `serviceName`, `startsAt`, `professionalId`, `professionalServiceId`). Load appointment by `appointmentId` on `date` via paginated `listMyProfessionalAgenda`. Use `invalidateAgendaEffects`, navigate to `/my-agenda?moved=1&date=<newLocalDate>`. No toast here.
  - `app/(owner)/recurrence-conflicts.tsx:94-97`: pass only `{ conflictId: conflict.id }` (no `customerName`, etc.). Also switch `:77` bare `<Text>` to `ErrorRetry` if touched? Keep narrow (URL PII fix only).
  - `app/(owner)/conflict-reschedule.tsx:20-65`: read `{ conflictId }`, query `listOwnerRecurrenceConflicts(supabase, shopId)`, find `conflictId`. Show `SkeletonBlock` / `ErrorRetry` / `EmptyState`. No PII in URL.
- **Tests to write first:** `owner-agenda-feedback.test.ts` (toasts on confirm/complete/no-show/cancel/`?moved=1`, `invalidateAgendaEffects` called, `ErrorRetry` on list error, dots error hidden, midnight rollover); update `reschedule-fresh.test.ts:54-60` (mocks `listMyProfessionalAgenda` / `listOwnerRecurrenceConflicts` instead of passing `customerName` in params).
- **Existing assertions changing:** `owner-agenda.web.spec.ts:76-79` (second tap → `confirm-dialog-confirm` + assert `"Appointment cancelled."` toast); `:102,131` (mock `list_agenda_dates`, add tests for owner move w/ no PII, hard refresh, `?moved=1` toast, WhatsApp reminder, >100 row lookup); `owner-conflicts.web.spec.ts:85` (assert URL has no `customerName`).
- **Done when:** `tsc`, `eslint`, and all Part B Jest tests pass.

### Part C — Professional Agenda & Package Detail
- **Files:** `src/features/appointments/ProfessionalAgenda.tsx`, `src/features/packages/PackageDetailScreen.tsx`, `tests/unit/professional-agenda-booking.test.ts`, `tests/e2e/professional-booking.web.spec.ts`, `tests/e2e/owner-own-agenda.web.spec.ts`, `tests/e2e/professional-side.web.spec.ts`.
- **Changes:**
  - `ProfessionalAgenda.tsx`:
    - Use `useNow()` for `today`; auto-follow `today` past midnight when `pickedDate === null`.
    - Replace fixed `DAYS_AHEAD = 30` (`:49,66,88`) with `windowDays = useBookingWindowDays()`.
    - Dots: `useQueries` over `agendaDateYears(selectedDate, today, true)` calling `listAgendaDates(supabase, { targetShop: null, year })`. Ignore dot errors silently (§0.8). Compute `beyondWindowDates = allDates.filter(d => d > addLocalDays(today, windowDays))`.
    - Agenda list: query full calendar month of `selectedDate` (`YYYY-MM-01..lastDay`), looping `offset += 100` while `page.length === 100`. Same pagination loop for `pendingAgenda` (`[today - 30, today]`).
    - Slots (`:80-84`): `enabled: Boolean(professional.data && shortest) && selectedDate >= today && selectedDate <= addLocalDays(today, windowDays)` (never fetch/show on past days or beyond window!). On beyond-window day show `t("professional.agenda.beyondWindowHint")`. On empty past/valid day show `EmptyState` (`professional.agenda.noAppointmentsDay` when past or beyond window, `noFreeSlots` otherwise).
    - Picker order (§0.9): `<ScreenTopBar>` stays inside `max-w-[420px]` (fixes P11); `"Agendar"` button shown in **both** modes (`mode === "professional"` → `/professional-book-type`, `testID="professional-new-booking"`; `mode === "owner"` → `/book-type`, `testID="professional-new-booking"`); `<AgendaDayPicker beyondWindowDates={beyondWindowDates} markedDates={allDates} maxDate={addLocalDays(today, windowDays)} onChange={setPickedDate} selectedDate={selectedDate} testID="professional-agenda-date" today={today} />`; `Pendentes de fechamento` below picker.
    - `:237-239`: replace bare `<Text>` with `ErrorRetry` for `agenda.error` (`professional-agenda-retry`), `pendingAgenda.error` (`professional-pending-retry`, keep pending section shown), and `slots.error` (`professional-slots-retry`).
    - `:128-130`: replace inline reminder expression with `reminderWhatsappUrl(t, openAppointment, openStart)`.
    - `:146-171`: use `invalidateAgendaEffects(queryClient, openAppointment?.customerId)` (also keep `["professional-earnings"]` & `["owner-sold-packages"]`).
    - `:290-297`: in `mode === "owner"`, pass `onMove` opening `/owner-move-appointment` with `{ appointmentId, date: openStart.localDate, from: "mine" }`. In `mode === "professional"`, push `/move-appointment` with `{ appointmentId, date: openStart.localDate }` (NO `customerName`!).
  - `PackageDetailScreen.tsx:33-37`: call `invalidateAgendaEffects(queryClient)` alongside `package-detail` and `owner-sold-packages`.
- **Tests to write first:** extend `professional-agenda-booking.test.ts` (`bookingWindowDays=1` & `365`, beyond-window appointment selectable with hint & no slots fetch, past day no slots fetch, >100 row pagination loop, dot error silently hidden, 3 `ErrorRetry`s, `mode="owner"` shows `"Agendar"` → `/book-type` and `onMove` → `/owner-move-appointment?from=mine`, no `customerName` in `/move-appointment` URL, midnight rollover).
- **Existing assertions changing:** `owner-own-agenda.web.spec.ts:98` (`professional-move-appt-1` count 0 → visible, opens `/owner-move-appointment?from=mine`, `"Agendar"` visible); `professional-booking.web.spec.ts:205-208` (second tap → `confirm-dialog-confirm`, `:237,282` verify no `customerName` in URL); `professional-side.web.spec.ts:217` (mock `list_agenda_dates` optional).
- **Done when:** `tsc`, `eslint`, and all Part C Jest tests pass.

### Part D — Schedule, Availability & Staff Forms
- **Files:** `app/(owner)/schedule.tsx`, `app/(professional)/my-profile/availability.tsx`, `app/(owner)/services.tsx`, `app/(professional)/my-profile/services.tsx`, `app/(owner)/service-form.tsx`, `app/(owner)/package-form.tsx`, `app/(owner)/recurrence-plan-form.tsx`, `app/(owner)/professional-profile.tsx`, `src/features/shops/ClosedDatesCard.tsx`, `tests/unit/confirm-dialogs-staff.test.ts` (new), `tests/unit/owner-schedule-toasts.test.ts`, `tests/unit/post-save-confirmations.test.ts`, `tests/unit/closed-dates-card.test.ts`, `tests/e2e/schedule.spec.ts`, `tests/e2e/owner-services.web.spec.ts`, `tests/e2e/owner-professionals.web.spec.ts`, `tests/e2e/owner-recurrence-plans.web.spec.ts`, `tests/e2e/owner-shop.web.spec.ts`.
- **Changes:**
  - `schedule.tsx`: `:139` `ErrorRetry` (also surface `lunches.error`); `:193` period remove → `ConfirmDialog` (`confirm.removePeriod.*`); `:231` override remove → `ConfirmDialog` (`confirm.removeOverride.*`); `:105-117` before creating a `"block"` override, fetch `listOwnerAgenda(supabase, { limit: 100, offset: 0, rangeEnd: localDate, rangeStart: localDate, shopId })`, filter by `selectedProfessionalId`, run `appointmentsInAbsence(...)`, if `> 0` show inline red warning (`owner-override-conflict`) + confirm button (`owner-override-confirm`, reset on date/kind/time change).
  - `availability.tsx`: `:144` `ErrorRetry` for `periods`, `professional`, `lunch`, `absences` (each retries its own query); `:172` lunch remove → `ConfirmDialog` (`confirm.removeLunch.*`); `:185` absence remove → `ConfirmDialog` (`confirm.removeAbsence.*`).
  - `services.tsx`: `:69` `ErrorRetry` (`services-retry`); `:76` `EmptyState` (`owner.services.empty`) when `catalog.data && catalog.data.services.length === 0`.
  - `my-profile/services.tsx:51-53`: `ErrorRetry` (`my-services-retry`).
  - `service-form.tsx:150`, `package-form.tsx:219`, `recurrence-plan-form.tsx:105`, `professional-profile.tsx:148`: `ConfirmDialog` on **deactivate** only (`confirm.deactivateService/Package/Plan/Professional.*`); activate stays direct.
  - `ClosedDatesCard.tsx:37`: reopen button opens `ConfirmDialog` (`confirm.reopenDate.*`) before calling `onReopen(date)` (Q4 yes).
- **Tests to write first:** `confirm-dialogs-staff.test.ts` (cancel keeps record, confirm mutates for schedule period/override + conflict warning, availability lunch/absence, service/package/plan/pro deactivate, ClosedDatesCard reopen, `ErrorRetry` on P31/P34, `owner.services.empty`).
- **Existing assertions changing:** `owner-schedule-toasts.test.ts:69,75`, `schedule.spec.ts:114,124`, `post-save-confirmations.test.ts:146`, `closed-dates-card.test.ts:18`, `owner-shop.web.spec.ts:193`, `owner-services.web.spec.ts:172`, `owner-professionals.web.spec.ts:130`, `owner-recurrence-plans.web.spec.ts:109` — click `confirm-dialog-confirm` after opening dialog.
- **Done when:** `tsc`, `eslint`, and all Part D Jest tests pass.

### Part E — Recurrence, Payouts, Reports & Notifications
- **Files:** `app/(owner)/monthly-customers.tsx`, `app/(professional)/my-profile/recurrence.tsx`, `src/features/recurrence/RequestCard.tsx`, `src/features/recurrence/CancellationCard.tsx`, `app/(owner)/payouts.tsx`, `src/features/payouts/owner/PayoutHistory.tsx`, `app/(professional)/my-profile/compensation.tsx`, `app/(owner)/revenue.tsx`, `app/(professional)/earnings.tsx`, `src/features/notifications/NotificationsScreen.tsx`, `tests/unit/confirm-dialogs-finance.test.ts` (new), `tests/unit/error-retry-finance.test.ts` (new), `tests/unit/pull-to-refresh-screens.test.ts`, `tests/unit/recurrence-staff-cards.test.ts`, `tests/unit/owner-revenue-screen.test.ts`, `tests/e2e/owner-revenue.web.spec.ts`, `tests/e2e/owner-recurring.web.spec.ts`, `tests/e2e/plan-cancellation-staff.web.spec.ts`, `tests/e2e/professional-recurrence.web.spec.ts`.
- **Changes:**
  - `monthly-customers.tsx`: `:140` `ErrorRetry` per failing query (`shop`/`data`, `requests`, `cancellations`); Active tab `EmptyState` (`owner.recurring.emptyActive`) when both groups empty; `:201` deactivate → `ConfirmDialog` (`confirm.deactivateSeries.*` using §0.4 body); `:202` cancel occurrence → `ConfirmDialog` (`confirm.cancelOccurrence.*`); `:203` end → `ConfirmDialog` (reusing `recurrence.endPlan*`).
  - `my-profile/recurrence.tsx`: `:100` `ErrorRetry` for `professional`, `requests`, `cancellations`, `plans`; `:101` show `EmptyState` only when requests + cancellations + activePlans are all empty.
  - `RequestCard.tsx:36` & `CancellationCard.tsx:24`: own `ConfirmDialog` for reject (`confirm.rejectRequest.*`) and accept cancellation (`confirm.acceptCancellation.*`).
  - `payouts.tsx`: `:66` replace inline `<Text testID="payouts-feedback">` with `<Toast>`; `:68` `ErrorRetry` for `overview.error` and `history.error`; `:69` `EmptyState` for `overview.data?.length === 0`.
  - `PayoutHistory.tsx:22-28`: replace two-tap button with `ConfirmDialog` (`confirm.deletePayout.*`).
  - `compensation.tsx`: `:25` `RefreshableScrollView` + `useRefreshAll()`; `:30-32` `ErrorRetry`.
  - `revenue.tsx`: `:114` replace `owner.revenue.invalidDate` with `payouts.form.dateInvalid` (Q5); `:211` `ErrorRetry` for `current.error` and compact `ErrorRetry` for `payments.error` (keep `before`/`payouts`/`payoutOverview` non-blocking with inline retry only on error); `:378-385` rent removal → `ConfirmDialog` (`confirm.removeRent.*`).
  - `earnings.tsx`: `:119` `ErrorRetry`; `:117` CSV error → `<Toast>`.
  - `NotificationsScreen.tsx:101`: `ErrorRetry` (`notifications-retry`). (`NotificationActionSheet.tsx` unchanged per Q4.)
- **Tests to write first:** `confirm-dialogs-finance.test.ts` (payout delete, rent remove, series deactivate/cancel-occurrence/end, RequestCard reject, CancellationCard accept); `error-retry-finance.test.ts` (`ErrorRetry` + empty states on P41/P45/P51/P52a, CSV error toast on earnings).
- **Existing assertions changing:** `pull-to-refresh-screens.test.ts:53` (move `compensation.tsx` from `REMOVED` to `KEEP` — note line 53, not 52); `owner-revenue.web.spec.ts:119-122`, `owner-recurring.web.spec.ts:111,148,151`, `plan-cancellation-staff.web.spec.ts:71`, `professional-recurrence.web.spec.ts:73` (click `confirm-dialog-confirm`); `recurrence-staff-cards.test.ts` (add dialog confirm assertions).
- **Done when:** `tsc`, `eslint`, and all Part E Jest tests pass.

### Part F — Customer Screens & Privacy
- **Files:** `app/(customer)/(tabs)/appointments.tsx`, `app/(customer)/(tabs)/book/service.tsx`, `app/(customer)/(tabs)/book/time.tsx`, `app/(customer)/me/packages.tsx`, `app/(customer)/me/recurrence.tsx`, `src/features/account/PrivacyDataScreen.tsx`, `tests/unit/error-retry-customer.test.ts` (new), `tests/unit/zenc-screens.test.ts`, `tests/e2e/customer-lifecycle.web.spec.ts`, `tests/e2e/self-booking-off.web.spec.ts`, `tests/e2e/recurrence-request.web.spec.ts`.
- **Changes:**
  - `appointments.tsx:159-169`: replace inline stacked cancel buttons with `ConfirmDialog` (`confirm.cancelAppointment.title`, `bodyCustomer`, `confirm`, `keep`).
  - `book/service.tsx:50-52` & `book/time.tsx:92`: bare `<Text>` → `ErrorRetry` (`book-service-retry`, `book-time-retry`).
  - `me/packages.tsx`: `:43` `RefreshableScrollView` + `useRefreshAll()`; `:51,61` `ErrorRetry` (`packages-offers-retry`, `packages-mine-retry`).
  - `me/recurrence.tsx`: `:180` cancel pending request → `ConfirmDialog` (`confirm.cancelRequest.*`); `:198` `RefreshableScrollView` + `useRefreshAll()`; surface `requests.error` (`recurrence-requests-retry`) and `professionals.error` (`recurrence-plans-retry`) via `ErrorRetry`.
  - `PrivacyDataScreen.tsx:62-69`: replace inline stacked buttons with `ConfirmDialog` (`confirm.deleteAccount.title`, `profile.deleteWarning`, `profile.deleteConfirm`, `profile.keep`).
- **Tests to write first:** `error-retry-customer.test.ts` (`ErrorRetry` + retry on C6/C7/C8, `ConfirmDialog` cancel request on `me/recurrence.tsx`, `ConfirmDialog` delete account on `PrivacyDataScreen`).
- **Existing assertions changing:** `zenc-screens.test.ts:100`, `customer-lifecycle.web.spec.ts:49-52,236`, `self-booking-off.web.spec.ts:98` (`appointment-cancel-confirm-*` / `profile-delete-confirm` → `confirm-dialog-confirm`); `recurrence-request.web.spec.ts:103` (click `confirm-dialog-confirm`).
- **Done when:** `tsc`, `eslint`, and all Part F Jest tests pass.

---

## 4. Joining (Orchestrator)

1. **Merge order:** **Step 0** (verify green + `scratch-db.sh` for `0124`/`113`) → **A** → **B** → **C** → **D** → **E** → **F**.
2. **Checked only together:**
   - Owner/pro agendas rendering real `AgendaDayPicker` with dots from `0124_agenda_dates.sql`.
   - `AppointmentSheet` inline `ConfirmDialog` inside both agendas' `<Modal>`.
   - `ProfessionalAgenda` → `/move-appointment` (no PII) and `mode="owner"` → `/owner-move-appointment?from=mine`.
   - `PackageDetailScreen` calling `invalidateAgendaEffects` to refresh `["agenda-dates"]`.
   - `reschedule-steps.web.spec.ts:73,107` passing with no `customerName` in URL (loads appointment by id).
3. **Remove dead/replaced locale keys** (in `pt.ts`, `en.ts`, `es.ts`, after all parts merge; verify zero grep hits first):
   - `owner.agenda.complete` (`pt:818, en:819, es:818`)
   - `payouts.confirmDelete` (`pt:326, en:327, es:326`)
   - `owner.revenue.removeConfirm` (`pt:793, en:794, es:793`)
   - `professional.agenda.cancelConfirm` (`pt:1331, en:1332, es:1331`)
   - `owner.revenue.invalidDate` (`pt:797, en:798, es:797`)
4. **Full checks:** `npx tsc --noEmit`, `npx eslint .`, `npx jest --runInBand`, `npm run test:db` (or orchestrator DB suite).
5. **Playwright specs to run:** `owner-agenda.web.spec.ts`, `owner-own-agenda.web.spec.ts`, `owner-conflicts.web.spec.ts`, `professional-booking.web.spec.ts`, `professional-side.web.spec.ts`, `reschedule-steps.web.spec.ts`, `schedule.spec.ts`, `owner-services.web.spec.ts`, `owner-professionals.web.spec.ts`, `owner-recurrence-plans.web.spec.ts`, `owner-shop.web.spec.ts`, `owner-revenue.web.spec.ts`, `owner-recurring.web.spec.ts`, `plan-cancellation-staff.web.spec.ts`, `professional-recurrence.web.spec.ts`, `customer-lifecycle.web.spec.ts`, `self-booking-off.web.spec.ts`, `recurrence-request.web.spec.ts`, `professional-availability.web.spec.ts`.
6. **Visual/manual sweep (phone + PC, all 3 roles):**
   - Roles & screens: Owner (`/agenda`, `/my-professional-agenda`, `/owner-move-appointment`, `/schedule`, `/services`, `/monthly-customers`, `/payouts`, `/revenue`, `/owner-notifications`); Pro (`/my-agenda`, `/move-appointment`, `/my-profile/availability`, `/my-profile/services`, `/my-profile/recurrence`, `/my-profile/compensation`, `/earnings`, `/professional-notifications`); Customer (`/appointments`, `/book/service`, `/book/time`, `/me/packages`, `/me/recurrence`, `/me/privacy`, `/notifications`).
   - States to provoke: failed list load (`ErrorRetry` + retry works), failed dots load (agenda & strip still usable, nothing red), empty list (`EmptyState`), past day (no free slots, `"Voltar para hoje"` shown), day beyond `booking_window_days` (with appointment: selectable, hint shown, no slots; without appointment: disabled), `>100` appointments (pro month loads all pages; owner day paginates).

---

## 5. Risks & Covering Tests

| Risk | Covering test |
| --- | --- |
| Dialog over `AppointmentSheet` fails on iPhone (two sibling `Modal`s) | `tests/unit/confirm-dialog.test.ts` (`inline` renders zero `<Modal>`), `tests/unit/price-on-request-ui.test.ts` (`ConfirmDialog` inside sheet's single `<Modal>`) |
| Stale `today` after midnight on open agenda | `tests/unit/owner-agenda-feedback.test.ts` & `tests/unit/professional-agenda-booking.test.ts` (advance fake timer past midnight; default selection & `"Voltar para hoje"` update) |
| Professional with `booking_window_days = 1` and `365` | `tests/unit/agenda-day-picker.test.ts` & `tests/unit/professional-agenda-booking.test.ts` (`window=1`: stops at +1, future appt still reachable; `window=365`: loads current+next year dots, no cap at 30) |
| Owner's own agenda uses owner's move route | `tests/e2e/owner-own-agenda.web.spec.ts` (`professional-move-appt-1` → `/owner-move-appointment?appointmentId=...&from=mine` → returns `/my-professional-agenda?moved=1`) |
| Double tap on confirm button triggers mutation twice | `ConfirmDialog` passes `disabled={busy}` on `confirm-dialog-confirm`; unit tests in `confirm-dialogs-staff.test.ts` / `confirm-dialogs-finance.test.ts` assert mutation called once when pressed twice while pending |
| Strip scroll position on open, on Back, and web mouse drag | `tests/unit/agenda-day-picker.test.ts` (initial center `animated: false`, subsequent change `animated: true`, drag `>6px` scrolls without selecting) + Playwright check on `/agenda` & `/my-agenda` after Back from move |
