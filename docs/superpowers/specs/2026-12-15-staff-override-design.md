# Agenda livre para a equipe (staff override) — Block, 2026-12-15

Status: the user approved the design in chat (relayed by the orchestrator, 2026-12-15), and answered the four points the code forced (section "Decisions"). Checked against the code. Not implemented until the go. Plan: `docs/superpowers/plans/2026-12-15-staff-override.md`. Not implemented.

## Why

Feedback: some providers serve two clients at once, and many book clients before or after opening hours, on closed days or in blocked time. Today the database refuses every such booking (`SLOT_UNAVAILABLE`), and the app only offers the free slots inside working hours.

## What the user approved

- **Who:** owner and partners (any professional's agenda) and professionals (their own agenda). Customer self-booking is unchanged: it only sees free slots inside working hours.
- **What, always after an explicit confirmation:**
  - (a) book on top of an active appointment of the same professional: "Este horário já tem um agendamento. Agendar mesmo assim?";
  - (b) book outside working hours, on a closed day, or over a block: "Fora do horário de atendimento. Agendar mesmo assim?".
- **Where:** every staff action: single booking, package booking and sale, move / reschedule (including the conflict reschedule), creating a plan.
- **UI:** the date step shows every day (closed and blocked ones marked); the time step shows the normal free slots plus occupied slots with a badge ("Ocupado · <first name>" / "N agendados"); an "Outro horário" button opens a free time picker; the agenda shows overlaps side by side.
- **Stays:** an overlapped slot stays occupied for customers; staff off-hours bookings never create customer availability; revenue, commissions and notifications unchanged.

## What the code does today (checked 2026-12-15, local DB and migrations)

- **One gate for every booking.** `book_appointment_internal` (security definer, latest body in the local DB) is called by `book_appointment`, `professional_book_new_customer`, `sell_package`, `book_package_item`, `request_package` (customer), `ensure_recurrence_window` (plans, also run by the nightly `materialize_recurrence_job`, which impersonates the shop owner) and `resolve_recurrence_conflict`. It checks availability with `get_available_slots(...)` (`SLOT_UNAVAILABLE` P0001, or P0055 when a custom duration was given) and then inserts; the insert is protected by the exclusion constraint `appointments_active_professional_occupancy` (`EXCLUDE USING gist (professional_id WITH =, tstzrange(starts_at, occupied_until, '[)') WITH &&) WHERE status IN ('scheduled','confirmed')`, 0010), mapped back to P0001.
- **`reschedule_appointment`** (used by customers, the professional's "Mover horário" and the owner's conflict reschedule via a different RPC): cancels the row inside the transaction to free its own slot, checks `get_available_slots`, updates. `staff_actor` (owner or own professional) already skips the 90-minute lock and the daily limit.
- **`get_available_slots`** builds the day from `working_periods` + `schedule_overrides` (kind `opening`), subtracts `schedule_overrides` of kind `block` (whole day when `start_time` is null) and the professional's daily lunch (`professionals.lunch_start/end`), steps in 15 minutes, and removes candidates whose `[start, ends_at + buffer)` overlaps an active appointment's `[starts_at, occupied_until)`.
- **`list_unavailable_dates`** returns the days with no free opening (used by the date step). Both are the only availability reads.
- **`appointments` has no insert/update policy** for `authenticated` (only `appointments_select_self`; `SELECT` grant only): every write is a security definer RPC. RLS needs no change.
- **Agenda reads** (`list_my_professional_agenda`, `list_owner_agenda`) filter by `starts_at` range only: appointments outside hours are already returned. The UI agenda is a **chronological list of cards** (not an hour grid): `buildDayTimeline` merges appointments and free slots by start time.
- **Shared UI steps:** `DateStep`/`TimeStep` (`src/features/availability/steps.tsx`) are used by `RescheduleFlow` (customer reschedule, professional move, owner conflict reschedule), the owner's `appointment-form`, `ProfessionalBookFlow`, and `packages/BookingSteps` (package sale and the customer's package booking). Plans use `ManualRecurrenceFlow` + `useWeekdaySlots`.

