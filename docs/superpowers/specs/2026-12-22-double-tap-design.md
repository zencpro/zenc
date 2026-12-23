# Double-tap protection and post-save flow: design

Date: 2026-12-22. Status: spec only. No code, no plan, and no commit until approved.

## Goal

Stop duplicate writes caused by two taps (or double clicks) landing before React re-renders a disabled button — specifically the production incident on 2026-12-08 where one person created two identical customers in the same save flow — and make sure every form that saves data gives clear confirmation and moves on instead of leaving the user on a form that can be submitted again.

## Decisions

Product owner decisions (2026-12-22):

1. **Synchronous lock inside `Button`:** `src/components/ui/Button.tsx` locks synchronously on the first press and ignores further presses until the action settles. If `onPress` returns a promise, hold the lock until it settles (resolve or reject). If `onPress` returns nothing (for example a React Query `mutation.mutate()` call), hold the lock until the `disabled` prop transitions to `true` and back to `false`, bounded by a short minimum lock window so a press that never flips `disabled` (validation error, sync callback) still blocks same-frame double taps without freezing the button. Fixing this in the one component covers every form button in the app.
2. **Confirm and move on:** Every form that creates or saves a record confirms the save and moves to the next logical step (close the form, return to the list, or advance the flow) rather than staying on a submittable form. Where existing navigation is already right, keep it. Edit/settings screens that intentionally stay open must clearly confirm the save (toast or inline status).
3. **Server-side guards out of scope:** Do not add database constraints or RPC idempotency keys in this block. Document which writes are already unique/idempotent in the database and which are not, so a later block can decide.

## Current behaviour (verified)

| Fact | Where |
| --- | --- |
| `ButtonProps.onPress` is typed `() => void`; return value (promise) is ignored | `src/components/ui/Button.tsx:14-21` |
| `disabledRef` is updated only on render (`disabledRef.current = disabled`), so two presses in the same frame both see `false` and both invoke `onPress` | `src/components/ui/Button.tsx:52-53,67-71` |
| `Pressable` disables clicks/taps only via the rendered `disabled` prop | `src/components/ui/Button.tsx:77-88` |
| `useFieldChain` only wires `next` focus chaining; it does not submit forms itself. Each screen passes its own `onSubmitEditing` on the last input, bypassing `Button` | `src/components/ui/Input.tsx:70,102-108` |
| Six screens wire `onSubmitEditing` to submit, guarded only by React state (`isSubmitting`, `canSave`, `save.isPending`, `canChange`) | `app/(auth)/login.tsx:61`, `app/(auth)/signup.tsx:90`, `app/(auth)/forgot-password.tsx:50`, `app/reset-password.tsx:106`, `app/(customer)/me/account.tsx:128`, `app/(customer)/me/security/password.tsx:56` |
| Customer form discards the promise (`onPress={() => void submit()}`). Its `checking` ref only guards `findCustomersByName`; with an e-mail or when editing, it calls `save.mutate()` directly. `DuplicateCustomerDialog`'s `onCreate={create}` also calls `save.mutate()` with no ref guard. On success it calls `back()` with no confirmation toast | `app/(owner)/customer-form.tsx:81-84,97-117,150,157` |
| Inline `NewCustomerForm` uses a `checking` ref only for `findByName`, wraps `onPress={() => void next()}`, and passes `onCreate={createNew}` directly to `DuplicateCustomerDialog` | `src/features/customers/NewCustomerForm.tsx:38-58,69,71` |
| `PackageBookingSteps` tracks `busy` in React state (`setBusy(true)`) instead of a ref and wraps `onPress={() => void confirm()}` | `src/features/packages/BookingSteps.tsx:64,84-103,176` |
| `ProfessionalBookFlow` already guards double submits with a synchronous `inFlight` ref | `src/features/appointments/professional-book/ProfessionalBookFlow.tsx:74,151-154` |
| `Toast` auto-dismisses after 3000 ms | `src/components/domain/Toast.tsx:22` |
| `customers` enforces uniqueness on `(shop_id, lower(email))` and `(shop_id, user_id)`, **not** on `(shop_id, phone)` or name | `supabase/migrations/0031_professional_booking_schema.sql:13`, `0023_customer_self_service.sql:7`, `0007_customers.sql:1-20` |

## Design

### Button lock (`src/components/ui/Button.tsx`)

#### Contract

Widen `onPress` to:

```ts
onPress: () => void | Promise<unknown>;
lock?: boolean; // default: true
```

This is backwards compatible with all existing `() => void` callers, and allows callers that already have an async function to return its promise directly instead of wrapping it with `void`. When `lock={false}`, `handlePress` only checks `disabledRef.current`.

Keep two internal pieces of state:

- `lockRef = useRef(false)` — synchronous gate checked and set at the top of `handlePress` before calling `onPress()`.
- `seenDisabledRef = useRef(false)` — tracks whether the parent actually applied `disabled={true}` after a non-promise press.
- `minTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)` — safety release timer for non-promise presses (see below).
- `mountedRef = useRef(true)` — guards state updates if the component unmounts while a promise is pending.
- `locked` boolean state (derived into `const isDisabled = disabled || locked`) — disables the underlying `Pressable` and updates `accessibilityState={{ disabled: isDisabled }}` and opacity on the next frame so users also see the button is busy while a promise is settling.

