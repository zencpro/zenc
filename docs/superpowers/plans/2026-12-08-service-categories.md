# Service categories Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans, INLINE in the worker session, task by task, no subagents. Steps use checkbox (`- [ ]`) syntax. **Do not start before the orchestrator's go**; apply the user's answers to B1 and B2 first.

**Goal:** The owner organises services into categories, every service list shows them in sections, and the owner sees who does each service.

**Architecture:** One new table plus `services.category_id` (migration 0097). Screens get categories from one query that returns each category with its service ids, so no existing RPC or service query changes shape for grouping. One pure function groups, one tiny component draws headers.

**Tech Stack:** Postgres 17/pgTAP (Supabase), Expo Router + React Native, react-query, i18next (pt/en/es), Jest + RNTL 14, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-08-service-categories-design.md`

## Global Constraints

- Branch `feat-service-categories`. Before Task 1: block A should be in main; `git rebase origin/main` (docs only so far).
- Migration **0097**, pgTAP **080**. Apply with `npx supabase migration up`; never `db reset`. If the local database has versions this checkout does not, apply with `psql` instead and say so.
- One commit per task, red test first, no push. Test constants never contain "password".
- Category name: not blank, at most 40 characters, unique per shop ignoring case and surrounding spaces.
- Floating windows: centred card, X top right, tap outside closes.
- Say "estabelecimento"/"negócio", never "barbearia". Strings in pt, en, es.
- Jest: `await render`, one `QueryClient` per test with `gcTime: 0` for queries and mutations.

---

### Task 1: Database

**Files:**
- Create: `supabase/migrations/0097_service_categories.sql`, `supabase/tests/080_service_categories.sql`

**Interfaces:**
- Produces: table `service_categories (id, shop_id, name, position, created_at)`; `services.category_id uuid null`; `reorder_service_categories(target_shop_id uuid, ordered_ids uuid[]) returns void`.

- [ ] **Step 1: Write 080** (fixtures as `079`/`017`: two shops with owners, a professional and a customer account in shop A) asserting:
  - owner A inserts, renames and deletes; `' cabelo '` after `'Cabelo'` raises `23505`; the same name in shop B is allowed; blank raises `23514`; 41 characters raise `23514`;
  - `anon`, the professional and the customer can select; none can insert (`42501` for anon, RLS refusal `42501` for the others); their `delete` and `update` change 0 rows;
  - owner B cannot change shop A's rows;
  - setting a service's `category_id` to another shop's category raises `23503`;
  - deleting a category keeps the service, with `category_id` null and `shop_id` unchanged;
  - `reorder_service_categories` by owner A writes positions 1..n in the given order; called by owner B with shop A's ids it changes nothing; `anon` gets `42501`.
- [ ] **Step 2:** `npx supabase test db supabase/tests/080_service_categories.sql` — fails (no table).
- [ ] **Step 3: Write 0097:**

```sql
create table public.service_categories (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops (id) on delete restrict,
  name text not null,
  position integer not null default 0,
  created_at timestamptz not null default now(),
  constraint service_categories_name_not_blank check (btrim(name) <> ''),
  constraint service_categories_name_length check (char_length(name) <= 40),
  constraint service_categories_shop_id_id_key unique (shop_id, id)
);
create unique index service_categories_shop_name_key on public.service_categories (shop_id, lower(btrim(name)));

-- The pair keeps a service inside its own shop's categories; deleting a category only empties the column.
alter table public.services add column category_id uuid;
alter table public.services add constraint services_category_fkey
  foreign key (shop_id, category_id) references public.service_categories (shop_id, id) on delete set null (category_id);
create index services_category_idx on public.services (shop_id, category_id);

revoke all on table public.service_categories from anon, authenticated;
grant select on table public.service_categories to anon, authenticated;
grant insert, update, delete on table public.service_categories to authenticated;
alter table public.service_categories enable row level security;

