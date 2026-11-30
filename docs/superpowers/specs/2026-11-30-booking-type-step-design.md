# Booking type step and stepped professional booking

Date: 2026-11-30. Status: approved design (approach A), not planned yet.

## Problem

- The owner has three stepped flows, each with its own entry point:
  - "Novo agendamento" (`app/(owner)/appointment-form.tsx`): customer › service › professional › date › time › review.
  - Plans (`ManualRecurrenceFlow`, from Clientes mensais › Adicionar).
  - Package sale (`PackageSellFlow`, from Pacotes › Vendidos › Vender pacote).
  The owner has to know where each one lives. Selling a package was hard to find in testing.
- The professional books by tapping a free slot in the agenda. That opens one pop-up, `ProfessionalBookingSheet`, with customer and service together. It does not follow the stepped flow every other booking uses, and the professional agenda has no "Agendar" button.

## Decisions

| Topic | Decision |
|---|---|
| Approach | A: a new first step ("O que agendar?") in front of the existing flows. Each option continues into the flow that already exists. No merged mega-flow. |
| Plan for professionals | Owner only. A professional sees "Serviço comum" and "Pacote". No database permission changes (`create_recurrence_series` stays owner-only). |
| Slot tap (professional) | The type step always shows. Date and time arrive preselected. |
| Old entry points | Kept. They open their flow directly and skip the type step. |
| Professional pop-up | `ProfessionalBookingSheet` is replaced by the stepped flow and removed. |

## Design

### 1. Type step: "O que agendar?"

A screen with one choice card per type (the RadioBlock pattern already used in the flows):

- **Owner:** Serviço comum, Plano, Pacote.
- **Professional:** Serviço comum, Pacote.

Entry points:

- **Owner agenda:** the "Novo agendamento" button becomes "Agendar" and opens the type step.
- **Professional agenda:** a new "Agendar" button, in the same place and style as the owner's. It opens the type step with no date or time preset.
- **Professional agenda, free-slot tap:** opens the type step with the slot's date and time preset.

The type step forwards its presets (date, time, customer) to the chosen flow as route params. Back from the first step of any flow returns to the type step.

### 2. Serviço comum (professional), stepped

- **From the "Agendar" button:** customer › service › date › time › review.
- **From a slot tap:** customer › service › review.
  - Only services that fit the free time at that slot are listed (same rule as `slotFitsService` today).
  - Date and time are skipped. From review, going back lets the professional change service, and a "change date/time" action reopens the date and time steps.
- **From the client screen** ("Agendar" on `clients/[id]`, today `bookFor`): the customer is preset, so the customer step is skipped. This path does not show the type step, as today.
- **No professional step:** the professional always books with themself.
- **Customer step:** keeps everything the pop-up has today:
  - search over the professional's customers;
  - recent customers;
  - creating a new customer inline (name, e-mail, phone), with the same validation and `bookAsProfessional` input as now.
- **Service step:** the professional's own active services. Price-on-request services show "A combinar".
- **Review step:**
  - shows customer, service, date, time and price;
  - for a price-on-request service, asks for the agreed price and duration (`AgreedPriceFields`), as the pop-up does now;
  - "Agendar" calls `bookAsProfessional`, unchanged.
- On success: back to the agenda on the booked day, with the existing success toast.
- The booking window (#129) applies: the date step uses the shop's window like every other calendar.
- The flow resets when it is opened again (it must never resume on its last step; see the "Vender pacote" bug found in #126 testing).

### 3. Serviço comum (owner)

Unchanged: the existing `appointment-form` steps, now reached through the type step.

### 4. Pacote

- **Owner and professional:** the existing `PackageSellFlow` (customer › package › first item booking steps › review).
- **With a preset slot** (professional slot tap):
  - the first item is booked at that date and time;
  - its date and time steps are skipped;
  - only package items whose service fits the slot can be the first item. If none fits, the step says so and offers to choose another time.
- **Professional:** only services they perform are bookable. This is the current `choices` rule.

### 5. Plano (owner only)

Opens the existing `ManualRecurrenceFlow`, unchanged.

### 6. Removed

- `ProfessionalBookingSheet` and its slot-tap wiring in `ProfessionalAgenda`. The slot tap now navigates to the type step.

## Out of scope

- Plans for professionals.
- An owner slot-tap on the agenda.
- Any database or RPC change.
- Redesigning the existing owner, plan or package flows beyond the presets and the reset.

## Copy (pt; en/es alongside)

- "Agendar" (button), "O que agendar?" (step title).
- "Serviço comum", "Plano", "Pacote", each with a one-line hint:
  - "Um atendimento avulso."
  - "Atendimentos que se repetem toda semana."
  - "Vários serviços vendidos juntos."
- "Nenhum serviço deste pacote cabe neste horário." with "Escolher outro horário".

## Testing

- **Jest (RNTL):**
  - type step options per role (the professional never sees Plano);
  - each option routes to its flow with the presets;
  - professional stepped flow from the button (all steps);
  - from a slot tap (date and time skipped, only fitting services);
  - from the client screen (customer skipped);
  - new customer inline;
  - price-on-request review;
  - reset on reopen;
  - package with a preset slot, including "no item fits".
- **Playwright (3 engines):**
  - professional: tap a free slot › type › customer › service › review › booked, and it shows in the agenda;
  - owner: Agendar › Pacote reaches the package flow.
  - Update the existing specs that drive `ProfessionalBookingSheet` or "Novo agendamento".
- No pgTAP changes (no migration). Run the full suite anyway and compare failures with main.

## Delivery

- One PR, branched from the top of the open stack (`feat-price-on-request`), because it builds on packages and price on request.
- Rebase onto main after #126-#130 merge.
- Worker queue: after the #126 fixes and the CSV export fix. Not started until the user finishes the current test checklist and says so.
