# Cliente Zenc 2a-i: the account (Implementation Plan)

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans, inline (no subagents). Steps use checkbox syntax.

**Goal:** name and phone live on the Zenc account and reach a shop's record only once that record is confirmed.

**Architecture:** one migration (`0115_zenc_account.sql`) does the data work and the triggers; the app only moves the account screen to the profile, locks name and phone of confirmed customers in the owner's form, and calls `claim_my_records` once at sign-in. No screen becomes cross-business (that is 2a-ii).

**Spec:** docs/superpowers/specs/2026-12-17-hub/part-2-cliente-zenc.md

## Stays out
2a-ii: no-record-on-visit, cross-business lists, notifications, actions on other addresses, packages without a record.
2b: staff field, lookup, links, phone joins, restrictions, hidden history, "Não reconheço", change limit, "Agendado pela conta", customer photo, privacy text.

## Settled
- **Confirmed** (`customers.confirmed_at`): existing linked rows with a booking of source `customer` or a `completed` appointment (dev: 3 of 5; 2 stay as they are). Later: a `customer` booking inserted, a visit set `completed` with its start in the past, or a row the account creates itself (`ensure_my_customer` insert). Never by staff writes.
- Confirmation runs in an AFTER trigger on `appointments` that locks with `skip locked` and swallows errors: the booking never fails or waits.
- **Sync** only to confirmed rows, only the value that changed; a phone is never cleared by a sync that did not clear it on the profile.
- **Customer's own screens** read name and phone from the profile (account, profile menu, greeting), so narrowing `update_my_profile` shows nothing old. A record is only the fallback for a phone the profile does not have. (An old bundle still reads the record of an unconfirmed shop: it shows the old value there until updated.)
- **Owner's save** passes when name, e-mail and phone mean the same (trim, case, null/empty, mask, `+55`); the stored values are kept. A real change on a confirmed row raises `ACCOUNT_OWNED` (`P0067`).
- **Phone**: `normalize_br_phone` in SQL only. The app's field already strips `+55` and masks; the 9th digit is added by the server. An unchanged old number that is not valid Brazilian is accepted, a new invalid one is refused (`PROFILE_INVALID`); a taken one raises `PHONE_TAKEN` (`P0066`).
- **Migration** order: history table; `confirmed_at`; `profiles.phone` (confirmed rows, newest first, then signup metadata, then other linked rows); numbers claimed by two accounts go to neither (logged); copy to confirmed rows, old values logged. Unconfirmed and walk-in rows are not touched.
- Account deletion also deletes the history of the rows it anonymises.

## Tasks

Commands. Scratch database from the dev schema without `0115`: `sh $S/scratch.sh`; pgTAP: `docker exec -i supabase_db_zenc psql -U postgres -d z -At -f - < FILE`.

- [ ] **1. `supabase/tests/095_zenc_account.sql`** (fails: functions and columns do not exist): normalisation table; profile phone check and uniqueness; sync to confirmed rows only; owner direct write (other field, mask, `+55`, real change, `confirmed_at` forged); confirmation by customer booking, completed visit, not by staff booking, not by future completion; booking succeeds while the customers row is locked or the sync cannot run; `update_my_profile` with no record, taken phone, unchanged foreign number; signup phone free and taken; `claim_my_records` across two shops with a package and a plan request on both sides; e-mail change colliding with a walk-in; deletion; privacy as owner, professional, other owner, customer, anon.
- [ ] **2. `0115_zenc_account.sql`** until 095 passes. Commit.
- [ ] **3. Migration on production-like data** (`supabase/tests/fixtures/095_before.sql` loaded before `0115`, `095_after.sql` asserting row counts, history and untouched rows): several shops with different phones; two accounts with one number; foreign, short, `+55`, pre-9th-digit; walk-ins with and without e-mail; archived, anonymised, deleted; packages and plan requests. Run by `scripts/check-zenc-migration.sh`. Commit.
- [ ] **4. App**, each test first: `account.tsx` (name and phone from the profile, taken/invalid messages), `profile.tsx` and `home.tsx` (profile name), errors `P0066`/`P0067` with pt/es/en, `customers` `confirmed_at` and the locked fields in `customer-form.tsx`, `claimMyRecords` in the customer layout (never blocks it). Commit.
- [ ] **5. Dev data copy, then dev**: copy into scratch, apply, compare; timed run listing `pg_locks`; `migration up` on dev; rollback file `docs/ops/rollback-0115.sql`, tried on the scratch copy; `docs/ops/precheck-0115.sql` (read only, counts only), run on dev.
- [ ] **6. Gates**: tsc, eslint, Jest, full Playwright, full pgTAP against `main`; screenshots; review; push.