create policy "service_categories_select_all" on public.service_categories for select to anon, authenticated using (true);
create policy "service_categories_insert_owner" on public.service_categories for insert to authenticated with check (public.is_shop_owner(shop_id));
create policy "service_categories_update_owner" on public.service_categories for update to authenticated using (public.is_shop_owner(shop_id)) with check (public.is_shop_owner(shop_id));
create policy "service_categories_delete_owner" on public.service_categories for delete to authenticated using (public.is_shop_owner(shop_id));

create function public.reorder_service_categories(target_shop_id uuid, ordered_ids uuid[])
returns void
language sql
security invoker
set search_path = pg_catalog, public, pg_temp
as $$
  update public.service_categories c set position = o.ord
  from unnest(ordered_ids) with ordinality as o(id, ord)
  where c.id = o.id and c.shop_id = target_shop_id;
$$;
revoke all on function public.reorder_service_categories(uuid, uuid[]) from public, anon;
grant execute on function public.reorder_service_categories(uuid, uuid[]) to authenticated;
```
- [ ] **Step 4:** `npx supabase migration up`; run 080 and the services tests — PASS.
- [ ] **Step 5: Commit** — `feat(db): service categories`

---

### Task 2: Client, grouping and headers

**Files:**
- Create: `src/features/services/categories.ts`, `src/features/services/group-by-category.ts`, `src/features/services/CategorySections.tsx`, `src/features/services/use-service-categories.ts`
- Test: `tests/unit/service-categories.test.ts`
- Modify: locales — `categories.other` "Outros" / "Other" / "Otros"

**Interfaces:**
- Produces:
  - `type ServiceCategory = { id: string; name: string; position: number; serviceIds: string[] }`
  - `listServiceCategories(supabase, shopId): Promise<ServiceCategory[]>`, `createServiceCategory(supabase, { name, position, shopId }): Promise<string /* id */>`, `renameServiceCategory(supabase, id, name)`, `deleteServiceCategory(supabase, id)`, `reorderServiceCategories(supabase, shopId, ids)` — all throw the PostgREST error as is (the screen reads `code === "23505"`)
  - `type CategoryGroup<T> = { items: T[]; key: string; title: string | null }`, `groupByCategory<T>(items, serviceIdOf, categories, otherTitle): CategoryGroup<T>[]`
  - `CategorySections<T>({ groups, children }: { groups: CategoryGroup<T>[]; children: (items: T[], key: string) => ReactNode })`
  - `useServiceCategories(shopId: string | null | undefined)` — react-query, key `["service-categories", shopId]`

- [ ] **Step 1: Failing tests:**

```ts
const cat = (id: string, serviceIds: string[]) => ({ id, name: id.toUpperCase(), position: 0, serviceIds });
const group = (items: string[], categories = [cat("a", ["s2"]), cat("b", ["s3", "s1"]), cat("empty", [])]) =>
  groupByCategory(items, (id) => id, categories, "Outros").map((g) => [g.title, g.items]);

