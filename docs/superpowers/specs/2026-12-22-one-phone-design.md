# One phone, one customer (0119)

Approved by the product owner on 2026-12-22. Changes the customer-account model of [Part 2: Cliente Zenc](2026-12-17-hub/part-2-cliente-zenc.md).

## Goal

A phone number identifies one person, like a CPF or an e-mail. Within a business, a normalised Brazilian number belongs to at most one active customer record. When the number is a Zenc account's, the only way to use it is to pick that account. Separately, a matching surname alone no longer joins a record to an account.

## Decisions

1. **One number, one active record per business.** "Number" means the `normalize_br_phone` value. Deactivated (`active = false`) and anonymised records do not hold a number.
2. **A Zenc account's number can only be used by picking that account.** Staff cannot create a record with a number that another active record of the business holds, or that belongs to a Zenc account. They also cannot change a record's phone to such a number. They pick the existing record or account instead, which the phone-first field already offers. A family member who shares the phone is registered without one.
3. **The database enforces it**, on direct table writes and in the RPCs alike. Each refusal has its own error code and a pt/es/en message that says whose the number is: the business's own record by its name, or a Zenc account by its partial name only (as `lookup_contact` shows it).
4. **The trigger never counts a lookup itself; it requires a prior lookup.** Writing a valid Brazilian number that does not belong to an active record of the business requires a `zenc_lookups` row for `(shop_id, auth.uid(), contact_hash(N))` from the last hour (created by `lookup_contact`). Without one, the trigger refuses with `P0070 LOOKUP_REQUIRED` and no detail, whether or not an account holds the number. Past the 30/h and 100/day per-business limit, `lookup_contact` returns `limited` without writing a row, so saving is refused with `P0070` while the app shows the limit message from the lookup. Only after a counted lookup exists does a Zenc account's number return `P0072` with the partial name.
5. **First-name guard.** A join that nobody checked (old records at a staff booking, sign-in, phone change) needs the first name of the typed name to match the account's first name or a word of its nickname: the same word, or a prefix of 3 letters or more. Generic words stay ignored. Existing joins that fail this test are undone, as `undo_mismatched_joins` did in 0118, unless they are confirmed or were checked by staff.
6. **Precheck, never repair.** The migration counts businesses with duplicate active numbers. If any remain, it stops with counts only, and it does not merge or edit anything itself. Production has one such pair today, which ops resolves by hand before the deploy.
7. **Legal texts** say the rule in plain Portuguese (sentences below). The terms of use do not change, and the meaning of the privacy policy for the customer does not change materially (see "Legal texts").

## Current behaviour (verified)

