# Quick fixes batch Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Three small fixes in one PR: the time-slot grid keeps 4 columns on any width, Portuguese becomes the fallback language, and the vulnerable transitive `ws`, `zod`, `glob` and `minimatch` are lifted where a parent can run the patched version.

**Architecture:** (1) `TimeSlotPicker` measures its grid with `onLayout` and gives each slot `(gridWidth − 3 × 8) / 4`. (2) `resolveLanguage` returns `"pt"` for anything that is not pt, en or es, and i18next's `fallbackLng` becomes `"pt"`. (3) `package.json` `overrides` (scoped by parent where a major must stay), a regenerated lockfile, and the whole build/test pipeline as the check.

**Tech Stack:** React Native / react-native-web, NativeWind, i18next, Jest + RNTL 14, Playwright, npm overrides, Expo export, Metro.

**Spec:** `docs/superpowers/specs/2026-12-07-quick-fixes-batch-design.md`

## Global Constraints

- One commit per item, red test first where there is behaviour. No push, no force push, no `db reset`. `.env.local` stays as found (moved aside only for e2e).
- The grid is at most 328px wide and centred; rows stay left-aligned; slot height and styles do not change (`h-slot-height`, same classes).
- pt, en and es browsers keep being followed; a stored Perfil → Idioma choice still wins (`effectiveLanguage`). The e2e specs pin `locale: "en-US"` and stay in English.
- Item 3: stay on compatible majors; never force a major a parent cannot run; whatever cannot be fixed stays and the report names the alert, the parent and the reason. Terser is already covered by #138.

## File Structure

- Modify `src/components/domain/TimeSlotPicker.tsx`; tests `tests/unit/time-slot-picker.test.ts`; e2e `tests/e2e/booking.web.spec.ts` (time step) and `tests/e2e/reschedule-steps.web.spec.ts`, or a new `tests/e2e/time-grid.web.spec.ts`.
- Modify `src/i18n/language.ts`, `src/i18n/index.ts`; tests `tests/unit/language.test.ts`, `tests/unit/i18n-init.test.ts`.
- Modify `package.json` (`overrides`), `package-lock.json`.

---

### Task 1: The time slot grid always has 4 columns

**Files:**
- Modify: `src/components/domain/TimeSlotPicker.tsx`
- Test: `tests/unit/time-slot-picker.test.ts`, then Playwright at 360px.

**Interfaces:**
- Produces: `TimeSlotPicker` unchanged props. Each slot's wrapper width is `(gridWidth − 24) / 4` once the grid is measured; before the first layout it keeps 76px (the old width) so nothing jumps on native.

- [ ] **Step 1: Failing Jest tests.** Fire the `layout` event on the grid (`${testID}-grid`, `nativeEvent.layout.width`):
  - at 300px: the 4 slot wrappers all have width `(300 − 24) / 4 = 69`, and the grid is not wider than its container;
  - at 400px (a container wider than the cap): the slot width is `(328 − 24) / 4 = 76` — the grid itself stays `maxWidth: 328`;
  - at 360px − 40px padding (320px): width `74`;
  - before any layout: slots keep `76`;
  - 5 slots: the 5th starts a new row (same slot width), rows stay left-aligned.
  The grid is `width: "100%", maxWidth: 328` and the slot width reads from the measured grid width, so a unit test can assert the style of `time-slot-<time>-scale`'s wrapper.
- [ ] **Step 2: Run, see them fail** (`npx jest tests/unit/time-slot-picker.test.ts`).
- [ ] **Step 3: Implement.** In `TimeSlotPicker` keep the outer `items-center` view; the grid view gets `className="max-w-[328px] w-full flex-row flex-wrap gap-2"`, `onLayout={(e) => setWidth(e.nativeEvent.layout.width)}`; `Slot` takes `width` and applies it to the classed `Pressable` through `style={{ width }}` (replacing `w-[76px]`). `slotWidth = width > 0 ? Math.floor? no: (width − 24) / 4 : 76` — use the exact value, not a floor, so four slots plus three gaps fill the row.
- [ ] **Step 4: Run Jest** — PASS (all of `time-slot-picker.test.ts` and the specs that render the picker).
- [ ] **Step 5: Playwright.** New checks on the booking time step and the reschedule time step at a 360px viewport: with the page's own scrollbar the grid still shows 4 slots per row (compare the `y` of the first four slots and that the fifth is below), equal widths, and the grid does not exceed 328px at 1280px. Run on Chromium, Firefox and WebKit.
- [ ] **Step 6: Commit** — `fix(booking): the time slot grid always has 4 columns`

---

### Task 2: Portuguese as the fallback language

**Files:**
- Modify: `src/i18n/language.ts`, `src/i18n/index.ts`
- Test: `tests/unit/language.test.ts`, `tests/unit/i18n-init.test.ts`

