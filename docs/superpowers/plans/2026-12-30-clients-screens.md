# Block 1 Plan — Clients Screens (Parallel Tracks)

Date: 2026-12-30
Spec: `docs/superpowers/specs/2026-12-30-clients-screens-design.md` (approved with corrections)
Execution: **Step 0** first (1 agent, fast merge), then **Tracks A, B, C** in parallel worktrees with zero overlapping files.

## 0. Changes by the orchestrator (they win over the text below)

- **Track C is split in two**, again with no shared file, because it was the bottleneck:
  - **C1, the record:** `src/features/customers/CustomerRecordView.tsx`, `src/features/packages/ClientPackages.tsx`, `app/(owner)/customer-detail.tsx`,
    `app/(professional)/clients/[id].tsx`, `tests/unit/customer-record-view.test.ts` (tasks C.1 to C.4).
  - **C2, the owner's other screens:** `app/(owner)/customers.tsx`, `customer-form.tsx`, `agenda.tsx`, `appointment-form.tsx`, `package-sell.tsx`,
    `src/features/appointments/ProfessionalAgenda.tsx`, `tests/e2e/owner-customers.web.spec.ts`, `tests/e2e/owner-agenda.web.spec.ts`,
    `tests/unit/post-save-confirmations.test.ts`, and a new unit test for the presets and the list (tasks C.5 to C.8).
- **Step 0 also:** `tabs.clients` EN becomes "Customers"; new key `customers.notFound` (pt "Cliente não encontrado.", en "Customer not found.",
  es "Cliente no encontrado."), used by both records.
- **Commands:** the agents run `npx tsc --noEmit`, `npx eslint .`, `npx jest`; only track A uses `scratch-db.sh`. Never `npm run test:db`.
  The orchestrator runs Playwright, commits and merges. Old keys left without a user are removed at the integration.

## 1. Contracts (shared across all tracks)

### 1.1 RPC `public.get_owner_customer(target_customer_id uuid) returns jsonb`
- Security: `language plpgsql stable security definer set search_path = pg_catalog, public, pg_temp`. `revoke all ... from public, anon; grant execute ... to authenticated;`.
- Auth: look up `cust` in `public.customers where id = target_customer_id`. Require `auth.uid() is not null` and `public.is_shop_owner(cust.shop_id)` (primary owner + partners). Otherwise raise `errcode = 'P0007', message = 'CUSTOMER_UNAVAILABLE'`.
- Privacy: never queries `professional_customer_notes`, `profiles`, or `auth.users`.
- Exact JSON shape (never contains `note`):
```json
{
  "customer": { "id": "uuid", "full_name": "string", "phone": "string|null", "email": "string|null", "has_account": "bool", "avatar_path": "string|null", "active": "bool", "archived_at": "ISO|null", "confirmed_at": "ISO|null", "anonymized_at": "ISO|null" },
  "stats": { "visits": "int", "cancelled": "int", "no_show": "int", "last_visit_at": "ISO|null", "next_visit_at": "ISO|null", "favorite_service": "string|null" },
  "history": [{ "id": "uuid", "starts_at": "ISO", "service_name": "string", "status": "scheduled|confirmed|completed|cancelled|no_show", "professional_name": "string" }]
}
```
- `history`: all professionals in `cust.shop_id`, ordered `starts_at desc, id desc`, `limit 20`, `'[]'::jsonb` when empty.
- Deleted professionals: same migration updates existing `'Barbeiro removido'` rows in `public.professionals` to `'Profissional removido'` and replaces `public.prepare_account_deletion()` (latest in `0117_customer_links.sql:1536`) changing only that string.

