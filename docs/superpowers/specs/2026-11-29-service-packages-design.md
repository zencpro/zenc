# Service packages (pacotes)

Status: design approved in chat on 2026-11-29. A business asked for it after trying the dev environment.

## Problem

Plans (`recurrence_plans` + `recurrence_series`) cover a fixed recurrence: one service, every N weeks, generated automatically. Businesses also sell
**packages**: a set of services for one total price (for example "Pacote Noiva": A + B + C, or 1x A + 4x B). The first service has a date
when the package is sold; the others stay open and are booked later, as the customer and the professionals agree on dates.

## Decisions

| Topic | Decision |
|---|---|
| What a package is | Name, description, existing services each with a quantity, one total price. The business defines what goes in it. |
| Validity | Set by the owner in days, counted from activation; may be blank (no expiry). |
| Who creates | Owner only (catalogue). |
| Who sells (activates for a customer) | Owner and professionals. |
| Customer | Picks a package from the catalogue and requests it; the business confirms, as with every booking today. |
| Professional per service | Chosen at each booking, like a normal booking (A with Ana, B with Bruno is fine). |
| Value of each appointment | The package total split across the items in proportion to `normal price x quantity`; the last item absorbs the rounding cents so the shares sum exactly to the total. |
| Commission | Unchanged: per appointment, on its share. |
| Payment | Usually at the first visit. The package has `paid_at` ("Pago / A pagar"). Only the owner marks or unmarks it. When the first package appointment is completed, the owner is asked "Pacote pago?". |
| Revenue | The business report ignores package appointments and counts the package total on its `paid_at` date (no double count). |
| No-show | The appointment is marked "Faltou" (`no_show`); the item goes back to open so it can be rebooked. The package shows a no-show count. |
| Ending a package | Manual, owner only, "Encerrar pacote": open items are lost, future package appointments are cancelled, the customer is notified. No automatic ending after N no-shows (could later become an owner notice). Refunds happen outside the app. |
| Expiry | Daily job. Appointments already booked after the expiry date are kept; no new bookings after expiry. |
| Menus | Owner: Gerenciar → "Pacotes" right below "Planos". Customer: profile hub → "Pacotes" right below "Planos". |
| Screen style | Follow the existing plan screens (`recurrence-plans`, `recurrence-plan-form`, `me/recurrence`) and the floating-window pop-up pattern. |
| Figma | Not now (connector unauthorized); mirror later if wanted. |

## Data model

New tables (all with `shop_id`, RLS on, same patterns as the plan tables):

- **`packages`** (catalogue): `id`, `shop_id`, `name` (required), `description`, `price_cents` (>= 0), `validity_days` (null = no expiry,
  otherwise 1..730), `active`, timestamps.
- **`package_items`**: `package_id`, `service_id` (same shop), `quantity` (1..50). Unique `(package_id, service_id)`. A package has at
  least one item.
- **`customer_packages`** (a package sold to a customer): `id`, `shop_id`, `customer_id`, `package_id` (nullable reference, for history),
  snapshots `name`, `price_cents`, `validity_days`; `status` enum `pending | active | completed | ended | expired`; `activated_at`,
  `expires_on` (date in the shop timezone, null = no expiry), `paid_at`, `ended_at`, `ended_by`, `sold_by_user_id`, timestamps.
- **`customer_package_items`**: `customer_package_id`, `service_id`, `quantity`, `unit_share_cents` (the item's share divided per unit;
  see "Shares").
- **`appointments.customer_package_item_id`** (nullable FK). A package appointment stores its share in the existing
  `service_price_cents_snapshot`, so commission and earnings need no change.

### Shares

`item_weight = service_price_cents x quantity`. `item_total = floor(total x item_weight / sum(weights))`, except the last item (stable
order by service name, then id) which gets `total - sum(other item_totals)`. Each unit's price is `item_total / quantity`, with the
remainder cents on the item's last unit so the units of an item also sum exactly. With all services at price 0 the split is equal by
quantity. The split is computed once, in SQL at sale time (one function, mirrored by a pure TypeScript helper only for the form preview),
and frozen in the snapshot.

### Derived values (no counters)

- **Remaining of an item** = `quantity - count(appointments of the item with status in (scheduled, confirmed, completed))`. Cancelled
  and no-show appointments do not count, which is what reopens an item after a no-show.
- **No-show count** of a package = count of its appointments with `no_show`.
- **Completed** when every item has `quantity` completed appointments: set by the function that marks an appointment completed (status
  `completed`, no automatic changes after that).

## Rules (enforced in SQL functions, security definer, like the booking functions)