## Design

### D1. The exclusion constraint stays, made partial

New column `appointments.overlap_allowed boolean not null default false`. The constraint is recreated with `WHERE status IN ('scheduled','confirmed') AND NOT overlap_allowed` (same GiST index predicate).

- A row booked on top of another by staff is stored with `overlap_allowed = true` and is **outside the index**: it neither conflicts nor is conflicted with.
- Every other row stays inside the index, so **two customers can still never double-book**: the customer path is byte-for-byte unchanged (it never sets the flag) and keeps the same race protection.
- A customer cannot land on an override row by a race either: `get_available_slots` reads all active rows, flagged or not, so the slot is occupied for customers.
- Why not drop the constraint and lock instead: an advisory lock only protects writers that take it; status updates (`reactivate_recurrence_series` restoring `cancelled -> scheduled`, `set_appointment_price` stretching a duration) write the same table without it. Keeping the constraint keeps those safe for free.
- Why not a deferred/conditional trigger: more code, same effect.
- The flag is set only when the confirmed booking actually overlaps (`occupied` among the reasons), and **recomputed on every move**: moving a flagged row to a free slot resets it to false (back inside the index); moving onto a taken slot with the confirmation sets it. Off-hours-only bookings never need it.

### D2. One boolean opens the door; reasons come back without it

`target_override boolean default false` is added to the staff-reachable RPCs: `book_appointment_internal`, `book_appointment`, `sell_package`, `book_package_item`, `reschedule_appointment`, `resolve_recurrence_conflict`, `create_recurrence_for_customer` (old signatures dropped, so PostgREST sees no overload). Old clients that do not send it keep working.

- **Without it** (or from a customer, or the plan job without the series flag): if the slot is not free today the RPC raises `P0065 BOOKING_NEEDS_CONFIRMATION` with `DETAIL = 'occupied,outside_hours,closed_day,blocked'` (the applicable subset, comma-separated). For a customer `source` the behavior stays `SLOT_UNAVAILABLE` P0001 exactly as today.
- **With it** (only for `source in ('owner','professional')` and for recurrence/package paths run by staff): the availability check is skipped and the booking is inserted. A customer sending `true` gets `BOOKING_FORBIDDEN`.
- **Grid:** the customer keeps the 15-minute grid (it only sees `get_available_slots`). A staff start must be on a **5-minute grid in the shop's local time** (seconds 0), with or without the flag; anything else raises `P0009 INVALID_BOOKING_START`. A staff start on the 5-minute grid with no blockers books even if it is off the 15-minute grid (that is what "Outro horário" produces, e.g. 07:35).
- **Never skipped, even with it:** past start (`INVALID_BOOKING_START`), inactive professional/service/customer, the package and price rules, the daily limit does not apply to staff already.
- The server recomputes the reasons itself; the flag is "I confirmed", not "I checked".

### D3. Reasons come from one helper, shared with the slots

`public.professional_open_ranges(professional_id, local_date)` and `professional_block_ranges(...)` (SQL, stable) extract what `get_available_slots` computes inline (merged openings and merged blocks incl. lunch). `get_available_slots` is rewritten to use them (its existing pgTAP 004/005 must stay green), and a new internal `booking_blockers(professional_id, starts_at, ends_at, occupied_until, exclude_appointment_id) returns text[]` returns:

- `occupied`: an active appointment overlaps `[starts_at, occupied_until)` (excluding `exclude_appointment_id`);
- `blocked`: the window touches a `block` override or the lunch break;
- `closed_day`: no working period that weekday and no `opening` override that date;
- `outside_hours`: the day has openings, but the window is not inside one.

### D4. Staff read RPCs (security definer; body checks `is_shop_owner` or `is_own_professional`, else `42501`)