### 1.2 TypeScript types and signatures
```ts
// src/features/customers/types.ts: add anonymizedAt?: string | null (Customer), anonymized_at?: string | null (CustomerRow).
// src/features/clients/api.ts:
export type OwnerClientDetail = {
  customer: { active: boolean; anonymizedAt: string | null; archivedAt: string | null; avatarPath?: string; confirmedAt: string | null; email: string | null; fullName: string; hasAccount: boolean; id: string; phone: string | null };
  history: Array<{ id: string; professionalName: string; serviceName: string; startsAt: string; status: ClientDetail["history"][number]["status"] }>;
  stats: ClientDetail["stats"];
};
export async function getOwnerClient(supabase: Rpc, customerId: string): Promise<OwnerClientDetail>;

// src/features/packages/ClientPackages.tsx:
export function ClientPackages(props: { canSell?: boolean; customerId: string; detailPath?: string; sellPath?: string }): JSX.Element;
// defaults: canSell=true, detailPath="/professional-package-detail", sellPath="/professional-package-sell".

// src/features/customers/CustomerRecordView.tsx:
export function CustomerRecordView(props: {
  bookHref?: Href;          // omit when archived/anonymized
  customer: (ClientDetail["customer"] & { active?: boolean; anonymizedAt?: string | null }) | null;
  error?: unknown;          // network error -> ErrorRetry (P0007 -> EmptyState "not found")
  history: Array<ClientDetail["history"][number] & { professionalName?: string }>;
  isLoading: boolean;
  noteSlot?: ReactNode;     // pro only; owner passes undefined
  onRetry?: () => void;
  ownerActions?: ReactNode; // owner Edit + Activate/Deactivate + ConfirmDialog
  packageLinks: { canSell: boolean; detailPath: string; sellPath: string };
  role: "owner" | "professional";
  stats: ClientDetail["stats"] | null;
}): JSX.Element;
```

### 1.3 Routes, params, `parents.ts`, `_layout.tsx`
- `app/(owner)/customer-detail.tsx` → `/customer-detail?id=<uuid>` (add `"customer-detail"` to `MANAGE_SCREENS` in `app/(owner)/_layout.tsx`).
- `app/(professional)/clients/new.tsx` → `/clients/new` (no query params; prefill strictly in memory via `new-customer-prefill.ts`).
- `app/(owner)/customer-form.tsx` → optional `?id=<uuid>&from=detail`.
- `app/(owner)/appointment-form.tsx` → optional `?customerId=<uuid>`.
- `app/(owner)/package-sell.tsx` → optional `?customerId=<uuid>`.
- `src/lib/navigation/parents.ts`:
  - `"/customer-detail": "/customers"`
  - `"/customer-form": (p) => (text(p.from) === "detail" && text(p.id) ? \`/customer-detail?id=${text(p.id)}\` : "/customers")`
  - `"/clients/new": "/clients"`

### 1.4 i18n keys (`pt.ts`, `en.ts`, `es.ts` — all updated in Step 0)
| Key | pt | en | es |
| --- | --- | --- | --- |
| `customers.title` | Clientes | Customers | Clientes |
| `customers.searchLabel` | Buscar clientes | Search customers | Buscar clientes |
| `customers.add` | Novo cliente | New customer | Nuevo cliente |
| `customers.empty` | Nenhum cliente cadastrado ainda. | No customers yet. | Aún no hay clientes. |
| `customers.removed` | (removido) | (removed) | (eliminado) |
| `customers.deactivateTitle` / `activateTitle` | Desativar cliente? / Reativar cliente? | Deactivate customer? / Reactivate customer? | ¿Desactivar cliente? / ¿Reactivar cliente? |
| `customers.deactivateBody` | Ele deixa de aparecer para novos agendamentos. O histórico fica salvo. | They will no longer appear for new bookings. History is kept. | Dejará de aparecer para nuevas citas. El historial se conserva. |
| `customers.activateBody` | Ele volta a aparecer para novos agendamentos. | They will appear again for new bookings. | Volverá a aparecer para nuevas citas. |
| `customers.noEmailHint` | Sem e-mail, o cliente só vê os agendamentos no app se a conta dele tiver o mesmo celular. | Without an e-mail, the customer only sees the appointments in the app if their account has the same phone number. | Sin correo electrónico, el cliente solo ve las citas en la app si su cuenta tiene el mismo teléfono. |
| `professional.clients.title` | Clientes | Customers | Clientes |
| `professional.clients.searchLabel` | Buscar clientes | Search customers | Buscar clientes |
| `professional.clients.*` (EN) | — | Replace `client`/`Client` with `customer`/`Customer` | — |
| `packages.clientTitle` / `clientEmpty` | Pacotes do cliente / Nenhum pacote vendido para este cliente. | Customer packages / No packages sold to this customer yet. | Paquetes del cliente / Ningún paquete vendido a este cliente. |
| `professional.agenda.bookEmail` | E-mail (opcional) | Email (optional) | Correo electrónico (opcional) |
| `errors.codes.CUSTOMER_EMAIL_INVALID` | Informe um e-mail válido ou deixe em branco. | Enter a valid email or leave it blank. | Introduce un correo válido o déjalo en blanco. |

