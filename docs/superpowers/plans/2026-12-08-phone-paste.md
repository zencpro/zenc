# Phone paste Implementation Plan

> **For agentic workers:** implement inline, test first.

**Goal:** pasted Brazilian numbers land correctly in every phone field.

**Spec:** `docs/superpowers/specs/2026-12-08-phone-paste-design.md`

### Task 1: normalisation and paste

**Files:** `src/features/account/phone.ts`, `src/components/ui/MaskedInputs.tsx`; tests `tests/unit/phone.test.ts`, `tests/unit/masked-inputs.test.ts`.

**Interfaces:** `phoneDigits(input: string): string` (unchanged signature); new `phoneFromEdit(previousText: string, nextText: string): string`, used by `PhoneInput` with `previousText = formatPhone(value)`.

- [ ] Failing table tests for the prefixes and for paste over an existing number.
- [ ] Implement; tests pass.
- [ ] Commit `fix(phone): pasted numbers with long-distance prefixes or over an existing number`.

## Gates

`npx tsc --noEmit`, `npx eslint .`, `npx jest`, `npm run test:db` (no SQL change), Playwright.
