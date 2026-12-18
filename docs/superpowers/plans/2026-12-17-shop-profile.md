# Shop Profile (hub, Part 1) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans, inline (the user asked for no subagents). Steps use checkbox syntax.

**Goal:** owners and partners edit the public profile of their business (cover, logo, name, description, categories, address, contacts, "Aparecer no hub"), ahead of the hub.

**Architecture:** new columns on `shops` plus a public bucket `shop-photos` (migration 0114); a new owner screen takes address and contacts from `shop.tsx`, which keeps hours and booking settings. No customer code changes.

**Tech stack:** Supabase (Postgres, RLS, Storage, pgTAP), expo-router, react-query, expo-image-picker/-manipulator, Jest + RNTL, Playwright.

**Spec:** docs/superpowers/specs/2026-12-17-hub/part-1-shop-profile.md and the decisions of docs/superpowers/specs/2026-12-17-hub-design.md (1, 2, 3).

## Global constraints

- Name max 80; description optional, max 300; categories from the fixed list; bucket 2 MB, `image/jpeg|png|webp`; cover 1280x720, thumbnail 640x360, logo 512x512, JPEG 0.8.
- The notice never claims the business already appears in a hub. The logo field says customers do not see it yet. The slug never changes.
- Setup keeps 5 steps; photo and category are not in `shop_setup_missing`.
- pt, es, en in sync. `className` only on plain RN elements. Test constants without "password" in the name. No `db reset`.

## The WIP (3e714a4) audited against the spec

| WIP piece | Verdict |
| --- | --- |
| `0114` + pgTAP `094` | keep; tests miss storage update/delete and anon upload (Task 1) |
| `categories.ts`, `hub-missing.ts`, `shop-photos.ts` | keep; prove the tests by breaking (Task 2) |
| `updateShopProfile` / `updateShopBooking`, `PublicShop` fields | keep; prove by breaking (Task 3) |
| `shop-profile.tsx`, `pick-photo.ts`, `HubMissingNotice.tsx` | keep; notice says "foto de capa", the spec says "foto"; no CEP or load test (Task 4) |
| screen test "never finished" | cause: the test QueryClient left mutations with the 5 minute `gcTime`, whose timer kept Jest alive (tests passed, the process did not exit). Fixed with `mutations: { gcTime: 0 }` (Task 4) |
| not in the WIP | Gerenciar notice, shop screen split, setup, layout, parents, e2e (Tasks 5 to 8) |

No finding changes a decision.

## Tasks

Commands: `J="timeout 120 npx jest"`; pgTAP runs on the scratch database `t1`:
`docker exec -i supabase_db_zenc psql -U postgres -d t1 -At -f - < supabase/tests/094_shop_profile.sql | grep -E '^(not )?ok|ERROR'`.

### Task 1: database (`0114`, pgTAP `094`)

- [ ] Add to `094`, as the professional: `update`/`delete` of `storage.objects` in the shop's folder touch 0 rows; as the owner they touch 1; as anon an insert is refused (`42501`).
- [ ] Run; all `ok`.
- [ ] Prove: in a transaction on `t1`, drop `shop_photos_delete_own` and replace `is_shop_listed` with a version ignoring `hub_visible`; the matching assertions must be `not ok`; roll back.
- [ ] Commit.

### Task 2: pure logic (`tests/unit/shop-profile-lib.test.ts`)

- [ ] Run: `$J tests/unit/shop-profile-lib` passes.
- [ ] Prove by breaking, one at a time, each must fail: `centerCrop` without `Math.min`; `hubMissing` without the `hubVisible` guard; `uploadShopPhoto` without the rollback `remove`; one category key removed.
- [ ] Restore (`git checkout -- src`), run again.

### Task 3: API (`tests/unit/shop-profile-api.test.ts`)

- [ ] Run, then prove by breaking: drop `hubVisible !== false` for `Boolean(hubVisible)`; add `booking_window_days` to `updateShopProfile`. Restore.

### Task 4: screen (`tests/unit/shop-profile-screen.test.ts`, `app/(owner)/shop-profile.tsx`)

- [ ] Failing tests first: the notice copy `"... falta: foto, categoria."`; fields prefilled from the shop (name, description, categories checked, CEP `01310-100`, phone); typing a CEP fills street and city; an unknown CEP shows the message and keeps the street.
- [ ] Run: the copy test fails on "foto de capa".
- [ ] Change `missingItems.photo` to "foto" / "foto" / "photo". Run: pass.
- [ ] Prove the new load and CEP tests and the WIP ones by breaking: no effect that fills the form; no `uploadShopPhoto` thumbnail; no name check; `changeCep` without the lookup. Restore.
- [ ] Commit.

### Task 5: notice in Gerenciar (`tests/unit/owner-manage-notice.test.ts`, `app/(owner)/manage.tsx`)

```tsx
// render <OwnerManageScreen/> with useCurrentShop mocked
it("shows what is missing, with a button to the profile", ...)   // categories [] -> getByTestId("hub-missing-notice"), press "hub-missing-complete" -> push("/shop-profile")
it("shows nothing when complete or with the switch off", ...)     // queryByTestId("hub-missing-notice") === null
it("has the menu entry", ...)                                     // press menu item "shop-profile" -> push("/shop-profile")
```

Implementation:

```tsx
const { shop } = useCurrentShop();
const missing = shop ? hubMissing(shop) : [];
<HubMissingNotice missing={missing} onComplete={go("/shop-profile")} visible={missing.length > 0} />
{ icon: IdCard, key: "shop-profile", label: t("owner.settings.profileLink"), onPress: go("/shop-profile") },
```

### Task 6: split `shop.tsx` (`tests/unit/owner-shop-screen.test.ts`)

- [ ] Failing test: rendered screen has no `shop-cep`/`shop-phone`; Save calls `updateShopBooking` with window and self-booking only and never writes `shops` otherwise; title "Horários e agendamento".
- [ ] Remove address, contact and CEP code; `persist` calls `updateShopBooking`. Update `booking-window-api.test.ts` (`updateShopBooking`) and the `PublicShop` literal of `current-shop.test.ts`.
- [ ] `tsc`, run, commit.

### Task 7: setup and routes

- [ ] Failing tests: `setup-screen` expects `details` to open `/shop-profile` with `from=setup`, `hours` `/shop`, 5 steps; `route-parents` expects `parentOf("/shop-profile") === "/manage"`.
- [ ] `setup.tsx:70`, `parents.ts`, `_layout.tsx` `MANAGE_SCREENS`. Run `route-parents-coverage`. Commit.

### Task 8: e2e

- [ ] `tests/e2e/shop-profile.web.spec.ts`: the owner sees the notice, fills name, description, category, saves (PATCH body), uploads a cover through the file chooser (storage and PATCH mocked, real crop on web), switch off hides the notice; computed CSS of the chosen category and of the cover box (16:9).
- [ ] Move the address, phone and CEP cases of `owner-shop.web.spec.ts` to it; `shop.tsx` keeps hours, window, closed dates; `owner-setup-return` goes through `/shop-profile`; adjust `booking-window`, `self-booking-off`.
- [ ] Export, serve, run; commit.

### Task 9: gates

- [ ] `0114` to the dev database (`npx supabase migration up --local`, no reset).
- [ ] tsc, `npx eslint .`, full Jest, full Playwright, pgTAP whole suite compared with `main`.
- [ ] Screenshots (phone and desktop) and computed CSS; review the diff; push `feat-shop-profile`. No PR, no merge.
