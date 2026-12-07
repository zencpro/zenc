# Project status

Date: 2026-11-17
Status: feature-complete for the local MVP and in `main` (PRs up to #95); nothing is deployed, and there is no hosted
environment yet. The per-task history below is kept as the record of how it was built (Tasks 1-21).

## Current state (2026-11-17)

- **Product:** Zenc, a scheduling app for beauty businesses (barbershops, salons, nail and lash designers, braiders).
  Customer, owner and professional roles; Expo app for iOS/Android/Web on Supabase. Identity and vocabulary:
  decisions `015`, `017`, `018`.
- **0.5 readiness, part A (legal texts, consent gate):** privacy policy, terms and business agreement as public pages
  (`/privacidade`, `/termos`, `/contrato`) with per-document versions and a re-accept gate; lawyer review pending
  (`docs/legal/revisao-juridica.md`).
- **0.5 readiness, part C (owner setup form):** new shops start closed (`shops.setup_completed_at`, migration `0081`); the owner is routed to
  a `/setup` checklist, `complete_shop_setup` validates on the server, visitors see "Em breve" and bookings are rejected until it opens.
- **0.5 readiness, part D (e-mails):** Zenc-branded Portuguese auth e-mail templates (`supabase/templates/`), invites that name the
  business, and a 24 h reminder e-mail (own outbox row, Resend, opt-out "Lembretes por e-mail", migration `0082`).
- **Repository:** 63 migration files (0001-0060 and 0064-0066; 0061-0063 are reserved by the unmerged payouts work),
  45 pgTAP files, 18 decision records, three Edge Functions (`delete-account`, `dispatch-notifications`,
  `invite-professional`).
- **Not in `main`:** the professional payouts and commission-balance work (migrations `0061`-`0063`, `src/features/payouts`),
  which lives on the `feat-payouts-0N-*` branches and needs to be rebased onto the renamed code before it can land.
- **Latest verification (main at `ea88100`):** typecheck and ESLint clean; Jest 155 suites / 855 tests; pgTAP 45 files /
  664 tests on a reset database; Node runner tests 6/6; CI `verify` green. The web e2e suite was not part of CI then; it now runs there
  as the `e2e` job (see `docs/testing.md`).
- **Migrations policy** (decision `018`): migrations may be rewritten in place only until the first hosted deploy;
  after it they are append-only. Nothing is hosted yet, so this is still allowed.
- **Open:** splash screen, in-app wordmark component, trademark search for ZENC, store identifiers for `com.zencpro.app`,
  shop resolution by `*.zencpro.app`, device check of the shop theme and the new icons, hosted deploy
  (`docs/hosted-deploy.md`).

Note (2026-11-11): per-shop colour theme (decision 016): tokens read CSS variables, `deriveTheme` builds palettes from up to
three colours with contrast guarantees, and owners choose their colours in Manage > App appearance. Dark mode, logo and the
pre-sign-in theme per subdomain are not part of it.

Note (2026-11-11): the role formerly called `barber` is now `professional` everywhere (database, edge functions, app and
texts), and migrations 0001-0065 were rewritten in place because nothing was deployed. This file and `docs/decisions/` were
renamed with the code; `docs/superpowers/specs` and `plans` keep the old wording as history. See
`docs/superpowers/specs/2026-11-11-professional-rename-design.md`.

## Implemented

- Task 1 — repository, Expo shell, persistent test gate, and baseline docs
- Task 2 — shop/profile/Auth foundation and initial RLS
- Task 3 — professionals, services, customers, professional-services, owner CRUD screens, Task 3 docs
- Task 4 — weekly working periods, dated schedule overrides, owner-only schedule RLS, local shop-time helpers, and a minimal owner schedule editor
- Task 5 — appointment core schema, active professional occupancy exclusion constraint, and database-authoritative availability RPC
- Task 6 — atomic booking RPC, shop-local daily customer lock, owner override, stable booking errors, and appointment client contract
- Task 7 — cancellation/rescheduling RPCs, lifecycle domain errors, customer appointment/history views, and a minimal authenticated booking flow
- Task 8 — owner manual booking, bounded owner agenda reads, completed/no-show status RPCs, and minimal owner agenda/form screens
- Task 9 — owner-managed recurrence series, special-price appointment snapshots, exceptions, conflicts, 90-day idempotent materialization, and minimal monthly-customer/conflict screens
- Task 10 — transactional notification outbox, Expo token registration, bounded retry claiming, push dispatcher, 24-hour reminders, and repeatable recurrence jobs
- Task 11 — deterministic fictional seed, complete RLS matrix audit, seed contract tests, and database/security boundary docs
- Task 12 — password-reset/profile/settings routes, EAS/static-web configuration, release checks, and authenticated Web E2E coverage
- Task 13 — clean-state regression gate, acceptance matrix, decision records, and final release/testing handoff docs
- Task 21 — language setting: Profile > Settings > Language (Follow device, Português, Español, English) with a Confirm button — picking only marks the choice and the language changes on Confirm (`app/(customer)/me/language.tsx`). The preference is per device (`zenc.language`, stored through the key-value storage helper that was moved out of `supabase/client.ts` into `src/lib/key-value-storage.ts`), loaded by `AppProviders` before the first screen, and honoured by the foreground re-read; `RadioBlock` is the new reusable selection list. Decision 012 amended; plan: `docs/superpowers/plans/2026-10-01-language-setting.md`. The owner and professional screens have no selector yet, and push notifications keep the locale registered per token (registration is still not wired).
- Task 20 — customer profile hub: the Profile tab is a hub with a round avatar (photo upload to the public `avatars` bucket through `expo-image-picker`, resized to a 512 px JPEG with `expo-image-manipulator`, initial as fallback) and blocks of menu rows (My data, Security, Settings, Privacy and data, About) plus Sign out; inner screens live in `app/(customer)/me/*` (name/phone/e-mail change, password change with current-password check on a throwaway client, data export, terms and account deletion, version). Migration `0027` adds `profiles.avatar_path` (the object path, never a URL), the bucket and its owner-only storage policies, `set_my_avatar`, and a trigger that copies a confirmed login e-mail change to `customers.email`; `delete-account` also removes the user's avatar folder. New reusable components `Avatar`, `MenuBlock`, `ScreenHeader` for the owner and professional retrofits. Also: Brazilian phone mask `(11)91234-5678` (`formatPhone`, used in My data and signup), an optional nickname ("how you want to be called", migration `0028`, asked at signup and in My data, used by the Home greeting and the profile header), and the avatar upload now takes its bytes from the image manipulator's base64 (`fetch().arrayBuffer()` stored a 14-byte file on the phone); `Avatar` falls back to the initial when the image fails to load. Also fixed `AppProviders`: `USER_UPDATED` and `TOKEN_REFRESHED` no longer raise the loading gate, which used to unmount the navigator and send the user back to Home after a password/e-mail change or a token refresh. Spec: `docs/superpowers/specs/2026-09-30-customer-profile-design.md`, plan: `docs/superpowers/plans/2026-09-30-customer-profile.md`.
- Task 19 — month calendar follows the finger: the months of the booking window sit in a strip that slides under the finger (native pan driving a Reanimated shared value on the UI thread), then settles on the next month, the previous one, or snaps back (distance past 30% of a page or a flick); damped at the first and last month. Design: the "Month swipe" section of `docs/superpowers/specs/2026-09-29-swipe-navigation-design.md`.
- Task 18 — swipe navigation: dragging sideways changes month in the calendar (first version switched on release — superseded by Task 19 —, as a native `react-native-gesture-handler` pan because JS gestures are cancelled inside the Android pager) and moves between the customer tabs with the page following the finger. Tabs moved into `app/(customer)/(tabs)/` and render through expo-router's `TopTabs` (new dependencies `react-native-tab-view`, `react-native-pager-view`, `react-native-gesture-handler`); the pager is locked on `/book/date`, and `/reschedule` is now a stack screen above the tabs. Spec: `docs/superpowers/specs/2026-09-29-swipe-navigation-design.md`, plans: `docs/superpowers/plans/2026-09-29-swipe-navigation.md` and `2026-09-30-native-month-swipe.md`.
- Task 17 — month calendar: the book date step and the reschedule screen use a month grid (Sunday-first columns, month navigation, no past months) with a 30 day booking window instead of the 14 day carousel; the Agenda tab keeps the strip. Plan: `docs/superpowers/plans/2026-09-28-month-calendar.md`.
- Task 16 — professional side: `professional` role (owner invite through the `invite-professional` Edge Function), professional-scoped agenda/status/profile/earnings RPCs, own schedule blocks, per-professional compensation (commission or chair rental, owner-managed), report-only earnings dashboard, `(professional)` screens (`/my-agenda`, `/earnings`, `/my-profile`) and owner invite/compensation controls, in pt/en/es (see `docs/decisions/013-professional-role.md`). Migrations `0025`/`0026`.
- Task 15 — device language: the whole app (customer, auth, legal, owner screens, error messages) follows the device language in Portuguese (Brazil), English or Spanish, with English as the fallback; push notifications now carry real text in the token's language instead of the raw event code (see `docs/decisions/012-device-language.md`).
- Task 14 — customer frontend: signup, redesigned auth, customer tab navigation (Home/Book/Agenda/Profile), agenda calendar with cancel/reschedule, profile edit, LGPD consent/export/account deletion, and the `0023` self-service RPCs (see `docs/decisions/011-customer-self-service-and-lgpd.md`). Also fixed two defects that left the design system unstyled: `global.css` was never imported, and Reanimated animated components dropped NativeWind classes on web.

## Current MVP boundary

Availability calculates 15-minute candidate starts from local weekly periods plus dated openings minus blocks. A candidate must contain the full, arbitrary positive service duration plus the professional buffer and its occupied range must not intersect an active scheduled or confirmed appointment's `[starts_at, occupied_until)` range. Professional buffers are stored on the professional, snapshot onto appointments, and extend occupancy without changing the returned service `ends_at`.

`get_available_slots(professional_id, local_date, professional_service_id)` uses the professional's shop timezone and returns only `local_date`, `local_time`, `starts_at`, and `ends_at`. It is callable by anonymous/public clients through a security-definer RPC; schedules and appointments remain private tables with no direct anonymous or customer access.

Task 5 deliberately creates `0010_appointments_core.sql` before `0011_availability_functions.sql`, then hardens it in `0012_availability_hardening.sql`: availability must see occupied appointment ranges. Task 6 adds `0013_booking_functions.sql` for atomic booking, actor authorization, the shop-local daily limit, owner override, and stable error codes. The PostgreSQL exclusion constraint remains the race-safe occupancy guard.

Task 7 adds `0014_appointment_lifecycle.sql`. Customers can cancel or reschedule only their own scheduled/confirmed appointment when the database clock is at least 90 minutes before the current start; exactly 90 minutes is allowed. Shop owners may override this cutoff. Rescheduling locks and changes the existing row in one RPC transaction, temporarily removes its own active occupancy only while verifying the new slot, and rolls the original state back if the new target is unavailable. Customers may read only their own appointment rows; anonymous callers and other customers cannot read them. There is intentionally no broad owner appointment-read policy until Task 8 defines the agenda query boundary.

The minimal customer flow is `/book` → professional → service → local date → availability/review. It uses the existing public catalog and availability boundaries, React Query, React Hook Form, and Zod client validation; `book_appointment` remains authoritative. The shared route guard redirects owners away from the customer booking group, and review requires an active customer row bound to the signed-in customer before submitting source `customer`. `/appointments` and `/history` are customer-only routes; appointments include a minimal ISO timestamp reschedule action.

Task 8 adds an owner-only manual-booking path that calls the existing atomic `book_appointment` RPC with source `owner`; the client never grants owner authority. `list_owner_agenda` and `list_owner_agenda_overrides` are bounded security-definer RPCs over an inclusive local-date range (maximum 32 dates) with appointment `limit`/`offset` pagination. They expose only the requesting shop owner's appointment/customer/professional names and relevant overrides; customers, anonymous callers, and other shop owners are denied. `set_owner_appointment_status` is the only client path for terminal `completed` and `no_show` transitions from scheduled/confirmed rows; appointments remain visible as history. The owner UI is day-first, with bounded week/month queries, range/page navigation, status buttons, and a manual form that chooses customer, active professional-service, local date, authoritative available time, and notes.

Task 9 adds `recurrence_series`, explicit cancelled-occurrence exceptions, and unresolved conflict records. Series use a shop-local anchor date/time with a positive `interval_weeks`; materialized appointments retain UTC timestamps, `source = recurrence`, a unique local series/date identity, and an immutable optional owner special-price snapshot. `ensure_recurrence_window(shop_id, through_date)` is owner-only, serializes one shop with an advisory lock, caps generation at 90 local days ahead, and uses the same booking/availability/GiST occupancy path as ordinary appointments. Every owner series mutation—edit, activation change, occurrence cancellation, and series end—now acquires that exact per-shop transaction lock before its authoritative series read and mutations, so it serializes with materialization. A schedule block or manual appointment produces one conflict at the requested occurrence rather than an automatic replacement. Cancelling one occurrence writes and retains its explicit exception without ending the series; ending a series cancels only future materialized appointments and resolves any still-open future conflict while retaining its history and resolution timestamp. Editing is prospective by decision: every already materialized occurrence, including future dates, is preserved unchanged and only later materialization uses the new configuration.

Not implemented:

- A credentialed EAS Android/iOS build and store submission; those require external EAS credentials and store metadata.

## Verification evidence

Verified on 2026-08-13:

- Focused database: `HOME=/tmp SUPABASE_DISABLE_TELEMETRY=1 npx supabase test db --local supabase/tests/004_availability.sql` — PASS (`31` pgTAP assertions).
- Focused client: `npm test -- --runInBand tests/unit/availability-contract.test.ts tests/integration/availability.test.ts` — PASS (`4` tests).
- Complete gate: `HOME=/tmp SUPABASE_DISABLE_TELEMETRY=1 npm run verify` — PASS.
  - typecheck and lint — PASS
  - Jest — PASS (`14` suites, `49` tests)
  - Node Web-runner checks — PASS (`3` tests)
  - database tests — PASS (`130` pgTAP assertions across `5` files)
- Focused Task 6 checks: booking pgTAP — PASS (`15` assertions); booking Jest suites — PASS (`7` tests).
- Focused Task 7 checks: `npm test -- --runInBand tests/integration/lifecycle.test.ts` — PASS (`10` tests); `HOME=/tmp SUPABASE_DISABLE_TELEMETRY=1 npx supabase test db --local supabase/tests/006_lifecycle.sql` — PASS (`17` pgTAP assertions).
- Web E2E: `npm run test:e2e:web` — PASS (`3` Playwright tests), including the authenticated customer booking wizard with deterministic intercepted Supabase REST.
- Complete gate: `HOME=/tmp SUPABASE_DISABLE_TELEMETRY=1 npm run verify` — PASS: typecheck, lint, `62` Jest tests in `15` suites, `3` Node Web-runner tests, and `147` pgTAP assertions across `6` files.
- Review follow-up: focused auth/lifecycle Jest — PASS (`16` tests); lifecycle pgTAP — PASS (`17` assertions), including Customer A/B/anonymous RLS and two reschedules contending for one target; Web E2E — PASS (`5` Playwright tests), including owner booking redirect and customer rescheduling UI.
- Review follow-up complete gate: `HOME=/tmp SUPABASE_DISABLE_TELEMETRY=1 npm run verify` — PASS: typecheck, lint, `62` Jest tests in `15` suites, `3` Node Web-runner tests, and `147` pgTAP assertions across `6` files.
- Focused Task 8 database: `HOME=/tmp SUPABASE_DISABLE_TELEMETRY=1 npx supabase test db --local supabase/tests/007_owner_booking.sql` — PASS (`15` pgTAP assertions), covering owner same-day override, customer rejection, agenda pagination, shop isolation, blocks, status authorization, and completed/no-show history.
- Focused Task 8 client: `npm test -- --runInBand tests/integration/owner-booking.test.ts` — PASS (`6` tests).
- Task 8 Web E2E: `npm run test:e2e:web` — PASS (`6` Playwright tests), including the deterministic owner agenda/manual-booking flow.
- Task 8 complete gate: `HOME=/tmp SUPABASE_DISABLE_TELEMETRY=1 npm run verify` — PASS: typecheck, lint, `68` Jest tests in `16` suites, `3` Node Web-runner tests, and `162` pgTAP assertions across `7` files.
- Task 9 hardening database: `HOME=/tmp SUPABASE_DISABLE_TELEMETRY=1 npx supabase test db --local supabase/tests/008_recurrence.sql` — PASS (`41` pgTAP assertions), covering future-conflict resolution, the exact shared shop lock on every owner series mutation, retained cancellation exceptions, owner-only RPC access, repeated materialization, and the database series/local-date uniqueness guard in addition to the original recurrence cases.
- Task 9 focused client: `npm test -- --runInBand tests/integration/recurrence.test.ts tests/integration/recurrence-concurrency.test.ts` — PASS (`4` tests).
- Task 9 Web E2E: `npm run test:e2e:web` — PASS (`7` Playwright tests), including the mocked owner recurrence/conflict flow.
- Task 9 complete gate: `HOME=/tmp SUPABASE_DISABLE_TELEMETRY=1 npm run verify` — PASS: typecheck, lint, `72` Jest tests in `18` suites, `3` Node Web-runner tests, and `203` pgTAP assertions across `8` files.
- Focused Task 10 client: `npm test -- --runInBand tests/integration/notifications.test.ts` — PASS (`2` tests).
- Focused Task 10 database: `HOME=/tmp SUPABASE_DISABLE_TELEMETRY=1 npx supabase test db --local supabase/tests/009_notifications.sql` — PASS (`32` pgTAP assertions), covering transactional event triggers, false-cancellation prevention during rescheduling, token registration, bounded retries, inactive tokens, reminders, and recurrence jobs.
- Task 10 complete gate: `HOME=/tmp SUPABASE_DISABLE_TELEMETRY=1 npm run verify` — PASS: typecheck, lint, `74` Jest tests in `19` suites, `3` Node Web-runner tests, and `235` pgTAP assertions across `9` files.
- Task 11 seed contract: `npm test -- --runInBand tests/integration/seed-contract.test.ts` — PASS (`2` tests); full RLS audit `010_full_rls.sql` — PASS (`29` pgTAP assertions).
- Task 12 Web E2E: `npm run test:e2e:web` — PASS (`9` Playwright tests); static export: `npm run export:web` — PASS (`42` routes).
- Task 13 clean-state gate: `HOME=/tmp SUPABASE_DISABLE_TELEMETRY=1 npx supabase db reset --local` followed by `HOME=/tmp SUPABASE_DISABLE_TELEMETRY=1 npm run verify` — PASS: `20` Jest suites/`76` tests, `3` Node Web-runner tests, and `264` pgTAP assertions across `10` files.

Verified on 2026-09-30 (Task 19, the calendar follows the finger):

- Typecheck and lint clean, Jest `69` suites / `356` tests, `npm run test:e2e:web` `47` passed, run with `.env.local` moved aside (it points the e2e sessions at the LAN host and sends every test to `/login`). Not rerun: `npm run test:db` (this task changes no SQL).
- In the browser at 390x700 the strip's transform followed the pointer (`translateX` 0, then -100 and -160 while dragging), settled on one page width at release and showed October; a short drag back returned to October. The mid-drag screenshot shows September sliding out and the first columns of October sliding in.
- Confirmed on the phone: the user tested it manually (Android, Expo Go) on 2026-09-30 and it behaves as wanted. The feel is tuned by constants if it ever needs adjusting: `COMMIT_FRACTION`, `FLICK_VELOCITY`, `SWIPE_CLAIM_PX` in `src/lib/gestures/swipe.ts` and `SETTLE_MS` in `MonthCalendar.tsx`.

Verified on 2026-09-30 (Task 18 fix, month swipe on Android):

- The responder-based month swipe never worked on Android: inside the tab pager, `react-native-pager-view` cancels JS touches after about 8 dp (`touchCancel` seen in the device log). The swipe is now a native `Gesture.Pan()` from `react-native-gesture-handler` (`~2.32.0`) under a `GestureHandlerRootView`. On a real phone (Expo Go, Android) five drags were logged with `gh active` and `gh end` `success true`, translations about ±110 to ±175 dp, directions `next`/`previous` as dragged.
- Jest `66` suites / `324` tests, `3` runner tests, typecheck and lint clean, `npm run test:e2e:web` `38` passed, `npm run export:web` OK. pgTAP unchanged from before (the same two "three customers" asserts count the extra customer from manual phone testing; no SQL changed).
- After merging `main` (the professional-side work, PR #4) into this branch: typecheck and lint clean, Jest `69` suites / `349` tests, `npm run test:e2e:web` `45` passed (`38` here plus the `7` in `professional-side.web.spec.ts`), `npm run export:web` OK. pgTAP was not rerun on the merged tree here (this branch changes no SQL, and the local database does not have migrations `0025`/`0026`); CI runs it on a clean database.
- Not confirmed by me: what the calendar looked like on screen after each drag (only the log). The pager against the Agenda strip and the iOS edge-back gesture are still unchecked on devices.

Verified on 2026-09-29 (Task 18):

- Jest `66` suites / `324` tests, `3` Node Web-runner tests, typecheck and lint clean; `npm run test:e2e:web` `38` passed (new `swipe.web.spec.ts`: tab swipe, and month swipe on the booking date step); `npm run export:web` OK.
- pgTAP: same `292` of `294` as Task 16 (two "three customers" asserts count the extra customer from manual phone testing on the local database); no SQL changed.
- Checked in a browser at 390x700: the current page slides with the pointer and the next one is already mounted (Agenda to Profile checked); Agenda strip and tab bar unaffected. Not checked on a device: pager-view on Android/iOS and the horizontal strip inside the native pager. On a single-shop database the first visit to Book shows a blank page during the drag, because `book/index` is only a `<Redirect>` that waits for focus (existing behaviour).

Verified on 2026-09-28 (Task 17):

- Jest `64` suites / `302` tests, `3` Node Web-runner tests, typecheck and lint clean; `npm run test:e2e:web` `36` passed (the booking spec now walks the month navigation); `npm run export:web` OK.
- pgTAP: `292` of `294` assertions passed locally. The two failures are `010_full_rls.sql` tests 3 and 21 ("three customers"), which count a fourth customer created by manual testing on the local database (a real sign-up on a phone); this task changes no SQL. Run `npx supabase db reset` first when a pristine database is needed (CI does).
- Layout checked in a browser at 360x640 (`en`, `pt`) and 1100x800 (`es`): columns align with the weekday header, past days are dimmed, the selected day is `ink`, the continue button stays on screen, no horizontal overflow.

Verified on 2026-09-29 (Task 16), on the local stack started with `supabase start -x postgres-meta,studio,imgproxy,vector,logflare,edge-runtime,supavisor,realtime,storage-api,mailpit,kong,postgrest` (the excluded images could not be pulled here) and migrations applied from scratch:

- `npm run typecheck`, `npm run lint` — PASS; Jest — PASS (`65` suites / `307` tests); `npm run test:e2e:runner` — PASS (`3`).
- pgTAP — PASS: `331` assertions across `13` files (new `013_professional_role.sql`, `37`), run with `psql -f` per file because the `pg_prove` image could not be pulled (so `npm run test:db` itself was not run).
- Web E2E — PASS (`43` Playwright tests, `7` new in `professional-side.web.spec.ts`), run against a warmed `expo start --web` server with the local Chromium because the cold-start ping in `scripts/run-e2e-web.mjs` times out in this sandbox; `npm run export:web` — PASS.
- Not verified: the `invite-professional` Edge Function end to end (no SMTP / Edge runtime here); see decision 013.

Verified on 2026-09-25 (Task 15), on a freshly reset local database:

- `npm run verify` — PASS: typecheck, lint, Jest (`62` suites / `282` tests), `3` Node Web-runner tests, and `294` pgTAP assertions across `12` files (including `012_notification_locale.sql`, `9` assertions).
- `npm run test:e2e:web` — PASS (`36` Playwright tests; existing specs run with the browser locale pinned to `en-US`, plus new `pt-BR`, `es-ES` and unsupported-language fallback specs).
- `npm run export:web` — PASS.
- The `dispatch-notifications` function was exercised on the local stack with `supabase functions serve`; screens were checked in a browser at 360px in all three languages. Details and limits are in `docs/decisions/012-device-language.md`.

Verified on 2026-09-23 (Task 14), on a freshly reset local database:

- `npm run verify` — PASS: typecheck, lint, Jest (`49` suites / `202` tests at the time of the gate), `3` Node Web-runner tests, and `285` pgTAP assertions across `11` files (including `011_customer_self_service.sql`, `21` assertions; `010_full_rls.sql` passes on this branch).
- `npm run test:e2e:web` — PASS (`25` Playwright tests), including signup, tab navigation, agenda cancel/reschedule, profile edit, data export and deletion-blocked, plus a computed-style check that design-system buttons are styled.
- `npm run export:web` — PASS.
- Screens were also inspected visually in the browser at desktop and 390px widths (login, signup, home, agenda with actions, reschedule).

No Web smoke was run for Task 5 because it changes no route or rendered UI; the availability client is covered at the RPC/query contract boundary.

## Missing customer features batch (2026-10-01)

Branch `feat-missing-features`; spec `docs/superpowers/specs/2026-10-01-missing-features-design.md`, plan `docs/superpowers/plans/2026-10-01-missing-features.md`, decision `docs/decisions/014-shop-info-and-hours.md`.

- Signup asks for the password twice.
- Home, Agenda and the professional list show an error with a "Try again" button and support pull-to-refresh.
- The booking review shows professional, service, duration, price and date; reschedule shows the appointment being moved.
- Shop info: address, phone/WhatsApp and weekly hours with breaks (owner editor at `/shop`, migration `0030`); the customer Home shows them and a locked cancel/reschedule offers Call/WhatsApp.
- Agenda: "Add to calendar" (`.ics`) on upcoming items and "Book again" on history items.
- Push token registration runs after customer sign-in (`expo-notifications`).
- Checked in a browser against the local stack: signup mismatch error, owner editor (validation, save, persisted rows), Home card, review summary, reschedule card, `.ics` content, locked-state contact buttons, "Book again". Not browser-checked: the error/retry state and pull-to-refresh (unit-tested only).

**Pending / limits of this batch:** push delivery needs a dev build on a real device and an EAS `projectId` (`eas init`; without it registration returns without a token); the native `.ics` share sheet (`expo-file-system` + `expo-sharing`) is untested on a device; apply migration `0030` to the hosted Supabase project; hours are informational and do not limit booking.

## Known limitations

- Task 20: the `avatars` bucket is public-read with UUID paths (not listable); an avatar file can be orphaned if removing the previous one fails; the native (Expo Go) photo upload path is not covered by any automated test and needs a device check; owner and professional profile screens do not use the hub yet; `npm run test:e2e:web` fails on a machine whose `.env.local` holds a LAN Supabase URL (move the file aside to run it).
- Task 16: per-service commission, per-professional weekly hours, payment processing and billing are out of scope; the invite Edge Function is untested end to end; a deactivated professional only sees a "not linked" error; avatar is a URL, not an upload.

- Task 15: push token registration is not wired into the app yet, so the device language only reaches the server once it is; English and Spanish copy (legal and notification text especially) needs a native reader; recurrence conflict `reason`/`status` codes on the owner screen are still shown raw.

- Task 14: the `delete-account` Edge Function has no automated test (the repo has no Deno runner); it was verified manually against the local stack (CORS preflight, 401, and a full signup → bootstrap → delete → anonymized-row check, see `docs/decisions/011-customer-self-service-and-lgpd.md`); customer e2e specs mock Supabase REST, so real Auth/RLS execution for the new RPCs is covered by pgTAP only. The agenda calendar strip starts at today, so a day with an appointment can sit off-screen on narrow phones. Professional-role and owner-screen retrofits are separate cycles.

- The database exclusion constraint and transaction-scoped daily lock are implemented. A true network-backed two-session race fixture is deferred to release hardening; the current Jest test verifies the client loser contract and pgTAP verifies the database conflict behavior.
- The lifecycle Web E2E mocks Supabase REST because this harness has no provisioned authenticated database fixture. It does not claim real Auth/RLS/database execution; `006_lifecycle.sql` proves RLS and sequential target exclusion, while the Jest mock proves the client concurrent-loser contract. A network-backed two-session concurrent-reschedule race remains release-hardening work.
- Availability intentionally does not resolve conflicting override records beyond the existing all-day and timed-block behavior.
- Owner agenda is a bounded list, not drag/drop or a full calendar. It does not materialize recurrence conflicts; recurrence is Task 9. The manual-booking form deliberately reuses existing customers rather than adding quick customer creation.
- Recurrence materialization currently runs when an owner creates or edits a series; conflicts are deliberately not moved or rebooked automatically. The owner can open a prefilled WhatsApp message and book a replacement manually.
- Notification delivery is asynchronous: deferred appointment/conflict triggers enqueue immutable events, the service-role Edge Function claims at most 100 rows per batch, and failed deliveries retry up to three times with bounded delay. Expo push delivery is not part of the appointment transaction.
- Local migration scheduling only registers `pg_cron` jobs when the extension is available. Deployments without `pg_cron` must invoke `enqueue_notification_reminders()` and `materialize_recurrence_job()` externally.
- EAS preview/store builds were not run locally because they require external credentials and project/store configuration; the repository contains the profiles and static export check.
- The recurrence proof executes repeated window calls plus the database uniqueness guard and pgTAP regression assertions for the exact shared advisory-lock expression used by materialization and every owner series mutation. The harness does not open two real database sessions, so it does not claim a true materialization/mutation race; that fixture remains release-hardening work.
- Existing environment warnings remain: the Node runner emits `MODULE_TYPELESS_PACKAGE_JSON`, and Supabase warns that `[inbucket]` is deprecated in favor of `[local_smtp]`.