| Fact | Where |
| --- | --- |
| `customers` has `phone`, `active`, `archived_at`; `anonymized_at` added later | `0007_customers.sql:1-19`, `0023_customer_self_service.sql:1` |
| Only e-mail is unique per business (`customers_shop_email_key`, all rows, active or not), plus one record per account per business | `0031_professional_booking_schema.sql:13-14`, `0023_customer_self_service.sql:7-8` |
| No uniqueness of any kind on `customers.phone` | `grep` of all migrations |
| Owners write `customers` directly (RLS insert/update for the owner) | `0007_customers.sql:24,40-51` |
| The owner's form creates and edits with direct `insert`/`update`, and reactivates with a direct `update` | `src/features/customers/api.ts:59-82,84-110,112-133`; `app/(owner)/customer-form.tsx:78`; `app/(owner)/customers.tsx:45-49` |
| Every booking-flow "Novo cliente" goes through `owner_find_or_create_customer` / `professional_find_or_create_customer` → `find_or_create_customer_internal` | `0096_name_only_customers.sql:119-158`; `api.ts:146-152`; `src/features/appointments/professional-booking.ts:85-87`; `app/(professional)/clients/index.tsx:44-46` |
| `find_or_create_customer_internal` returns an existing record **by e-mail** only; the phone is stored normalised (or as digits) and never checked. Only the e-mail's "has an account" answer is counted | `0118_staff_field.sql:392-468` (phone at `:401`, `count_lookup` at `:428`) |
| `normalize_br_phone`: strips `+55`/`0`/carrier, adds the 9th digit to old mobiles, accepts 11-digit mobiles and 10-digit landlines (3rd digit 2-5), else null. Declared `immutable` | `0115_zenc_account.sql:5-22` |
| `profiles.phone` is unique Zenc-wide | `0115_zenc_account.sql:106` |
| `lookup_contact`: the business's own record with the number, by name (any active record of the business, whatever the professional's visibility); otherwise an account by partial name, counted with `count_lookup` | `0118_staff_field.sql:268-317` (`:293`) |
| `count_lookup`: 30/h and 100/day per business; the same actor asking the same term with the same answer within an hour is not counted again | `0118_staff_field.sql:187-206` |
| `pick_zenc_match` inserts a record with the partial name and the typed number after a found lookup | `0118_staff_field.sql:320-353` |
| `account_by_contact`: only customer accounts with a confirmed e-mail | `0118_staff_field.sql:254-259` |
| `names_share` joins any common word: `'José Silva'` / `'Marina Silva'` is `true` (a test asserts it) | `0118_staff_field.sql:10-14`; `supabase/tests/106_names_share.sql:39` |
| Name guard used in `link_record` and in the 0118 undo | `0118_staff_field.sql:66,143-168,171` |
| A profile phone change is copied to every confirmed record (`sync_account_to_customers`); a record that becomes confirmed takes the account's phone (`copy_account_to_confirmed_customer`) | `0118_staff_field.sql:561-590,477-523` |
| `update_my_profile` turns **any** `unique_violation` raised during its profile update (triggers included) into `PHONE_TAKEN` and logs a refused attempt | `0117_customer_links.sql:1250,1293-1298` |
| `merge_customers` deletes the stale record, then gives the kept one `coalesce(phone, gone.phone)` | `0117_customer_links.sql:233-234` |
| An owner correcting the matched phone of an unconfirmed link ends the link (AFTER trigger) | `0117_customer_links.sql:1432-1457` |
| Anonymisation clears the phone and deactivates | `0117_customer_links.sql:1530-1531` |
| The new-customer forms look the number up only when creating, never on edit | `customer-form.tsx:89,135-140` (edit phone field `:143`); `src/features/customers/NewCustomerForm.tsx:35,64-65` |
| Create errors are shown with `errorMessage` | `CustomerPicker.tsx:51,69`; `clients/index.tsx:77`; `customer-form.tsx:80`; `customers.tsx:47` |
| `errorMessage` translates a code and passes no parameters; `DomainError` has no payload (the only subclass with one is `BookingConfirmationError`) | `src/i18n/errors.ts:9-21`; `src/lib/errors/domain-errors.ts:75-95` |
| `P0070` (`LOOKUP_REQUIRED`) is the last code used; `P0071`-`P0072` are free | `grep` of migrations and `src` |
| Legal versions are per document, `2026-12-18` for all three; the gate asks again when a version is newer | `privacy.ts:7`, `business.ts:6`, `terms.ts:6`; `src/features/legal/pending.ts:16-18` |
| Privacy 5.1 states the old guard ("ao menos um nome em comum") | `privacy.ts:62` |
| The gate's "what changed" line | `src/i18n/locales/pt.ts:594` (`legal.gate.changes`) |

## Design

### Database (`0119_one_phone.sql`)

**Order inside the migration:** precheck, history reason, first-name guard and undo, index, trigger, RPC changes, grants.

#### 1. Precheck

`public.duplicate_active_phones()` (service role only) returns `(businesses int, numbers int)`. These are the groups of the same `shop_id` and `normalize_br_phone(phone)` with more than one row where `active and anonymized_at is null`. Null numbers do not count. The migration starts with a `do` block. When `numbers > 0` it raises `ONE_PHONE_PRECHECK: <numbers> duplicate number(s) in <businesses> business(es); resolve them before 0119`. The message holds no names, numbers or IDs. The function stays in place, so tests and `docs/ops/precheck-0119.sql` run the same query.

#### 2. Uniqueness

```
create unique index customers_shop_phone_key on public.customers (shop_id, public.normalize_br_phone(phone))
  where active and anonymized_at is null and public.normalize_br_phone(phone) is not null;
```

This is the race-proof backstop. Friendly errors come from the trigger below.

#### 3. Trigger `customers_c_phone_owner` (before insert or update, runs after `a_guard` and `b_copy`)

It runs when the row ends up active and not anonymised, `N := normalize_br_phone(new.phone)` is not null, and one of these holds:
- an insert;
- an update whose `N` differs from the old row's normalised phone;
- a reactivation (`old.active = false`, `new.active = true`).

