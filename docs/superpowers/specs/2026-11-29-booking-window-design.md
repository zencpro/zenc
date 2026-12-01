# Booking window per business

Status: design approved in chat on 2026-11-29 (revised the same day: one window for everyone).

## Problem

Bookings can be made up to 30 days ahead, fixed for every business. That is a client-only constant
(`BOOKING_DAYS_AHEAD = 30` in `src/lib/dates/month-calendar.ts`, used by `MonthCalendar` and `RescheduleFlow`); the database does not
limit how far ahead an appointment can be booked, so a direct API call can book any future date. The owner wants to choose how far ahead
the agenda is open.

`MonthCalendar` builds one page per month from today to today + window and renders all of them side by side in a strip, so the cost
grows with the window (365 days = 13 month grids, 500+ day cells). It is bounded, not infinite: arrows and swipe stop at the last month.

## Decisions (the user's)

| Topic | Decision |
|---|---|
| How the owner picks | Presets 7, 15, 30, 60, 90, 180 days plus "Outro" with a free number field (1..365). Default 30 (today's behaviour). |
| Who is limited | Everyone: customers, owner and professionals, booking and rescheduling. One rule: "a agenda fica aberta por N dias". |
| Where | Owner "Dados e horários" (`app/(owner)/shop.tsx`), a section "Agenda aberta". |
| Lowering the window | Appointments already booked beyond the new window are kept (nothing is cancelled automatically); the rule applies to new bookings and reschedules. Before saving a lower value, the owner sees a warning with how many appointments fall beyond it. |
| Calendar cost | Render only the visible month and its neighbours; the other pages are empty placeholders of the same width until they get close. |

## Design

- **Data**: `shops.booking_window_days smallint not null default 30`, check `between 1 and 365`. Only the owner can change it, through the
  same path the owner already uses to save "Dados e horários" (read that screen's save function and extend it; do not open a new update
  path). Readable wherever customers, owner and professionals already read the shop for booking.
- **Server rule**: every booking and reschedule function rejects a date after `local_today + booking_window_days` (local date in the shop's
  timezone, as the existing functions compute it) with a new domain error mapped in `src/lib/errors/domain-errors.ts` to
  "Esta data ainda não está aberta para agendamento" (pt-BR, en, es). Covers `book_appointment`, `book_appointment_internal` (so the owner
  and professional paths that use it), `professional_book_new_customer` and `reschedule_appointment`; check each function's latest
  definition before changing it, and any other staff booking path found on the way.
- **Not limited**: plan (recurrence) materialization keeps its own 90-day horizon and is not cut by the window; resolving a recurrence
  conflict follows the recurrence rules. Package item bookings (feature in progress on `feat-service-packages`) must satisfy both this
  window and the package validity: if this lands before packages Part B, Part B uses the same check; if after, add it there.
- **App**:
  - Every booking and reschedule calendar (customer, owner, professional) uses the shop's `booking_window_days` instead of the constant.
  - `BOOKING_DAYS_AHEAD` stays only as the fallback (30) while the shop value is not loaded.
  - `MonthCalendar`: render the grid only for the visible month and the ones right before and after it; the rest of the strip keeps
    placeholders of the same width so swipe and the arrows keep working unchanged.
- **Screen**: in "Dados e horários", a section "Agenda aberta" with chips 7 / 15 / 30 / 60 / 90 / 180 and "Outro". "Outro" reveals a
  numeric field (1..365, validated, same input style as the screen's other fields). A line below follows the choice:
  "Clientes e equipe podem marcar até N dias à frente." Saved with the rest of the screen.
- **Warning when lowering**: when the new value is lower than the saved one, the screen first asks the server how many active
  appointments (`scheduled`/`confirmed`) of the shop start after `local_today + new value` (new owner-only read function, returns a count
  and the cut-off date). If the count is above zero, a floating pop-up (standard pattern: X top-right, tap outside closes) says
  "Há N agendamentos depois de DD/MM. Eles continuam marcados. Só novos agendamentos ficam limitados a X dias." with "Salvar" and
  "Voltar". Count zero or a higher value saves straight away.
- **Existing appointments beyond the window**: stay in every agenda, keep their notifications and reminder e-mail, can be cancelled as
  usual. A reschedule must pick a date inside the window; the reschedule calendar opens on the current month and the screen still shows
  the appointment's current date and time.

## Testing (TDD)

- pgTAP: customer, owner and professional booking and reschedule rejected one day beyond the window and accepted on the last day;
  existing appointments beyond a lowered window untouched and still cancellable; the count function (owner only, counts only
  scheduled/confirmed of that shop after the cut-off); recurrence materialization not cut by a small window; only the owner can
  change the value; check constraint (0 and 366 rejected); default 30.
- Jest: the selector (presets, "Outro", validation, helper line); the lowering warning (shown with count > 0, skipped with 0 or when
  raising, "Voltar" keeps the old value); `MonthCalendar` honouring a given window and rendering only the
  visible month and its neighbours; booking screens passing the shop's value.
- Playwright web: owner sets 7 days; the customer calendar and the owner calendar both disable day 8; with 365 days the calendar
  navigates to the last month.

## Out of scope

A minimum notice (for example "no bookings for today"), per-professional windows, opening the agenda on a fixed calendar date,
jumping straight to a month.
