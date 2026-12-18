# Cliente Zenc, 2a: scope, findings and proposed cut

> Not an executable plan yet: 2a is too big for one review (the order says to stop and propose the cut). Task steps with code are written per half after the cut is approved.

**Spec:** docs/superpowers/specs/2026-12-17-hub/part-2-cliente-zenc.md

## Findings that change the work

1. **The spec's split leaks data.** In 2a staff typing an account's e-mail still links at once, and the sign-in claim links walk-in records. Today both keep the name and phone the shop typed (only `user_id` is set). With 2a's sync triggers, the shop would at once receive the account's name and phone (and photo). The protection (decision N: nothing until the customer books there or a visit is completed) is listed under 2b. It has to be in 2a: a `confirmed` mark on the record, and the sync only to confirmed rows.
2. **The customer photo (decision J) is something new a shop sees.** No 2a screen shows it. Proposal: `customers.avatar_path` goes to 2b.
3. **The data migration can show a shop a new phone.** "The most recent wins" copied to every row gives shop A the number typed at shop B. Proposal: copy only to confirmed rows (the user's design: the account is the source), and keep every replaced value in `customer_phone_history`. Dev has no account with two phones; production is unknown.
4. Already true today: `update_my_profile` overwrites name and phone of **every** record of the account, staff-linked ones included. 2a narrows that to confirmed rows.

## Size

Database: normalisation, `profiles.phone`, confirmed mark, two sync triggers, data migration with history, complete merge, `claim_my_records`, about eight functions changed, pgTAP fixtures for migration and privacy. App: account, profile, home, appointments, packages (list, detail, booking, request), plans and requests, reschedule, review, notifications and bell, layout, owner customer form, and the e2e mocks that assume shop-filtered lists. Part 1 was 43 files; this is well over that, with a production data migration in the middle.

## Proposed cut

**2a-i, the account (`0115`).** Normalisation; `profiles.phone` unique; confirmed mark and sync; data migration and history; complete merge; e-mail claim at sign-in; signup phone; `update_my_profile` without a record; account screen reads the profile; read-only name and phone in the owner's form for confirmed customers.

**2a-ii, Zenc-wide screens (`0116`).** No record on visit; agenda, plans, packages, notifications and profile across businesses with the name on each; actions opening on the item's address; packages listable without a record.

2b then takes `0117`, the visitor part `0118`, the hub `0119`.

**Nothing half working between them:** after 2a-i the screens are as today (still per business, the record still created on visit); only the account becomes the single place for name and phone. A claim made at sign-in shows up when the person opens that business, as today.

## Stays for 2b

Staff one-field search and Zenc lookup with limits and preview; `customer_links`; automatic phone joins; the restrictions on unconfirmed phone joins; hidden history; "Não reconheço"; phone-change limit; "Agendado pela conta"; the customer notice "agendou um horário para você"; `customers.avatar_path`; privacy policy text.

## Old app against the new database (checked, to be proven by test in 2a-i)

| Old app call | After 2a-i |
| --- | --- |
| Owner's direct `update customers` (form sends name, phone, e-mail every time) | unchanged values pass; a changed one on a confirmed row fails with `ACCOUNT_OWNED` and the old form shows its generic save error |
| Owner's direct `insert` / `active` / `archived_at` | unchanged |
| `customers` selects (owner list, own rows, reminder check) | unchanged |
| `update_my_profile` | same signature; no longer needs a record; a taken phone fails with the generic error |
| `ensure_my_customer` (on every visit) | unchanged, keeps creating records until the old bundle is gone |
| `find_or_create` (owner and professional RPCs) | same signature; phone normalised |
| `update_my_staff_profile`, team RPCs (write `profiles`) | unaffected: the sync triggers must be no-ops for staff accounts without records |

## Migration safety (2a-i)

Fixtures: one account in several shops with different phones; two accounts with one phone; foreign, short, `+55` and pre-9th-digit numbers; walk-ins with and without e-mail; archived, anonymised and deleted customers; packages and plan requests on both sides of a merge. Row counts and history compared before and after; a copy of the dev data in a scratch database first, then dev without reset; locks listed from `pg_locks` during a timed run; rollback written (the new column and triggers can be dropped; merged records cannot be split again, so the merge keeps a log).