(`owner.customers.title` EN becomes `"Customers"`; `owner.customers.noEmailHint` stays identical to `customers.noEmailHint` so `zenc-links-staff.test.ts` stays green in Step 0.)

### 1.5 testIDs
- Pro list: `client-search`, `clients-filter-all`, `clients-filter-lapsed`, `client-row-<id>`, `fab-add`, `clients-retry`.
- Pro new screen: `client-new-phone`, `client-new-name`, `client-new-email`, `client-new-customer-continue`, `client-new-shared-phone`, `back`.
- Owner list: `customer-search`, `owner-customer-<id>`, `fab-add`, `customers-retry`, `customers-empty`.
- Record view: `customer-photo`, `link-warning`, `link-mark`, `client-whatsapp`, `client-call`, `client-book`, `client-packages`, `client-sell-package`, `client-stat-visits`, `client-stat-cancelled`, `client-stat-noshow`, `client-stat-favorite`, `client-history`, `client-history-scroll`, `client-history-pro-<apptId>`, `client-not-found`, `client-retry`.
- Owner record actions: `customer-edit`, `customer-toggle`. Pro note: `client-note`, `client-note-save`.

## 2. Step 0 (one agent, green before fanning out)
Files: `src/i18n/locales/{pt,en,es}.ts`, `src/features/customers/types.ts`, `src/features/customers/api.ts`, `src/features/clients/api.ts`, `app/(owner)/_layout.tsx`, `src/lib/navigation/parents.ts`, `tests/unit/route-parents.test.ts`, plus empty stubs (return `null`, no hardcoded text) at `app/(owner)/customer-detail.tsx` and `app/(professional)/clients/new.tsx` so `route-parents-coverage.test.ts` stays green.
Proof: `npm run typecheck && npm run lint && npm test -- --runInBand`.

## 3. Parallel Tracks (zero shared files)

### Track A — Database (`0123` + pgTAP `112` + `084`)
- **Create/edit:** `supabase/migrations/0123_owner_customer_detail.sql` (new), `supabase/tests/112_owner_customer_detail.sql` (new), `supabase/tests/084_account_deletion_both_sides.sql` (line 47).
- **Read only:** `0117_customer_links.sql:1485-1540`, `0118_staff_field.sql:593-648`, `0101_shop_members.sql:51-54`, `0089_package_reads.sql:11-15`, `0010_appointments_core.sql:64`.
- **Tasks:**
  1. Write `112_owner_customer_detail.sql` testing: owner & partner get all-pro stats + history (limit 20, newest first, `professional_name`), `active`/`archived_at`/`anonymized_at`, **no `note` key** even with a saved note; unconfirmed account never leaks real name (`avatar_path = null`); archived/anonymized readable by owner; other owner/pro/customer get `P0007`; `anon` denied; deleted pro becomes `'Profissional removido'`. Update `084_account_deletion_both_sides.sql:47`.
  2. Write `0123_owner_customer_detail.sql`: `get_owner_customer` (§1.1), rename `'Barbeiro removido'` rows, update `prepare_account_deletion()` from `0117`.
  3. Proof: `npm run test:db`.
- **Must not touch:** `app/`, `src/`, `tests/`.