it("follows the categories' order, keeps the list's order inside, and puts the rest last", () => {
  expect(group(["s1", "s2", "s3", "s4"])).toEqual([["A", ["s2"]], ["B", ["s1", "s3"]], ["Outros", ["s4"]]]);
});
it("has no header when the shop has no categories", () => {
  expect(group(["s1", "s2"], [])).toEqual([[null, ["s1", "s2"]]]);
});
it("has no header when nothing in this list is categorised", () => {
  expect(group(["s9"])).toEqual([[null, ["s9"]]]);
});
```
  plus, with the recording fake of `services-api.test.ts`: `listServiceCategories` selects `"id, name, position, services(id)"`, filters by shop, orders by `position` then `name`, and maps `services: [{ id }]` to `serviceIds`; `reorderServiceCategories` calls `rpc("reorder_service_categories", { ordered_ids, target_shop_id })`.
- [ ] **Step 2: Run, fail.**
- [ ] **Step 3: Implement:**

```ts
export function groupByCategory<T>(items: T[], serviceIdOf: (item: T) => string, categories: ServiceCategory[], otherTitle: string): CategoryGroup<T>[] {
  const groups = categories
    .map((category) => ({ items: items.filter((item) => category.serviceIds.includes(serviceIdOf(item))), key: category.id, title: category.name as string | null }))
    .filter((group) => group.items.length > 0);
  // Nothing categorised here (or no categories): the list as it was, with no header.
  if (groups.length === 0) return [{ items, key: "all", title: null }];
  const grouped = new Set(groups.flatMap((group) => group.items));
  const rest = items.filter((item) => !grouped.has(item));

  return rest.length > 0 ? [...groups, { items: rest, key: "other", title: otherTitle }] : groups;
}
```

```tsx
export function CategorySections<T>({ children, groups }: { children: (items: T[], key: string) => ReactNode; groups: CategoryGroup<T>[] }) {
  return (
    <>
      {groups.map((group) => (
        <Fragment key={group.key}>
          {group.title ? <Text accessibilityRole="header" className="text-sm font-sans-semibold uppercase text-neutral-600" testID={`category-${group.key}`}>{group.title}</Text> : null}
          {children(group.items, group.key)}
        </Fragment>
      ))}
    </>
  );
}
```
  `useServiceCategories`: `useQuery({ enabled: Boolean(shopId), queryFn: () => listServiceCategories(supabase, shopId ?? ""), queryKey: ["service-categories", shopId] })`. Callers use `categories.data ?? []`, so an error means "ungrouped".
- [ ] **Step 4: PASS.** Verify the embed against the local stack once (`curl` the REST URL as the app would): PostgREST must resolve `services(id)` through the two-column key.
- [ ] **Step 5: Commit** — `feat(services): categories client and grouping`

---

### Task 3: Category management screen

**Files:**
- Create: `app/(owner)/service-categories.tsx`
- Modify: `app/(owner)/services.tsx` (button `services-categories` under the header → `router.push("/service-categories")`), `app/(owner)/_layout.tsx` (`MANAGE_SCREENS`), `src/lib/navigation/parents.ts` (`"/service-categories": "/services"`), locales (`owner.categories.*`)
- Test: `tests/unit/owner-service-categories.test.ts`; extend `tests/unit/route-parents.test.ts`

Strings (pt / en / es): `button` Categorias / Categories / Categorías; `title` same as button; `name` "Nome da categoria" / "Category name" / "Nombre de la categoría"; `add` "Adicionar" / "Add" / "Añadir"; `rename` "Renomear" / "Rename" / "Renombrar"; `remove` "Excluir" / "Delete" / "Eliminar"; `up` "Subir {{name}}" / "Move {{name}} up" / "Subir {{name}}"; `down` "Descer {{name}}" / "Move {{name}} down" / "Bajar {{name}}"; `count_one` "{{count}} serviço", `count_other` "{{count}} serviços"; `deleteTitle` "Excluir {{name}}?"; `deleteBody_zero` "Nenhum serviço usa esta categoria.", `deleteBody_one` "{{count}} serviço vai para Outros.", `deleteBody_other` "{{count}} serviços vão para Outros."; `nameTaken` "Já existe uma categoria com esse nome."; `empty` "Nenhuma categoria ainda."; `saveError` "Não foi possível salvar a categoria."; `save` "Salvar"; with the matching en/es.

testIDs: `category-new-name`, `category-add`, `category-row-<id>`, `category-up-<id>`, `category-down-<id>`, `category-rename-<id>`, `category-delete-<id>`, `category-rename` (window), `category-rename-name`, `category-rename-save`, `category-rename-close`, `category-rename-backdrop`.

- [ ] **Step 1: Failing tests** (mock `features/services/categories`, `use-owner-shop-id`): rows in the given order with counts; adding sends `{ name: "Barba", position: <last + 1>, shopId }` and clears the field; a `{ code: "23505" }` rejection shows `nameTaken`; rename pre-fills, saves and closes; the X and the backdrop close without saving; delete shows the zero/one/many text and calls `deleteServiceCategory` only on confirm; ↓ on the first sends `[second, first, third]`; no ↑ on the first, no ↓ on the last; the add button is disabled for a blank name.
- [ ] **Step 2: Run, fail.**
- [ ] **Step 3: Implement.** The screen is a hidden tab: default export `const { generation } = useFreshOnFocus(); return <Categories key={generation} />`. One `useMutation({ mutationFn: (job: () => Promise<unknown>) => job() })` whose `onSuccess` invalidates `["service-categories"]` and `onError` shows `nameTaken` for `23505`, else `errorMessage(error, t, t("owner.categories.saveError"))`. Move: swap two ids in `categories.map((c) => c.id)` and call `reorderServiceCategories`. Delete: `ConfirmDialog` with `body={t("owner.categories.deleteBody", { count: target.serviceIds.length })}`. Rename window: the markup of `InfoPopup` with an `Input` and a `Button` instead of the body text.
- [ ] **Step 4: PASS**, plus `route-parents`.
- [ ] **Step 5: Commit** — `feat(owner): manage service categories`

---

### Task 4: Category on the service form

**Files:**
- Create: `src/features/services/CategoryPicker.tsx`
- Modify: `src/features/services/types.ts` (`Service.categoryId: string | null`, `ServiceInput.categoryId?: string | null`, `ServiceRow.category_id?: string | null`), `api.ts` (`category_id` in `serviceColumns`, in `toService` as `row.category_id ?? null`, in insert and update), `validation.ts` (`categoryId: z.string().guid().nullable().default(null)`, returned by `parseServiceInput`), `app/(owner)/service-form.tsx`, locales (`owner.categories.field` "Categoria"; `none` "Sem categoria"; `newName` "Nova categoria"; `create` "Criar")
- Test: `tests/unit/service-category-picker.test.ts`; update `tests/unit/services-api.test.ts` expectations

**Interfaces:**
- Produces: `CategoryPicker({ onChange, shopId, value }: { onChange: (id: string | null) => void; shopId: string; value: string | null })` — the field (testID `service-category`) and its window (`category-picker`, `-close`, `-backdrop`, `category-picker-new-name`, `category-picker-create`; options through `RadioBlock` with keys `none` and the ids).

- [ ] **Step 1: Failing tests:** the field shows "Sem categoria" or the current name; choosing one calls `onChange` and closes; "Criar" creates with `position` = last + 1, calls `onChange` with the new id and closes; a duplicate shows `nameTaken` and stays open; X and backdrop close. In `services-api`: create and update send `category_id`, rows map to `categoryId`. In `service-form-error.test.ts` style: saving an edited service sends its category.
- [ ] **Step 2: Run, fail.**
- [ ] **Step 3: Implement.** Form state `categoryId`, set in the existing `useEffect` from `service.categoryId`, sent in the payload; `<CategoryPicker …/>` after the name field. After creating inside the picker, invalidate `["service-categories"]`; after saving a service, invalidate it too (counts).
- [ ] **Step 4: PASS.**
- [ ] **Step 5: Commit** — `feat(owner): choose a service's category`

