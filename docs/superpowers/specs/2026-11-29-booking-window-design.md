# Booking window per business

Status: design approved in chat on 2026-11-29.

## Problem

Customers can book up to 30 days ahead, fixed for every business. That is a client-only constant
(`BOOKING_DAYS_AHEAD = 30` in `src/lib/dates/month-calendar.ts`, used by `MonthCalendar` and `RescheduleFlow`); the database does not
limit how far ahead a customer can book, so a direct API call can book any future date. The owner wants to choose how far ahead the
agenda is open to customers.

## Decisions (the user's)

| Topic | Decision |
|---|---|
| How the owner picks | Presets 7, 15, 30, 60, 90, 180 days plus "Outro" with a free number field (1..365). Default 30 (today's behaviour). |
| Who is limited | Customers only (booking and rescheduling). Owner and professionals can book beyond it (for example a return in 4 months). |
| Where | Owner "Dados e horários" (`app/(owner)/shop.tsx`), a section "Agenda aberta para clientes". |
| Lowering the window | Appointments already booked beyond the new window are kept; the rule applies to new bookings and reschedules. |

## Design

- **Data**: `shops.booking_window_days smallint not null default 30`, check `between 1 and 365`. Only the owner can change it, through the
  same path the owner already uses to save "Dados e horários" (read that screen's save function and extend it; do not open a new
  update path). Readable wherever the customer already reads the shop for booking.
- **Server rule**: the customer-facing functions reject a date after `local_today + booking_window_days` (local date in the shop's
  timezone, as the existing functions compute it) with a new domain error mapped in `src/lib/errors/domain-errors.ts` to
  "Esta data ainda não está aberta para agendamento" (pt-BR, en, es). This covers `book_appointment` and `reschedule_appointment` when
  the caller is the customer. Owner and professional paths (`book_appointment_internal` callers for staff, `professional_book_new_customer`,
  owner/professional reschedule) are not limited. Check each function's current latest definition before changing it.
- **App**:
  - Customer booking calendar and customer reschedule use the shop's `booking_window_days` instead of the constant.
  - Staff calendars (owner and professional booking/rescheduling) allow 365 days ahead.
  - `BOOKING_DAYS_AHEAD` stays only as the default (30) where no shop value is loaded yet.
- **Screen**: in "Dados e horários", a section "Agenda aberta para clientes" with chips 7 / 15 / 30 / 60 / 90 / 180 and "Outro". "Outro"
  reveals a numeric field (1..365, validated, same input style as the screen's other fields). A line below follows the choice:
  "Clientes podem marcar até N dias à frente." Saved with the rest of the screen.
- **Packages** (feature in progress on `feat-service-packages`): a customer booking a package item must satisfy both this window and the
  package validity. If this lands before packages Part B, Part B uses the same check; if after, add it there.

## Testing (TDD)

- pgTAP: customer booking and customer reschedule rejected one day beyond the window and accepted on the last day; owner and professional
  bookings beyond the window accepted; only the owner can change the value; check constraint (0 and 366 rejected); default 30.
- Jest: the selector (presets, "Outro", validation, helper line); `MonthCalendar` honouring a given window; customer screens passing the
  shop's value.
- Playwright web: owner sets 7 days; the customer calendar disables day 8; owner calendar still allows it.

## Out of scope

A minimum notice (for example "no bookings for today"), per-professional windows, opening the agenda on a fixed calendar date.
