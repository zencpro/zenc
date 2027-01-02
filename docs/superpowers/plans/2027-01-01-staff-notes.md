# Plan: staff notes

Spec: `docs/superpowers/specs/2027-01-01-staff-notes-design.md`. Branch `fix-staff-notes`. Starts on the user's word.

1. `supabase/tests/115_staff_notes.sql`, seen failing first: one case per "Done when" item, for each way a booking is made (owner, professional, new customer, package sold, package item, customer, recurrence), and the refusal of a direct read, insert, update and delete on the new table.
2. `supabase/migrations/0130_staff_notes.sql`, built from the live functions so that the diff shows only the change: table, moved data (idempotent), three functions with `create or replace` (signatures and grants stay).
3. A test of the move itself: old rows of the four sources before the migration, on the scratch database.
4. Checks in parallel: all of pgTAP against main on clean copies, Jest, tsc, eslint, the whole Playwright suite. On the local app: the note is in the agenda of the owner and of the professional; signed in as the customer, the API does not return it.
5. PR, CI, merge on the user's word, dev check with the three accounts, production.
