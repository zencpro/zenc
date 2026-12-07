# Quick fixes batch (2026-12-07)

Status: approved by the user. One PR from main, implemented by the worker after /writing-plans.

## 1. Time slot grid keeps 4 columns

**Problem:** the time step sometimes shows 3 columns with an empty gap on the right. The user saw it on the dev web/PWA.
- `src/components/domain/TimeSlotPicker.tsx` uses fixed 76px slots in a `w-[328px] max-w-full` grid (4 × 76 + 3 × 8).
- Screen content is the viewport minus 40px of padding. When the browser shows a scrollbar, or on a ~360px phone, the grid narrows below 328px and the 4th slot wraps.

**Change:**
- The grid always has 4 columns. Each slot's width is `(gridWidth − 3 × 8) / 4`.
- The grid is at most 328px wide and centred, as today; on wide screens nothing changes.
- Rows stay left-aligned, and slot height and styles are unchanged.
- Prefer measuring the grid (`onLayout`) or a percentage width over hard-coding breakpoints. Choose the simplest approach that is exact on native and web.

**Tests:**
- Jest: at a 300px grid width, 4 slots sit on one row with equal widths; at 400px the grid stays 328px.
- Playwright: the booking time step and the reschedule time step on Chromium, Firefox and WebKit at a 360px-wide viewport show 4 slots per row.

## 2. Portuguese as the fallback language

**Decision:** Portuguese only as the fallback.
- The app keeps following the device/browser language when it is pt, en or es.
- Any other language (French, German, …) now falls back to Portuguese instead of English.
- A choice made in Perfil → Idioma still wins.

**Change:**
- `resolveLanguage` in `src/i18n/language.ts` returns `"pt"` for unsupported or missing codes. It currently returns `"en"`.
- `htmlLang` follows.
- i18next `fallbackLng` (for missing keys) becomes `"pt"`, the most complete locale, so a missing key never shows English to a Portuguese user.

**Tests:**
- Jest: `resolveLanguage` for "pt-BR", "es-AR", "en-US", "fr-FR", "", null and undefined;
- `effectiveLanguage` with a stored preference;
- the existing i18n tests still pass.

## 3. Dependabot alerts: force patched transitive versions

**Open alerts:**

| Package | Severity | Patched from |
|---|---|---|
| `ws` | high | 7.5.14 / 8.23.0 |
| `zod` | high | 4.6.6 (a transitive `zod@3.25.76`) |
| `terser` | medium | 5.51.3 |
| `glob` | medium | 13.0.7 / 14.0.6 |
| `minimatch` | medium | 11.0.1 / 11.0.8 |

Dependabot cannot update them: `security_update_not_possible`, because parents pin old ranges (Expo, Metro, Jest, ESLint, Sentry).

**Installed today:**
- ws 7.5.13 / 8.21.0 / 8.22.0;
- zod 3.25.76 / 4.6.7;
- glob 7.2.3 / 10.5.0 / 13.0.6;
- minimatch 3.1.5 / 9.0.9 / 10.2.6;
- terser 5.50.0.

PR #138 (Dependabot, terser 5.50.0 → 5.51.4, lockfile only, CI green) is merged first and covers terser.

**Change:**
- Add `overrides` in `package.json` that lift each vulnerable copy to its patched version within a compatible range. Example: `ws@7` to `^7.5.14`, `ws@8` to `^8.23.0`.
- Use nested or scoped overrides when one major must stay for a parent. Never force a major the parent cannot run.
- For a parent that truly needs an incompatible major (zod 3 vs the patched 4.x, glob/minimatch 7/9/10 vs 11+):
  - check the advisory's affected range against what is installed;
  - prefer the patched release on the same major if one exists;
  - if none exists and the parent breaks on the next major, leave that copy, and in the PR body list the alert, the parent and why it stays.
- Run `npm install` and commit the lockfile. `npm audit` afterwards: report what is left and why.

**Gates** (these packages are build and test tooling, so the whole pipeline must run):
- typecheck, eslint, the full Jest suite and `test:e2e:runner`;
- the Expo web export (`npx expo export --platform web`);
- the Android bundle through Metro;
- pgTAP on a clean DB;
- the full Playwright suite on the 3 engines, compared with main.

## Delivery

One PR from main with the three items, a commit per item. Merge and deploy on the user's word.