Steps:
1. Take `pg_advisory_xact_lock(hashtextextended('phone:' || shop_id || ':' || N, 0))`. A later statement in the function then sees a concurrent winner.
2. **Own business:** another active, non-anonymised record of the same business holds `N` → `P0071 CUSTOMER_PHONE_IN_USE`, `DETAIL` = that record's `full_name`. This is the same disclosure `lookup_contact` already makes to any staff member who types the number.
3. **Zenc account.** Skip this step on a reactivation (nothing new is typed and nothing new is learnt), when the caller is not staff of the business (`is_shop_owner` / `is_shop_professional` false: service role, system jobs), when `current_setting('zenc.pick', true) = N`, and on a trusted same-account write (non-direct write, or update keeping `new.user_id = old.user_id`, where `new.user_id = account`). Otherwise:
   - The trigger never calls `count_lookup` (raising an exception in PostgreSQL would roll back the lookup row).
   - Check that a `zenc_lookups` row exists for `(new.shop_id, auth.uid(), public.contact_hash(N))` with `at > clock_timestamp() - interval '1 hour'`.
   - If none exists → `P0070 LOOKUP_REQUIRED`, no detail, **whether or not an account holds the number**. Past the limit, `lookup_contact` returns `limited` without writing a row, so saves are refused with `P0070`.
   - If one exists and `account := account_by_contact(N, null)` is not null → `P0072 PHONE_ZENC_ACCOUNT`, `DETAIL` = `partial_name(account)`.
   - Otherwise allow.

`zenc.pick` is a transaction-local setting. Only `pick_zenc_match` and `find_or_create_customer_internal` set it (below). `guard_customer_account_fields` (invoker, runs first) sets `zenc.direct_write` so the security-definer trigger can tell direct `authenticated` writes apart from RPC/service writes. PostgREST clients cannot call `set_config` (it lives in `pg_catalog`, which is not exposed), and each request is its own transaction.

The trigger is `security definer` (it reads other rows and accounts) and revoked from `public, anon, authenticated`.

#### 4. RPC and trigger changes

| Function | Change |
| --- | --- |
| `pick_zenc_match` | `set_config('zenc.pick', number, true)` before its insert. No other change: it already reuses an active record that holds the number. |
| `find_or_create_customer_internal` | When the e-mail resolved to `account_id` and `account_by_contact(N, null) = account_id`, set `zenc.pick` (the e-mail lookup was already counted, and the record joins that very account). Its `unique_violation` handler reads the constraint name. On `customers_shop_phone_key` it reads the winner and raises `P0071` with its name; e-mail stays as today. The phone path still never returns an existing record silently: a shared number must not book on someone else's record. |
| `copy_account_to_confirmed_customer` | If another active record of the business holds the account's phone, the confirming record keeps its own phone and logs the account's phone in `customer_phone_history` with the new reason `phone_conflict`. Confirmation never fails. |
| `sync_account_to_customers` | The same per confirmed record: a record whose business has another active record with the new number keeps its old phone (history `phone_conflict`). The profile change succeeds. |
| `merge_customers` | After the delete, a kept record that is confirmed takes the account's phone (now free, since the stale record is gone). Otherwise it stays `coalesce(phone, gone.phone)` as today. |
| `update_my_profile` | The `unique_violation` handler answers `PHONE_TAKEN` and logs a refused attempt **only** for `profiles_phone_key` (`get stacked diagnostics ... constraint_name`). Anything else re-raises. Belt and braces: after the two changes above, the sync no longer raises. |
| `customer_phone_history.reason` check | Adds `'phone_conflict'`. |

The `lookup_contact`, `preview_record`, `link_for_staff`, `claim_*` and `search_shop_customers` RPCs do not change.

#### 5. First-name guard

`public.first_names_match(p_typed text, p_full_name text, p_nickname text) returns boolean` (stable, revoked from clients):
- `t` = the first element of `name_words(p_typed)`. Generic and linking words are already dropped, so "Dona Maria Silva" gives `maria`. No `t` → false.
- Candidates are the first element of `name_words(p_full_name)` and every element of `name_words(p_nickname)`.
- Match: `t = c`, or `length(t) >= 3 and starts_with(c, t)`, or `length(c) >= 3 and starts_with(t, c)`.

`link_record` (`0118:66`) calls it in place of `names_share(rec.full_name, concat_ws(' ', full_name, nickname))`. `names_share` is dropped; it has no other caller.

