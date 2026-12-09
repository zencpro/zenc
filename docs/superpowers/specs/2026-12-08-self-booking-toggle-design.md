# Turning customer self-booking on and off (block E)

Date: 2026-12-08. Status: design approved by the user; checked against origin/main (bd5dab1).

## Setting

`shops.self_booking_enabled`, boolean, **default true** (existing businesses included: nothing changes until the owner touches it). Owner only, on Estabelecimento (`app/(owner)/shop.tsx`): switch "Clientes podem agendar pelo app" with a hint, saved with the screen's Save button like the rest of that screen. Turning it off touches no appointment, package or plan.

## When off

| Customer | |
|---|---|
| Book a service, book a package visit, "Agendar novamente" | no |
| Reschedule | no |
| "Solicitar pacote", request or change a plan | no |
| See appointments, packages and plans; reminders | yes |
| Cancel an appointment (today's 90-minute rule), cancel a pending plan request, ask to end a plan | yes |

Owner and professional flows are unchanged, including plan generation and package sales.

Where "Agendar" was, the app says **"Os agendamentos são feitos pelo estabelecimento"** with the contact buttons the business has (`ShopContactButtons`: call for the phone, WhatsApp for the WhatsApp number): customer home, the Agendar tab (every step, so old links too), reschedule, package request and package booking screens, Pacotes and Planos.

**Link/QR page.** There is no public business page today: the link opens the sign-in screen. When self-booking is off that screen also shows the message and the business card (name, address, hours, contact). Sign-in and sign-up stay (the customer still sees and cancels what the business books).

**Setup.** Setup incomplete: "Em breve", whatever the switch says. Setup complete and switch off: the above.

## Server

One trigger function, no booking function redefined (several are also changed by blocks A to C, so redefining them would undo one another):

- `appointments`, insert with `source = 'customer'`: refused. This covers `book_appointment`, `book_package_item` and `request_package` (whose whole transaction rolls back). Only the customer themselves can create that source.
- `appointments`, update that changes `starts_at`, by the customer of the appointment who is not staff: refused (`reschedule_appointment`). Status changes (cancel) pass.
- `recurrence_requests`, insert: refused (`request_recurrence`, new or change).

Error `P0057` `SELF_BOOKING_OFF`: "Os agendamentos são feitos pelo estabelecimento." Booking tables have no direct write rights for app users, so these RPCs are the only paths.

## Notes

- The app caches the business for 5 minutes; a screen opened before the switch went off gets the server's refusal with the same message.
- Pending package and plan requests made before the switch went off stay for the business to answer.
- Block D: partners get this switch when they get the owner's screen.
