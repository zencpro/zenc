# Search field and people search plan

Spec: [2026-12-29-search-field-design.md](../specs/2026-12-29-search-field-design.md).
Order: SQL -> shared TS helper -> `SearchInput` -> four call sites -> e2e specs -> checks.

## Task 1: Scratch DB baseline

- Files: none (uses `.claude/skills/antigravity-worker/scratch-db.sh`).
- Change: copy dev DB to `zenc_scratch` with `reset`.
- Check: run full pgTAP suite (`test`) and record any baseline failing files.

## Task 2: SQL helpers and RPC updates (0122 + pgTAP 111)

- Files:
  - `supabase/tests/111_people_search.sql` (new)
  - `supabase/migrations/0122_people_search.sql` (new, append-only)
- Failing test first: write `111_people_search.sql` with the shared case table (including 1-letter word-start exception `"ana s"` vs `"Susana"` / `"Ana Souza"` / `"Mariana Silva"`, accents, reversed words, hyphens, apostrophes, digits in names, mixed letters+digits, e-mail unsplit, masked/`+55` phone, `<3` digits, literal `%`/`_`/`\`, spaces-only), helper permission checks (`42501`), and role checks (`P0008`/`P0019`). Run `scratch-db.sh test supabase/tests/111_people_search.sql` and confirm it fails.
- Change: copy current `public.search_shop_customers` (from `0118_staff_field.sql`, `set search_path to ''`) and `public.list_my_customers` (from `0037_professional_clients.sql`, `set search_path = pg_catalog, public, pg_temp`) into `0122_people_search.sql`. Add `public.normalize_search_text(text)` and `public.people_name_matches(text, text)` (`stable`, `set search_path to ''`, revoked from `public`, `anon`, `authenticated`). Change only the name, e-mail, and phone conditions in both RPCs. Re-state grants.
- Check:
  - `scratch-db.sh up`
  - `scratch-db.sh test` (full suite) and compare failing files against Task 1 baseline.
  - Benchmark both RPCs against 5,000 customers in one shop inside a `begin ... rollback` SQL file via `scratch-db.sh file`.

## Task 3: Shared TS text helper and `matchesCustomerQuery`

- Files:
  - `tests/unit/people-search.test.ts` (new)
  - `src/lib/text/normalize.ts` (new)
  - `src/features/hub/search.ts` (re-export `normalizeText`)
  - `src/features/customers/match-customer.ts` (new)
- Failing test first: write `tests/unit/people-search.test.ts` copying the exact case table from `111_people_search.sql`, testing `normalizeText` (from both paths), `foldLiteralText`, and `matchesCustomerQuery`. Run `npx jest tests/unit/people-search.test.ts` and confirm it fails.
- Change: move `normalizeText` verbatim to `src/lib/text/normalize.ts` and add `foldLiteralText`; import and re-export `normalizeText` from `src/features/hub/search.ts`; implement `matchesCustomerQuery` reusing `normalizeText`, `foldLiteralText`, and `normalizeBrPhone` (`src/features/account/phone.ts`).
- Check: `npx jest tests/unit/people-search.test.ts tests/unit/hub-search.test.ts`.

## Task 4: Upgrade `SearchInput` to the hub's pill box

- Files:
  - `tests/unit/search-input.test.ts` (new)
  - `src/components/ui/SearchInput.tsx`
- Failing test first: test rounded pill focus class (`border-primary-400`), `min-w-0 flex-1`, web `outlineStyle: "none"`, `Search` vs `ChevronLeft` (`onBack`), X visibility and clear, `showLabel` default `false` vs `true`, `accessibilityLabel` always set, and default/override `boxTestID`/`clearTestID`/`backTestID`. Run `npx jest tests/unit/search-input.test.ts` and confirm it fails.
- Change: replace `<Input>` inside `SearchInput` with the hub's rounded pill row (`border-[1.5px]`, `min-h-[44px]`, `min-w-0 flex-1`, `autoCapitalize="none"`, `autoCorrect={false}`, `returnKeyType="search"`, `hitSlop={8}` on icons, `outlineStyle: "none"` on web). Keep `testID` on `TextInput` and never unmount it.
- Check: `npx jest tests/unit/search-input.test.ts`.

## Task 5: Translations and four call sites

- Files:
  - `src/i18n/locales/pt.ts`, `src/i18n/locales/en.ts`, `src/i18n/locales/es.ts`
  - `src/features/hub/HubScreen.tsx`
  - `app/(owner)/customers.tsx`
  - `app/(professional)/clients/index.tsx`
  - `src/features/customers/CustomerPicker.tsx`
  - `tests/unit/people-search.test.ts` (add archived-customer filter test for `app/(owner)/customers.tsx`)
- Change:
  - Add `common.searchPeople`: pt `"Nome, telefone ou e-mail"`, en `"Name, phone or email"`, es `"Nombre, teléfono o correo"`. Keep `examples.search` because `tests/unit/field-examples.test.ts` requires it.
  - `HubScreen.tsx`: replace inline pill box/TextInput with `<SearchInput>` passing `boxTestID="hub-search-box"`, `clearTestID="hub-search-clear"`, `backTestID="hub-search-back"`, `onBack={searching ? () => setQuery("") : undefined}`. Keep outer `<View testID="hub-search-bar">` and index-0 `<View />`.
  - `app/(owner)/customers.tsx`: use `placeholder={t("common.searchPeople")}` and `useMemo` + `matchesCustomerQuery`.
  - `app/(professional)/clients/index.tsx`: use `placeholder={t("common.searchPeople")}`.
  - `CustomerPicker.tsx`: replace `<Input>` with `<SearchInput showLabel ... />`.
- Check: `npx jest tests/unit/hub-screen.test.ts tests/unit/staff-customer-field.test.ts tests/unit/input-placeholders.test.ts tests/unit/locale-parity.test.ts tests/unit/field-examples.test.ts`.

## Task 6: Playwright e2e specs

- Files:
  - `tests/e2e/owner-customers.web.spec.ts`
  - `tests/e2e/professional-clients.web.spec.ts`
  - `tests/e2e/owner-appointment-form.web.spec.ts`
- Change:
  - `owner-customers.web.spec.ts`: add `"jose filho"` matching `"Filho José"` and 320px X-inside-`customer-search-box` check.
  - `professional-clients.web.spec.ts`: add 320px X-inside-`client-search-box` check.
  - `owner-appointment-form.web.spec.ts`: verify X appears and clears `owner-customer-search`, plus 320px X-inside-`owner-customer-search-box` check.
- Check: type-check via `npx tsc --noEmit` (user runs Playwright).

## Task 7: Final verification

- Run full `npx jest`, `npx tsc --noEmit`, and `npx eslint .`.
- Confirm pgTAP baseline vs post-0122 comparison has zero new failing files.
- Report files changed, test results, 5,000-row benchmark times, any edited existing tests, and doubts.
