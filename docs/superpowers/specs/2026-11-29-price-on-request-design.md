# Services with price on request ("preço a combinar")

Status: design approved in chat on 2026-11-29.

## Problem

Some services have no set price: it depends on an evaluation (for example braids: size, type, colours). Today `services.price_cents` is
required and every appointment copies the price into `service_price_cents_snapshot`, which feeds revenue and commission. The business
needs a service whose price is agreed with the customer (usually over WhatsApp) before the appointment is confirmed.

## Decisions (the user's)

| Topic | Decision |
|---|---|
| Approach | A flag on the service, "Preço a combinar"; the existing book → confirm → complete flow stays, with extra fields at confirmation. |
| How the customer books | As today: professional, day and time, using the service's estimated duration. The appointment awaits confirmation. |
| When the price is set | At confirmation, by the owner or the professional, required. It can be corrected until the appointment is completed. |
| Duration | The service has an estimated duration for the slot; at confirmation it can be adjusted, and the app checks the new length fits the professional's agenda. |
| Plans and packages | Price-on-request services are excluded from both. |
| WhatsApp message | Pre-filled, in the user's style (see "Screens"). |

## Data and rules

- **`services.price_on_request boolean not null default false`**. `price_cents` becomes nullable with a check: null only when
  `price_on_request` is true. The duration stays required (it is the estimate). A professional's own price for that service
  (`professional_services.price_cents`) is ignored while the flag is on.
- **Customer booking** of such a service creates the appointment awaiting confirmation (`scheduled`) with
  `service_price_cents_snapshot = null`.
- **Confirming** (owner or professional, through the existing confirm functions, latest definitions in `0029`/`0074` and later): when the
  snapshot is null, a price (>= 0, cents) is required, and an optional new duration may be given. A new duration must keep the
  appointment inside the professional's availability and free of overlaps (reuse the booking availability check); otherwise a domain
  error "Esse tempo não cabe na agenda". Without a price the confirmation is rejected with a domain error.
- **Correcting the price**: owner or professional can change the agreed price of a confirmed price-on-request appointment until it is
  completed (new function, same permission rules as confirm).
- **Business booking** (owner or professional booking for a customer) of such a service asks the price right away, since the business is
  talking to the customer; it is required there too, with the same optional duration.
- **Revenue and commission** are unchanged: they use the stored snapshot. Appointments without a price (awaiting or cancelled before
  confirmation) count as zero. Check that every report and payout query tolerates a null snapshot (coalesce where needed).
- **Plans and packages**: price-on-request services are not offered when building a plan (`recurrence_plans`) or a package, and the
  database rejects them in those functions. Packages are in progress on `feat-service-packages`: whichever lands second adds the check.
- **Switching the flag off** on a service with appointments still awaiting without a price: those keep asking for a price to be
  confirmed; new bookings use the fixed price. Switching it on does not touch existing appointments.

## Screens and notifications

Follow the existing screens' patterns; pop-ups are centered floating cards (X top-right, tap outside closes). Copy in pt-BR, en, es;
customer-facing copy says estabelecimento, never barbearia.

- **Service form (owner)**: a switch "Preço a combinar". On: the price field is hidden and the duration label becomes "Duração estimada".
  Helper text: "O cliente marca o horário e vocês combinam o valor pelo WhatsApp antes de confirmar."
- **Customer**: the service list and the booking summary show "A combinar" instead of a price. Before sending, a notice: "O
  estabelecimento vai falar com você pelo WhatsApp para combinar o valor. Seu horário fica guardado, aguardando confirmação." After
  confirmation the customer sees the agreed price like any appointment.
- **Notification to the owner and the appointment's professional**: the existing new-booking notification (`appointment.booked`) with its
  own text when the service is price on request: "Novo agendamento a combinar: {serviço}, {cliente}, {dia} {hora}. Combine o valor pelo
  WhatsApp e confirme." Push and the in-app list; tapping opens the appointment.
- **Appointment pop-up (owner and professional)**: an "A combinar" tag and the customer's WhatsApp button (already there) highlighted,
  opening WhatsApp with this pre-filled message:

  > Olá, {nome do cliente}! Aqui é do {estabelecimento}, sobre seu agendamento de {serviço} em {dia} às {hora}. Vamos continuar com sua
  > avaliação? Seu horário fica guardado, aguardando confirmação.

  The "Confirmar" button becomes "Definir valor e confirmar", opening a pop-up with the price (required) and the duration (pre-filled with
  the estimate). Confirmed price-on-request appointments offer "Corrigir valor" until completed.
- **Agenda**: price-on-request appointments still without a price carry an "A combinar" tag.

## Testing (TDD)

- pgTAP: null price only with the flag; customer booking stores a null snapshot; confirm without price rejected; confirm with price stores
  it; a longer duration that overlaps or leaves availability rejected, one that fits accepted; price correction allowed until completed and
  only for owner/professional of the shop; business booking requires the price; plan and package functions reject the service; reports
  and payouts with null and agreed snapshots.
- Jest: the service form switch, the "A combinar" label, the confirm pop-up validation, the pre-filled WhatsApp message (name, business,
  service, date and time, URL-encoded), the notification text.
- Playwright web: owner creates a price-on-request service; the customer books it and sees "A combinar"; the business sets the price and
  duration and confirms; the customer sees the agreed price.

## Out of scope

Quotes sent through the app, photos or forms for the evaluation, deposits or online payment, price ranges ("a partir de").
