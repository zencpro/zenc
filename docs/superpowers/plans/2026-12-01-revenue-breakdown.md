# Revenue breakdown Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** On the owner "Faturamento" screen show where the money comes from (single services, plans, packages), an average ticket and the change against the previous period on every headline number.

**Architecture:** A new migration (0095) replaces `get_shop_report` keeping everything and adding four per-day keys. The app maps them, derives totals, shares, changes and the ticket in pure functions (`src/features/owner-reports/build.ts`), and the screen is reorganised around them. The column chart gets optional stacked segments. The CSV gets a summary block.

**Tech Stack:** Postgres/pgTAP (Supabase), Expo/React Native, react-native-svg charts, i18next (pt/en/es), Jest + RNTL 14, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-01-revenue-breakdown-design.md`

## Global Constraints

- Production holds migrations 0001-0094 and they are append-only: add `0095_revenue_breakdown.sql`; never edit an earlier file.
- `get_shop_report(period_start date, period_end date)` keeps its signature, `STABLE SECURITY DEFINER`, `SET search_path TO 'pg_catalog', 'public', 'pg_temp'`, the owner lookup and the `P0029`/`P0022` errors, and every existing key of 0090.
- Invariant per day: `gross_cents = single_cents + plan_cents`. Package appointments (`customer_package_item_id is not null`) are in none of the new keys; a package counts only on its paid date.
- Average ticket = `round((single + plan + packages paid) / sales)`, `sales = single_completed + plan_completed + packages.count`; `null` when `sales = 0`. Spec example: 40 single (R$ 2.000) + 10 plan visits (R$ 400) + 2 packages (R$ 600) = R$ 3.000 / 52 = **R$ 57,69**.
- A change against the previous period is `null` when the previous value is 0 (the UI shows "—"); never a division by zero.
- Copy in pt, en, es. Say "estabelecimento", never "barbearia". Colours from the existing chart palette (`SERVICE_SLICE_COLORS`), readable in both themes.
- Strict TDD: red test first, one commit per task, no push, no `db reset` (apply the migration with `psql` and a `schema_migrations` row, or `supabase migration up`).
- Jest: `gcTime: 0` for queries and mutations, `await render(...)` (RNTL 14).

## File Structure

- Create `supabase/migrations/0095_revenue_breakdown.sql`, `supabase/tests/078_revenue_breakdown.sql`.
- Modify `src/features/owner-reports/{api.ts,build.ts}`, `src/features/reports/{csv.ts,use-csv-labels.ts}`, `src/components/charts/ColumnChart.tsx`, `app/(owner)/revenue.tsx`, locales (`owner.revenue`, `csv`), the existing unit tests that build a `ShopReport`, `tests/e2e/owner-revenue.web.spec.ts`.
- Create `src/features/owner-reports/BreakdownCard.tsx` (the new card) and its test.

---

### Task 1: Migration 0095 and its pgTAP

**Files:**
- Create: `supabase/migrations/0095_revenue_breakdown.sql`
- Test: `supabase/tests/078_revenue_breakdown.sql`

**Interfaces:**
- Produces: each `days[]` row of `get_shop_report` also carries `single_cents`, `plan_cents`, `single_completed`, `plan_completed` (integers).

- [ ] **Step 1: Write the failing pgTAP** (`select plan(N)`, fixtures like `072_package_report.sql`): a shop with an owner, a professional, services, a customer; on one day a completed single appointment (R$ 50), a completed plan visit (`source = 'recurrence'`, R$ 40), a completed package-item appointment (`customer_package_item_id` set, share R$ 30), a cancelled and a no-show; a package paid in the period. As the owner (`set local role authenticated` + jwt `sub`) read `public.get_shop_report(d, d)` and assert for that day: `single_cents = 5000`, `plan_cents = 4000`, `single_completed = 1`, `plan_completed = 1`, `gross_cents = 9000` and `gross_cents = single_cents + plan_cents`; the package visit is in none of the four keys; `packages.count/paid_cents` unchanged; every old key still present (`completed`, `cancelled`, `no_show`, `upcoming`, `professionals`, `services`, `packages`); a second owner of another shop sees nothing of the first; a professional (non-owner) gets `P0029` (`throws_ok`).
- [ ] **Step 2: Run it and see it fail** — `npx supabase test db supabase/tests/078_revenue_breakdown.sql` fails on the missing keys.
- [ ] **Step 3: Write the migration:** `create or replace function public.get_shop_report(...)` with the body of 0090, and the `days` select extended with:

```sql
          coalesce(sum(a.service_price_cents_snapshot) filter (where a.status = 'completed' and a.customer_package_item_id is null and a.source <> 'recurrence'), 0)::int as single_cents,
          coalesce(sum(a.service_price_cents_snapshot) filter (where a.status = 'completed' and a.customer_package_item_id is null and a.source = 'recurrence'), 0)::int as plan_cents,
          (count(*) filter (where a.status = 'completed' and a.customer_package_item_id is null and a.source <> 'recurrence'))::int as single_completed,
          (count(*) filter (where a.status = 'completed' and a.customer_package_item_id is null and a.source = 'recurrence'))::int as plan_completed,