**Interfaces:**
- `resolveLanguage(code)`: `pt`, `es`, `en` by the base code (`pt-BR`, `es-AR`, `en-US`, `pt_PT`), anything else — `fr-FR`, `""`, `null`, `undefined` — is `"pt"`. `htmlLang` follows (`pt-BR`). `i18n.init({ fallbackLng: "pt" })`.

- [ ] **Step 1: Failing tests.** `language.test.ts`: the table now expects `fr → pt`, `"" → pt`, `null → pt`, `undefined → pt`, and still `pt-BR/es-AR/en-US → pt/es/en`; `effectiveLanguage("device", "fr-FR")` is `pt`, a stored `en` preference wins over a `fr` device, `htmlLang(resolveLanguage("de"))` is `pt-BR`. `i18n-init.test.ts`: `i18n.options.fallbackLng` includes `pt`, and a device whose language is unsupported starts in Portuguese (mock `getLocales`).
- [ ] **Step 2: Run, see them fail.**
- [ ] **Step 3: Implement** the two one-line changes (`: "en"` → `: "pt"` in `resolveLanguage`; `fallbackLng: "pt"`), and update the comment above `resolveLanguage` if there is one.
- [ ] **Step 4: Run** the whole `tests/unit` i18n/language family and `npx jest` for anything that relied on the English fallback (fix such a test only if it asserts the old fallback).
- [ ] **Step 5: Commit** — `feat(i18n): Portuguese is the fallback language`

---

### Task 3: Patched versions of ws, zod, glob and minimatch

**Files:**
- Modify: `package.json` (`overrides`), `package-lock.json`

**Method (no test code: the pipeline is the test).**

- [ ] **Step 1: Inventory.** `npm audit --json` and `npm ls ws zod glob minimatch --all` give the installed copies and their parents. For each alert read the advisory's affected range and look for a patched release on every installed major (`npm view <pkg>@<major> version`). Record a table: alert, installed copies, parents, patched on the same major?, parent compatible with the next major?
- [ ] **Step 2: Decide per package.**
  - `ws`: `7.5.14` exists on the 7 line and `8.23.x` on the 8 line → scoped overrides `"ws@7": "^7.5.14"`, `"ws@8": "^8.23.0"` (same-major, safe).
  - `glob@13`: `13.0.7` on the same major → in range of `^13.0.6`, a plain reinstall/override.
  - `zod`, `glob@7/10`, `minimatch@3/9/10`: patched only on a higher major. Check the parent (`npm ls <pkg> --all`) and its declared range; a higher major is only overridden for a parent that declares it can run it, else it stays and is reported with the parent and the reason.
- [ ] **Step 3: Apply** the overrides that survive Step 2, `rm -rf node_modules && npm install`, commit the lockfile diff only if `npm ci` reproduces it (`npm ci` must pass).
- [ ] **Step 4: Verify the pipeline** (these are build and test tools): `npx tsc --noEmit`, `npm run lint`, `npx jest`, `npm run test:e2e:runner`, `CI=1 npx expo export --platform web`, `npx expo export --platform android` (Metro bundle), `npx supabase test db` on a clean database compared with main, and the full Playwright suite on the three engines compared with main. Any regression: revert that override and leave the alert unfixed.
- [ ] **Step 5: `npm audit`** and record what is left, per alert: package, installed copy, parent, why it stays.
- [ ] **Step 6: Commit** — `chore(deps): lift the vulnerable transitive ws and glob, with scoped overrides` (the message lists what stays and why).

---

## Gates (before reporting)

- `npx tsc --noEmit`, `npm run lint`, `npx jest`, `npm run test:e2e:runner`.
- `CI=1 npx expo export --platform web` and the Android bundle through Metro (`npx expo export --platform android`).
- pgTAP on a clean database (scratch database from `pg_dump` of the local schema with `btree_gist`, `pgcrypto`, `uuid-ossp` created first, plus `supabase/seed.sql`; grep for `^\s*not ok` and `ERROR`), compared with main; no SQL changes are expected.
- Playwright on Chromium, Firefox and WebKit: the full suite compared with main (known on main today: `owner-shop.web.spec.ts:179`, `owner-conflicts.web.spec.ts:121`, and `notifications-prompt`/`web-push` only on Chromium), plus the new 360px time-step checks.
- Not verifiable here: the slot grid on a real phone; the Android bundle is built, not run.

## Self-review

- Spec coverage: item 1 grid + Jest + 360px Playwright (T1); item 2 `resolveLanguage`, `htmlLang`, `fallbackLng`, tests (T2); item 3 overrides, lockfile, audit, gates (T3). Terser: confirmed by `npm audit` after the merge of #138.
- Names used across tasks: `TimeSlotPicker`, `resolveLanguage`, `fallbackLng`, `overrides`.
