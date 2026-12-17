# Staff override: phone-test batch Implementation Plan

**Goal:** Six fixes from the phone test of PR #153, one commit each, in order.

**Spec:** docs/superpowers/specs/2026-12-15-staff-override-design.md

**Tech:** Supabase migration 0113 + pgTAP 093, React Native (expo-router) steps, RNTL, Playwright.

## Tasks

1. **"Mostrar horários ocupados" toggle.** `list_staff_day_slots` gains `touches_at` (start free, service runs into the next appointment) and `occupied` now means the start is inside an appointment (migration 0113, pgTAP 093). `TimeStep` (staff): toggle off on every mount = customer grid (`get_available_slots`); on = staff rows, busy tiles + legend; a `touches_at` tile looks free and opens the dialog with "Este serviço vai até X e encosta no agendamento das Y". Tests: staff-time-step, staff-override-api, e2e.
2. **Closed/blocked days faded, "Outro horário" open.** `MonthCalendar` dims marked days (still tappable, no dot); `TimeStep` starts with the other-time field open when the day has no grid because it is closed/blocked.
3. **Price-on-request duration re-check.** Find why `overlap_allowed` was sent without a dialog; when the duration is set, `check_staff_booking` with the final duration, dialog on reasons; the override flag is only true after a confirmation. Every staff flow with a duration step.
4. **Web back = one step.** One mechanism for expo-router web (history entry per step + popstate) in every flow the Android-back fix covered.
5. **"Plano" in the professional's "O que agendar?"**, leading to the manual plan flow with presets; confirm the backend allows it.
6. **e2e:** moving a recurrence conflict onto an occupied time asks and books with `target_override`.

Each: failing test first, then code; gates at the end (tsc, eslint, Jest, affected Playwright, pgTAP 089-093).