Recommended constant: `MIN_LOCK_MS = 400`.

#### Press flow

```ts
const release = useCallback(() => {
  if (minTimerRef.current !== null) {
    clearTimeout(minTimerRef.current);
    minTimerRef.current = null;
  }
  lockRef.current = false;
  seenDisabledRef.current = false;
  if (mountedRef.current) setLocked(false);
}, []);

const handlePress = useCallback(() => {
  if (disabledRef.current || (lock && lockRef.current)) return;
  if (!lock) {
    onPress();
    return;
  }
  lockRef.current = true;
  seenDisabledRef.current = false;
  setLocked(true);

  let result: void | Promise<unknown>;
  try {
    result = onPress();
  } catch (error) {
    release();
    throw error;
  }

  if (result !== null && typeof result === "object" && "then" in result && typeof result.then === "function") {
    void Promise.resolve(result).finally(release);
    return;
  }

  // Non-promise press (e.g., mutation.mutate() or navigation):
  // Hold the lock for at least MIN_LOCK_MS. If the screen toggles `disabled` to true
  // (e.g., React Query isPending becomes true), keep the lock until `disabled` returns
  // to false (see effect below).
  minTimerRef.current = setTimeout(() => {
    minTimerRef.current = null;
    if (!disabledRef.current && !seenDisabledRef.current) {
      release();
    }
  }, MIN_LOCK_MS);
}, [onPress, release]);
```

Disabled-transition effect:

```ts
useEffect(() => {
  if (!lockRef.current) return;
  if (disabled) {
    seenDisabledRef.current = true;
    return;
  }
  // Screen flipped disabled true -> false after the press settled.
  if (seenDisabledRef.current) {
    release();
  }
}, [disabled, release]);
```

Unmount cleanup effect:

```ts
useEffect(() => {
  mountedRef.current = true;
  return () => {
    mountedRef.current = false;
    if (minTimerRef.current !== null) {
      clearTimeout(minTimerRef.current);
      minTimerRef.current = null;
    }
  };
}, []);
```

#### How this covers `mutation.mutate()`

Most screens call `onPress={() => save.mutate()}`. `mutate()` returns `undefined` synchronously and flips `save.isPending` to `true` on the next React render (passing `disabled={save.isPending}`).

1. Frame 0, tap 1: `lockRef.current` becomes `true` immediately, `save.mutate()` fires once, `minTimerRef` starts (400 ms).
2. Frame 0, tap 2 (same frame, before re-render): `lockRef.current` is already `true` — ignored synchronously.
3. Next render: `disabled` becomes `true` → `seenDisabledRef.current` becomes `true`.
4. After 400 ms: timer fires, sees `disabledRef.current` or `seenDisabledRef.current` is `true`, so it leaves the lock active.
5. Mutation settles (success or error): `save.isPending` returns to `false` → `disabled` becomes `false` → effect sees `seenDisabledRef.current === true` → calls `release()`.
6. If the action was instant or failed client-side validation (never set `disabled={true}`): after 400 ms the timer releases the lock automatically so the button never sticks.

This requires zero changes to the ~50 call sites using `mutation.mutate()`.

For purely synchronous, rapid-interaction buttons (segmented tabs, filter chips, date selectors, modal close), expose an optional `lock?: boolean` prop on `Button` defaulting to `true`. Every save, create, submit, and confirm button stays locked automatically by default; fast non-mutating controls can pass `lock={false}` if a 400 ms minimum lock feels sluggish.

#### Edge cases

