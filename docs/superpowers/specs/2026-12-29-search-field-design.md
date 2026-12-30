# Shared search field and people search rule

Date: 2026-12-29. Status: design only (no code changes yet).

> **Changed in review (what the code does; it wins over the text below).**
> - The words typed become LIKE patterns once per search (`public.people_search_patterns`), and each name is normalized once:
>   `' ' || normalize_search_text(name) like all (patterns)`. `people_name_matches` was not kept: about 400 ms with 5,000 customers.
> - A one-letter word must start any word of the name. `"ana s"` therefore also finds `"Susana"`, `"ana o"` does not find `"Mariana Souza"`.
> - A term of punctuation only (`"%"`) matches no name, only an e-mail that contains it. `foldLiteralText` was not kept.

## Problem

Zenc has three different search fields with different looks and behaviours:

- `src/features/hub/HubScreen.tsx` builds its own `TextInput` inside a rounded box with a magnifier, a focus border on the box (web outline off), an X that stays inside at 320px, and a back arrow while `hasActiveSearchQuery(query)` is true.
- `src/components/ui/SearchInput.tsx` wraps `Input` (rectangle, visible label, no magnifier, no `outlineStyle: "none"`) plus an absolute X. Used only by `app/(owner)/customers.tsx` and `app/(professional)/clients/index.tsx`.
- `src/features/customers/CustomerPicker.tsx` uses a plain `Input` with no X. Used by four flows: `app/(owner)/appointment-form.tsx`, `src/features/appointments/professional-book/ProfessionalBookFlow.tsx`, `src/features/packages/PackageSellFlow.tsx`, and `src/features/recurrence/ManualRecurrenceFlow.tsx`. It also feeds `useContactLookup` (`src/features/customers/use-contact-lookup.ts`) and `prefillFrom` (`src/features/customers/contact.ts`).

People search also has three different matching rules:

- `app/(owner)/customers.tsx` filters on the client with `toLowerCase().includes`: accents fail and word order matters. It also matches phone digits with no minimum length and no letter guard.
- `public.list_my_customers` (`supabase/migrations/0037_professional_clients.sql`) uses `lower` and `position` without `unaccent`. Its phone check has no letter/`@` guard, no minimum length, and no `normalize_br_phone`.
- `public.search_shop_customers` (`supabase/migrations/0118_staff_field.sql`) uses `lower(extensions.unaccent(...))` and `position` of the whole term (`limit 20`), with a `[[:alpha:]@]` guard, `length(digits) >= 3`, and `normalize_br_phone`.

Other fields checked (none join this change):

- No other search or filter text input exists in `app/` or `src/`.
- Hub category chips and `clients-filter-all` / `clients-filter-lapsed` in `app/(professional)/clients/index.tsx` are button filters, not text fields.
- `src/features/customers/NewCustomerForm.tsx` calls `findCustomersByName` (`public.find_customers_by_name`, `0096_name_only_customers.sql`) for exact duplicate checks on save, not live search.
- `app/(owner)/monthly-customers.tsx` calls `listOwnerCustomers` but has no search box.
- `searchMyCustomers` in `src/features/appointments/professional-booking.ts` calls legacy `public.professional_search_customers` (`0032_professional_customer_rpcs.sql`). Nothing in `app/` or `src/` calls it; leave it alone.

Approved by the user (fixed):

- **A.** One search field component with the hub's look and behaviour.
- **B.** One people name rule: ignore accents and case, words in any order, every typed word must match. Phone (with or without mask) and e-mail keep working.
- **C.** Only the hub keeps suggestions and typo tolerance. People search must never tolerate typos (`Mario` vs `Maria`).

## Decisions

