# 2b-2: the customer side of the links (Implementation Plan)

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans, inline. Failing test, run, code, run, commit.

**Goal:** what 0117 enforces is visible and understandable: no dead buttons, "Falar com a loja", "Não reconheço", the notices, the staff marks, the new legal text.

**Spec:** docs/superpowers/specs/2026-12-17-hub/part-2-cliente-zenc.md. Same branch and PR as 2b-1; 0117 is edited in place.

- [x] 1. Database (`100_link_screens.sql`): computed fields `locked_for_account`, `refusable_by_account`; package detail adds `locked`, `refusable`, `shop_contact`; one notice for the booking that joins (`appointment_booked_for_you`); `records_found`; `staff_link_marks()`; `booked_by_account` in staff notices.
- [x] 2. Customer: agenda and package buttons, contact, "Não reconheço" with confirmation, notice pop-up, inbox and push texts.
- [ ] 3. Staff: marks on agenda cards, appointment sheet, customer form and client detail; "Agendado pela conta".
- [ ] 4. Legal: privacy, terms and business text, version 2026-12-18, "O que mudou" on the gate (documents stay Portuguese only, as today).
- [ ] 5. Rollback, dev database, gates, screenshots, push, report.