Rows of `106_names_share.sql` / `103_name_guard.sql` that flip to false: `'José Silva'/'Marina Silva'`, `'Dona Neide'/'Maria Neide'` (true only with nickname "Neide"), `'Alves Marina'/'Marina Alves'`.

#### 6. Undo

`undo_mismatched_joins()` is replaced with the same body and the same `ended_reason = 'name_mismatch'`. Only its test changes to `not first_names_match(l.typed_name, p.full_name, p.nickname)`. It still selects only links that are `matched_by = 'phone'`, `not checked`, active, with `link_restricted` and `confirmed_at is null`. What the account booked itself moves to a record of its own, and notices are dropped. The migration runs it once and `raise notice`s the count only.

#### 7. Error codes

| Code | Name | Detail |
| --- | --- | --- |
| `P0070` | `LOOKUP_REQUIRED` | none (no recent `zenc_lookups` row, including past the limit) |
| `P0071` | `CUSTOMER_PHONE_IN_USE` | the business's record name |
| `P0072` | `PHONE_ZENC_ACCOUNT` | partial name ("Marina A.") |
| `23505` on `customers_shop_phone_key` (a direct write that lost a race) | mapped to `CUSTOMER_PHONE_IN_USE` without a name | none |

`P0073 PHONE_CHECK_LIMITED` is not used.

### App

- `domain-errors.ts`: add `LOOKUP_REQUIRED` (`P0070`), `CUSTOMER_PHONE_IN_USE` (`P0071`), and `PHONE_ZENC_ACCOUNT` (`P0072`). A `PhoneOwnerError extends DomainError` carries `ownerName` from `details`, like `BookingConfirmationError`. A `23505` whose message names `customers_shop_phone_key` maps to `CUSTOMER_PHONE_IN_USE` with `ownerName: null`. (`P0073 PHONE_CHECK_LIMITED` is no longer raised.)
- `errors.ts`: `errorMessage` passes `{ name }` to `t` when the error carries one. With no name it uses the `..._unnamed` key.
- **Messages** (`errors.codes`):

| Key | pt | es | en |
| --- | --- | --- | --- |
| `LOOKUP_REQUIRED` | Busque o número antes de salvar. | Busca el número antes de guardar. | Search the number before saving. |
| `CUSTOMER_PHONE_IN_USE` | Este número já é de {{name}}, cliente deste estabelecimento. Use esse cadastro ou cadastre sem telefone. | Este número ya es de {{name}}, cliente de este negocio. Usa ese registro o regístralo sin teléfono. | This number already belongs to {{name}}, a customer of this business. Use that record or register without a phone. |
| `CUSTOMER_PHONE_IN_USE_unnamed` | Este número já é de outro cliente deste estabelecimento. Use esse cadastro ou cadastre sem telefone. | Este número ya es de otro cliente de este negocio. Usa ese registro o regístralo sin teléfono. | This number already belongs to another customer of this business. Use that record or register without a phone. |
| `PHONE_ZENC_ACCOUNT` | A conta Zenc de {{name}} já usa este número. Para usá-lo, escolha essa conta ao buscar o número, ou cadastre sem telefone. | La cuenta Zenc de {{name}} ya usa este número. Para usarlo, elige esa cuenta al buscar el número, o regístralo sin teléfono. | {{name}}'s Zenc account already uses this number. To use it, pick that account when you search the number, or register without a phone. |

- `staffField.sharedPhone` (pt): "Quem divide o telefone com outra pessoa é cadastrado sem telefone." It is shown under the refusal messages above in the new-customer forms.
- **New-customer forms** (`NewCustomerForm`, the new branch of `customer-form.tsx`): while the lookup for the typed number answers `record` or `account`, the create button is disabled and the `ContactLookupResult` stays the way forward. `none`, `invalid` and `limited` leave it enabled; the server decides (and refuses unlooked-up or past-limit numbers with `P0070`).
- **Edit** (`customer-form.tsx`, phone at `:143`): before saving a changed valid Brazilian phone, call `lookup_contact` (not on every keystroke, only on submit). If it answers `record`/`account`/`limited`, show that result and do not save; otherwise proceed to `updateCustomer`. Any server refusal (`P0070`/`P0071`/`P0072`) shows in the existing toast.
- **Reactivate** (`customers.tsx:45-49`): `P0071` shows in the existing error toast.
- Professional client screens: the professional creates clients only through `NewCustomerForm` (`clients/index.tsx:76-77`) and edits no phone, so nothing else changes there.