1. Book a package item (customer, owner or professional): the package is `active` (or `pending` only for its first appointment, see
   below), the item has remaining > 0, the appointment date is on or before `expires_on`, the service matches the item, all normal booking
   rules apply (availability, the professional does the service, the customer's daily limit). The price snapshot is the unit share.
2. Reschedule by the business may move a package appointment past `expires_on` (that is the "kept after expiry" case). A customer
   reschedule must stay within validity.
3. Sell by the business (owner or professional of that shop): creates `customer_packages` as `active` with `activated_at = now()`,
   `expires_on = local today + validity_days`, the items with shares, and the first appointment in one transaction. The first
   appointment follows the seller's normal booking status (as the existing owner/professional booking functions).
4. Request by the customer: creates the package as `pending` plus the first appointment awaiting confirmation (`scheduled`), in one
   transaction. When the business confirms that appointment, the package turns `active` and `activated_at`/`expires_on` are set from
   that moment. If that first appointment is cancelled while the package is pending, the package is `ended` (no notification beyond the
   normal appointment one). A customer can have at most one pending request per catalogue package.
5. Mark paid / unpaid: owner only. Ending: owner only, `active` or `pending` packages; cancels the package's future appointments
   (`scheduled`/`confirmed` in the future) through the normal cancellation path so their notifications go out.
6. Expiry job: daily (new `pg_cron` entry, like the existing jobs), sets `expired` on active packages whose `expires_on` is before local
   today. Booked appointments stay.
7. Catalogue edits never change sold packages (snapshots). Deactivating a catalogue package hides it from sale; sold ones continue.
   A service used by a package cannot be deleted while the package is active in the catalogue (same treatment as plans today).
8. RLS: customers see their own packages and the active catalogue of the shop they are booking with; professionals see the shop's
   catalogue and the packages of the shop's customers; owners see everything of their shop. Writes only through the functions.

## Revenue and commission

- `get_shop_report` excludes appointments with `customer_package_item_id` from service revenue and adds a "Pacotes" line: sum of
  `customer_packages.price_cents` with `paid_at` in the period.
- Professional earnings and payouts: unchanged (commission over each completed appointment's snapshot price, which is its share).
- CSV export gets the "Pacotes" line too.

## Notifications

- Customer: package activated (on sale by the business, or when the pending request is confirmed); package ended by the business.
- Business: the request arrives as the existing appointment request notification, with the package name in the payload.
- Everything else is the normal appointment notifications (confirmation, reminder e-mail, cancellation). "Expiring soon" is out of scope.

## Screens

Follow the plan screens' layout, components and copy tone. Pop-ups are centered floating cards (X top-right, tap outside closes).

**Owner, Gerenciar → Pacotes** (below Planos):
- Catalogue list (active and inactive), "Novo pacote".
- Package form: name, description, services with quantity steppers (+/-), total price, validity in days or "Sem validade". Shows the sum
  of normal prices and the discount as reference ("R$ 230 → R$ 200, -13%").
- "Vendidos" list: customer, package, status, "Pago / A pagar" badge, no-show count; filter by status.
- Sold package detail: progress per item (A 1/1, B 0/2), the package's appointments, "Agendar próximo", "Marcar como pago" /
  "Desmarcar pago", "Encerrar pacote" (confirmation pop-up stating that open items are lost and future appointments are cancelled).
- "Vender pacote": customer picker, package, then the first booking (item, professional, slot) with the existing booking components.
- Agenda: package appointments carry a tag with the package name. Completing the first appointment of an unpaid package asks
  "Pacote pago?" (owner only).
- Revenue screen: the "Pacotes" line.

**Professional**:
- Client detail: "Vender pacote" and the client's packages with "Agendar próximo"; paid status read-only.
- Agenda: the same package tag.

**Customer**:
- Profile hub → "Pacotes" (below Planos): the shop's active catalogue (request a package: first item, professional, slot through the
  normal booking flow) and "Meus pacotes" (active, pending, history).
- Home: a card per active or pending package, like the upcoming appointment card ("Pacote Noiva · faltam 3 serviços · válido até 15/02").
  Tapping opens the package screen with the open items and "Marcar".

All new copy in pt-BR, en and es, following the existing i18n keys structure; e-mails stay in Portuguese.

## Delivery

Two parts, one PR each, in order:

- **Part A, business side**: migrations (tables, RLS, share split, booking/sell/paid/end functions, expiry job), report changes, owner
  catalogue and sold screens, sell flow for owner and professional, booking items by the business, agenda tag, "Pacote pago?" prompt,
  revenue line, notifications for activation by sale and ending.
- **Part B, customer side**: profile menu Pacotes (catalogue, request, my packages), pending → active on confirmation, Home card,
  booking the next items, activation notification on confirmation.

## Testing

TDD throughout.

- pgTAP: RLS across shops and roles; shares sum exactly to the total (odd cents, zero prices, quantities); remaining count with
  scheduled/completed/cancelled/no-show; booking rejected past validity, over the remaining quantity, on another shop's package, on an
  ended/expired package; business reschedule past validity allowed, customer's not; sell creates package + first appointment
  atomically; pending → active on confirm and → ended when the first appointment is cancelled; ending cancels only future appointments;
  expiry job; report excludes package appointments and counts paid packages in the period; professionals cannot mark paid or end.
- Jest: the share-preview helper; the screens (form validation, detail actions by role, Home card).
- Playwright web: owner creates and sells a package; customer requests one, the business confirms, the customer books the next item;
  owner marks paid and ends a package.

## Out of scope

Automatic ending after N no-shows, "expiring soon" notices, online payment, refunds, transferring a package to another customer,
packages mixing services from several shops, Figma screens.
