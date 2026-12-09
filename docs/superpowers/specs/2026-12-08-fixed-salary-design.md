# Fixed salary

Block C of the 2026-12-08 feedback. Decisions approved by the user; checked against the code on `origin/main` (bd5dab1): migrations 0026, 0044, 0060–0063, 0095, the payout notifications and the screens that read the pay type.

## Problem

A professional is paid by commission or pays chair rent. Some businesses pay a fixed salary, sometimes plus commission.

## What the code does today (matters for this block)

- **Changing the pay type rewrites the past.** `get_shop_report` and `get_my_professional_report` use the professional's *current* type for old appointments, and `set_professional_compensation` deletes the commission history when switching to chair rent (0060). Switching chair rent → commission writes the new percent from the beginning of time.
- **Switching to chair rent drops the balance.** The payout screens list only `compensation_type = 'commission'`, and the switch clears `payout_tracking_start` (0061).

Salary needs "applies from the date" (decision 2), so the type needs a history.

## Decisions (approved by the user, 2026-12-08)

- **C1 — which part of a payment is salary?** Revenue counts the fixed part when it is paid, but a payment is one number. A payment covers the commission still open first; the rest is salary. The split is stored on the payment when it is recorded, so it never moves later.
- **C2 — every type switch applies from its date,** commission ↔ chair rent included. Past reports and open balances stay as they were. It changes today's behaviour for that pair and fixes the history bug above.
- **C3 — no pro-rata.** The full amount falls due on every due date from the day it is set or changed (that day included); nothing for dates before. A monthly salary set on the 6th with day 5 is first due next month.
- **C4 — payments and balance in Ganhos.** Commission professionals see them in Perfil → Remuneração, not in Ganhos. Salaried professionals see the same card in both places; nothing changes for the others.

- **C1, refined 2026-12-08 (double count).** "The rest is salary" charged some money twice: with salary **and** commission, a payment above what was open (rounded up, an advance, or made before the work was marked completed) became "Salário pago", and Revenue charged that commission again when it accrued. Now the salary part is never above the salary owed: what is overdue, or, when nothing is, the next one. The rest is commission paid ahead. With 0% commission nothing changes. Known limit: with a commission, paying more than one salary in advance leaves the extra out of "Salário pago".
- "Repasses pagos no período" is information only (no total uses it) and contains the salary; its label says so when there is salary in the period.

## 1. The third type

"Salário fixo": amount (> 0), commission % (0–100, default 0) and when it is paid: weekly (weekday), biweekly (two fixed days of the month) or monthly (day). That schedule *is* the professional's payout schedule, the one Repasse already has, so there is one place and one rule; a salaried professional cannot have "no schedule". Days past the end of a month fall on its last day, as today.

## 2. History

`professional_pay_terms`: from when, type, salary amount, schedule and days. The commission % keeps using `professional_commission_rates` (0060).

- Nothing is backfilled. A professional with no rows has never changed: the columns on `professionals` apply to all time, as today.
- On the first change, the state being replaced is written "from the beginning", then the new one from now. The same for the percent.
- Switching type never deletes history.
- "Retroactive" (offered today only for a commission % change) rewrites the percent only since the current type began.
- Archiving a salaried professional records a term with no salary; reactivating records the salary again. Without this an archived person would accrue salary for ever.

## 3. What is owed

Computed, never stored: no job, nothing to keep in step.

- fixed = for each salaried term, the amount × the due dates between the later of (term start, tracking start) and the earlier of (day before the next term, today);
- commission = completed appointments since the tracking start, at the percent in force, **excluding those from a chair-rent period**;
- balance = fixed + commission − payments. Negative shows "Pago a mais".

The period split ("remanescente" / "período atual") counts a fixed amount due on the closing date as already closed, so on payday it is what is due.

## 4. Repasse and reminders

Salaried professionals appear in Repasse, can receive payments and are in the payday reminder (same notification, same wording). A professional who switched to chair rent stays listed while the balance is not zero, and can still be paid.

Tracking start survives a switch (today: cleared on chair rent, reset on the way back).

## 5. Receita

For a salaried professional: the appointments count 100% to the business; the commission part is a cost per completed appointment, as today; the fixed part is a cost on the date it was paid (`salary_cents` of the payment, C1), like paid chair rent counting as income.

- business income = revenue − commission − salary paid + rent paid;
- the professional's card shows "Salário pago" (and the commission, if any);
- an archived salaried professional with a salary payment in the period is still listed, so the cost is not lost;
- CSV: a "Salário pago" column only when someone has salary in the report;
- revenue by type (avulso / plano / pacote) and the average ticket are revenue figures and do not change.

## 6. Ganhos and the professional's screens

- Ganhos "Ganho no período" = commission of the period + salary fallen due in the period (up to today); a "Salário fixo" tile shows the second part; the CSV gets one "Salário fixo" line. The per-day and per-week charts show the commission only (the salary is not work of one day). Plus C4.
- Remuneração text: "Salário fixo: R$ 2.000,00 (mensal)" and, with a percent, "+ 10% de comissão".

## 7. Migration safety

`alter type … add value` cannot be used in the transaction that adds it, so the enum value is its own migration (**0098**) and everything else follows (**0099**). Tests: **081**.

Nothing changes for commission and chair-rent professionals who never switch. Proof: the same fixtures are read on a scratch database before and after the two migrations (shop report, professional report, payout overview and summary) and must match; 081 asserts the numbers; and the existing 013, 021, 023, 028, 042, 043, 044, 072 and 078 must pass untouched. The only new key in those outputs is zero salary.

## Out of scope

Labour charges (férias, 13º, INSS, FGTS), deductions and absences, payslips, pro-rata, entering salary owed from before it was set up.

## Order of work

Implement after block B (the branch is stacked on it): it uses the migration numbers after B's 0097 (block A has 0096).

## Found on the way (not fixed here)

- An archived chair-rent professional with a rent payment but no appointment in the period is left out of the report, and that rent with them.
- After a switch away from chair rent, a late rent payment can no longer be recorded (`record_rent_payment` checks the current type).