### Track B — Professional list + `clients/new` + `NewCustomerForm` hint
- **Create/edit:** `app/(professional)/clients/index.tsx`, `app/(professional)/clients/new.tsx` (replaces stub), `src/features/customers/NewCustomerForm.tsx`, `tests/unit/customer-search-prefill.test.ts`, `tests/unit/staff-customer-field.test.ts`, `tests/unit/professional-book-customer-step.test.ts`, `tests/e2e/professional-clients.web.spec.ts`, `tests/e2e/professional-booking.web.spec.ts`.
- **Read only:** `src/features/customers/new-customer-prefill.ts`, `app/(owner)/customers.tsx`, `app/(owner)/customer-form.tsx`.
- **Tasks:**
  1. Update `customer-search-prefill.test.ts:106-144` and `staff-customer-field.test.ts:368-370` for `fab-add` → `/clients/new` and in-memory prefill/clear.
  2. Update `clients/index.tsx`: remove inline form & top button; `SearchInput` on top, `All`/`Lapsed` filter below, `ErrorRetry` (`clients-retry`), `paddingBottom: 96`, `FabAdd` calling `setNewCustomerPrefill` → `/clients/new`; keep search/filter on return; use `customers.title` & `customers.searchLabel`.
  3. Implement `clients/new.tsx`: `ScreenHeader` (`customers.add`, `back`), white `Card` wrapping `NewCustomerForm`, `peekNewCustomerPrefill()` + `queueMicrotask` clear, `Toast` error + shared-phone hint on `isPhoneRefusal`; on save invalidate `["my-clients"]` and `router.replace(\`/clients/${created.id}\`)`.
  4. Update `NewCustomerForm.tsx:67` to `t("customers.noEmailHint")`; update `professional-book-customer-step.test.ts` & `professional-booking.web.spec.ts`.
  5. Update `professional-clients.web.spec.ts` (heading `"Customers"`, `fab-add` → `/clients/new`, no PII in URL, prefill, Back keeps search/filter).
  6. Proof: `npm run typecheck && npm run lint && npm test -- --runInBand`.
- **Must not touch:** `app/(owner)/*`, `app/(professional)/clients/[id].tsx`, `src/features/clients/api.ts`, `src/i18n/locales/*`, `supabase/*`.

### Track C — Shared `CustomerRecordView` + Owner detail/list/links/presets + Pro `[id]`
- **Create/edit:** `src/features/customers/CustomerRecordView.tsx` (new), `src/features/packages/ClientPackages.tsx`, `app/(owner)/customer-detail.tsx` (replaces stub), `app/(professional)/clients/[id].tsx`, `app/(owner)/customers.tsx`, `app/(owner)/customer-form.tsx`, `app/(owner)/agenda.tsx` (line 237), `src/features/appointments/ProfessionalAgenda.tsx` (line 297), `app/(owner)/appointment-form.tsx` (optional `?customerId` + `useFreshOnFocus` key), `app/(owner)/package-sell.tsx` (optional `?customerId` → `fixedCustomer`), `tests/unit/customer-record-view.test.ts` (new), `tests/e2e/owner-customers.web.spec.ts`, `tests/e2e/owner-agenda.web.spec.ts`, `tests/unit/post-save-confirmations.test.ts` (only if edit return changes).
- **Read only:** `src/features/clients/api.ts`, `src/features/customers/api.ts`, `src/features/customers/types.ts`, `src/features/shops/my-shop.ts`, `src/i18n/locales/*`.
- **Tasks:**
  1. Write `tests/unit/customer-record-view.test.ts`: owner mode (pro name, `Edit`, `ConfirmDialog` deactivate, no note), pro mode (note, no owner actions), archived (no Book/Sell), anonymized (read-only), `P0007` → `EmptyState`, network error → `ErrorRetry`.
  2. Build `CustomerRecordView.tsx` (§1.2 + spec §3); extend `ClientPackages.tsx` with `canSell`, `detailPath`, `sellPath`.
  3. Move `app/(professional)/clients/[id].tsx` onto `CustomerRecordView` (`P0007` → `EmptyState`, other error → `ErrorRetry`).
  4. Build `app/(owner)/customer-detail.tsx` keyed by `id`: calls `getOwnerClient`, renders `CustomerRecordView` with `Edit` (`from=detail`) and `Deactivate`/`Activate` (`ConfirmDialog`), hides actions per archived/anonymized rules, never renders note.
  5. Update `app/(owner)/customers.tsx`: whole card opens `/customer-detail?id=...`; remove inline Edit/Deactivate; add `ErrorRetry`, `customers.empty`, `(removed)` badge; use `customers.title` & `customers.searchLabel`.
  6. Update `app/(owner)/customer-form.tsx`: `from=detail` edit returns to `/customer-detail?id=...`; read-only if `anonymizedAt`; use `customers.noEmailHint` & `ErrorRetry`.
  7. Wire links/presets: `agenda.tsx:237` and `ProfessionalAgenda.tsx:297` (`mode === "owner"`) open `/customer-detail?id=...`; `appointment-form.tsx` reads optional `?customerId` (keyed `${generation}-${customerId ?? ""}`, starts at `"service"`); `package-sell.tsx` reads optional `?customerId` → `fixedCustomer`.
  8. Update `owner-customers.web.spec.ts` (row → detail, edit/deactivate w/ `ConfirmDialog`, anonymized read-only, no note) and `owner-agenda.web.spec.ts:158`.
  9. Proof: `npm run typecheck && npm run lint && npm test -- --runInBand`.
