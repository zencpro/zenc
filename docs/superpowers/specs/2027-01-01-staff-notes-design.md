# What staff write on a booking stays with the staff

Ruling D5 of `2026-12-31-dual-role-design.md`. Database only: no screen, no Edge Function.

## What is wrong
`appointments.notes` holds two things: what the customer wrote when booking, and what the staff wrote when they booked for the customer. `authenticated` may select the column and `appointments_select_self` lets a customer read their own bookings, so a customer who calls the API reads what the staff wrote. No screen shows it. `cancel_appointment` and `reschedule_appointment` also give the whole row back to the customer.

## Decision
- A new table `appointment_staff_notes (appointment_id primary key, note)`, RLS on, no policy and no grant: only the database's own functions reach it. It goes away with the booking (`on delete cascade`).
- `book_appointment_internal`, the only writer, puts the note in `appointments.notes` when the customer is the source, and in the new table otherwise. Nobody else writes it.
- `list_owner_agenda` and `list_my_professional_agenda` return, in the same field `notes`, the customer's note or else the staff's. The agenda looks exactly as today.
- The notes already written by staff move to the new table, in the same migration.

Rejected: a second column in `appointments` (the functions that return the whole row would still hand it to the customer); revoking `select (notes)` (the app already open on a phone asks for that column, and its agenda would stop loading until the page is refreshed).

## Unchanged
What a customer wrote is still theirs to read. The professional's private note about a customer (`professional_customer_notes`) was already closed. A person who works at the business still does not see what was written about them.

## Done when
1. A customer does not get a staff note by reading the table, cancelling, moving or exporting; nor `anon`, nor another business.
2. The owner and the professional see every note in the agenda as before, the old ones included.
3. A customer still reads the note they wrote.
4. A staff note keeps the limit of 500 characters.
5. The grants of the three functions are as before, and the old app keeps working.