- `list_staff_day_slots(professional_id, local_date, professional_service_id, p_duration_minutes, p_exclude_appointment_id)` returns the free slots (same rows as `get_available_slots`) plus, for grid candidates inside openings that fail **only** because of appointments, rows with `occupied = true`, `occupant_count`, `occupant_first_name` (first token of `customers.full_name`; only the first occupant is named, the app writes "N agendados" when `occupant_count > 1`). Blocked time inside openings is not offered.
- `check_staff_booking(professional_id, starts_at, professional_service_id, p_duration_minutes, p_exclude_appointment_id) returns text[]`: the reasons for an arbitrary start time ("Outro horário", tapped occupied slot). Empty array: book normally.
- `list_unavailable_dates` is unchanged; for staff the app reads the same list but **marks instead of dims-and-blocks** (see UI).

### D5. Plans (manual recurrence)

`recurrence_series.allow_overrides boolean not null default false`, set by `create_recurrence_for_customer(..., target_override)` only when staff confirmed at creation. `ensure_recurrence_window` passes `series_row.allow_overrides` to `book_appointment_internal`; with it, occupied / off-hours occurrences are materialized (flag `overlap_allowed` when they overlap) and **do not become `recurrence_conflicts`**. A series created without confirmation behaves exactly as today (conflicts). Customer-requested plans (`request_recurrence`, approved by staff) never get the flag. `reactivate_recurrence_series` restoring an occurrence keeps its existing exclusion handling (a restored row that collides becomes a conflict, as today).

### D6. Moves

`reschedule_appointment(..., target_override)`: for staff with the flag, the availability check is skipped (the temporary cancellation trick stays) and the update sets `overlap_allowed = ('occupied' in reasons)`; without the flag and not free for a staff actor it raises `BOOKING_NEEDS_CONFIRMATION`; customers unchanged. `resolve_recurrence_conflict(..., target_override)` goes through `book_appointment_internal` with the flag.

### D6b. Extending an appointment into the next one

`set_appointment_price(..., target_override boolean default false)` (the only RPC that lengthens an appointment): the fit check against `get_available_slots` is replaced by `booking_blockers` for the new window `[starts_at, starts_at + new duration + buffer)` excluding the appointment itself. Blockers without the flag raise `P0065` (`occupied` when it would touch the next appointment); with the flag it is allowed and `overlap_allowed` is recomputed (`true` only if `occupied`). Only an owner/partner or the appointment's own professional can reach it (existing check). The UI sentence for `occupied` here is "Vai encostar no próximo agendamento. Confirmar?" (any other reason uses the out-of-hours sentence).

### D6c. Reactivating a series never restores on top of an overlap