---

### Task 5: Owner Serviços — sections and "Feito por"

**Files:**
- Create: `src/features/services/offered-by.ts`
- Modify: `app/(owner)/services.tsx`, locales (`owner.services.doneBy` "Feito por: {{names}}" / "Done by: {{names}}" / "Lo hace: {{names}}"; `noOne` "Nenhum profissional faz este serviço" / "No professional does this service" / "Ningún profesional hace este servicio")
- Test: `tests/unit/owner-services-screen.test.ts`

**Interfaces:**
- Produces: `offeredBy<P extends { id: string }>(serviceId: string, professionals: P[], assignments: ProfessionalService[]): P[]` — `professionals` filtered to those with an assignment for the service that is `active`.

- [ ] **Step 1: Failing tests:** two active assignments → "Feito por: Ana, João" and two avatars; an inactive assignment does not count, even for a standard service; none → the warning (testID `service-no-one-<id>`); an archived service shows neither; categories draw headers in order with "Outros" last.
- [ ] **Step 2: Run, fail.**
- [ ] **Step 3: Implement:** `offeredBy` is `professionals.filter((p) => assignments.some((a) => a.active && a.serviceId === serviceId && a.professionalId === p.id))` (`useOwnerServiceCatalog` already keeps only active professionals). Card: a row of `<Avatar name={p.name} size={20} uri={p.avatarUrl} />` and the text; warning in `text-sm font-sans-semibold text-danger-500`. Wrap the existing `map` in `CategorySections` over `groupByCategory(services, (s) => s.id, categories, t("categories.other"))`.
- [ ] **Step 4: PASS.**
- [ ] **Step 5: Commit** — `feat(owner): who does each service`