| Case | Behaviour |
| --- | --- |
| Second tap in the same frame (before re-render) | `lockRef.current` is already `true`; second `onPress` is not called |
| `onPress` returns a promise that resolves | Lock stays on until `.finally(release)` runs; `disabled` visual state stays on while pending |
| `onPress` returns a promise that rejects | `.finally(release)` runs after rejection; button unlocks and the rejection is **not** swallowed (still propagates as before to caller/error boundary, or callers handle it inside their handler) |
| `onPress` throws synchronously | `catch` calls `release()` and rethrows immediately so the button does not stay stuck |
| Component unmounts while a promise is pending | `mountedRef.current` is `false`, so `release()` skips `setLocked(false)` and clears any timer; no state-update-after-unmount warning |
| `onPress` returns void and sets `disabled={true}` then `disabled={false}` | Lock stays held for the full pending duration even if it exceeds `MIN_LOCK_MS`, then releases as soon as `disabled` returns to `false` |
| `onPress` returns void and never sets `disabled={true}` (e.g., validation error, navigation, dialog open) | Timer releases the lock after `MIN_LOCK_MS` |
| `onPress` returns void and `disabled` was already `true` when pressed | Blocked by `disabledRef.current` at the top of `handlePress`; nothing runs |
| `DuplicateCustomerDialog` / `customer-form.tsx` double tap | Because `Button` locks synchronously, double tapping `duplicate-create` ignores the second tap even though `onCreate` calls `save.mutate()` without `checking` ref. Also pass the promise from `customer-form.tsx:150` (`onPress={submit}`) and `NewCustomerForm.tsx:69` (`onPress={next}`) and `BookingSteps.tsx:176` (`onPress={() => confirm()}`) so `Button` locks on the actual async completion instead of guessing with `MIN_LOCK_MS` |
| Keyboard Enter submit via `useFieldChain` / `onSubmitEditing` | `Input.onSubmitEditing` does not go through `Button`. In the 6 screens listed above (`login.tsx`, `signup.tsx`, `forgot-password.tsx`, `reset-password.tsx`, `me/account.tsx`, `me/security/password.tsx`), two rapid Enter presses in the same frame bypass React state checks (`isSubmitting`, `isPending`). Fix by adding a local `useRef(false)` guard (or calling a shared helper/ref in each screen's submit handler) that mirrors `Button`'s synchronous lock, releasing in `finally` / mutation `onSettled`. Do **not** couple `useFieldChain` to `Button` — keeping the ref in those 6 submit handlers is smaller and clearer |

#### Post-save confirmation for screens that call `back()`

`app/(owner)/customer-form.tsx`, `app/(owner)/service-form.tsx`, `app/(owner)/package-form.tsx`, and `app/(owner)/recurrence-plan-form.tsx` call `back()` immediately on create with no confirmation message anywhere, because the toast lived inside the form screen that just unmounted. To follow Decision 2 ("confirms it was saved and moves on"):

- Pass a query param on return (matching the repo's existing pattern in `monthly-customers.tsx:53-57` and `recurrence-conflicts.tsx:41-45`, e.g. `?created=1` / `?saved=1`) and show a success `Toast` on the list screen — **or** show a brief global toast if one exists (none exists today; `Toast` is rendered per screen). Matching the existing param pattern avoids introducing a new global toast provider in this block.
- Keep `back()` / `returnToSetup()` navigation where it already is; just ensure the user sees confirmation on the destination screen (or, for edit screens that already stay open with a toast, keep that behaviour — see audit table).

#### Optional minor change: `Button` `disabled` while `locked`

When `onPress` is a promise that resolves quickly or a `void` callback that navigates, setting `locked` state causes one extra render showing `opacity-50`. That is acceptable and desirable for saves (visual feedback), and avoided on tabs/filters via `lock={false}` if needed. Verify existing unit tests (`tests/unit/button-accent.test.ts`) still pass unchanged.

## Audit table (save / submit / create / confirm actions)

Every save, submit, create, confirm, invite, delete, or status-change `Button` across `app/` and `src/`. Rows that could not be inspected in this session are marked **unverified** (do not guess behaviour).

### Auth, legal, and invites

| File | Action (testID / label) | After success today | Change needed |
| --- | --- | --- | --- |
| `app/(auth)/login.tsx:64` | Sign in (`login-password` Enter / Button) | Session change redirects via gate | Add sync ref guard for `onSubmitEditing` (`login.tsx:61`); `Button` lock covers taps |
| `app/(auth)/signup.tsx:110` | Sign up (`signup-submit`) | Shows check-email screen (`confirmationSent`) or session redirects | Add sync ref guard for `onSubmitEditing` (`signup.tsx:90`); return promise to `Button` (`onPress={submit}` already direct) |
| `app/(auth)/forgot-password.tsx:57` | Request reset link | Shows success `Toast`, stays on screen | Add sync ref guard for `onSubmitEditing` (`forgot-password.tsx:50`); keep staying on screen with toast (no next step until email opens) |
| `app/reset-password.tsx:108` | Save new password (`reset-submit`) | Navigates to `/` (invite) or `/login?notice=password-reset` | Add sync ref guard for `onSubmitEditing` (`reset-password.tsx:106`); return promise (`onPress={save}`) |
| `app/accept-terms.tsx:27` | Accept legal terms (`gate-accept`) | Calls `useAcceptLegal()` — **unverified** hook redirect body | Covered by `Button` lock; confirm redirect works in implementation check |
| `app/invite.tsx:94-95,108` | Accept / decline team invite (`invite-accept-*`, `invite-decline-*`, confirm dialog) | Accept clears cache, refreshes profile, replaces to `/`. Decline shows inline `invite-declined` text | None beyond `Button` lock |

### Owner — forms and configuration

| File | Action (testID / label) | After success today | Change needed |
| --- | --- | --- | --- |
| `app/(owner)/customer-form.tsx:147` | Create / edit customer (`customer-save`) | Calls `back()` immediately with **no toast** | Return promise (`onPress={submit}`); show saved toast on `customers.tsx` (e.g., `?saved=1` / `?created=1` or equivalent return signal) |
| `app/(owner)/customers.tsx:83` | Activate / deactivate customer (`customer-toggle-*`) | Refreshes list, **no toast** | Optional: show toast on toggle; `Button` lock prevents double toggle |
| `app/(owner)/service-form.tsx:137` | Create / edit service (`service-save`) | Create: calls `back()` (or `returnToSetup()`) with **no toast**. Edit: toast `owner.services.saved`, stays on screen. `lost`: clears name/description + error toast | Create: confirm save on destination (`services.tsx`) with toast; edit: keep toast |
| `app/(owner)/service-form.tsx:144,147` | Toggle standard / active (`service-standard-*`, `service-toggle-*`) | Refreshes catalog, **no toast** | Keep on screen; add toast or inline confirmation (low priority) |
| `app/(owner)/service-categories.tsx:107` | Add category (`category-add`) | Clears `name`, **no toast**, stays on screen | Add success toast (or inline confirmation); keep staying on list to add multiple |
| `app/(owner)/service-categories.tsx:156` | Rename category (`category-rename-save`) | Closes rename modal, **no toast** | Add success toast after modal closes |
| `app/(owner)/service-categories.tsx:171` | Delete category (confirm dialog) | Closes dialog **before** awaiting mutation, **no toast** | Close dialog on settle/success (or rely on `busy` + `Button` lock) and add success toast |
| `app/(owner)/package-form.tsx:211` | Create / edit package (`package-save`) | Create: calls `back()` with **no toast**. Edit: toast `owner.packages.saved`, stays on screen | Create: show toast on `packages.tsx`. Edit: consider returning to catalogue/list or keeping edit toast (decide in plan; prompt keeps existing nav where right) |
| `app/(owner)/package-form.tsx:213` | Activate / deactivate package (`package-toggle`) | Refreshes, **no toast**, stays on screen | Add success toast |
| `app/(owner)/recurrence-plan-form.tsx:102` | Create / edit recurrence plan (`plan-save`) | Create: calls `back()` with **no toast**. Edit: toast `owner.plans.saved`, stays on screen | Create: show toast on `recurrence-plans.tsx` |
| `app/(owner)/recurrence-plan-form.tsx:104` | Activate / deactivate plan (`plan-toggle`) | Calls `save.mutate(!plan.active)`: edit branch shows `owner.plans.saved` toast | None beyond `Button` lock |
| `app/(owner)/professional-new.tsx:97` | Add professional / retry invite (`professional-save`) | No email: calls `leave()` with **no toast**. Invite sent: inline success text + 1500 ms timer then `leave()`. Invite failed: keeps `createdId` for safe retry | Add confirmation toast on `professionals.tsx` when leaving without invite |
| `app/(owner)/professional-profile.tsx:102` | Rename professional (`professional-save`) | Toast `owner.professionals.saved` + `returnToSetup()`; stays on profile otherwise | None (profile editor with multiple sections) |
| `app/(owner)/professional-profile.tsx:113,116` | Send / resend invite (`professional-invite-send`, `professional-invite-resend`) | Clears email, shows inline persistent `inviteStatus` text | None |
| `app/(owner)/professional-profile.tsx:128` | Activate / deactivate professional (`professional-toggle`) | Refreshes; deactivating calls `back()` | None beyond `Button` lock |
| `app/(owner)/shop-profile.tsx:235` | Save shop profile (`profile-save`) | Toast `owner.shopProfile.saved` + `returnToSetup()`; stays on screen otherwise | None (settings screen with photo uploads and live preview) |
| `app/(owner)/shop-profile.tsx:163,172` | Pick cover / logo (`profile-cover-pick`, `profile-logo-pick`) | Saves immediately on pick, refreshes shop, **no toast** | Optional: show saved toast; `Button` lock prevents double picker launch |
| `app/(owner)/shop.tsx:227` | Save hours & booking rules (`shop-save`) | Toast `owner.shop.saved` + `returnToSetup()`; stays on screen otherwise | None (settings screen) |
| `app/(owner)/appearance.tsx:117` | Save theme (`appearance-save`) | Toast `owner.appearance.saved` + `returnToSetup()`; stays on screen otherwise | None (settings screen with live preview) |
| `app/(owner)/schedule.tsx:170,183,192,217,230` | Copy shop hours / add period / remove period / add override / remove override | Refreshes list, **no toast**, stays on screen | Add success toast on save/add/remove (keep staying on schedule screen) |
| `app/(owner)/setup.tsx:84` | Open shop (`setup-open`) | `router.replace('/shop-link?from=setup')` | None |
| `app/(owner)/owner-profile/account.tsx:126` | Save owner profile (`owner-save`) | Toast `profile.saved`, stays on screen | None (account settings) |
| `app/(owner)/owner-profile/account.tsx:119` | Send email change link (`account-send-link`) | Toast `profile.account.emailSent`, closes inline form | None |
| `app/(owner)/owner-profile/account.tsx:97` | Change photo | Refreshes profile, **no toast** | Optional: show toast |
| `app/(owner)/appointment-form.tsx:336` | Create appointment (`owner-form-create`) | Navigates to `/agenda?created=1` | Return promise or keep `Button` lock; `/agenda` toast handling **unverified** (not read) |
| `app/(owner)/recurrence-conflicts.tsx:98` | Dismiss conflict (`conflict-dismiss-*`) | Toast `owner.conflicts.dismissed`, refreshes list | None |
| `app/(owner)/monthly-customers.tsx:189,201-203` | Reactivate / deactivate / cancel occurrence / end series | `reactivate` shows toast; others refresh with **no toast** | Optional: toast on deactivate / cancel occurrence / end series |
| `app/(owner)/monthly-customers.tsx` (`RequestCard`, `CancellationCard`) | Accept / reject plan request or cancellation | `decide`: refreshes, **no toast**. `decideCancel`: toast `recurrence.cancellationAccepted`/`Declined` | Optional: toast on `decide` |
| `app/(owner)/revenue.tsx:356` | Record rent payment (`rent-pay-save`) | Closes inline form, toast `owner.revenue.paymentSaved` | None |
| `app/(owner)/revenue.tsx:378` | Remove rent payment (2-step button `rent-remove-*`) | Clears confirm state, toast `owner.revenue.paymentRemoved` | None (note: `Button` `MIN_LOCK_MS` must not feel slow between confirm tap 1 and tap 2 — verify 300–400 ms is fine for accidental double tap) |
| `app/(owner)/payouts.tsx` | Record payout via `PayoutSheet` | **Unverified** (not read; `PayoutSheet` itself delegates `onSubmit`) | Verify `payouts.tsx` closes sheet and shows toast |
| `app/(owner)/conflict-reschedule.tsx` | Confirm rescheduled conflict (`RescheduleFlow`) | Navigates to `/recurrence-conflicts?done=rescheduled`, which shows `owner.conflicts.rescheduled` toast (`recurrence-conflicts.tsx:41-45`) | None |
| `app/(owner)/recurrence-manual.tsx` | Create manual recurring plan (`ManualRecurrenceFlow`) | Restarts flow and navigates to `/monthly-customers?created=1`, which shows `owner.recurring.saved` toast (`monthly-customers.tsx:53-57`) | None |
| `app/(owner)/package-sell.tsx` | Sell package (`PackageSellFlow`) | Calls `onDone()` and `router.replace('/package-detail?id=...')` | None |
| `app/(owner)/package-book.tsx` | Book next package item (`PackageBookScreen`) | Calls `restart()` and `router.replace('/package-detail?id=...')` | None (file `package-book.tsx` wrapper itself unread, shared `PackageBookScreen` verified) |

### Customer

| File | Action (testID / label) | After success today | Change needed |
| --- | --- | --- | --- |
| `app/(customer)/(tabs)/book/review.tsx:139` | Confirm booking (`book.confirm`) | `router.dismissAll()` + `router.navigate('/home?booked=...')` | `/home` toast handling **unverified** (not read); `Button` lock covers double tap |
| `app/(customer)/reschedule.tsx` | Confirm reschedule (`RescheduleFlow`) | `router.dismissTo("/appointments")`, **no toast param** | Add confirmation toast on `/appointments` (via query param matching existing pattern) |
| `app/(customer)/me/account.tsx:129` | Save account (`profile-save`) | Toast `profile.saved`, clears `typed`, stays on screen | Add sync ref guard for `onSubmitEditing` (`me/account.tsx:128`); keep toast |
| `app/(customer)/me/account.tsx:147` | Send email change link (`account-send-link`) | Toast `profile.account.emailSent`, closes inline form | None |
| `app/(customer)/me/account.tsx:123` | Change photo | Refreshes profile, **no toast** | Optional: show toast |
| `app/(customer)/me/security/password.tsx:57` | Change password (`security-submit`) | Toast `profile.security.changed`, clears inputs, stays on screen | Add sync ref guard for `onSubmitEditing` (`me/security/password.tsx:56`) |
| `app/(customer)/me/recurrence.tsx:297` | Send plan request / change (`recurrence-send`) | Toast `recurrence.sent`/`changeSent` + `resetFlow()` (back to list) | None |
| `app/(customer)/me/recurrence.tsx:180` | Cancel pending plan request (`my-request-cancel-*`) | Refreshes list, **no toast** | Optional: show toast |
| `app/(customer)/me/recurrence.tsx:314` | Confirm plan cancellation request | Closes dialog, toast `recurrence.cancelRequested` | None |
| `app/(customer)/(tabs)/appointments.tsx:141` | Confirm appointment cancel (`appointment-cancel-confirm-*`) | Closes confirm & selection, toast `appointments.cancelled` | None |
| `app/(customer)/me/package-request.tsx` | Request package (`PackageRequestScreen`) | `router.replace('/me/packages')` (toast on destination unverified) | Confirm toast or clear pending status on `/me/packages` |

### Professional

| File | Action (testID / label) | After success today | Change needed |
| --- | --- | --- | --- |
| `app/(professional)/my-profile/account.tsx:149` | Save bio (`professional-save`) | Toast `professional.profile.saved`, stays on screen | None (account settings) |
| `app/(professional)/my-profile/account.tsx:136` | Send email change link (`account-send-link`) | Toast `profile.account.emailSent`, closes inline form | None |
| `app/(professional)/my-profile/account.tsx:108` | Change photo | Refreshes profile, **no toast** | Optional: show toast |
| `app/(professional)/my-profile/availability.tsx:172,173` | Save / remove lunch (`lunch-save`, `lunch-remove`) | Toast `professional.availability.lunchSaved`, stays on screen | None |
| `app/(professional)/my-profile/availability.tsx:198` | Add absence (`absence-add` / `absence-confirm`) | Clears form fields, toast `professional.availability.absenceAdded`, stays on screen | None |
| `app/(professional)/my-profile/availability.tsx:185` | Remove absence (`absence-remove-*`) | Refreshes list, **no toast** | Optional: show toast |
| `app/(professional)/clients/[id].tsx:133` | Save client note (`client-note-save`) | Toast `professional.clients.noteSaved`, stays on screen | None |
| `app/(professional)/clients/index.tsx` | New client inline form | **Unverified** (not read) | Inspect during implementation; uses `NewCustomerForm` (covered by `Button` lock) |
| `app/(professional)/professional-book.tsx` | Confirm booking (`ProfessionalBookFlow`) | Already uses `inFlight` ref; navigates to `/my-agenda?booked=1&date=...` | `/my-agenda` toast handling **unverified** (not read) |
| `app/(professional)/move-appointment.tsx` | Confirm move (`RescheduleFlow`) | Navigates to `/my-agenda?moved=1` | `/my-agenda` toast handling **unverified** (not read) |
| `app/(professional)/professional-recurrence-manual.tsx` | Create manual recurring plan (`ManualRecurrenceFlow`) | Restarts flow, navigates to `/my-profile/recurrence?created=1` | `/my-profile/recurrence` toast handling **unverified** (not read) |
| `app/(professional)/my-profile/recurrence.tsx` | End plan (`my-series-end-*`) | **Unverified** (not read) | Verify confirm dialog + toast |
| `app/(professional)/professional-package-sell.tsx` | Sell package (`PackageSellFlow`) | Calls `onDone()` and `router.replace` to detail screen | None |
| `app/(professional)/professional-package-book.tsx` | Book next item (`PackageBookScreen`) | Calls `restart()` and `router.replace` to detail screen | None |

### Shared components (`src/features/` & `src/components/`)

| File | Action (testID / label) | After success today | Change needed |
| --- | --- | --- | --- |
| `src/features/customers/NewCustomerForm.tsx:69` | Continue / create customer (`*-customer-continue`) | Calls `onCreate` → `CustomerPicker` closes inline form and picks customer | Return promise (`onPress={next}`); `Button` lock also guards `DuplicateCustomerDialog` `createAnyway` |
| `src/features/customers/DuplicateCustomerDialog.tsx:35,39` | Use existing / create anyway (`duplicate-use-*`, `duplicate-create`) | Parent handles navigation/save | None beyond `Button` lock |
| `src/features/customers/ContactLookupResult.tsx:42,45` | Pick Zenc account match / record (`lookup-account`, `lookup-record`) | Invalidates customer lists, calls `onPick` (advances step) | None beyond `Button` lock |
| `src/features/packages/BookingSteps.tsx:176` | Confirm package booking/sale/request (`*-confirm`) | Calls `onConfirm` which navigates to detail / `/me/packages` | Return promise (`onPress={() => confirm()}`); replace state-only `busy` race with `Button` lock (and optional ref if called via `OverrideDialog`) |
| `src/features/packages/PackageDetailScreen.tsx` | Toggle paid / end package (`package-toggle-paid`, confirm dialog) | Refreshes detail (and closes dialog on end), **no toast** | Optional: show toast |
| `src/features/payouts/owner/PayoutSheet.tsx:78` | Save payout (`payout-submit`) | Delegates to `onSubmit` (parent `app/(owner)/payouts.tsx` **unverified**) | Confirm parent closes sheet + shows toast |
| `src/features/payouts/owner/ScheduleEditor.tsx:48` | Save payout schedule (`payout-schedule-save`) | Toast `payouts.schedule.saved`, stays on screen | None |
| `src/features/professionals/owner/CompensationEditor.tsx:102` | Save compensation (`comp-save`) | Closes editor & dialog, toast `owner.professionals.compensationSaved` | None |
| `src/features/professionals/owner/ProfessionalServicesEditor.tsx:95-99,114` | Assign/unassign & save override (`professional-override-save`) | Override closes inline form + toast; assign/unassign refresh with **no toast** | None critical (`Button` lock covers double tap) |
| `src/features/services/ServiceAssignments.tsx:81-85,100` | Assign/unassign & save override (`override-save`) | Override closes inline form + toast; assign/unassign refresh with **no toast** | None critical |
| `src/features/services/CategoryPicker.tsx:82` | Create category in picker (`category-picker-create`) | Clears `name`, ticks new category, stays in modal | None (multi-select modal with explicit Done button) |
| `src/features/team/PartnersSection.tsx:107` | Send partner invite (`partner-invite-send`) | Closes modal, shows inline persistent `partners-message` | None |
| `src/features/team/PartnersSection.tsx:112` | Demote / remove / leave partner (confirm dialog) | Closes dialog; `leave` clears cache & replaces to `/` | None |
| `src/features/team/PendingInvites.tsx:75,83` | Resend / cancel invite (`pending-resend-*`, confirm dialog) | Resend shows inline `pending-message`; cancel closes dialog & refreshes | None |
| `src/features/team/TeamAccess.tsx:50` | Promote / remove access (confirm dialog) | Closes dialog; `removeAccess` calls `onRemoved()` (`back()`) | None |
| `src/features/setup/SetupAgreementStep.tsx:19` | Accept business agreement (`setup-agreement-accept`) | Refetches setup status, hides button when `done` | None |
| `src/features/account/PrivacyDataScreen.tsx:60,65` | Export data / confirm delete (`profile-export`, `profile-delete-confirm`) | Export: toast `profile.exportReady`. Delete: signs out + `queryClient.clear()` | None |
| `src/features/account/RefuseItem.tsx` | Confirm "Não reconheço" | Closes confirm dialog, invalidates queries, calls `onDone()` | None |
| `src/features/appointments/PricePrompt.tsx:56` | Submit agreed price (`price-prompt-submit`) | Delegates to parent agenda screen (**unverified**) | Confirm parent closes prompt and shows toast |
| `src/features/availability/OverrideDialog.tsx:23` | Confirm staff override (`override-confirm`) | Delegates to parent booking/reschedule flow | None beyond `Button` lock |
| `src/features/availability/OtherTimeField.tsx:30` | Use custom time (`other-time-use`) | Local time selection (not a DB write) | None |
| `src/features/notifications/NotificationsScreen.tsx` | Mark all read (`notifications-read-all`) | **Unverified** (not read) | Confirm state update on success |

## Database idempotency and uniqueness (reference for a future block)

Inspected from `supabase/migrations/*.sql` (no migrations are modified in this block).

### Already unique or idempotent

| Table / Write | Guard | Migration |
| --- | --- | --- |
| `customers` with e-mail | `customers_shop_email_key` unique `(shop_id, lower(email)) where email is not null` | `0031_professional_booking_schema.sql:13` |
| `customers` linked to auth user | `customers_shop_user_key` unique `(shop_id, user_id) where user_id is not null` | `0023_customer_self_service.sql:7` |
| `profiles.phone` | `profiles_phone_key` unique `(phone) where phone is not null` | `0115_zenc_account.sql:106` |
| `appointments` (slot occupancy) | `appointments_active_professional_occupancy` GiST exclusion constraint on `(professional_id, tstzrange(starts_at, occupied_until, '[)'))` for active rows (unless staff override) | `0010_appointments_core.sql:52`, `0109_staff_override.sql:9` |
| `appointments` (recurrence occurrence) | `appointments_recurrence_occurrence_key` unique index | `0016_recurrence.sql:48` |
| `service_categories` | `service_categories_shop_name_key` unique `(shop_id, lower(btrim(name)))` | `0097_service_categories.sql:11` |
| `working_periods` | `working_periods_no_duplicate` unique + `working_periods_no_overlap` GiST exclusion | `0009_schedule.sql:17-18` |
| `shop_hours` | `shop_hours_no_overlap` GiST exclusion | `0030_shop_info.sql:21` |
| `professional_services` | `professional_services_unique` unique `(shop_id, professional_id, service_id)` | `0008_professional_services.sql:26` |
| `recurrence_plans` | `recurrence_plans_one_active` unique `(service_id, interval_weeks) where active` | `0053_recurrence_plans.sql:14` |
| `recurrence_requests` | `recurrence_requests_one_pending` unique `(customer_id, professional_service_id) where status = 'pending'` | `0050_recurrence_requests.sql:30` |
| `customer_packages` (customer request) | `customer_packages_one_pending` unique `(customer_id, package_id) where status = 'pending' and package_id is not null` | `0084_packages_schema.sql:69` |
| `team_invites` | `team_invites_one_pending` unique `(shop_id, invitee_user_id) where status = 'pending'` | `0104_team_invites.sql:19` |
| `shops` | `shops_slug_key` unique `(slug)` and `owner_user_id` unique | `0067_shop_slug.sql:11`, `0003_shops_profiles.sql:15` |
| `professional_commission_rates` / `professional_pay_terms` | unique `(professional_id, effective_from)` with `ON CONFLICT DO UPDATE` | `0060_commission_rate_history.sql:10`, `0099_fixed_salary.sql:26` |
| `notification_tokens` | unique `expo_push_token` / `notification_tokens_web_endpoint_key`, upserted | `0021_notifications.sql:6`, `0072_web_push_tokens.sql:17` |
| `legal_consents` | unique `(user_id, kind, version)` | `0023_customer_self_service.sql:16` |
| `professionals` (account link) | `professionals_user_id_key` unique `(user_id) where user_id is not null` | `0026_professional_functions_and_rls.sql:29` |
| `shop_members` | primary key `(shop_id, user_id)`, `user_id` unique | `0101_shop_members.sql:8,12` |
| `professional_client_notes` | primary key `(professional_id, customer_id)`, upserted | `0037_professional_clients.sql:6,193` |

### Not unique or idempotent (client lock is currently the only guard)

- `customers` without e-mail (name-only or name + phone): **no** unique index on `(shop_id, phone)` or `(shop_id, full_name)`. Directly matches the 2026-12-08 duplicate-customer incident.
- `services`: no unique index on `(shop_id, name)`.
- `packages`: no unique index on `(shop_id, name)`.
- `professionals` without an account (`user_id is null`): no unique index on `(shop_id, name)`.
- `customer_packages` created by **staff sale** (`sell_package`): `customer_packages_one_pending` covers only `status = 'pending'`; two concurrent active sales can both insert (though the accompanying first appointment normally collides on occupancy unless override is set).
- `appointments` created with **staff override** (`override = true`): explicitly bypasses the slot-conflict check where allowed — check `0109_staff_override.sql` before relying on it for duplicate override prevention.
- `rent_payments` and `professional_payouts`: append-only ledger tables with only UUID primary keys; double submit records two payments.
- `schedule_overrides`: no duplicate/overlap constraint on `(professional_id, local_date, start_time, end_time)`.

## Testing

### Jest (`tests/unit/`)

1. **`tests/unit/button-lock.test.ts` (new):**
   - Two synchronous `fireEvent.press` calls in the same frame invoke `onPress` once.
   - Promise `onPress`: stays locked (ignores further presses, sets `accessibilityState.disabled === true`) until resolved, then accepts a subsequent press.
   - Rejected promise `onPress`: releases the lock after rejection and accepts a subsequent press (without swallowing the rejection).
   - Synchronous throw in `onPress`: rethrows and releases the lock immediately.
   - Unmount while a promise is pending: no state-update error or warning when the promise settles.
   - Void `onPress` with `disabled` toggled `false -> true -> false`: ignores second same-frame press, stays locked across the `MIN_LOCK_MS` boundary while `disabled` stays `true`, releases when `disabled` returns to `false`.
   - Void `onPress` that never sets `disabled={true}`: blocks second same-frame press, releases after `MIN_LOCK_MS` (fake timers).
2. **Existing test regression:** keep `tests/unit/button-accent.test.ts` passing unchanged.
3. **One test per changed form / screen:**
   - `customer-form`: return promise from `submit`; confirms save on destination after create/edit; double press on `customer-save` and `duplicate-create` calls mutation once.
   - `service-form`: create confirms save on destination.
   - `package-form`: create confirms save on destination.
   - `recurrence-plan-form`: create confirms save on destination.
   - `professional-new`: no-email create confirms save on destination.
   - `service-categories`: add, rename, and delete show confirmation toast; delete dialog waits for settle.
   - `schedule`: add/copy/remove show confirmation toast.
   - `customer/reschedule`: moving an appointment navigates with confirmation signal.
   - `BookingSteps` (`PackageBookingSteps`): two synchronous presses on confirm call `onConfirm` once.
   - Keyboard Enter sync ref guard test for the 6 `onSubmitEditing` screens (or focused unit test on `login.tsx`, `signup.tsx`, `forgot-password.tsx`, `reset-password.tsx`, `me/account.tsx`, `me/security/password.tsx`).

### Playwright E2E (`tests/e2e/`)

Add double-click tests on two representative forms against the static web export:

1. **Owner customer creation without e-mail** (extend `tests/e2e/owner-customers.web.spec.ts` or add a focused spec): delay the customer insert response slightly, double-click `customer-save` (and, if testing the duplicate dialog, `duplicate-create`), assert exactly one customer row is created and the user lands back on the customer list with a confirmation toast.
2. **Owner booking creation** (extend `tests/e2e/owner-appointment-form.web.spec.ts` or `tests/e2e/owner-services.web.spec.ts` — recommended: `service-form`, since `services` also has no DB unique constraint on name, proving the client lock stops duplicates without DB help): delay the insert, double-click `service-save`, assert exactly one service row exists and the list shows confirmation.

## Out of scope

- Adding new database unique constraints, exclusion constraints, or RPC idempotency keys (tracked separately using the DB table above).
- Deduplicating or merging the two existing duplicate customers from 2026-12-08.
- Introducing a global Toast provider/context (use the existing per-screen `Toast` + query-param pattern where needed).
- Changes to non-save navigation buttons, filters, or tab bars (except passing `lock={false}` if a fast toggle ever feels sluggish after testing).
- Auditing/changing the unread files marked **unverified** in the audit table — verify them at the start of the implementation plan before editing.

## Open questions (with recommendations)

1. **Should `Button` expose `lock?: boolean` (default `true`)?** Recommendation: yes — keeps every save/create/confirm button safe by default while letting segmented tabs, filter chips, or quick +/- toggles opt out if `MIN_LOCK_MS` feels sluggish.
2. **Minimum lock duration (`MIN_LOCK_MS`)?** Recommendation: `400 ms` (long enough to cover a slow React commit after `mutation.mutate()` on low-end Android, short enough not to feel broken when validation returns early).
3. **Should `service-form`, `package-form`, `recurrence-plan-form`, and `customer-form` pass `?saved=1` query params to their list screens for the confirmation toast?** Recommendation: yes — matches the existing repo pattern in `monthly-customers.tsx:53-57` and `recurrence-conflicts.tsx:41-45` without adding a new global toast layer.

## Resolved questions (orchestrator, 2026-12-22)

1. `lock?: boolean` defaults to `true`; rapid controls that do not save anything (tabs, chips, filters, steppers, show-password) may pass `lock={false}`.
2. `MIN_LOCK_MS = 400`, extended while the screen keeps `disabled` true, released when it goes back to false. **Visual state:** during the 400 ms safety window the button only ignores presses; it does NOT dim. It shows as busy (disabled style) only while a returned promise is pending or the screen passes `disabled`. Otherwise every navigation button would flash on each tap.
3. Confirmation after `back()`: a query param on the destination (`?saved=1` / `?created=1`), as `monthly-customers.tsx` and `recurrence-conflicts.tsx` already do; no global toast provider.
4. The entries marked "unverified" in the audit table are verified while writing the plan, and any change they need becomes a plan task.
5. **Changed after the e2e run (orchestrator):** the 400 ms window broke ten real flows, such as "tap again to cancel" on the same button, or opening a pop-up and tapping inside it at once. `MIN_LOCK_MS` is now `0`: a void press is released on the next tick unless the screen turned `disabled`. Same-frame double taps (the production duplicate) stay blocked; a human double tap, about 100-200 ms apart, meets a screen that already shows it is saving (`disabled={isPending}`), and the screens that did not pass that are the ones Parts 3-4 fix.
