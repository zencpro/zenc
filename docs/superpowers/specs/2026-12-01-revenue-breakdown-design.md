# Revenue breakdown: where the money comes from

Date: 2026-12-01. Status: approved design (approach A), not planned yet.

## Problem

The owner revenue screen (`app/(owner)/revenue.tsx`, "Faturamento") shows:
- a total;
- a daily or weekly column chart;
- donuts by professional, by service (with a "Pacotes" slice mixed in) and by outcome;
- the payout and rent table.

The owner cannot see how much came from single services, from plans and from packages. Most numbers have no comparison with the previous period. There is no average ticket. The goal is that the owner understands the business better through its money.

## Decisions

| Topic | Decision |
|---|---|
| Scope | Money only. Agenda occupancy and new vs returning customers are future topics, out of this spec. |
| Approach | A: extend `get_shop_report` with a per-day split by type, in a NEW migration (production holds 0001-0094, append-only). Everything else is computed in the app. One screen, reorganised. |
| Types | **Serviços avulsos**: completed appointments that are neither a plan visit nor a package item. **Planos**: completed plan visits (`source = 'recurrence'`) at their price snapshot. **Pacotes**: package totals on the date they were marked paid, as today. |
| Packages timing | Unchanged: a package counts on its paid date. Its later visits never add revenue again. |
| Average ticket | Revenue total ÷ (completed single appointments + completed plan visits + packages paid in the period). Each paid package is one sale at its full price. Package visits are not in the denominator. Example: 40 single (R$ 2.000) + 10 plan visits (R$ 400) + 2 packages (R$ 600) gives R$ 3.000 ÷ 52 = R$ 57,69. |
| Comparison | Every headline number shows the change against the previous period of the same length, from the `before` report the screen already loads. |
| Price on request | An unpriced appointment adds nothing, as today (it cannot be completed without a price anyway). |

## Data: `get_shop_report`

A new migration does `create or replace function public.get_shop_report(period_start date, period_end date)`, keeping the signature, the security (owner only, `security definer`, fixed search_path) and every existing key. Each `days[]` row gains:

| Key | Meaning |
|---|---|
| `single_cents` | sum of the price snapshot of completed appointments with `customer_package_item_id is null` and `source <> 'recurrence'` |
| `plan_cents` | the same for `source = 'recurrence'` |
| `single_completed` | count of those completed single appointments |
| `plan_completed` | count of those completed plan visits |

Invariant: `gross_cents = single_cents + plan_cents` for every day. Package appointments stay out of `gross_cents`, as today.

`packages` (count, paid_cents, items with paid_on) is unchanged. No other key changes.

## App

### Types and calculations (`src/features/owner-reports/`)

- **`ShopDay`** gains `singleCents`, `planCents`, `singleCompleted`, `planCompleted`. Map them in `api.ts`, defaulting to 0 when absent.
- **`sumShopReport`** adds `singleCents`, `planCents`, `packagesCents` (already there), `sales` and `averageTicketCents`:
  - `sales` = `singleCompleted + planCompleted + packages.count`;
  - `averageTicketCents` = `round((singleCents + planCents + packagesCents) / sales)`, or `null` when `sales = 0`.
- **A pure `breakdown(totals)` helper** returns the three rows with value, share of the total (0..1), and the change against the previous totals:
  - the change is `null` when the previous value is 0, and the UI shows "—";
  - the change is never a division by zero.

### Screen (`app/(owner)/revenue.tsx`), top to bottom

1. **Period chips** (week / month / quarter): unchanged.
2. **"Faturamento"**: the total, with ↑/↓ % against the previous period.
3. **New "De onde veio o dinheiro" card:**
   - one horizontal bar split in three colours, proportional to the shares;
   - three rows, each with the value, its % of the total and its change:
     - "Serviços avulsos";
     - "Planos";
     - "Pacotes", with "N pago(s)" in the row.
   - A type with zero value still shows its row with R$ 0,00.
4. **Indicator tiles**, each with its change:
   - **"Ticket médio"**, caption "por atendimento ou pacote vendido";
   - **"Receita do estabelecimento"**, as today, now with a change;
   - **"Concluídos"**;
   - **"Taxa de cancelamento"**.
   The separate "Pacotes" stat tile goes, because the card replaces it.
5. **Daily or weekly chart:** stacked columns in the same three colours. Packages stack on their paid date. The rows under the chart list each period's total.
6. **"Por serviço":** services only (single and plan visits). The "Pacotes" slice is removed.
7. **"Por profissional", "Por resultado", the professionals table, rent and payouts:** unchanged.
8. **Empty period:** the existing empty state, below. The card and the ticket tile always render (the user changed this after the phone test): with a total of 0 the card shows a neutral grey bar with "Nenhuma venda neste período", the three rows at R$ 0,00 and 0%, and their changes against the previous period; the ticket shows "—" when there are no sales.

Colours come from the theme, three distinct slice colours from the existing chart palette, readable in both themes. Copy in pt, en and es.

### CSV (`ownerReportCsv`)

Add a summary block before the existing rows:
- "Serviços avulsos", "Planos", "Pacotes" and "Faturamento total";
- "Ticket médio".

The existing rows stay as they are.

## Out of scope

- Agenda occupancy.
- New vs returning customers.
- The professional's own earnings screen.
- Any change to how packages, plans or commissions are counted.

## Testing

**pgTAP** (new file, clean DB, run as the owner). One period that has a single appointment, a plan visit, a package item visit, a paid package, a cancelled appointment and a no-show. Assert:
- `single_cents`, `plan_cents`, `single_completed` and `plan_completed` per day;
- `gross_cents = single_cents + plan_cents`;
- package visits are in none of the new keys;
- a non-owner still gets P0029.

**Jest:**
- `sumShopReport` with the new totals;
- the average ticket, including the spec example (R$ 57,69) and the zero-sales case (`null`);
- `breakdown` shares and changes, including a previous value of 0;
- the API mapping defaults;
- CSV: the summary rows;
- the screen: the card's three rows with value, % and change (also for an empty period); the ticket tile (a dash with no sales); no "Pacotes" slice in "Por serviço"; no separate Pacotes tile.

**Playwright** on Chromium, Firefox and WebKit:
- the existing `owner-revenue` spec, updated;
- a case where the card, the ticket and a change are visible;
- the CSV export has the new rows.

## Delivery

One PR from main. The migration is new and is never a rewrite of 0001-0094.