---

### Task 6: Professional profile — Oferece / Não oferece

**Files:**
- Modify: `src/features/professionals/owner/ProfessionalServicesEditor.tsx`, locales (`owner.professionals.offers` "Oferece" / "Offers" / "Ofrece"; `doesNotOffer` "Não oferece" / "Does not offer" / "No ofrece"; `offersNothing` "Ainda não oferece nenhum serviço." / "Does not offer any service yet." / "Todavía no ofrece ningún servicio.")
- Test: `tests/unit/professional-services-editor.test.ts`

- [ ] **Step 1: Failing tests:** offered services appear under "Oferece" with "min · price" (override applied), the rest under "Não oferece" with "Oferecer"; an inactive assignment is in "Não oferece"; nothing offered shows `offersNothing`; everything offered hides "Não oferece"; category headers inside each part; assign / unassign / override still call the same functions with the same arguments.
- [ ] **Step 2: Run, fail.**
- [ ] **Step 3: Implement:** keep the card renderer as a local function `card(service)`; split `services` by `assignment?.active`; render each part as a `View` (testIDs `professional-offers`, `professional-not-offers`) with its heading and `CategorySections`.
- [ ] **Step 4: PASS**, plus the existing profile tests.
- [ ] **Step 5: Commit** — `feat(owner): what a professional does and does not offer`

---

### Task 7: The three booking service steps

**Files:**
- Modify: `app/(customer)/(tabs)/book/service.tsx`, `src/features/services/use-professional-services.ts` (add `service_id` to the select and `serviceId` to `ProfessionalServiceOption`), `app/(owner)/appointment-form.tsx`, `src/features/appointments/professional-book/ProfessionalBookFlow.tsx`
- Test: `tests/unit/booking-category-sections.test.ts`; extend `tests/unit/owner-appointment-form-steps.test.ts`, `tests/unit/professional-book-flow.screen.test.ts`

- [ ] **Step 1: Failing tests**, one per flow: with categories mocked, the headers appear in order, "Outros" last, and picking a service in the second section advances as before. Existing tests (no categories) stay untouched.
- [ ] **Step 2: Run, fail.**
- [ ] **Step 3: Implement** with `useServiceCategories` — shop id: customer `useBookingShopId()`, owner `shopId`, staff `professional.data?.shopId` — and, in each, e.g.:

```tsx
<CategorySections groups={groupByCategory(serviceOptions, (option) => option.id, categories.data ?? [], t("categories.other"))}>
  {(options, key) => <RadioBlock items={options.map(toItem)} testID={key === "all" ? "owner-service-list" : `owner-service-list-${key}`} />}
</CategorySections>
```
  Staff: `serviceIdOf = (option) => option.serviceId`, testID `professional-book-services`. Customer: group `services.data` by `serviceId`, rendering the same `ServiceCard`s.
