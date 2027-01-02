# Plan: the two staff shortcuts

Spec: `docs/superpowers/specs/2027-01-01-staff-shortcuts-design.md`. Branch `feat-dual-nav` (PR #189). **Starts only when the user says so.** Each task: the test first, seen failing for the right reason, then the code, then one commit.

## Task 1: the arrow
**Tests**
- `tests/unit/route-parents.test.ts`, the table "own business customer side parents": `ownPanel` becomes the destination itself. `/business`, `/home`, `/book`, `/appointments`, `/profile` with `/settings` -> `/settings`; the same five with `/my-profile` -> `/my-profile`; with `null`, as today. The booking-step case keeps its result.
- `tests/unit/use-back.test.ts`: "sends staff on own customer tab back to their panel" expects `navigate("/settings")`; add the professional -> `navigate("/my-profile")`.

**Code**
- `src/lib/navigation/parents.ts`: `ownPanel?: "/settings" | "/my-profile" | null`; the two lines become one: `if (options.ownPanel && (pattern === "/business" || CUSTOMER_TAB_ROOTS.has(pattern))) return options.ownPanel;`
- `src/lib/navigation/use-back.ts`: `useOwnCustomerPanel` returns `/settings` for the owner, `/my-profile` for the professional; `leavingCustomerToPanel` is only `href === ownPanel`.
- Look for another reader of `ownPanel` before finishing (today: only these two files).

## Task 2: Ver meu estabelecimento
**Tests**, `tests/e2e/dual-role.web.spec.ts`
- Owner and professional: the row -> `/home`, the greeting, `tab-home` visible, `tab-manage` / `tab-clients` absent; the arrow -> `/settings` / `/my-profile`.
- From `/appointments` and `/profile` of the own business, the arrow goes to the same place.
- "browser Back moves cleanly...": the same test, now on `/home`.
- What these tests checked on `/business` (the business's name as the title, the own card not tappable) is kept in a test that opens `/business` by its address.

**Code**: `router.push("/home")` in `app/(professional)/my-profile/index.tsx` and `app/(owner)/settings.tsx`.

## Task 3: the window
**Tests**, new `tests/unit/book-for-me.test.ts`
- web, colleague: the window opens; the first row pushes `/book`, the second calls the hub; each closes the window; X and a tap outside close it and go nowhere.
- web, only oneself / nobody / online booking off / setup pending: no window, the hub.
- web, list loading or failed: the window.
- app, colleague: `/book`, no window; app, no colleague / loading / failed: no row.

**Code**
- `src/components/domain/InfoPopup.tsx`: `body` becomes optional, and it takes `children`. `InfoHint` keeps working as it is.
- `src/components/domain/MenuBlock.tsx`: `MenuRowItem` gets an optional `hint`, a small line under the label. Rows without it look exactly as today.
- New `src/features/shops/use-book-for-me.tsx`: `useBookForMe()` returns `{ item: MenuRowItem | null, popup: ReactNode }`. It reads `useCurrentShop`, `useSetupPending`, `useMyWorkPlace` and the query `["public-professionals", shopId]` (the key and function the booking screen uses, so `invalidateProfessionalsEffects` already refreshes it).
- Both screens use `item` and render `popup`; their own `canLeaveBusiness` and `useOpenHub` go away if nothing else there uses them.
- Words of the spec in `pt.ts`, `en.ts`, `es.ts`.
- `tests/unit/profile-hubs-consistency.test.ts` reads the source for the old row: it now checks that both screens use `useBookForMe()` above the account block.

**Browser tests**, `tests/e2e/dual-role.web.spec.ts`
- "owner Agendar para mim on Conta opens the hub" has an empty team: it stays as the case without a colleague.
- New, with a colleague: the window; own business -> `/book/professional` without oneself in the list; elsewhere -> hub.

## Task 4: checks
In parallel where they do not depend on each other:
1. `npx tsc --noEmit`, `npx eslint app src tests`, all of Jest.
2. `CI=1 npm run e2e:export`, then all of Playwright in 3 shards.
3. New build on 8084; walk on the real local database as owner and as professional, with screenshots at 320, 360, 390 and 1280 px, and a business with a long name; compare the window with the approved mock-up.
4. The phone bundle compiles; the row in the app is checked by the user in Expo.
5. Commit, push to #189, CI; the user gets the list again: items 3 and 4 rewritten, 5 to 10 as they are.

## Risks
- **The panel and the customer's tabs are two navigators.** Pushing `/home` over the panel must not leave the panel's tab bar on top: task 2's Back / Forward test and the walk cover it.
- **A tap before the list arrives** shows the window to who has no colleague: harmless, the booking screen says there is nobody.
