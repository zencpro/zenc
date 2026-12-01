# Service packages, Part A (business side) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A business defines packages (several services, one total price), sells them to customers (owner and professionals), books the package's services over time, marks them paid, ends them, and sees them in the agenda and the revenue report. The customer side is Part B.

**Architecture:** Four new tables (catalogue, items, sold packages, sold items) plus `appointments.customer_package_item_id`. All writes go through `security definer` SQL functions in the existing style (tables are RLS-on with no grants for clients; reads through RPCs that check the actor's role). A package appointment is a normal appointment whose price snapshot is the item's share, so commission, earnings and payouts need no change. Lifecycle side effects live in one appointment trigger, so every cancel, complete or reschedule path is covered. The app gets a `features/packages` module (API, pure share helper, hooks) and screens that follow `recurrence-plans`.

**Tech Stack:** Postgres 17 (plpgsql, pgTAP, pg_cron), Supabase RPC, React Native / Expo Router, react-query, i18next (pt/en/es), Jest (RNTL v14, async render), Playwright.

**Spec:** `docs/superpowers/specs/2026-11-29-service-packages-design.md`. Every decision in its table is the user's.

## Global Constraints

- Migrations start at `0084_`, pgTAP files at `066_`. Migrations are append-only (decision `018`): never edit an applied file. Never `supabase db reset`: apply with `npx supabase migration up`. Never `config push`, never touch a hosted project.
- Writes only through functions; the four new tables have RLS enabled and `revoke all ... from anon, authenticated` (pgTAP `064` fails otherwise). Functions are `security definer`, `set search_path = pg_catalog, public, pg_temp`, and `revoke all ... from public, anon` + `grant execute ... to authenticated` explicitly.
- New error codes continue after `P0046`: `P0047 PACKAGE_INVALID`, `P0048 PACKAGE_NOT_AVAILABLE`, `P0049 PACKAGE_ITEM_EXHAUSTED`, `P0050 PACKAGE_EXPIRED`, `P0051 PACKAGE_FORBIDDEN`, `P0052 PACKAGE_REQUEST_DUPLICATE` (Part B). Each gets a `DomainErrorCode`, a `toDomainError` case and `errors.*` keys in pt, en and es.
- Copy: pt-BR, en and es keys (e-mails stay Portuguese). Customer-facing text says estabelecimento/negócio, never barbearia.
- Pop-ups are centered floating cards (X top-right, tap outside closes), like `AppointmentSheet`. className only on plain RN elements (never on animated components).
- Screens: verify every new screen in a browser (390 px screenshot plus a computed-CSS check).
- RNTL 14 renders async (`await render`, `await fireEvent`, `await unmount`); test `QueryClient` with `gcTime: 0`.
- Fake passwords in tests: named constants without "password" in the name (see `docs/testing.md`).
- Strict TDD, one commit per task; commit trailer `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`. No push, no PR, no merge.
- Gates before reporting: `npm run typecheck`, `npx eslint app src tests scripts`, full Jest (`npm test -- --runInBand`, in the background, ~5 min), `npm run test:db` (known dev-DB failures 010/012/016/055 may remain; new files must pass), Playwright whole suite on 3 engines (`npm run e2e:export` + `npm run e2e:serve`, `.env.local` moved aside, `PLAYWRIGHT_ENGINES=all`).

## Decisions taken while planning (refinements, flagged for review)

- **Exact shares under re-booking.** The spec stores `unit_share_cents`. This plan stores `item_total_cents` (the item's exact share) and `unit_share_cents` (floor, for display), and the price of a booking is computed when it is made: `remaining_total / remaining_units` (integer division) with the last remaining unit absorbing the rest, where `remaining_total = item_total - sum(price snapshots of the item's scheduled/confirmed/completed appointments)`. Cancelled and no-show appointments do not count, so rebooking after a no-show or cancellation always keeps the counted shares summing to the item's share, to the cent.
- **Weights use the service's base price** (`services.price_cents`), not a professional override.
- **Report:** `days` and `services` gross exclude package appointments; the `professionals` block (production and commission base) keeps them (their price snapshot is the share). The revenue screen shows services gross plus paid packages as the total, with a "Pacotes" line.
- **Reads go through RPCs** (the codebase's pattern) instead of direct RLS selects: "RLS across roles" in the spec is implemented as role checks inside the list/detail functions plus RLS-on/no-grants on the tables, and tested in pgTAP.

## File Structure

| File | Responsibility |
|---|---|
| `supabase/migrations/0084_packages_schema.sql` | enum, four tables, `appointments.customer_package_item_id`, RLS, indexes |
| `supabase/migrations/0085_package_shares.sql` | `package_item_totals` (the exact split) |
| `supabase/migrations/0086_package_catalogue.sql` | `save_package`, `set_package_active`, `list_packages`, `list_active_packages` |
| `supabase/migrations/0087_package_booking.sql` | `book_appointment_internal` extension, `book_package_item`, `sell_package` |
| `supabase/migrations/0088_package_lifecycle.sql` | completion trigger, reschedule rule, `set_package_paid`, `end_package`, `expire_packages` + cron |
| `supabase/migrations/0089_package_reads.sql` | `list_customer_packages`, `get_customer_package`, package columns in both agenda RPCs |
| `supabase/migrations/0090_package_report.sql` | `get_shop_report` without package appointments plus a `packages` block |
| `supabase/migrations/0091_package_notifications.sql` | kinds/events constraints, `package_activated`/`package_ended` notifications, package name in appointment params |
| `supabase/tests/066_...` to `073_...` | one pgTAP file per migration (names below) |
| `src/features/packages/{types,api,shares,format,use-packages}.ts` | client API, pure share helper, hooks |
| `src/features/packages/*.tsx`, `app/(owner)/packages*.tsx` ... | screens (list, form, sold list, detail, sell flow) |
| `src/lib/errors/domain-errors.ts`, `src/i18n/errors.ts`, `src/i18n/locales/{pt,en,es}.ts` | errors and copy |
| `tests/unit/package-*.test.ts`, `tests/e2e/packages-*.web.spec.ts` | Jest and Playwright |

---

### Task 1: Schema (0084) and pgTAP 066

**Files:** Create `supabase/migrations/0084_packages_schema.sql`, `supabase/tests/066_packages_schema.sql`.

- [ ] **Step 1: Write the failing pgTAP test** `066_packages_schema.sql` (plan of about 18). Assertions: the four tables exist with RLS on (`relrowsecurity`); `anon`/`authenticated` have no privilege on them (`has_table_privilege` false for select/insert/update/delete); `appointments.customer_package_item_id` exists; constraints reject (`throws_ok` with the check/fk SQLSTATEs, inserting as the table owner inside the transaction): blank `packages.name`, negative `price_cents`, `validity_days` 0 and 731, `quantity` 0 and 51, a duplicate `(package_id, service_id)`, a `package_items` row whose service belongs to another shop, a `customer_packages` row whose customer belongs to another shop, an unknown `status`. Lives_ok: `validity_days` null; deleting a catalogue package keeps its sold copies (`customer_packages.package_id` becomes null, the sold row stays). pgTAP `064` still passes (RLS on every public table).
- [ ] **Step 2: Run, expect FAIL** (`npx supabase test db supabase/tests/066_packages_schema.sql`).
- [ ] **Step 3: Write the migration.** Contents:

```sql
create type public.package_status as enum ('pending', 'active', 'completed', 'ended', 'expired');

create table public.packages (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops (id),
  name text not null check (btrim(name) <> '' and char_length(name) <= 60),
  description text check (description is null or char_length(description) <= 300),
  price_cents integer not null check (price_cents >= 0),
  validity_days integer check (validity_days is null or validity_days between 1 and 730),
  active boolean not null default true,
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  unique (shop_id, id)
);

create table public.package_items (
  package_id uuid not null,
  shop_id uuid not null,
  service_id uuid not null,
  quantity integer not null check (quantity between 1 and 50),
  primary key (package_id, service_id),
  foreign key (shop_id, package_id) references public.packages (shop_id, id) on delete cascade,
  foreign key (shop_id, service_id) references public.services (shop_id, id) on delete restrict
);

create table public.customer_packages (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops (id),
  customer_id uuid not null,
  package_id uuid,
  name text not null check (btrim(name) <> ''),
  price_cents integer not null check (price_cents >= 0),
  validity_days integer check (validity_days is null or validity_days between 1 and 730),
  status public.package_status not null default 'pending',
  activated_at timestamptz,
  expires_on date,
  paid_at timestamptz,
  ended_at timestamptz,
  ended_by uuid references auth.users (id),
  sold_by_user_id uuid references auth.users (id),
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  unique (shop_id, id),
  foreign key (shop_id, customer_id) references public.customers (shop_id, id) on delete restrict,
  foreign key (shop_id, package_id) references public.packages (shop_id, id) on delete set null (package_id)
);

create table public.customer_package_items (
  id uuid primary key default gen_random_uuid(),
  customer_package_id uuid not null,
  shop_id uuid not null,
  service_id uuid not null,
  quantity integer not null check (quantity between 1 and 50),
  item_total_cents integer not null check (item_total_cents >= 0),
  unit_share_cents integer not null check (unit_share_cents >= 0),
  unique (customer_package_id, service_id),
  foreign key (shop_id, customer_package_id) references public.customer_packages (shop_id, id) on delete cascade,
  foreign key (shop_id, service_id) references public.services (shop_id, id) on delete restrict
);

alter table public.appointments add column customer_package_item_id uuid references public.customer_package_items (id) on delete restrict;
create index appointments_package_item_idx on public.appointments (customer_package_item_id) where customer_package_item_id is not null;
create index customer_packages_customer_idx on public.customer_packages (shop_id, customer_id, status);
-- one pending request per customer and catalogue package is enforced by an index (Part B uses it)
create unique index customer_packages_one_pending on public.customer_packages (customer_id, package_id) where status = 'pending' and package_id is not null;

alter table public.packages enable row level security;
alter table public.package_items enable row level security;
alter table public.customer_packages enable row level security;
alter table public.customer_package_items enable row level security;
revoke all on table public.packages, public.package_items, public.customer_packages, public.customer_package_items from anon, authenticated;
```

  (The composite `on delete set null (package_id)` column list needs PG 15+; the local stack is PG 17. If `package_items` composite FK blocks `delete from packages` because of `on delete restrict` on services, that is expected; the catalogue never deletes, it deactivates.)
- [ ] **Step 4:** `npx supabase migration up`, rerun the test, then `npx supabase test db` (064 and the rest unchanged). Check no existing select of `appointments` breaks: `npx jest tests/unit` later in the gates.
- [ ] **Step 5: Commit** `feat(db): packages schema (0084)`.

---

### Task 2: The exact split (0085) and pgTAP 067

**Files:** Create `supabase/migrations/0085_package_shares.sql`, `supabase/tests/067_package_shares.sql`, `src/features/packages/shares.ts`, `tests/unit/package-shares.test.ts`.

**Interfaces (produced):** SQL `public.package_item_totals(p_total integer, p_items jsonb) returns table (service_id uuid, quantity integer, item_total_cents integer, unit_share_cents integer)` where `p_items` is `[{"service_id","name","price_cents","quantity"}]`; TypeScript `packageShares(totalCents, items: Array<{ id: string; name: string; priceCents: number; quantity: number }>) => Array<{ id: string; itemTotalCents: number; unitShareCents: number }>` (same algorithm, for the form preview only), plus `discountPercent(normalCents, totalCents) => number | null`.

Algorithm (both languages): weight = `price_cents * quantity`; if all weights are 0, weight = `quantity`. Order by `name`, then `id`. `item_total = floor(total * weight / sum(weights))` for every item except the last, which gets `total - sum(others)`. `unit_share = floor(item_total / quantity)`.

- [ ] **Step 1: pgTAP tests** (use `p_items` literals): shares sum to the total for: 3 items with odd total (10001), quantities 1/4, zero total, one item, zero prices (equal split by quantity), prices where `floor` loses cents, large quantities (50); order is by name then id; the last item absorbs the remainder; `unit_share * quantity <= item_total < unit_share * quantity + quantity`; a negative total or empty items raises `P0047`.
- [ ] **Step 2: Jest tests** with the same fixtures (the numbers must match the SQL cases exactly) and `discountPercent` (`230 -> 200` is 13, equal totals give 0, normal 0 gives null, total above normal gives a negative percent).
- [ ] **Step 3: Implement both** (SQL: `language plpgsql immutable`, window functions over the ordered items; TypeScript: pure functions, no dependencies). `revoke all ... from public` and `grant execute to authenticated` (the form needs no RPC for the preview; the SQL one is internal, so `revoke all ... from public, anon, authenticated` and call it only from other definer functions).
- [ ] **Step 4:** migration up, pgTAP, Jest. **Step 5: Commit** `feat(packages): exact split of a package total (SQL and preview helper)`.

---

### Task 3: Catalogue functions (0086) and pgTAP 068

**Files:** Create `supabase/migrations/0086_package_catalogue.sql`, `supabase/tests/068_package_catalogue.sql`.

**Signatures (produced):**
- `save_package(target_package_id uuid, target_shop_id uuid, target_name text, target_description text, target_price_cents integer, target_validity_days integer, target_items jsonb, target_active boolean) returns uuid` (`target_items` = `[{"service_id","quantity"}]`; replaces the item set; null id creates). Owner only (`is_shop_owner`), else `P0010 APPOINTMENT_FORBIDDEN`. Validation errors `P0047 PACKAGE_INVALID` (blank name, price < 0, validity not null and outside 1..730, no items, quantity outside 1..50, duplicate service, a service of another shop or archived).
- `set_package_active(target_package_id uuid, target_active boolean) returns void` (owner only; sold packages unaffected).
- `list_packages(target_shop_id uuid)` (owner): `id, name, description, price_cents, validity_days, active, normal_cents, items jsonb` with `normal_cents = sum(services.price_cents * quantity)` and `items = [{service_id, service_name, quantity, price_cents}]`.
- `list_active_packages(p_shop_id uuid)` (the shop's owner, its active professionals, and customers that have a `customers` row in the shop): same columns, only `active` packages whose services are all active and not archived.

- [ ] **Step 1: pgTAP** (plan ~30): owner creates/edits/deactivates; the item set is replaced on edit; a non-owner (professional, customer, another shop's owner, anon) gets `P0010`; each validation case raises `P0047`; `list_packages` is owner-only; `list_active_packages` is visible to the shop's professional and customer, not to another shop's customer/owner, hides inactive packages and packages with an archived service; `normal_cents` is right; editing a catalogue package never changes an already sold `customer_packages` row (insert one by hand with the table owner and compare snapshots).
- [ ] **Step 2: Run (FAIL); Step 3: implement; Step 4: migration up + pgTAP green; Step 5: Commit** `feat(db): package catalogue functions (0086)`.

---

### Task 4: Booking a package item and selling a package (0087) and pgTAP 069

**Files:** Create `supabase/migrations/0087_package_booking.sql`, `supabase/tests/069_package_booking.sql`.

- [ ] **Step 1: pgTAP** (plan ~45). Fixtures: a shop with an owner, two professionals (Ana, Bruno) with services A, B, C, one customer with an account, a package "Noiva" = 1xA + 2xB (prices chosen so the split has odd cents). Cases:
  - `sell_package` by the owner and by a professional creates, atomically, the `customer_packages` row (`active`, `activated_at` set, `expires_on` = shop-local today + validity or null, `sold_by_user_id`), its items with shares that sum exactly to the package price, and the first appointment (status `scheduled`, `source` owner/professional, `customer_package_item_id` set, `service_price_cents_snapshot` = the share); one failing step (slot taken) leaves nothing behind (count rows).
  - A customer, an anonymous caller, another shop's owner/professional, a professional booking on another professional's calendar: rejected (`P0008`/`P0010`).
  - `book_package_item`: books A then B then B; the third B is `P0049 PACKAGE_ITEM_EXHAUSTED`; a service that is not an item is `P0048`; another shop's package `P0048`; an `ended`/`expired`/`completed` package `P0048`; a start date after `expires_on` `P0050`; on `expires_on` itself allowed; no validity means no limit.
  - Price snapshots of the booked units sum to `item_total_cents` exactly: book, cancel one, rebook; book, mark `no_show`, rebook; mixed.
  - Normal booking rules still apply: unavailable slot `P0001`, inactive professional `P0005`, past start `P0009`, a closed shop `P0044`, the customer's daily limit `P0002` for the customer-source booking (not for staff), professional does not do the service `P0004`.
  - `book_appointment` (the public one) cannot set package fields (call shape unchanged); `book_appointment_internal` rejects package params with a recurrence source.
- [ ] **Step 2: Run (FAIL). Step 3: Migration.**
  - Replace `book_appointment_internal` (drop the 8-argument version, create it with two extra trailing parameters `target_package_item_id uuid default null, target_package_price_cents integer default null`): same body as today plus: package params only with `target_source in ('customer','owner','professional')` and both set together, else `P0015 RECURRENCE_INVALID`; the insert gets `customer_package_item_id` and the price `coalesce(target_package_price_cents, target_special_price_cents, price_override, price)`. Re-apply the grants exactly as today (`revoke all ... from public, anon, authenticated`; the function is internal). Callers keep working because the new parameters have defaults (check `0017`, `0056` and the materialization job call it positionally with 8 arguments).
  - `public.package_item_price(target_item_id uuid) returns integer` (internal): `remaining_units = quantity - count(counted appointments)`, `remaining_total = item_total_cents - sum(snapshots of counted appointments)`; returns `remaining_total` when `remaining_units <= 1`, else `remaining_total / remaining_units` (integer division); raises `P0049` when `remaining_units <= 0`.
  - `book_package_item(target_customer_package_id uuid, target_professional_service_id uuid, target_starts_at timestamptz, target_notes text default null) returns setof appointments`: `for update` lock on the package; actor classification as in `book_appointment_internal` (customer of the package -> `customer`, owner -> `owner`, own professional -> `professional`); status must be `active` (the pending first appointment is created by Part B's request function through the internal one); the item is the one whose `service_id` equals the professional service's service; local date of the start <= `expires_on`; price from `package_item_price`; same `SHOP_NOT_READY` check as `book_appointment`; then `book_appointment_internal` with the package params.
  - `sell_package(target_customer_id uuid, target_package_id uuid, target_professional_service_id uuid, target_starts_at timestamptz, target_notes text default null) returns setof customer_packages`: actor must be the shop owner or an active professional of the shop (else `P0051 PACKAGE_FORBIDDEN`); the catalogue package must be active, of the customer's shop, and the professional service's service must be one of its items (`P0048`); items copied with `package_item_totals` over the services' base prices; `expires_on = (now() at time zone tz)::date + validity_days`; first appointment through `book_appointment_internal` with the item's first-unit price; returns the new package row.
  - Grants: `revoke all ... from public, anon; grant execute ... to authenticated` for the two public functions.
- [ ] **Step 4:** migration up, pgTAP green, full `npm run test:db` (existing booking/recurrence tests unchanged). **Step 5: Commit** `feat(db): sell a package and book its items (0087)`.

---

### Task 5: Lifecycle: completion, reschedule, paid, end, expiry (0088) and pgTAP 070

**Files:** Create `supabase/migrations/0088_package_lifecycle.sql`, `supabase/tests/070_package_lifecycle.sql`.

- [ ] **Step 1: pgTAP** (plan ~40): 
  - **Completion trigger** `package_appointment_lifecycle()` AFTER UPDATE OF status ON appointments (security definer): when an appointment of an item reaches `completed` and every item of an `active` package has `completed >= quantity`, the package becomes `completed` (and only then); `no_show` and `cancelled` never complete it; a package with 1xA + 2xB completes only after the third completion; completion is not undone.
  - **No-show reopens**: derived remaining (a helper view-less function `package_item_remaining(item_id)` returns `quantity - count(scheduled/confirmed/completed)`): after `no_show` remaining is back up and booking succeeds.
  - **Reschedule** (`reschedule_appointment` replaced with the same body plus the rule): a customer moving a package appointment past `expires_on` gets `P0050`; within validity works; the owner and the appointment's professional can move it past `expires_on`; a normal appointment is unaffected.
  - **`set_package_paid(target_customer_package_id uuid, target_paid boolean) returns setof customer_packages`**: owner only (`P0051` for a professional, customer, other shop); sets `paid_at = now()` or null; idempotent.
  - **`end_package(target_customer_package_id uuid) returns setof customer_packages`**: owner only; allowed from `active` or `pending`, else `P0048`; sets `ended`, `ended_at`, `ended_by`; cancels the package's `scheduled`/`confirmed` appointments with `starts_at > now()` (past ones and completed/no-show untouched), through a plain status update so the existing appointment triggers create the usual notifications; the open items are lost (later `book_package_item` fails with `P0048`).
  - **`expire_packages() returns integer`** (internal, `revoke all`): `active` packages with `expires_on < local today of their shop` become `expired`; appointments already booked stay; `pending`/`completed`/`ended` untouched; the cron entry `zenc-expire-packages` at `'30 3 * * *'` is registered when `pg_cron` exists (like `0022`), asserted in pgTAP via `cron.job`.
- [ ] **Step 2: Run (FAIL). Step 3: Migration** (copy the current `reschedule_appointment` from the catalog: `select pg_get_functiondef(...)`, add `left join customer_package_items/customer_packages` to the initial select and the check right after the staff/lock checks: `if not staff_actor and target.package_expires_on is not null and target_local_day > target.package_expires_on then raise P0050`). Keep grants identical to today.
- [ ] **Step 4:** migration up, pgTAP green, `npm run test:db` (the lifecycle and notification pgTAP of existing appointments unchanged). **Step 5: Commit** `feat(db): package lifecycle (0088)`.

---

### Task 6: Reads (0089) and pgTAP 071

**Files:** Create `supabase/migrations/0089_package_reads.sql`, `supabase/tests/071_package_reads.sql`.

**Signatures (produced):**
- `list_customer_packages(p_shop_id uuid, p_status package_status default null, p_customer_id uuid default null) returns table (id uuid, customer_id uuid, customer_name text, package_id uuid, name text, price_cents integer, status package_status, paid_at timestamptz, activated_at timestamptz, expires_on date, no_show_count integer, remaining_total integer, total_units integer, items jsonb)`; `items = [{item_id, service_id, service_name, quantity, booked, completed, remaining}]`. Visibility: the shop's owner sees all; an active professional of the shop sees the packages of the shop's customers (read only); a customer sees only their own (Part B uses this); anyone else gets an empty set (not an error, like the other list RPCs of the plan screens).
- `get_customer_package(target_id uuid) returns jsonb`: the row plus `appointments = [{id, starts_at, status, service_name, professional_id, professional_name, price_cents}]` ordered by `starts_at`; same visibility; `P0048` when not visible.
- `list_owner_agenda(...)` and `list_my_professional_agenda(...)`: new trailing columns `package_name text, customer_package_id uuid, package_paid boolean, package_completed_before integer` (null/0 for normal appointments; `package_completed_before` = other completed appointments of the same package). They return tables, so each is `drop function` + `create function` with the full previous body (copy from the catalog) and identical grants.

- [ ] **Step 1: pgTAP** (plan ~35): visibility matrix (owner all, professional of the shop all its customers' packages, a customer own only, another shop's users nothing, anon nothing); status filter; `remaining`/`booked`/`completed` and `no_show_count` after a mix of statuses; `get_customer_package` appointment list; agenda columns for package and normal appointments (both RPCs); `package_completed_before`.
- [ ] **Step 2: Run (FAIL). Step 3: Migration. Step 4: pgTAP + the existing agenda pgTAP green. Step 5: Commit** `feat(db): package reads and agenda columns (0089)`.

---

### Task 7: Revenue report (0090) and pgTAP 072

**Files:** Create `supabase/migrations/0090_package_report.sql`, `supabase/tests/072_package_report.sql`.

- [ ] **Step 1: pgTAP** (plan ~12): with a package appointment completed in the period, `days[].gross_cents` and `services[].gross_cents` exclude it while `completed` counts keep it; the `professionals` block keeps it in `gross_cents` and in the commission base; a new top-level key `packages = {count, paid_cents, items: [{id, name, customer_name, price_cents, paid_at}]}` counts packages whose `paid_at` falls in `[period_start, period_end]` in shop-local dates; an unpaid package counts 0; unmarking removes it; a package paid in another period is excluded; normal revenue unchanged.
- [ ] **Step 2: Run (FAIL). Step 3:** `create or replace function public.get_shop_report` (copy the current body; filter `a.customer_package_item_id is null` in the `days` gross and `services` aggregates only; add the `packages` key). **Step 4:** pgTAP green + existing report pgTAP. **Step 5: Commit** `feat(db): package line in the shop report (0090)`.

---

### Task 8: Notifications (0091) and pgTAP 073, dispatcher, inbox

**Files:** Create `supabase/migrations/0091_package_notifications.sql`, `supabase/tests/073_package_notifications.sql`; modify `supabase/functions/dispatch-notifications/messages.ts`, `src/features/notifications/inbox-api.ts` (and its inbox renderer/locales), `tests/unit/` for both.

- [ ] **Step 1: tests.** pgTAP: `notifications_kind_check` accepts `package_activated` and `package_ended`; `notification_outbox_event_type_check` accepts `package.activated` and `package.ended`; selling a package for a customer with an account (by the owner) creates `package_activated` for the customer (inbox + outbox row `package.activated`, params with `package_name`); selling for a customer without an account creates nothing; `end_package` creates `package_ended` for the customer once (idempotent key `package:<id>:ended`); the actor is not notified of their own action (existing `add_inbox_event` rule); appointment notifications of a package appointment carry `package_name` in their params (extend `add_inbox_notification` params). Jest: `messages.ts` builds pt/en/es titles and bodies for the two events (with and without a package name) and falls back like the other events.
- [ ] **Step 2: Run (FAIL). Step 3:** constraints re-created with the extended lists (copy the current lists); `sell_package` and `end_package` call `add_inbox_event` (new migration replaces them with the notification calls, kept in this migration to avoid editing `0087/0088`); `add_inbox_notification` replaced with `package_name` in `event_params`; add the two event catalogs to `messages.ts` (pt: "Pacote ativado" / "Seu pacote {name} foi ativado.", "Pacote encerrado" / "Seu pacote {name} foi encerrado pelo estabelecimento."); extend the inbox kind union and rendering with i18n keys in the three locales. **Step 4:** pgTAP + Jest green; the existing notification tests unchanged. **Step 5: Commit** `feat(notifications): package activated and ended (0091)`.

---

### Task 9: Client API, errors, types (TDD)

**Files:** Create `src/features/packages/types.ts`, `api.ts`, `format.ts`, `tests/unit/package-api.test.ts`; modify `src/lib/errors/domain-errors.ts`, `src/i18n/errors.ts`, the three locale files, `tests/unit/domain-errors*.test.ts`.

**Interfaces (produced):** types `Package`, `PackageItem`, `SoldPackage`, `SoldPackageDetail`; functions `listPackages(supabase, shopId)`, `listActivePackages(supabase, shopId)`, `savePackage(supabase, input)`, `setPackageActive`, `listCustomerPackages(supabase, { shopId, status?, customerId? })`, `getCustomerPackage(supabase, id)`, `sellPackage(supabase, input)`, `bookPackageItem(supabase, input)`, `setPackagePaid(supabase, id, paid)`, `endPackage(supabase, id)`; `format.ts`: `packageSummary(t, pkg)`, `validityText(t, days)`, `remainingText(t, sold)`.

- [ ] **Step 1: tests** (RPC mocked like `recurrence-plans-api.test.ts`): each function calls the right RPC with the right argument names and maps snake_case rows; errors map through `toDomainError` (`P0047` to `PACKAGE_INVALID`, `P0048` to `PACKAGE_NOT_AVAILABLE`, `P0049`, `P0050`, `P0051`); `errors.*` keys exist in pt/en/es (the locale parity test); pt/en/es copy: "Pacote inválido", "Este pacote não está disponível", "Não há mais serviços deste tipo no pacote", "O pacote venceu para esta data", "Só o dono pode fazer isto".
- [ ] **Step 2: Run (FAIL). Step 3: Implement. Step 4: Jest + typecheck + lint. Step 5: Commit** `feat(packages): client API, types and error copy`.

---

### Task 10: Owner screens: catalogue and form

**Files:** Create `app/(owner)/packages.tsx`, `app/(owner)/package-form.tsx`, `src/features/packages/PackageCard.tsx`, `src/features/packages/ServiceQuantityRow.tsx`; modify `app/(owner)/manage.tsx` (menu entry "Pacotes" right below "Planos", icon `Package` from lucide), `app/(owner)/_layout.tsx` (MANAGE_SCREENS), the three locale files, `tests/unit/` and `tests/e2e/`.

- [ ] **Step 1: Jest tests** (RNTL, QueryClient `gcTime: 0`): the list shows active and inactive packages with the services/quantities summary, the validity text ("Válido por 60 dias" / "Sem validade") and an "Inativo" badge, an empty state, and "Novo pacote"; the form validates (blank name, no service chosen, price empty/negative, validity 0/731, quantity bounds), steppers change quantities (min 1, max 50) and add/remove services, the reference line shows the sum of normal prices and the discount ("R$ 230,00 → R$ 200,00 · -13%") from `shares.ts`, "Sem validade" clears the days, saving calls `savePackage` with the item list, editing loads the package, deactivate/activate toggles. The menu entry sits right after "Planos" (`manage` test) with `testID="menu-packages"`.
- [ ] **Step 2: Run (FAIL). Step 3: Implement** following `recurrence-plans.tsx` and `recurrence-plan-form.tsx` (same Screen/ScreenHeader/Card/FabAdd/Toast structure, `useOwnerShopId`, `useOwnerServiceCatalog`, `MoneyInput`, `IntegerInput`, `RadioBlock`-style pickers; queries keyed `["owner-packages", shopId]`; invalidate on save). Copy keys under `owner.packages.*` in pt/en/es.
- [ ] **Step 4: browser check** at 390 px (screenshot, computed styles on the cards and buttons; fix before committing). **Step 5: Commit** `feat(packages): owner catalogue and form`.

---

### Task 11: Owner screens: sold packages, detail, sell flow

**Files:** Create `app/(owner)/packages-sold.tsx` (or a segment on `packages.tsx`: "Catálogo | Vendidos"), `app/(owner)/package-detail.tsx`, `app/(owner)/package-sell.tsx`, `src/features/packages/SoldPackageCard.tsx`, `src/features/packages/PackageProgress.tsx`, `src/features/packages/EndPackageDialog.tsx`; modify `app/(owner)/_layout.tsx`, locales, tests.

- [ ] **Step 1: Jest tests:** the sold list (customer, package, status badge, "Pago" / "A pagar" badge, no-show count) with the status filter chips (all, active, pending, completed, ended, expired) calling `listCustomerPackages` with the status; the detail shows progress per item (A 1/1, B 0/2), the package's appointments, "Agendar próximo" only while the package is active and has open items, "Marcar como pago" / "Desmarcar pago" (owner) calling `setPackagePaid`, "Encerrar pacote" opening the confirmation pop-up (centered card, X top-right, tap outside closes) that states "os serviços em aberto serão perdidos e os agendamentos futuros cancelados" and only then calls `endPackage`; the sell flow: customer picker (reuse the owner customer search), package picker (`listActivePackages`), then the first booking (service of the package, professional, date and slot via the existing booking components from `appointment-form.tsx`), a summary with the price, and a call to `sellPackage`; "Agendar próximo" reuses the booking steps and calls `bookPackageItem`; every failure shows the mapped error.
- [ ] **Step 2: Run (FAIL). Step 3: Implement.** Reuse the owner booking steps (`src/features/appointments/` booking step components and `get_available_slots` hooks) instead of copying them: extract a shared hook/component from `appointment-form.tsx` only if the existing ones cannot be called with a fixed service (keep that refactor test-covered and in its own commit). **Step 4: browser check** at 390 px. **Step 5: Commit** `feat(packages): sold packages, detail and sell flow for the owner`.

---

### Task 12: Professional: sell and book from the client screen

**Files:** Modify `app/(professional)/clients/[id].tsx`; create `src/features/packages/ClientPackages.tsx`, `app/(professional)/package-sell.tsx`; tests; locales.

- [ ] **Step 1: Jest tests:** the client detail shows "Vender pacote" and the client's packages (status, progress, read-only "Pago"/"A pagar" badge, no paid/end actions), "Agendar próximo" per package; the sell flow runs on the professional's own calendar and calls `sellPackage` with the professional's service; a professional never sees "Marcar como pago" or "Encerrar pacote".
- [ ] **Step 2-5:** run, implement (reuse Task 11's components with a `role` prop), browser check, **Commit** `feat(packages): professionals sell and book packages from the client screen`.

---

### Task 13: Agenda tag and the "Pacote pago?" prompt

**Files:** Modify `src/features/appointments/types.ts`, `owner-api.ts`, `professional-agenda.ts`, `use-appointment-cards.ts`, the agenda card component(s) (`AppointmentCard`/`AgendaCard`), `app/(owner)/agenda.tsx`, `src/features/appointments/ProfessionalAgenda.tsx`; create `src/features/packages/PackagePaidPrompt.tsx`; tests; locales.

- [ ] **Step 1: Jest tests:** an agenda appointment with `package_name` renders a tag with the name in both agendas (and none without); when the owner completes an appointment whose `package_paid` is false and `package_completed_before` is 0, a centered pop-up asks "Pacote pago?" with Sim / Agora não (Sim calls `setPackagePaid(id, true)`); not shown to professionals, not when already paid, not on later completions, not for normal appointments.
- [ ] **Step 2-5:** run, implement, browser check, **Commit** `feat(packages): package tag in the agendas and the "Pacote pago?" prompt`.

---

### Task 14: Revenue screen line and the CSV

**Files:** Modify `src/features/owner-reports/api.ts`, `build.ts`, `app/(owner)/revenue.tsx`, locales, `tests/unit/` (owner report tests), and the CSV export code if present (`rg -l "csv" src app`).

- [ ] **Step 1: Jest tests:** `getShopReport` maps the `packages` block (`packagesCount`, `packagesPaidCents`); `sumShopReport` totals: `grossCents = services gross + packages paid` and a separate `packagesCents`; the revenue screen shows a "Pacotes" stat/row with the paid sum and count in the period and includes it in the revenue tile; the professional chart's centre value matches its items; the CSV (if any) gets the "Pacotes" line.
- [ ] **Step 2-5:** run, implement, browser check, **Commit** `feat(packages): revenue screen and export count paid packages`.

---

### Task 15: Playwright e2e (web)

**Files:** Create `tests/e2e/packages-owner.web.spec.ts`.

- [ ] **Step 1: Spec** (mocked REST like `owner-recurrence-plans.web.spec.ts`): the owner creates a package (name, two services with quantities, price, validity) and sees it listed; sells it to a customer (picker, package, first booking) and the sold list shows it as active and "A pagar"; opens the detail, books the next item, marks it paid, ends it through the confirmation pop-up; a professional's client screen has "Vender pacote" but no paid/end actions. Fake credentials as constants without "password" in the name.
- [ ] **Step 2: Run on the three engines; Step 3: Commit** `test(e2e): owner packages`.

---

### Task 16: Gates and Part A report

- [ ] `npm run typecheck`, `npx eslint app src tests scripts`, `npm test -- --runInBand` (background), `npm run test:db`, the Playwright suite on 3 engines. Fix, rerun, then report to the orchestrator: commits, gate numbers, deviations (the refinements above), what is not verified.

---

## Self-review

- Spec coverage: data model (Tasks 1-2), validity/expiry (4-5), who creates/sells/books/pays/ends (3-5), shares and commission (2, 4), no-show reopening (5, derived counts), revenue (7, 14), notifications (8), screens: catalogue/form (10), sold/detail/sell (11), professional (12), agenda tag and prompt (13), revenue line (14), e2e (15). Customer-side items (request, pending lifecycle, Home card, customer screens, customer notifications on confirmation) are Part B.
- Names: `customer_package_item_id`, `package_item_totals`, `book_package_item`, `sell_package`, `set_package_paid`, `end_package`, `expire_packages`, `list_customer_packages`, `get_customer_package` are used identically across tasks; error codes `P0047` to `P0052` match the constraints section.