```
  (`gross_cents` stays as in 0090: completed, not package.)
- [ ] **Step 4: Apply and run** — apply with `docker exec -i supabase_db_zenc psql -U postgres -d postgres < supabase/migrations/0095_revenue_breakdown.sql` plus `insert into supabase_migrations.schema_migrations (version, name) values ('0095', 'revenue_breakdown')`; the new file and `023_owner_shop_report.sql`, `072_package_report.sql` pass (compare the failures of the whole suite with a clean database, see Gates).
- [ ] **Step 5: Commit** — `feat(db): get_shop_report splits each day into single services and plan visits`

---

### Task 2: Types and API mapping

**Files:**
- Modify: `src/features/owner-reports/build.ts` (types), `src/features/owner-reports/api.ts`
- Test: `tests/unit/owner-report-api.test.ts`

**Interfaces:**
- Produces: `ShopDay = { cancelled; completed; date; grossCents; noShow; planCents; planCompleted; singleCents; singleCompleted; upcoming }`; `getShopReport` maps `single_cents`, `plan_cents`, `single_completed`, `plan_completed`, each defaulting to 0 when absent.

- [ ] **Step 1: Failing test** — a mocked `rpc` returning one day with the four keys maps to camelCase; a day without them (an old payload) maps to 0.
- [ ] **Step 2: Run, fail. Step 3: Implement.** Existing fixtures of `ShopDay` in tests get the four fields (TypeScript guides the list: `tests/unit/owner-report-build.test.ts`, `report-csv.test.ts`).
- [ ] **Step 4: Run** the new test and `npx tsc --noEmit`. **Step 5: Commit** — `feat(reports): the owner report carries the single/plan split per day`

---

### Task 3: Totals, average ticket, breakdown

**Files:**
- Modify: `src/features/owner-reports/build.ts`
- Test: `tests/unit/owner-report-build.test.ts`

**Interfaces:**
- Produces: `ShopTotals` gains `singleCents`, `planCents`, `sales`, `averageTicketCents: number | null`; `type BreakdownRow = { cents: number; change: number | null; key: "single" | "plan" | "packages"; share: number }`; `breakdown(totals: ShopTotals, previous: ShopTotals | null): BreakdownRow[]` (three rows in that order; `share` = cents / grossCents, 0 when the total is 0; `change` = `percentChange(cents, previous cents)` or `null` without a previous period or when it is 0).

- [ ] **Step 1: Failing tests:** `sumShopReport` gives `singleCents`, `planCents` summed over days; the spec example (40 single R$ 2.000, 10 plan visits R$ 400, 2 packages R$ 600 → `averageTicketCents = 5769`, `sales = 52`); no sales → `averageTicketCents = null`; package visits never in `sales` (days with `completed` greater than `singleCompleted + planCompleted`); `breakdown` shares sum to 1 and follow the values, changes are rounded percents, a previous value of 0 gives `null`, no previous gives `null`, a zero total gives shares 0.
- [ ] **Step 2: Run, fail. Step 3: Implement** (`percentChange` from `../reports/build-report`). **Step 4: PASS.**
- [ ] **Step 5: Commit** — `feat(reports): revenue by type, sales count and average ticket`

---

### Task 4: CSV summary block

**Files:**
- Modify: `src/features/reports/csv.ts`, `src/features/reports/use-csv-labels.ts`, locales (`csv.single`, `csv.plans`, `csv.packages`, `csv.total`, `csv.averageTicket`)
- Test: `tests/unit/report-csv.test.ts`

**Interfaces:**
- Produces: `CsvLabels` gains `averageTicket`, `packages`, `plans`, `single`, `total`; `ownerReportCsv` starts with `[single, reais]`, `[plans, …]`, `[packages, …]`, `[total, …]`, `[averageTicket, …]` (empty cell when null) and a blank row, then the existing rows unchanged.

- [ ] **Step 1: Failing tests:** the summary rows with decimal-comma amounts; an empty ticket without sales; the existing assertions updated to start after the summary block (the existing rows themselves are untouched).
- [ ] **Step 2: Run, fail. Step 3: Implement** (totals from `sumShopReport`). **Step 4: PASS.**
- [ ] **Step 5: Commit** — `feat(reports): the revenue CSV starts with the breakdown and the average ticket`

---

### Task 5: Stacked columns

**Files:**
- Modify: `src/components/charts/ColumnChart.tsx`
- Test: `tests/unit/column-chart.test.ts` (extend or create)

**Interfaces:**
- Produces: `ColumnDatum` gains `segments?: Array<{ color: string; key: string; value: number }>`. With segments the column is a stack (bottom to top in order) whose total is `value`; the peak label and the tap text keep using `value`. Without segments nothing changes (the professional earnings chart).

- [ ] **Step 1: Failing test:** rendering `data` with segments produces one mark per non-zero segment (`testID` `${testID}-bar-${i}-segment-${key}`) with its own fill; without segments no segment marks; the accessibility label of a bar still reads `label: value`.
- [ ] **Step 2: Run, fail. Step 3: Implement** (segment heights proportional to `value / max`, rounded top only on the highest segment). **Step 4: PASS.**
- [ ] **Step 5: Commit** — `feat(charts): stacked columns`

---

### Task 6: The breakdown card

**Files:**
- Create: `src/features/owner-reports/BreakdownCard.tsx`
- Modify: locales (`owner.revenue.breakdownTitle` "De onde veio o dinheiro" / "Where the money came from" / "De dónde vino el dinero", `single` "Serviços avulsos", `plans` "Planos", `packagesRow` "Pacotes", `paidCount` "{{count}} pago(s)")
- Test: `tests/unit/breakdown-card.test.ts`

**Interfaces:**
- Consumes: `BreakdownRow[]` (3), `formatPriceBRL`.
- Produces: `BreakdownCard({ packagesCount, rows }: { packagesCount: number; rows: BreakdownRow[] })`: a `Card` (`testID="breakdown-card"`) with one horizontal bar split in three coloured parts proportional to `share` (`breakdown-bar-<key>`), then a row per type (`breakdown-row-<key>`) with the value, its percent of the total and the change ("↑ 12%", "↓ 5%", "—"); the packages row shows "N pago(s)". A type with zero value still shows its row (R$ 0,00).

- [ ] **Step 1: Failing tests:** three rows with value, `%` and change text; `null` change shows "—"; a zero type is still listed with R$ 0,00 and a zero-width bar part; the packages row shows "2 pagos".
- [ ] **Step 2: Run, fail. Step 3: Implement** (flex widths from shares; colours `SERVICE_SLICE_COLORS[0..2]`). **Step 4: PASS.**
- [ ] **Step 5: Commit** — `feat(owner): "De onde veio o dinheiro" card`

---

### Task 7: The screen

**Files:**
- Modify: `app/(owner)/revenue.tsx`, locales (`owner.revenue.averageTicket` "Ticket médio", `averageTicketHint` "por atendimento ou pacote vendido")
- Test: `tests/unit/owner-revenue-screen.test.ts` (new)

**Interfaces:**
- Consumes: `sumShopReport`, `breakdown`, `BreakdownCard`, stacked `ColumnChart`.

Layout (spec "Screen"): period chips; "Faturamento" tile with its change; the card (only when the total is above 0); tiles "Ticket médio" (`stat-average-ticket`, hint, change vs previous ticket), "Receita do estabelecimento" (now with a change), "Concluídos", "Taxa de cancelamento"; the separate "Pacotes" tile (`stat-packages`) is removed; the daily/weekly chart stacked in the three colours (a series per type: single, plan and the packages of each paid date, with the dates of paid packages included even on days with no appointment); "Por serviço" without the "Pacotes" slice; the rest unchanged. An empty period keeps the existing empty state and renders neither the card nor the ticket.

- [ ] **Step 1: Failing screen tests** (mock `getShopReport` for the current and previous range, supabase session, expo-router, payouts and rent APIs as the other owner screen tests do): the card shows three rows with value, percent and change; the ticket tile shows R$ 57,69 for the spec example; "Por serviço" has no "Pacotes" slice and `stat-packages` does not exist; the revenue tile shows the change; an empty report shows the empty state and no card or ticket; a type with zero value keeps its row.
- [ ] **Step 2: Run, fail. Step 3: Implement.** **Step 4: PASS** (and the other Jest suites that render the screen).
- [ ] **Step 5: Commit** — `feat(owner): revenue screen with the breakdown, the average ticket and the change against the previous period`

---

### Task 8: Playwright

**Files:**
- Modify: `tests/e2e/owner-revenue.web.spec.ts`

- [ ] **Step 1:** update the fixtures (`days` with the four keys; the package spec drops `stat-packages` and the "Packages" slice in `donut-services`), and add cases: the card, the ticket and a change visible; the CSV download contains the summary rows (`Serviços avulsos`/`Single services` ... `Ticket médio`/`Average ticket`) before the existing rows.
- [ ] **Step 2:** run on chromium, firefox and webkit; compare failures with origin/main. **Step 3: Commit** — `test(e2e): revenue breakdown`

---

## Gates (before reporting)

- `npm run typecheck`, `npm run lint`, `npx jest`, `npm run test:e2e:runner`.
- pgTAP on a CLEAN database (the local dev data makes 010/012/016/029/055/063/069/073/074 fail by count): `pg_dump` the local schema into a scratch database, load `supabase/seed.sql`, run every file of `supabase/tests` with `psql`; only `065`/`070` fail there (they need `vault`/`cron`); the new file and the report files pass; compare with origin/main (no ERROR abort).
- Playwright, three engines, `.env.local` moved aside and restored (static export on 4173 as in the playwright config): the owner-revenue spec and the CSV export; compare failures with origin/main (known: `owner-shop.web.spec.ts:179` on the 1st of a month; three notification specs in Chromium).
- Not verifiable here: how the card and the stacked chart look on a phone in both themes.

## Self-review

- Spec coverage: data keys and invariant (T1); mapping (T2); `sumShopReport`, ticket and `breakdown` (T3); CSV (T4); stacked chart (T5); card (T6); screen order, tiles, services without packages, empty period (T7); pgTAP, Jest and Playwright cases of the spec's Testing section (T1-T8).
- Names used across tasks: `singleCents`, `planCents`, `singleCompleted`, `planCompleted`, `sales`, `averageTicketCents`, `breakdown`, `BreakdownRow`, `BreakdownCard`, `segments`.