### Legal texts

**Privacy policy, 5.1**
- In `privacy.ts:62`, replace "só ligamos se o nome que o estabelecimento digitou tiver ao menos um nome em comum com o da sua conta" with: **"só ligamos se o primeiro nome que o estabelecimento digitou for o primeiro nome ou o apelido da sua conta; um sobrenome igual não basta."**
- Add after `:63`: **"Em cada estabelecimento, um número de telefone pertence a um único cliente. Se o número é o da sua conta Zenc, o estabelecimento só pode usá-lo escolhendo a sua conta; quem divide o telefone com você, como um filho, é cadastrado sem telefone. Se alguém do estabelecimento tentar cadastrar o seu número com outro nome, fica sabendo que existe uma conta e vê o primeiro nome e a inicial do sobrenome, como numa consulta, e isso conta no mesmo limite."**

**Business agreement, section 3** (after `business.ts:29`): **"Cada número de telefone pertence a um único cliente do Estabelecimento. Não é possível cadastrar um número que já está em outro cliente ativo do Estabelecimento ou que é de uma conta Zenc: use o cadastro existente ou escolha a conta encontrada. Quem divide o telefone com outra pessoa é cadastrado sem telefone. Tentar cadastrar o número de uma conta conta como uma consulta."**

**"What changed"** (`legal.gate.changes`; es/en follow): append **"; cada telefone pertence a um único cliente em cada estabelecimento, e um sobrenome igual não basta mais para ligar um cadastro à sua conta pelo telefone."**

**Versions**
- **Terms of use:** no change; they already say "use your own phone" (`terms.ts:21`). The version stays `2026-12-18`.
- **Privacy:** for the customer, the change only narrows processing (fewer automatic joins). The new disclosure (that an account exists, plus a partial name, to someone who types the full number) is the one 5.1 already states, under the same limit. The meaning does **not** change materially, but the text does.
  - `2026-12-18` is live, so the version still becomes `2026-12-22` (see Resolved questions): the accepted text must match the text shown.
- **Business agreement:** a new obligation for the business. The version becomes `2026-12-22`, and owners accept again through the gate (`pending.ts:8-12`).

## Edge cases

