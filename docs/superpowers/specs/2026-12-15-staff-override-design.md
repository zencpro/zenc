# Agenda livre para a equipe (staff override) — Block, 2026-12-15

Status: the user approved the design in chat (relayed by the orchestrator, 2026-12-15). This spec was checked against the code; the points marked **OPEN** are decisions the code forced and that need a yes before implementation. Plan: `docs/superpowers/plans/2026-12-15-staff-override.md`. Not implemented.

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

### D7. UI

- **Date step (staff):** `DateStep` gets `staff?: boolean`. Closed, blocked or full days are shown with a subtle marker (not dimmed-and-refused) and can be selected; `canContinue` is always true. The booking-window limit (`BOOKING_DAYS_AHEAD`) is unchanged.
- **Time step (staff):** `TimeStep` gets `staff?: boolean`, reads `list_staff_day_slots`, shows free slots as today and occupied slots with the existing `occupied` style plus a badge `Ocupado · <first name>` / `N agendados`. Tapping a free slot selects it; tapping an occupied slot opens a confirmation dialog (floating card, per the pop-up style rule) with "Este horário já tem um agendamento. Agendar mesmo assim?"; on yes it selects it with `override = true`.
- **"Outro horário":** a button under the list opens a `TimeInput` (HH:MM, any start). The app calls `check_staff_booking`: no reasons -> selects; reasons -> the same dialog (occupied message first, then "Fora do horário de atendimento. Agendar mesmo assim?"; both sentences when both apply, one confirm button).
- **State:** the flows keep `override: boolean` next to `startsAt`; any change of date/time/professional/service resets it; the final RPC sends it. If the slot becomes taken meanwhile and the flag is false, the server returns `BOOKING_NEEDS_CONFIRMATION` and the app asks (it no longer says "horário indisponível" to staff).
- **Customers:** `staff` defaults to false everywhere; the customer reschedule and the customer's package booking keep the current calls.
- **Agenda (day view):** consecutive appointments whose `[starts_at, occupied_until)` overlap are grouped into one row of side-by-side cards (two columns; three or more wrap in rows of two). Week/month lists stay as they are. See OPEN 2 for the "day range extends" line.

### D8. Errors and copy

`P0065 BOOKING_NEEDS_CONFIRMATION` (DETAIL = reasons) maps to a domain error carrying `reasons`; pt/en/es copy for the two confirmation sentences, the "Outro horário" button and field, the badge texts and the date-step marker. Existing `SLOT_UNAVAILABLE` stays for customers.

## OPEN decisions (the code forced them; defaults proposed)

1. **Plan flag (D5): when does a series get `allow_overrides`?** Proposed: only when staff confirmed at creation (the chosen weekday/time shows a reason on its first occurrence, or they used "Outro horário"). The alternative, always true for staff-created plans, would make every future overlap silently double-book instead of surfacing a conflict. Say if you want the alternative.
2. **Agenda layout.** The agenda is a list, not an hour grid, so "the day range extends to include off-hours" has nothing to extend: off-hours appointments already appear in time order. Proposed: no hour axis; only group overlaps side by side in the day view.
3. **Duration stretch (`set_appointment_price`).** It re-checks fit with `get_available_slots` and the exclusion; making it accept an overlap is not in the approved list. Proposed: out of scope (still `APPOINTMENT_DURATION_UNAVAILABLE`).
4. **`professional_book_new_customer`** is no longer reached by the app (the professional now creates the customer first, #152). Proposed: leave it untouched, no override parameter.

## Rules that must not change (tests)

- A customer cannot book an occupied, off-hours, closed or blocked slot (still `SLOT_UNAVAILABLE`), cannot pass the flag, and two simultaneous customer bookings still cannot overlap.
- An override row keeps its slot occupied for customers; an off-hours override never makes a customer slot appear.
- Notifications, revenue, commissions, daily summaries are computed from `appointments` rows as today (no change needed: the rows are ordinary rows).
- A professional cannot override another professional's agenda (source/`is_own_professional` checks stay).

## Risks

- **Recreating the constraint** takes an exclusive lock and rebuilds the GiST index: seconds on the current data, and the migration runs before traffic.
- **Duplicated opening logic** if D3 is skipped: hence the shared helper and the 004/005 gate.
- **Signature changes** (`book_appointment`, `sell_package`, ...): the old overloads must be dropped in the same migration or PostgREST answers "could not choose the best candidate function".
- **The nightly job** runs as the owner: the series flag, not the caller, decides.
- **Restore after cancel** (`reactivate_recurrence_series`) can silently overlap an override row because that row is outside the index; acceptable (staff chose that day to overlap) but noted.
- **Privacy:** `list_staff_day_slots` names the first occupant; it is gated to the owner/partners and to the professional for their own agenda, who already read those names in the agenda.