- **Must not touch:** `app/(professional)/clients/index.tsx`, `app/(professional)/clients/new.tsx`, `src/features/customers/NewCustomerForm.tsx`, `src/i18n/locales/*`, `supabase/*`.

*Why `clients/[id].tsx` is in Track C:* keeping `CustomerRecordView` and both callers in one track prevents prop drift across parallel branches.

## 4. Existing Tests Changing

| File | Track | Lines | New assertion |
| --- | --- | --- | --- |
| `supabase/tests/084_account_deletion_both_sides.sql` | A | 47 | `'Profissional removido'` |
| `tests/unit/route-parents.test.ts` | Step 0 | +3 | `/customer-detail`, `/clients/new`, `/customer-form?from=detail&id=x` |
| `tests/unit/customer-search-prefill.test.ts` | B | 106–144 | `fab-add` → `/clients/new`, in-memory prefill & clear |
| `tests/unit/staff-customer-field.test.ts` | B | 368–370 | mounts `clients/new.tsx` |
| `tests/unit/professional-book-customer-step.test.ts` | B | 25–29 | `customers.noEmailHint` |
| `tests/e2e/professional-clients.web.spec.ts` | B | 64, 235–236 | heading `"Customers"`, `fab-add` → `/clients/new`, no PII in URL |
| `tests/e2e/professional-booking.web.spec.ts` | B | 92 | shared hint visible |
| `tests/e2e/owner-customers.web.spec.ts` | C | 125–137 | row → `/customer-detail?id=...`, edit/deactivate w/ `ConfirmDialog` |
| `tests/e2e/owner-agenda.web.spec.ts` | C | 158 | URL matches `/customer-detail\?id=/` |

## 5. Integration
1. Merge **Step 0** to base; confirm green.
2. Run **Tracks A, B, C** in parallel worktrees.
3. Merge order: **A** → **B** → **C** (zero file overlap; DB contract lands first).
4. **Only works after merge:** owner detail calling real `get_owner_customer`, deleted pros showing `'Profissional removido'` in owner history, and pro `clients/new.tsx` saving into refactored `clients/[id].tsx`.
5. Run on merged branch: `npm run verify` (`typecheck`, `lint`, `test -- --runInBand`, `test:e2e:runner`, `test:db`) and `npm run test:e2e:web` (`professional-clients`, `owner-customers`, `owner-agenda`, `owner-own-agenda`).
6. Execute spec §8 manual checklist on phone + PC for both roles.

## 6. Time Estimate
- Parallelizing **saves ~30–40%** wall-clock time vs serial execution.
- **Longest track: Track C** (owns `CustomerRecordView`, both record screens, owner list/form, agenda links, booking/package presets, unit + e2e tests). Tracks A and B are roughly half its size.