| Case | Behaviour |
| --- | --- |
| Same number typed another way (`+55`, mask, leading `0`, no 9th digit) | Same `normalize_br_phone` value: same index key, refused the same way. |
| Foreign or invalid number (normalises to null) | Outside the rule, as records without an account are today. |
| Landline (10 digits, 3rd digit 2-5) | Inside the rule: one record per business. Household landlines go on one record only (open question 1). |
| Deactivated or anonymised record holding the number | Does not count: a new record may take it. |
| Deactivated record reactivated while another active record holds its number | `P0071` with that record's name; the owner frees one of them first. The Zenc check is not run on reactivation. |
| Account changes its phone to a number that a record of business B holds (no account) | The profile update succeeds. The account's confirmed record in B, if any, keeps its old phone (history `phone_conflict`). `claim_my_records` then joins B's record when the first-name guard passes, and the merge gives the kept record the account's number. Otherwise both stay, and staff see the existing record when they type the number. |
| A record becomes confirmed while another active record of its business holds the account's phone | It keeps its own phone (history `phone_conflict`); confirmation goes through. |
| `merge_customers` | Deletes first, so the kept record taking the number never collides. A confirmed kept record takes the account's phone. |
| Anonymisation | Clears the phone and deactivates: the number becomes free. |
| Owner corrects the phone of an unconfirmed link | The trigger checks the new number as staff (it is not the account's), then the existing AFTER trigger ends the link. |
| E-mail of account A and phone of account A typed together in "Novo cliente" | Allowed (the record joins A by e-mail). The phone of account B with the e-mail of A → `P0072` (B's partial name). |
| Older walk-in records that already hold an account's number | Untouched (no data edits). They join under the new guard at the next booking, sign-in or phone change. |
| A professional and a colleague's customer | `P0071` names the record, as `lookup_contact` already does for any full number. |

## Testing

**pgTAP**
- New `supabase/tests/107_one_phone.sql`:
  - formats collide; landline collides; foreign numbers do not; inactive and anonymised do not count;
  - insert, edit and reactivation refused with `P0071` and the name in the detail (no lookup required);
  - owner direct insert and both `*_find_or_create_customer` RPCs refused (`P0070` without prior lookup, `P0071` on own duplicate, `P0072` after lookup on account phone);
  - save without prior `lookup_contact` returns `P0070` with empty detail both with and without an account, and writes no `zenc_lookups` row;
  - after `lookup_contact`, an account number returns `P0072` with the partial name, a non-account number is allowed, and the trigger writes no extra `zenc_lookups` row;
  - past the limit, `lookup_contact` returns `limited` without writing a row, so saving both with and without an account returns `P0070` with empty detail;
  - forged `user_id` on direct insert still returns `P0070` without lookup and `P0072` after lookup;
  - `pick_zenc_match` and find-or-create with the same account's e-mail allowed;
  - a non-staff/service write skips the Zenc check;
  - the profile phone change with a conflicting record succeeds, keeps the old phone, writes a `phone_conflict` row, and writes no `refused` attempt;
  - confirmation with a conflict; merge gives a confirmed record the account's number;
  - `duplicate_active_phones()` counts a fixture pair;
  - the index refuses a concurrent duplicate (`23505`).
- New `supabase/tests/108_first_name_guard.sql`: a table of `first_names_match` cases (first name, nickname, prefix of 3 or more, generic words, surname only, word order); link at staff booking, sign-in and phone change refused on a surname match and allowed when checked or by e-mail; the undo ends only unconfirmed, unchecked phone links with mismatching first names, moves own items, and returns the count.
- Change `106_names_share.sql` and `103_name_guard.sql` to the new function, flipping the three rows listed in Design §5.

**Jest**
- `tests/unit/staff-customer-field.test.ts`: create disabled on `record`/`account` and enabled on `none`/`limited`; refusal messages render with the name.
- `tests/unit/owner-customer-form-duplicate.test.ts`: edit calls `lookup_contact` before saving a changed phone and shows the refusal toast.
- A `toDomainError` case for `P0070`-`P0072` and the named `23505`.
- The i18n key parity across pt/es/en.

**Playwright**
- `tests/e2e/owner-customers.web.spec.ts`: Novo with an existing record's number offers that record and cannot create; reactivation refused.
- `tests/e2e/zenc-staff-field.web.spec.ts`: an account's number can only be picked; registering without a phone works.

## Rollout

- **`docs/ops/precheck-0119.sql`** (read-only, run on production before the deploy) returns counts only:
  - businesses and numbers with duplicate active records (the migration's query);
  - joins the undo would end;
  - active records without an account whose number is a Zenc account's (information only; nothing is done to them).

  Ops resolves the known production pair by hand (deactivate the copy with no appointments) and re-runs it until the first count is 0.
- **`docs/ops/rollback-0119.sql`**:
  - drops `customers_c_phone_owner`, its function, `customers_shop_phone_key`, `duplicate_active_phones` and `first_names_match`;
  - recreates `names_share`;
  - restores the 0118 definitions of `link_record`, `undo_mismatched_joins`, `find_or_create_customer_internal`, `pick_zenc_match`, `copy_account_to_confirmed_customer` and `sync_account_to_customers`, the 0117 `merge_customers` and `update_my_profile`, and the history reason check (after deleting `phone_conflict` rows or remapping them to `sync`).

  Undone joins are not re-linked: they join again at the next booking, sign-in or phone change under the old guard. The rollback says so in its header.
- The release note goes with the business agreement version (owners see the gate once).

## Out of scope

- The double-tap save fix (separate block).
- Merging or editing the existing production duplicate (done by ops, by hand).
- Phone verification by SMS or WhatsApp, and foreign numbers.
- Any change to the customer's own phone rules (uniqueness Zenc-wide and the change limit stay as in Part 2).

## Resolved questions (orchestrator, 2026-12-22)

1. **Landlines are inside the rule**, as decided ("one number"). A household registers its other members without a phone.
2. **Legal version `2026-12-18` is live** (deploy #42, 2026-12-18). Privacy moves to `2026-12-22` with the business agreement: the accepted text must match the text shown. Customers and owners accept once more; the terms of use stay `2026-12-18`.
3. The smaller calls stand: reactivation checks only the business's own duplicates; "Novo cliente" refuses a number already in the business instead of returning that record; numbers that are not valid Brazilian numbers are outside the rule.