`reactivate_recurrence_series` restores each cancelled occurrence with an `UPDATE`, protected today only by the exclusion constraint; a flagged row is outside the index, so the constraint would not stop it. Decision: **check first, and open a conflict** (the same `recurrence_conflicts` path as today's `exclusion_violation` branch, reason `SLOT_UNAVAILABLE`) when `booking_blockers` reports `occupied` (against all active rows, flagged or not) and the series does not have `allow_overrides`. A series with `allow_overrides` is restored with `overlap_allowed = true` when it overlaps (its owner already confirmed that at creation). Why a conflict and not a confirmation: reactivation is a bulk action over many dates with no single time to confirm; conflicts are what the owner already resolves in "Conflitos". The existing `exclusion_violation` handler stays as a second line.

### D7. UI

- **Date step (staff):** `DateStep` gets `staff?: boolean`. Closed, blocked or full days are shown with a subtle marker (not dimmed-and-refused) and can be selected; `canContinue` is always true. The booking-window limit (`BOOKING_DAYS_AHEAD`) is unchanged.
- **Time step (staff):** `TimeStep` gets `staff?: boolean`, reads `list_staff_day_slots`, shows free slots as today and occupied slots with the existing `occupied` style plus a badge `Ocupado · <first name>` / `N agendados`. Tapping a free slot selects it; tapping an occupied slot opens a confirmation dialog (floating card, per the pop-up style rule) with "Este horário já tem um agendamento. Agendar mesmo assim?"; on yes it selects it with `override = true`.
- **"Outro horário":** a button under the list opens a `TimeInput` (HH:MM) in **5-minute steps** (07:35 is valid, 07:33 disables Continue with a hint); the server enforces the same grid (D2). The app calls `check_staff_booking`: no reasons -> selects; reasons -> the same dialog (occupied message first, then "Fora do horário de atendimento. Agendar mesmo assim?"; both sentences when both apply, one confirm button).
- **State:** the flows keep `override: boolean` next to `startsAt`; any change of date/time/professional/service resets it; the final RPC sends it. If the slot becomes taken meanwhile and the flag is false, the server returns `BOOKING_NEEDS_CONFIRMATION` and the app asks (it no longer says "horário indisponível" to staff).
- **Customers:** `staff` defaults to false everywhere; the customer reschedule and the customer's package booking keep the current calls.
- **Agenda (day view):** consecutive appointments whose `[starts_at, occupied_until)` overlap are grouped into one row of side-by-side cards (two columns; three or more wrap in rows of two). Week/month lists stay as they are. See OPEN 2 for the "day range extends" line.

### D8. Errors and copy

`P0065 BOOKING_NEEDS_CONFIRMATION` (DETAIL = reasons) maps to a domain error carrying `reasons`; pt/en/es copy for the two confirmation sentences, the "Outro horário" button and field, the badge texts and the date-step marker. Existing `SLOT_UNAVAILABLE` stays for customers.

## Decisions (answered by the user, 2026-12-15)

1. **Plans (D5):** the series gets `allow_overrides` **only if staff confirmed at creation** (the chosen weekday/time shows a reason on its first occurrence, or "Outro horário" was used). A plan created on a free slot keeps producing conflicts as today.
2. **Agenda:** overlapping appointments side by side (two columns) in the day view; off-hours ones simply appear in order. No hour axis.
3. **Extending a duration:** included, same pattern (D6b), copy "Vai encostar no próximo agendamento. Confirmar?".
4. **"Outro horário":** 5-minute steps for staff, validated on the server (D2); customers keep the 15-minute grid.
5. **`reactivate_recurrence_series`:** opens a conflict instead of restoring over an overlap (D6c).
6. **`professional_book_new_customer`** stays as is, **without** override. Since #152 the app no longer calls it (the professional creates the customer first with `professional_find_or_create_customer`, then books by id); it could be dropped in a later cleanup.

## Rules that must not change (tests)

- A customer cannot book an occupied, off-hours, closed or blocked slot (still `SLOT_UNAVAILABLE`), cannot pass the flag, and two simultaneous customer bookings still cannot overlap.
- An override row keeps its slot occupied for customers; an off-hours override never makes a customer slot appear.
- Notifications, revenue, commissions, daily summaries are computed from `appointments` rows as today (no change needed: the rows are ordinary rows).
- A staff start off the 5-minute grid is refused; a customer start off the 15-minute grid is refused.
- Reactivating a series over an overlap-allowed appointment opens a conflict (series without `allow_overrides`).
- A professional cannot override another professional's agenda (source/`is_own_professional` checks stay).

## Risks

- **Recreating the constraint** takes an `ACCESS EXCLUSIVE` lock on `appointments` while the GiST index is rebuilt, so bookings wait for it. Accepted: with only 3 businesses in production the table is small and the wait is seconds; the migration runs at promote time.
- **Duplicated opening logic** if D3 is skipped: hence the shared helper and the 004/005 gate.
- **Signature changes** (`book_appointment`, `sell_package`, ...): the old overloads must be dropped in the same migration or PostgREST answers "could not choose the best candidate function".
- **The nightly job** runs as the owner: the series flag, not the caller, decides.
- **Restore after cancel** is closed by D6c (explicit check, conflict).
- **Privacy:** `list_staff_day_slots` names the first occupant; it is gated to the owner/partners and to the professional for their own agenda, who already read those names in the agenda.