- [ ] **Step 4: PASS.**
- [ ] **Step 5: Commit** — `feat(booking): services by category`

---

### Task 8: the other pickers (B1, approved)

**Files:**
- Modify: `app/(professional)/my-profile/services.tsx` (shop id from `getMyProfessionalProfile`, key `["my-professional-profile", profile?.userId]`), `app/(owner)/package-form.tsx`, `app/(owner)/recurrence-plan-form.tsx`
- Test: `tests/unit/service-pickers-categories.test.ts`

- [ ] **Step 1: Failing tests:** headers in each of the three, and the toggle, checkbox and radio still work.
- [ ] **Step 2: Run, fail.**
- [ ] **Step 3: Implement** with the same `CategorySections`; in the package form each group gets its own bordered box (the existing `View` moves inside the render function, `testID` `package-services` only for the `all` group).
- [ ] **Step 4: PASS.**
- [ ] **Step 5: Commit** — `feat: categories in the remaining service pickers`

---

### Task 9: Playwright

**Files:**
- Modify: `tests/e2e/owner-services.web.spec.ts`, `tests/e2e/booking.web.spec.ts`

- [ ] **Step 1:** Owner: with `/service_categories` mocked (GET returns what was POSTed), open Serviços → "Categories", create "Beard", back, edit a service, pick "Beard", save — the PATCH carries `category_id`; the list shows the header and "Done by: Ana Professional".
- [ ] **Step 2:** Customer: with a category holding one of the professional's services, the service step shows its header and "Other", and the booking finishes.
- [ ] **Step 3:** Full suite (Gates). Fix only specs that assert the old layout.
- [ ] **Step 4: Commit** — `test(e2e): service categories`

---

## Gates (after the last commit)

```bash
npx tsc --noEmit
npx eslint .
npx jest
```
- `npm run test:db` compared exactly (file and test numbers) with main's test files on the same database; only 080 is new. A clean scratch database as in block A: only the known 014, 019, 050, 065, 070.
- Playwright via static export, `.env.local` moved aside and restored: `CI=1 npm run e2e:export`, `node scripts/serve-web-static.mjs .e2e-dist 4173`, `npx playwright test`; delete `.e2e-dist`.
- Phone only (the user): the two windows with the keyboard open, on Android.

## Self-review

- Spec coverage: §1 T1; §2 T3; §3 T4; §4 T2, T5, T7, T8; §5 T6; §6 T5; tests T1–T9; "What stays ungrouped" needs no task.
- Names: `ServiceCategory`, `listServiceCategories`, `useServiceCategories`, `groupByCategory`, `CategorySections`, `CategoryPicker`, `offeredBy`, `reorderServiceCategories` / `reorder_service_categories`.
- B1 only adds or drops T8. B2 is one line in `groupByCategory` and one test.

## Revision 2026-12-08: multi-category

Spec: the section of the same name. TDD, inline, on `feat-service-categories`.

- [ ] pgTAP 080: replace the `category_id` cases with the link table (who reads and writes, both ends in one shop, unique, cascade from service and category, `set_service_categories`). Rewrite `0097_service_categories.sql`; patch the local database by hand (copy `category_id` into links before dropping the column).
- [ ] `categories.ts`: list through `service_category_links(service_id)`; `setServiceCategories`. `Service.categoryId` goes away.
- [ ] `group-by-category.ts`: `once` option for management lists; `categoryNames(categories, serviceId)` for tags; `CategoryTags`.
- [ ] `CategoryPicker` multi-select (`RadioBlock multiple`); service form saves the links.
- [ ] Management lists: `once` + tags. Booking lists stay as they are (they already list per category).
- [ ] Delete text with both counts.
- [ ] Playwright: both sections in customer booking; once with two tags on Serviços.
- [ ] Gates; merge into `feat-fixed-salary` and run its gates.