1. **Extend `src/components/ui/SearchInput.tsx` (do not add a new component).** Keep its name and export in `src/components/ui/index.ts`, replacing its `<Input>` wrapper with the hub's rounded pill row. Two screens and `tests/unit/input-placeholders.test.ts` already reference `SearchInput`, so extending it avoids churn and dead wrappers.
2. **Minimal props, no `onSubmitEditing`, no `error` or helper text.** None of the four search fields submit on Enter today (all filter live). `CustomerPicker` shows lookup results in `ContactLookupResult` and list errors as a separate `Text` below the button, so it passes neither `error` nor helper text.
3. **Keep `label` as `accessibilityLabel`; `showLabel` defaults to `false`.** Show the visible label only in `CustomerPicker` (`showLabel={true}`), where "Telefone do cliente" cues the phone-first Zenc lookup. Hide it in the hub (unchanged) and in `app/(owner)/customers.tsx` and `app/(professional)/clients/index.tsx`, whose screen titles already say "Clientes".
4. **Preserve every existing `testID`.** `SearchInput` puts `testID` on the `TextInput` and derives `-box`, `-clear`, and `-back` defaults, with optional `boxTestID`, `clearTestID`, and `backTestID` overrides. `HubScreen` passes its existing IDs so zero selectors break.
5. **Do not reuse `public.name_words` (`0118_staff_field.sql`).** It drops 1-letter words, strips particles (`de`, `da`, `do`, `dona`, `sr`), and drops digits (`[^a-z]+`). People search must keep all of those (for `"João 2"`, `"Ana De Luca"`, or single-letter prefixes). Leave `public.name_words` and `public.first_names_match` (`0119_one_phone.sql`) untouched.
6. **Keep substring matching anywhere inside words (`position(tok in name_norm) > 0`).** Today `"ana"` finds `"Mariana"` on all three screens. Switching to word-start would change that for users; keeping substring matching avoids regressions while fixing accents and word order. **Exception: a one-letter word must START a word of the name.** With free word order, `"ana s"` would otherwise find `"Susana"` (both pieces are inside it); with the exception it finds `"Ana Souza"` and `"Mariana Silva"`, which is what someone typing a surname expects.
7. **One SQL helper pair in `0122_people_search.sql`, append-only.** `public.normalize_search_text(text)` and `public.people_name_matches(text, text)` are called by both `search_shop_customers` and `list_my_customers` via `create or replace function` with unchanged signatures, return columns, and grants. Both stay `stable` (because `extensions.unaccent` is `stable`) and revoked from `public`, `anon`, and `authenticated`.
8. **Use `position()`, never `LIKE`/`ILIKE`.** SQL wildcards (`%`, `_`, `\`) stay strictly literal with no escaping code. Punctuation-only terms (like `"%"` or `"_"`) do not collapse to an empty search; they match literally against `lower(extensions.unaccent(full_name))`.
9. **Keep e-mail unsplit and guard phone matching against letters and `@`.** E-mail matches `position(lower(raw_term) in lower(coalesce(email, ''))) > 0`, so dots and hyphens are never split. Phone matching runs only when `raw_term !~ '[[:alpha:]@]'` and `length(digits) >= 3`, matching `0118`'s `search_shop_customers` rule (also fixes `list_my_customers` matching random phone digits inside `"maria99@x.com"` and adds masked/`+55` matching there).
10. **Keep client-side filtering on `app/(owner)/customers.tsx` with one shared TS helper.** `search_shop_customers` cannot replace it: it hides inactive/archived customers (which owners must see and reactivate), caps at 20 rows, and omits `active`, `archived_at`, `confirmed_at`, `avatar_path`, and `shop_id`. Adding a new owner RPC is out of scope here; instead, move `normalizeText` from `src/features/hub/search.ts` to `src/lib/text/normalize.ts` (re-exporting it from `hub/search.ts`) and add `matchesCustomerQuery` in `src/features/customers/match-customer.ts`, reusing `normalizeBrPhone` from `src/features/account/phone.ts`.

## Design

### `src/components/ui/SearchInput.tsx`

Props:

- `label: string` — always passed to `TextInput`'s `accessibilityLabel`.
- `showLabel?: boolean` — default `false`; renders `<Text className="text-sm font-sans-medium text-neutral-700">{label}</Text>` above the box when `true`.
- `value: string` and `onChangeText: (text: string) => void`.
- `placeholder?: string` — required by `tests/unit/input-placeholders.test.ts` at every call site.
- `onBack?: () => void` — when defined, renders a `ChevronLeft` (`size={20}`, `colors.ink`, `hitSlop={8}`, `accessibilityLabel={t("common.back")}`) pressable on the left instead of the `Search` icon (`size={18}`, `colors.neutral[500]`).
- `testID?: string`, `boxTestID?: string`, `clearTestID?: string`, `backTestID?: string` — defaults for box/clear/back are `${testID}-box`, `${testID}-clear`, `${testID}-back` when `testID` is set.

Layout and focus:

- Outer wrapper: `<View className="gap-1">` (only adds spacing when `showLabel` is true).
- Rounded box (`testID={boxTestID ?? ...}`): `flex-row items-center gap-2 rounded-full border-[1.5px] bg-surface px-4` with `border-primary-400` when focused and `border-neutral-200` when blurred.
- `TextInput`: `min-h-[44px] min-w-0 flex-1 text-base font-sans text-ink`, `autoCapitalize="none"`, `autoCorrect={false}`, `returnKeyType="search"`, `placeholderTextColor={colors.neutral[500]}`, and `style={Platform.OS === "web" ? ({ outlineStyle: "none" } as never) : undefined}`. `min-w-0 flex-1` keeps the X inside the box at 320px width.
- Right clear button: rendered only when `value !== ""`; `X` (`size={18}`, `colors.neutral[500]`), `hitSlop={8}`, `accessibilityLabel={t("common.clear")}`, calls `onChangeText("")`.
- The `TextInput` never unmounts when `value` or `onBack` changes, so keyboard focus stays intact while typing.

Call sites:

| Screen / component | `testID` | Extra props | Notes |
| --- | --- | --- | --- |
| `src/features/hub/HubScreen.tsx` | `hub-search-input` | `boxTestID="hub-search-box"`, `clearTestID="hub-search-clear"`, `backTestID="hub-search-back"`, `onBack={searching ? () => setQuery("") : undefined}` | Keeps outer sticky `<View testID="hub-search-bar">` and index-0 placeholder `<View />` so the sticky row never remounts. No visual or behaviour change. |
| `app/(owner)/customers.tsx` | `customer-search` | `label={t("owner.appointmentForm.searchCustomer")}`, `placeholder={t("common.searchPeople")}` | Uses `showLabel={false}` (default). Replaces inline `.toLowerCase().includes(...)` with `useMemo` + `matchesCustomerQuery`. |
| `app/(professional)/clients/index.tsx` | `client-search` | `label={t("professional.clients.searchLabel")}`, `placeholder={t("common.searchPeople")}` | Uses `showLabel={false}` (default). Keeps 300ms debounce and `list_my_customers` RPC. |
| `src/features/customers/CustomerPicker.tsx` | `testIDs.search` | `label={t("staffField.label")}`, `placeholder={t("staffField.placeholder")}`, `showLabel` | Replaces plain `<Input>`. Gains magnifier, rounded focus border, and X button in all 4 booking/sale flows. `useContactLookup` and `prefillFrom` stay unchanged. |

### Shared TypeScript text and customer matching

- **`src/lib/text/normalize.ts`:** moves `normalizeText` verbatim from `src/features/hub/search.ts` (`toLowerCase`, NFD, strip `\u0300-\u036f`, replace `[^a-z0-9]+` with `" "`, `trim`). Add `foldLiteralText(value: string)` doing `toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")` (keeps punctuation for wildcard-only queries). Re-export `normalizeText` from `src/features/hub/search.ts` so existing imports keep working.
- **`src/features/customers/match-customer.ts`:** exports `matchesCustomerQuery(customer: { email: string | null; fullName: string; phone: string | null }, term: string): boolean`:
  1. `const raw = term.trim(); if (raw === "") return true;`
  2. Name: `const normTerm = normalizeText(raw);`
     - If `normTerm === ""`: `foldLiteralText(customer.fullName).includes(foldLiteralText(raw))`.
     - Else: `const normName = normalizeText(customer.fullName);` and `normTerm.split(" ").every((token) => ` ${normName}`.includes(token.length === 1 ? ` ${token}` : token))`.
  3. E-mail: `(customer.email ?? "").toLowerCase().includes(raw.toLowerCase())`.
  4. Phone: if `!/[\p{L}@]/u.test(raw)`, `const digits = raw.replace(/\D/g, "");` and `if (digits.length >= 3)` check `(customer.phone ?? "").includes(digits)` or `normalizeBrPhone(digits) !== null && normalizeBrPhone(customer.phone ?? "") === normalizeBrPhone(digits)`.
  5. Return `nameMatch || emailMatch || phoneMatch`.

`normalizeText` handles hyphens (`"Jean-Luc"` -> `"jean luc"`), apostrophes (`"D'Angelo"` -> `"d angelo"`), and digits in names (`"João 2"` -> `"joao 2"`). `foldLiteralText` keeps `%`, `_`, and `\` literal. `raw.toLowerCase()` keeps dots, hyphens, and `@` intact in e-mails.

## Data

### Migration `supabase/migrations/0122_people_search.sql` (append-only)

Never edit `0037_professional_clients.sql` or `0118_staff_field.sql`. Earlier migrations in `supabase/migrations/` do not carry rollback sections; to roll back `0122`, re-apply the `list_my_customers` body from `0037` and the `search_shop_customers` body from `0118`, then drop `people_name_matches` and `normalize_search_text`.

1. **`public.normalize_search_text(p text) returns text`**
   - `language sql stable set search_path to ''` (not `security definer`), every name schema-qualified.
   - Body: `select btrim(regexp_replace(lower(extensions.unaccent(coalesce(p, ''))), '[^a-z0-9]+', ' ', 'g'));`
   - `revoke all on function public.normalize_search_text(text) from public, anon, authenticated;`
2. **`public.people_name_matches(p_full_name text, p_term text) returns boolean`**
   - `language sql stable set search_path to ''` (not `security definer`), every name schema-qualified.
   - Logic (mirrors `match-customer.ts` line for line):
     - If `btrim(coalesce(p_term, '')) = ''`: `true`.
     - If `public.normalize_search_text(p_term) = ''` (punctuation/wildcards only): `position(lower(extensions.unaccent(btrim(p_term))) in lower(extensions.unaccent(coalesce(p_full_name, '')))) > 0`.
     - Else: `not exists (select 1 from unnest(string_to_array(public.normalize_search_text(p_term), ' ')) tok where tok <> '' and position(case when length(tok) = 1 then ' ' || tok else tok end in ' ' || public.normalize_search_text(p_full_name)) = 0)`.
   - `revoke all on function public.people_name_matches(text, text) from public, anon, authenticated;`
3. **`create or replace function public.search_shop_customers(p_shop uuid default null, p_term text default null)`**
   - Keeps signature, return table `(id uuid, full_name text, email text, phone text, has_account boolean)`, `language plpgsql stable security definer`, `set search_path to ''` (as in 0118: every name stays schema-qualified), `limit 20`, ordering, and `staff_scope` authorization.
   - Replaces the single `position(needle in lower(extensions.unaccent(c.full_name))) > 0` check with `public.people_name_matches(c.full_name, raw_term)`.
   - Keeps `needle_raw := lower(btrim(coalesce(p_term, '')))` for e-mail, and the existing `digits` (`[[:alpha:]@]` guard, `length(digits) >= 3`) + `whole := public.normalize_br_phone(digits)` for phone.
   - Re-states `revoke all ... from public, anon; grant execute ... to authenticated;`.
4. **`create or replace function public.list_my_customers(search text default null, only_lapsed boolean default false, lapsed_days integer default 45, page_limit integer default 50, page_offset integer default 0)`**
   - Keeps signature, return columns, `language plpgsql stable security definer`, `set search_path = pg_catalog, public, pg_temp`, `P0019` / `P0014` checks, paging, and ordering.
   - Replaces `position(needle in lower(c.full_name)) > 0` with `public.people_name_matches(c.full_name, raw_term)`.
   - Uses `needle_raw := lower(btrim(coalesce(search, '')))` for e-mail and adopts the same phone guard as `search_shop_customers` (`[[:alpha:]@]` guard, `length(digits) >= 3`, `normalize_br_phone`).
   - Re-states `revoke all ... from public, anon; grant execute ... to authenticated;`.

Edge cases covered identically in SQL and TS:

| Input term | Name / contact | Match? | Reason |
| --- | --- | --- | --- |
| `""` or `"   "` | any | yes | Spaces-only behaves as empty query. |
| `"jose filho"` | `"Filho José"` | yes | Accents ignored, words in any order, all words present. |
| `"jose maria"` | `"José Filho"` | no | Every typed word must match. |
| `"ana"` | `"Mariana"` | yes | Substring match kept (today's behaviour). |
| `"ana s"` | `"Ana Souza"`, `"Mariana Silva"` | yes | A one-letter word starts a word of the name. |
| `"ana s"` | `"Susana"` | no | `"s"` starts no other word; without the rule both pieces would be found inside it. |
| `"mario"` | `"Maria"` | no | No typo tolerance for people. |
| `"jean-luc"` / `"jean luc"` | `"Jean-Luc"` | yes | Hyphens split words on both sides. |
| `"d'angelo"` / `"d angelo"` | `"D'Angelo"` | yes | Apostrophes split words on both sides. |
| `"joao 2"` / `"2 joao"` | `"João 2"` | yes | Digits stay in name tokens; letter guard skips phone check. |
| `"maria99@x.com"` | phone `"11999990000"`, no e-mail | no | Letter/`@` guard stops extracting `"99"` as a phone match. |
| `"ana.silva-2"` | email `"ana.silva-2@x.com"` | yes | E-mail check uses raw lowercased term, unsplit. |
| `"(81) 91110-4002"` | phone `"81911104002"` | yes | Digits stripped; `normalize_br_phone` handles `+55`/mask/9th digit. |
| `"12"` | phone `"81912120000"` | no | Fewer than 3 digits does not trigger phone match. |
| `"%"`, `"_"`, `"\\"` | `"Ana Souza"` | no | Literal `position()`, never `LIKE`; punctuation-only is not empty. |
| `"%"` | `"Ana 100%"` | yes | Literal match when actually present in the name. |

### Performance

- No new index or extension (`pg_trgm` not needed).
- Existing unique indexes on `public.customers` (`customers_shop_id_id_key`, `customers_shop_user_key`, `customers_shop_email_key`, `customers_shop_phone_key`) all lead with `shop_id`, so both RPCs scan only one shop's rows.
- For a shop with 2,000–5,000 customers, `position()` over 2–4 normalized tokens is expected to take well under 100 ms in Postgres (to be measured with 5,000 rows on the scratch database) and ~1–3 ms in JS on `app/(owner)/customers.tsx`, well under the 300ms debounce in `CustomerPicker` (`useSettled`) and `clients/index.tsx` (`setTimeout`).
- Note: `listOwnerCustomers` uses unpaged PostgREST `.select()`, which silently caps at PostgREST's 1,000-row limit (same limit noted in `0121_hub.sql`). A shop over 1,000 customers needs pagination or a dedicated RPC later; that is a list-loading limit, not a search-speed limit.

## Tests

- **Unit (`tests/unit/search-input.test.ts`):** focus border on box (`border-primary-400`), web `outlineStyle: "none"`, `min-w-0 flex-1` class, magnifier vs back arrow (`onBack`), X visibility and clearing (`onChangeText("")`), `showLabel` off by default vs visible when true, `accessibilityLabel` always set, custom `boxTestID`/`clearTestID`/`backTestID`.
- **Unit (`tests/unit/people-search.test.ts`):** `normalizeText` (re-exported from `src/lib/text/normalize.ts` and `src/features/hub/search.ts`), `foldLiteralText`, and `matchesCustomerQuery` running the shared table of cases above. Also verifies `app/(owner)/customers.tsx` still displays and filters archived customers.
- **pgTAP (`supabase/tests/111_people_search.sql`):** next free number after `110_hub.sql`. Copies the exact same table of cases into a temp table (matching `supabase/tests/108_first_name_guard.sql`). Tests `people_name_matches`, `search_shop_customers`, and `list_my_customers` agree on every row; verifies `42501` when `anon`/`authenticated` call `normalize_search_text` or `people_name_matches` directly; verifies `P0008`/`P0019` role guards still hold. Existing `022_professional_clients.sql` and `104_staff_field.sql` must keep passing unchanged.
- **Playwright:**
  - `tests/e2e/hub.web.spec.ts` runs unchanged (focus persistence, 320px X inside `hub-search-box`, typo correction, sticky bar).
  - `tests/e2e/owner-customers.web.spec.ts`: add `"jose filho"` matching `"Filho José"` and 320px X-inside-box check on `customer-search-box` / `customer-search-clear`.
  - `tests/e2e/professional-clients.web.spec.ts`: add 320px X-inside-box check on `client-search-box` / `client-search-clear` (server-side matching covered by pgTAP).
  - `tests/e2e/owner-appointment-form.web.spec.ts`: verify X appears and clears `owner-customer-search`, and check 320px X-inside-box.
- **Breaking selectors / tests:** none. All existing testIDs (`hub-search-bar`, `hub-search-box`, `hub-search-input`, `hub-search-back`, `hub-search-clear`, `customer-search`, `customer-search-clear`, `client-search`, `client-search-clear`, `owner-customer-search`, `professional-book-search`, `sell-customer-search`, `manual-customer-search`) stay identical. No test asserts the visible label text of `customers.tsx`, `clients/index.tsx`, or `CustomerPicker.tsx`. `tests/unit/input-placeholders.test.ts` keeps passing because every `<SearchInput>` passes `placeholder=`.

## Out of scope

- Hub search ranking, suggestions, and typo tolerance (`src/features/hub/search.ts`).
- Typo tolerance for people search.
- First-name duplicate/join guard (`public.first_names_match` in `0119_one_phone.sql`, which replaced the dropped `public.names_share` from `0118_staff_field.sql`).
- Dropping legacy `public.professional_search_customers` / `searchMyCustomers`.
- Owner customers list pagination past PostgREST's 1,000-row cap.

## Risks

- **1- and 2-digit phone searches stop matching in `list_my_customers` and `customers.tsx`.** Unifying on `0118`'s `length(digits) >= 3` rule prevents noisy matches while preserving every realistic phone search (e.g. last 4 digits).
- **Substring matching keeps short-term noise.** `"an"` still matches `"Daniel"`, `"Bianca"`, and `"Mariana"`. If owners report clutter, switch `people_name_matches` and `match-customer.ts` to word-start in one follow-up PR.
- **Hidden labels on list screens.** `examples.search` (`"Ana Souza"`) would no longer say what the field accepts, so both lists get a new text, `common.searchPeople`: pt `"Nome, telefone ou e-mail"`, en `"Name, phone or email"`, es `"Nombre, teléfono o correo"`. `examples.search` is removed if nothing else uses it.
- **Unpaged owner list at >1,000 customers.** `listOwnerCustomers` will silently truncate at PostgREST's 1,000-row default until paginated or replaced by an RPC.
- **Client/SQL normalization drift.** Non-Latin or unusual Unicode characters can fold slightly differently between JS NFD and Postgres `extensions.unaccent`. The shared case table covers all Portuguese/Spanish/English Latin accents.
- **Hub sticky bar remount.** Moving `SearchInput` inside `HubScreen` must keep index 0 mounted as `<View />` and `testID="hub-search-bar"` wrapping it; otherwise typing loses focus.

## Manual test

1. **Phone (narrow ~360px) and PC web — Hub:** type `"unha"` key by key; focus stays inside the field, back arrow and X appear, X stays well inside the rounded border, focus ring wraps the whole pill (no browser rectangle). Type `"progresiva"`; typo correction and suggestions still work.
2. **Owner `Clientes` (`/(owner)/customers`):** search `"jose"` (finds `"José"`), `"jose filho"` (finds `"Filho José"`), `"maria99@x.com"` (does not match phone with `99`), `"(11) 98888-7777"` (finds unmasked phone), and `"%"` (does not list everyone). Archived customers still appear and filter. Tap X to clear.
3. **Professional `Clientes` (`/(professional)/clients`):** repeat accent, reversed-word, masked-phone, `"%"`, and X checks. Confirm `"mario"` does not find `"Maria"`.
4. **Booking/sale picker (owner appointment, professional book, package sell, manual recurrence):** verify rounded box, visible `"Telefone do cliente"` label, X clears text, `"jose filho"` finds `"Filho José"`, whole phone still triggers Zenc lookup, and typed text still pre-fills `"Novo cliente"`.
5. **Narrow viewport (320px in devtools):** open Hub, Owner `Clientes`, Professional `Clientes`, and one picker; type a long name and confirm the X never clips or leaves the rounded border.
