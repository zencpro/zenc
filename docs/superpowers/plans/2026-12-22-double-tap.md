# Double-tap protection and post-save flow Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans (inline). Steps use checkbox (`- [ ]`) syntax. Strict TDD: write the failing test first, run it red, then write the minimal code, then run it green.

**Goal:** Prevent duplicate writes from rapid double taps or double Enter presses across the app and ensure every create/save flow confirms success and moves on (or clearly confirms in place when it stays open).

**Architecture:** Fix double-tap protection once inside `src/components/ui/Button.tsx` with a synchronous `lockRef` (plus optional `lock?: boolean`, defaulting to `true`, and `MIN_LOCK_MS = 400` without dimming during the safety window for non-promise presses; dimmed/busy only when a returned promise is pending or `disabled` is true). Add a synchronous `inFlightRef` guard in the 6 `onSubmitEditing` handlers that bypass `Button`, pass promises directly to `Button` in the 3 components that discarded them, and add confirmation toasts using the repository's existing per-screen `Toast` + query-param pattern (`?saved=1` / `?rescheduled=1` / `?requested=1`).

**Tech Stack:** Expo / React Native + expo-router, @tanstack/react-query, i18next (`pt`, `en`, `es`), Jest + RNTL, Playwright (static export, mocked REST).

**Spec:** `docs/superpowers/specs/2026-12-22-double-tap-design.md` (read it fully, including "Resolved questions").

## Global Constraints

- **Orchestrator commits and runs Playwright.** The implementer writes code and unit tests only; do **not** run `git commit`, `git push`, or Playwright E2E specs.
- **No database change in this block.** Do not add or modify migrations, constraints, RPCs, or pgTAP tests.
- **Copy in `pt`, `en`, `es`**, all typed keys passing `tests/unit/locale-parity.test.ts`; say "estabelecimento"/"negócio", never "barbearia".
- **Wait for every query in screen tests** (before firing events or asserting/unmounting, so no async query updates leak after test end).
- **Made-up passwords in tests are named constants** and the constant names never contain the word "password" (use names like `FAKE_SECRET`, `NEXT_SECRET`, `CURRENT_SECRET`).
- **Jest conventions:** `await render(...)`, one `QueryClient` per test with `defaultOptions: { mutations: { gcTime: 0 }, queries: { gcTime: 0, retry: false } }`.
- **No global Toast provider:** follow the existing per-screen `Toast` + query-param pattern (`monthly-customers.tsx:53-57`, `recurrence-conflicts.tsx:41-45`, `agenda.tsx:74-78`).
- **Resolved `Button` visual rule:** during the 400 ms safety window for non-promise presses, `Button` only ignores presses and does **not** dim (`opacity-50` / `accessibilityState.disabled` only while a returned promise is pending or `disabled` prop is `true`).
- **Implementer gates before reporting:** `npx tsc --noEmit`, `npx eslint .`, `npx jest`. (Orchestrator runs Playwright on static export.)

## Unverified Audit Rows (verified 2026-12-22)

All rows marked **unverified** in the spec's audit table were read during planning:

| Audit row | What was found | Task needed? |
| --- | --- | --- |
| `app/accept-terms.tsx` / `src/features/legal/use-accept-legal.ts` | Calls `acceptLegalDocuments`, invalidates `consentsQueryKey(session?.user.id)` in `onSuccess`, invokes optional `onAccepted?.()`. No redirect inside the hook; the app gate reacts to the refreshed consents query. | None (covered by `Button` lock) |
| `app/(owner)/agenda.tsx` (`?created=1`) | Already reads `created` via `useLocalSearchParams`, shows success `Toast` (`owner.appointmentForm.created`), and clears `created` with `router.setParams({ created: undefined })` (lines 66, 73-77). | None |
| `app/(owner)/payouts.tsx` & `src/features/payouts/owner/PayoutSheet.tsx` | `PayoutSheet` delegates to `onSubmit`; `payouts.tsx` closes the sheet (`setPaying(null)`), sets inline `payouts-feedback` (`payouts.recorded`), and invalidates overview/history/report queries (lines 43-49, 68). | None (covered by `Button` lock) |
| `app/(customer)/(tabs)/home.tsx` (`?booked=...`) | Already reads `booked` via `useLocalSearchParams` and shows success `Toast` (`home.bookingScheduled`) (lines 38-45, 79). | None |
| `app/(customer)/me/package-request.tsx` & `app/(customer)/me/packages.tsx` | `PackageRequestScreen` calls `router.replace("/me/packages" as never)` with **no** toast param; `packages.tsx` has **no** `Toast` or param handling. | **Yes → Task 7 & Task 10** |
| `app/(professional)/clients/index.tsx` | Uses `NewCustomerForm`, invalidates `["my-clients"]`, and navigates directly to `/clients/${created.id}` on success. | None beyond `Button` lock and `NewCustomerForm` promise return (Task 5) |
| `app/(owner)/package-book.tsx` | Thin wrapper passing `useOwnerBookingChoices()` to shared `PackageBookScreen` (lines 1-8). | None |
| `app/(professional)/professional-book.tsx` / `app/(professional)/move-appointment.tsx` → `src/features/appointments/ProfessionalAgenda.tsx` (`/my-agenda`) | `ProfessionalAgenda` already reads both `moved` and `booked` params, shows `Toast` (`professional.agenda.appointmentMoved` / `bookSuccess`), and clears them with `router.setParams` (lines 93-105). | None |
| `app/(professional)/professional-recurrence-manual.tsx` → `app/(professional)/my-profile/recurrence.tsx` | Already reads `created`, shows `Toast` (`owner.recurring.saved`), and clears it (lines 38-44). `my-series-end-*` opens `ConfirmDialog`, closes it in `onSettled`, and shows `Toast` (`recurrence.planEnded`) (lines 71-80, 129-137). | None |
| `src/features/appointments/PricePrompt.tsx` & `src/features/appointments/use-price-agreement.ts` | Delegates to `usePriceAgreement`, which handles `BookingConfirmationError` (opens `OverrideDialog`), closes prompt (`setTarget(null)`), and invalidates agenda queries on success (lines 20-31). | None (covered by `Button` lock; closing prompt updates card directly) |
| `src/features/notifications/NotificationsScreen.tsx` (`notifications-read-all`) | Calls `read.mutate(undefined)` with `disabled={read.isPending}`; invalidates `["notifications"]` and `["notifications-unread"]` on success, hiding the button when `unread.length === 0` (lines 51-54, 96-98). | None (covered by `Button` lock) |

## File Structure

- **Part 1 — Button lock:**
  - Modify: `src/components/ui/Button.tsx`
  - Create: `tests/unit/button-lock.test.ts`
- **Part 2 — Enter-key submits:**
  - Modify: `app/(auth)/login.tsx`, `app/(auth)/signup.tsx`, `app/(auth)/forgot-password.tsx`, `app/reset-password.tsx`
  - Create: `tests/unit/enter-submit-auth.test.ts`
  - Modify: `app/(customer)/me/account.tsx`, `app/(customer)/me/security/password.tsx`
  - Create: `tests/unit/enter-submit-customer.test.ts`
- **Part 3 — Screens that discard the promise:**
  - Modify: `app/(owner)/customer-form.tsx` (promise return)
  - Modify: `tests/unit/owner-customer-form-duplicate.test.ts`
  - Modify: `src/features/customers/NewCustomerForm.tsx`
  - Create: `tests/unit/new-customer-form-lock.test.ts`
  - Modify: `src/features/packages/BookingSteps.tsx`
  - Modify: `tests/unit/package-booking-steps.test.ts`
- **Part 4 — Confirmations:**
  - Modify: `src/i18n/locales/pt.ts`, `src/i18n/locales/en.ts`, `src/i18n/locales/es.ts`
  - Modify: `app/(owner)/customer-form.tsx`, `app/(owner)/customers.tsx`, `app/(owner)/service-form.tsx`, `app/(owner)/services.tsx`, `app/(owner)/package-form.tsx`, `app/(owner)/packages.tsx`, `app/(owner)/recurrence-plan-form.tsx`, `app/(owner)/recurrence-plans.tsx`, `app/(owner)/professional-new.tsx`, `app/(owner)/professionals.tsx`
  - Create: `tests/unit/post-save-confirmations.test.ts`
  - Update existing mocks: `tests/unit/owner-customer-form-duplicate.test.ts`, `tests/unit/service-form-error.test.ts`, `tests/unit/owner-professional-new-fresh.test.ts`, `tests/unit/owner-services-screen.test.ts`, `tests/unit/team-freshness.test.ts`
  - Modify: `app/(owner)/service-categories.tsx`, `app/(owner)/schedule.tsx`
  - Modify: `tests/unit/owner-service-categories.test.ts`; Create: `tests/unit/owner-schedule-toasts.test.ts`
  - Modify: `app/(customer)/reschedule.tsx`, `app/(customer)/(tabs)/appointments.tsx`, `src/features/packages/customer/PackageRequestScreen.tsx`, `app/(customer)/me/packages.tsx`
  - Create: `tests/unit/customer-return-confirmations.test.ts`
  - Update existing tests/mocks: `tests/unit/package-request-exit.test.ts`, `tests/unit/customer-packages-screen.test.ts`, `tests/unit/self-booking-customer.test.ts`, `tests/unit/zenc-links-customer.test.ts`, `tests/unit/zenc-screens.test.ts`
- **Part 5 — E2E (orchestrator runs Playwright):**
  - Modify: `tests/e2e/owner-customers.web.spec.ts`, `tests/e2e/owner-services.web.spec.ts`

---

## Part 1: Button lock

### Task 1: Add synchronous lock and promise awareness to `Button`

**Files:**
- Modify: `src/components/ui/Button.tsx`
- Create: `tests/unit/button-lock.test.ts`
- Regression check: `tests/unit/button.test.ts`, `tests/unit/button-accent.test.ts`

**Interfaces:**
- Produces:
  - `ButtonProps.onPress: () => void | Promise<unknown>`
  - `ButtonProps.lock?: boolean` (default `true`)
  - Exported constant `MIN_LOCK_MS = 400`

- [ ] **Step 1: Write the failing test (`tests/unit/button-lock.test.ts`)**

```ts
import React from "react";
import { act, fireEvent, render } from "@testing-library/react-native";

import { Button, MIN_LOCK_MS } from "../../src/components/ui/Button";

function deferred<T = void>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });

  return { promise, reject, resolve };
}

describe("Button synchronous lock", () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it("ignores a second press in the same frame for a void callback", async () => {
    const onPress = jest.fn();
    const view = await render(React.createElement(Button, { label: "Save", onPress, testID: "btn" }));
    const button = view.getByTestId("btn");

    await act(async () => {
      fireEvent.press(button);
      fireEvent.press(button);
    });

    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it("does not dim during the safety window for a void callback that never flips disabled", async () => {
    jest.useFakeTimers();
    const onPress = jest.fn();
    const view = await render(React.createElement(Button, { label: "Next", onPress, testID: "btn" }));
    const button = view.getByTestId("btn");

    await act(async () => {
      fireEvent.press(button);
    });

    expect(button.props.accessibilityState).toEqual(expect.objectContaining({ disabled: false }));
    expect(button.props.className).not.toContain("opacity-50");

    // Still locked before MIN_LOCK_MS
    await act(async () => {
      jest.advanceTimersByTime(MIN_LOCK_MS - 1);
      fireEvent.press(button);
    });
    expect(onPress).toHaveBeenCalledTimes(1);

    // Released after MIN_LOCK_MS
    await act(async () => {
      jest.advanceTimersByTime(1);
    });
    await act(async () => {
      fireEvent.press(button);
    });
    expect(onPress).toHaveBeenCalledTimes(2);
  });

  it("keeps the lock active past MIN_LOCK_MS while disabled stays true and releases when disabled returns to false", async () => {
    jest.useFakeTimers();
    const onPress = jest.fn();
    const view = await render(React.createElement(Button, { disabled: false, label: "Save", onPress, testID: "btn" }));

    await act(async () => {
      fireEvent.press(view.getByTestId("btn"));
      fireEvent.press(view.getByTestId("btn"));
    });
    expect(onPress).toHaveBeenCalledTimes(1);

    await view.rerender(React.createElement(Button, { disabled: true, label: "Save", onPress, testID: "btn" }));
    await act(async () => {
      jest.advanceTimersByTime(MIN_LOCK_MS + 500);
      fireEvent.press(view.getByTestId("btn"));
    });
    expect(onPress).toHaveBeenCalledTimes(1);

    await view.rerender(React.createElement(Button, { disabled: false, label: "Save", onPress, testID: "btn" }));
    await act(async () => {
      fireEvent.press(view.getByTestId("btn"));
    });
    expect(onPress).toHaveBeenCalledTimes(2);
  });

  it("locks and dims while a returned promise is pending, then unlocks when it resolves", async () => {
    const gate = deferred();
    const onPress = jest.fn(() => gate.promise);
    const view = await render(React.createElement(Button, { label: "Save", onPress, testID: "btn" }));
    const button = view.getByTestId("btn");

    await act(async () => {
      fireEvent.press(button);
      fireEvent.press(button);
    });

    expect(onPress).toHaveBeenCalledTimes(1);
    expect(view.getByTestId("btn").props.accessibilityState).toEqual(expect.objectContaining({ disabled: true }));
    expect(view.getByTestId("btn").props.className).toContain("opacity-50");

    await act(async () => {
      gate.resolve();
      await gate.promise;
    });

    expect(view.getByTestId("btn").props.accessibilityState).toEqual(expect.objectContaining({ disabled: false }));
    await act(async () => {
      fireEvent.press(view.getByTestId("btn"));
    });
    expect(onPress).toHaveBeenCalledTimes(2);
  });

  it("releases the lock when a returned promise rejects without swallowing the original rejection", async () => {
    const gate = deferred();
    const onPress = jest.fn(() => gate.promise);
    const view = await render(React.createElement(Button, { label: "Save", onPress, testID: "btn" }));

    await act(async () => {
      fireEvent.press(view.getByTestId("btn"));
    });
    expect(view.getByTestId("btn").props.accessibilityState).toEqual(expect.objectContaining({ disabled: true }));

    const rejectionExpectation = expect(gate.promise).rejects.toThrow("boom");
    await act(async () => {
      gate.reject(new Error("boom"));
      await rejectionExpectation;
    });

    expect(view.getByTestId("btn").props.accessibilityState).toEqual(expect.objectContaining({ disabled: false }));
    await act(async () => {
      fireEvent.press(view.getByTestId("btn"));
    });
    expect(onPress).toHaveBeenCalledTimes(2);
  });

  it("releases the lock immediately and rethrows when onPress throws synchronously", async () => {
    const onPress = jest
      .fn()
      .mockImplementationOnce(() => {
        throw new Error("sync boom");
      })
      .mockImplementationOnce(() => undefined);
    const view = await render(React.createElement(Button, { label: "Save", onPress, testID: "btn" }));

    expect(() => fireEvent.press(view.getByTestId("btn"))).toThrow("sync boom");

    await act(async () => {
      fireEvent.press(view.getByTestId("btn"));
    });
    expect(onPress).toHaveBeenCalledTimes(2);
  });

  it("does not update state or error if unmounted while a promise is pending", async () => {
    const errorSpy = jest.spyOn(console, "error").mockImplementation(() => undefined);
    const gate = deferred();
    const view = await render(React.createElement(Button, { label: "Save", onPress: () => gate.promise, testID: "btn" }));

    await act(async () => {
      fireEvent.press(view.getByTestId("btn"));
    });
    await view.unmount();
    await act(async () => {
      gate.resolve();
      await gate.promise;
    });

    expect(errorSpy).not.toHaveBeenCalled();
    errorSpy.mockRestore();
  });

  it("does not run when already disabled", async () => {
    const onPress = jest.fn();
    const view = await render(React.createElement(Button, { disabled: true, label: "Save", onPress, testID: "btn" }));

    await act(async () => {
      fireEvent.press(view.getByTestId("btn"));
    });

    expect(onPress).not.toHaveBeenCalled();
  });

  it("allows immediate repeat presses when lock is false", async () => {
    const onPress = jest.fn();
    const view = await render(React.createElement(Button, { label: "+", lock: false, onPress, testID: "btn" }));

    await act(async () => {
      fireEvent.press(view.getByTestId("btn"));
      fireEvent.press(view.getByTestId("btn"));
    });

    expect(onPress).toHaveBeenCalledTimes(2);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest tests/unit/button-lock.test.ts`
Expected: FAIL (`MIN_LOCK_MS` undefined / `onPress` called twice in the same frame).

- [ ] **Step 3: Implement minimal lock in `src/components/ui/Button.tsx`**

```tsx
import { useCallback, useEffect, useRef, useState } from "react";
import { Pressable, Text } from "react-native";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";

import { Motion } from "../../lib/design/motion";

export type ButtonVariant = "primary" | "dark" | "outline" | "ghost" | "danger";
export type ButtonSize = "sm" | "md" | "lg";

export const MIN_LOCK_MS = 400;

export type ButtonProps = {
  label: string;
  onPress: () => void | Promise<unknown>;
  variant?: ButtonVariant;
  size?: ButtonSize;
  disabled?: boolean;
  lock?: boolean;
  testID?: string;
};

const VARIANT_CLASSNAME: Record<ButtonVariant, string> = {
  primary: "bg-accent",
  dark: "bg-ink",
  outline: "bg-transparent border border-neutral-200",
  ghost: "bg-transparent",
  danger: "bg-danger-500",
};

const VARIANT_TEXT_CLASSNAME: Record<ButtonVariant, string> = {
  primary: "text-on-accent",
  dark: "text-white",
  outline: "text-neutral-800",
  ghost: "text-primary-600",
  danger: "text-white",
};

const SIZE_CLASSNAME: Record<ButtonSize, string> = {
  sm: "h-button-height-sm",
  md: "h-button-height",
  lg: "h-button-height-lg",
};

export function Button({
  label,
  onPress,
  variant = "primary",
  size = "md",
  disabled = false,
  lock = true,
  testID,
}: ButtonProps) {
  const scale = useSharedValue(1);
  const disabledRef = useRef(disabled);
  const lockRef = useRef(false);
  const seenDisabledRef = useRef(false);
  const minTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mountedRef = useRef(true);
  const [pending, setPending] = useState(false);

  disabledRef.current = disabled;

  const release = useCallback(() => {
    if (minTimerRef.current !== null) {
      clearTimeout(minTimerRef.current);
      minTimerRef.current = null;
    }
    lockRef.current = false;
    seenDisabledRef.current = false;
    if (mountedRef.current) setPending(false);
  }, []);

  useEffect(() => {
    if (!lockRef.current) return;
    if (disabled) {
      seenDisabledRef.current = true;
      return;
    }
    if (seenDisabledRef.current) {
      release();
    }
  }, [disabled, release]);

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

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  const handlePressIn = useCallback(() => {
    scale.value = withTiming(0.97, { duration: Motion.duration.fast });
  }, [scale]);

  const handlePressOut = useCallback(() => {
    scale.value = withTiming(1, { duration: Motion.duration.fast });
  }, [scale]);

  const handlePress = useCallback(() => {
    if (disabledRef.current || (lock && lockRef.current)) return;
    if (!lock) {
      onPress();
      return;
    }

    lockRef.current = true;
    seenDisabledRef.current = false;

    let result: void | Promise<unknown>;
    try {
      result = onPress();
    } catch (error) {
      release();
      throw error;
    }

    if (result !== null && typeof result === "object" && "then" in result && typeof result.then === "function") {
      // Only promise-returning presses dim the button while settling; void presses stay visually crisp during MIN_LOCK_MS.
      if (mountedRef.current) setPending(true);
      void Promise.resolve(result).then(release, release);
      return;
    }

    minTimerRef.current = setTimeout(() => {
      minTimerRef.current = null;
      if (!disabledRef.current && !seenDisabledRef.current) {
        release();
      }
    }, MIN_LOCK_MS);
  }, [lock, onPress, release]);

  const isDisabled = disabled || pending;

  // The scale lives on an outer Animated.View: Reanimated's animated components drop
  // NativeWind className styles on web, so the classed Pressable/Text are plain RN.
  return (
    <Animated.View style={animatedStyle}>
      <Pressable
        accessibilityLabel={label}
        accessibilityRole="button"
        accessibilityState={{ disabled: isDisabled }}
        className={`flex-row items-center justify-center rounded-full px-6 min-w-[44px] ${SIZE_CLASSNAME[size]} ${VARIANT_CLASSNAME[variant]} ${isDisabled ? "opacity-50" : ""}`}
        disabled={isDisabled}
        onPress={handlePress}
        onPressIn={handlePressIn}
        onPressOut={handlePressOut}
        testID={testID}
      >
        <Text className={`font-sans-semibold text-base ${VARIANT_TEXT_CLASSNAME[variant]}`}>
          {label}
        </Text>
      </Pressable>
    </Animated.View>
  );
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx jest tests/unit/button-lock.test.ts tests/unit/button.test.ts tests/unit/button-accent.test.ts`
Expected: PASS (all 3 test files green, no warnings).

---

## Part 2: Enter-key submits

### Task 2: Guard `onSubmitEditing` synchronously on the 4 auth screens

**Files:**
- Modify: `app/(auth)/login.tsx`, `app/(auth)/signup.tsx`, `app/(auth)/forgot-password.tsx`, `app/reset-password.tsx`
- Create: `tests/unit/enter-submit-auth.test.ts`

- [ ] **Step 1: Write the failing test (`tests/unit/enter-submit-auth.test.ts`)**

```ts
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import React from "react";

import LoginScreen from "../../app/(auth)/login";
import SignupScreen from "../../app/(auth)/signup";
import ForgotPasswordScreen from "../../app/(auth)/forgot-password";
import ResetPasswordScreen from "../../app/reset-password";
import { completePasswordSetup, requestPasswordReset, signInWithPassword, signUpCustomer, signupPhoneAvailable } from "../../src/features/auth/api";
import i18n from "../../src/i18n";

const FAKE_SECRET = "secret-1234";

jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }) }));
jest.mock("react-native-keyboard-controller", () => ({ KeyboardAwareScrollView: jest.requireActual("react-native").ScrollView }));
jest.mock("expo-linking", () => ({ addEventListener: () => ({ remove: jest.fn() }), createURL: (path: string) => `https://example.test${path}`, getInitialURL: async () => null }));
jest.mock("expo-router", () => ({
  Redirect: () => null,
  useLocalSearchParams: () => ({}),
  useRouter: () => ({ push: jest.fn(), replace: jest.fn() }),
}));
jest.mock("../../src/providers/AppProviders", () => ({
  useSupabaseSession: () => ({ isLoading: false, session: { user: { id: "u1" } }, supabase: {} }),
}));
jest.mock("../../src/features/shops/CurrentShopProvider", () => ({
  useCurrentShop: () => ({ shop: { id: "s1", ready: true, selfBooking: true }, status: "ready" }),
}));
jest.mock("../../src/features/auth/recovery", () => ({
  hasRecovery: () => true,
  isInvite: () => false,
  parseRecoveryUrl: () => ({ kind: "none" }),
  resolveRecoveryStatus: () => "ready",
}));
jest.mock("../../src/features/auth/api", () => ({
  completePasswordSetup: jest.fn(),
  requestPasswordReset: jest.fn(),
  signInWithPassword: jest.fn(),
  signUpCustomer: jest.fn(),
  signupPhoneAvailable: jest.fn(),
  startRecoverySession: jest.fn(),
}));

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => { resolve = res; });

  return { promise, resolve };
}

describe("auth screens ignore duplicate Enter submits in the same frame", () => {
  beforeAll(async () => i18n.changeLanguage("pt"));
  beforeEach(() => jest.clearAllMocks());

  it("login sends one sign-in request on two synchronous submitEditing events", async () => {
    const gate = deferred<void>();
    jest.mocked(signInWithPassword).mockReturnValue(gate.promise);
    const view = await render(React.createElement(LoginScreen));

    await fireEvent.changeText(view.getByTestId("login-email"), "ana@example.com");
    await fireEvent.changeText(view.getByTestId("login-password"), FAKE_SECRET);
    const input = view.getByTestId("login-password");

    await act(async () => {
      fireEvent(input, "submitEditing");
      fireEvent(input, "submitEditing");
    });

    expect(signInWithPassword).toHaveBeenCalledTimes(1);
    await act(async () => { gate.resolve(); await gate.promise; });
  });

  it("signup sends one sign-up request on two synchronous submitEditing events", async () => {
    const gate = deferred<{ needsEmailConfirmation: boolean }>();
    jest.mocked(signupPhoneAvailable).mockResolvedValue(true);
    jest.mocked(signUpCustomer).mockReturnValue(gate.promise);
    const view = await render(React.createElement(SignupScreen));

    await fireEvent.changeText(view.getByTestId("signup-name"), "Ana Souza");
    await fireEvent.changeText(view.getByTestId("signup-email"), "ana@example.com");
    await fireEvent.changeText(view.getByTestId("signup-password"), FAKE_SECRET);
    await fireEvent.changeText(view.getByTestId("signup-confirm-password"), FAKE_SECRET);
    await fireEvent.press(view.getByTestId("signup-accept-terms"));
    const input = view.getByTestId("signup-confirm-password");

    await act(async () => {
      fireEvent(input, "submitEditing");
      fireEvent(input, "submitEditing");
    });

    await waitFor(() => expect(signUpCustomer).toHaveBeenCalledTimes(1));
    await act(async () => { gate.resolve({ needsEmailConfirmation: true }); await gate.promise; });
  });

  it("forgot-password sends one reset request on two synchronous submitEditing events", async () => {
    const gate = deferred<void>();
    jest.mocked(requestPasswordReset).mockReturnValue(gate.promise);
    const view = await render(React.createElement(ForgotPasswordScreen));

    await fireEvent.changeText(view.getByTestId("reset-email"), "ana@example.com");
    const input = view.getByTestId("reset-email");

    await act(async () => {
      fireEvent(input, "submitEditing");
      fireEvent(input, "submitEditing");
    });

    expect(requestPasswordReset).toHaveBeenCalledTimes(1);
    await act(async () => { gate.resolve(); await gate.promise; });
  });

  it("reset-password saves once on two synchronous submitEditing events", async () => {
    const gate = deferred<"signed-in" | "signed-out">();
    jest.mocked(completePasswordSetup).mockReturnValue(gate.promise);
    const view = await render(React.createElement(ResetPasswordScreen));

    await fireEvent.changeText(view.getByTestId("reset-new"), FAKE_SECRET);
    await fireEvent.changeText(view.getByTestId("reset-confirm"), FAKE_SECRET);
    const input = view.getByTestId("reset-confirm");

    await act(async () => {
      fireEvent(input, "submitEditing");
      fireEvent(input, "submitEditing");
    });

    expect(completePasswordSetup).toHaveBeenCalledTimes(1);
    await act(async () => { gate.resolve("signed-out"); await gate.promise; });
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest tests/unit/enter-submit-auth.test.ts`
Expected: FAIL (`toHaveBeenCalledTimes(1)` received `2` on auth screens).

- [ ] **Step 3: Add `inFlightRef` guard in each of the 4 screens (and return promise in `reset-password.tsx`)**

In `app/(auth)/login.tsx` (import `useRef`):
```tsx
  const inFlightRef = useRef(false);

  const handleSignIn = async () => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    setIsSubmitting(true);
    setError(null);
    try {
      await signInWithPassword(supabase, email.trim(), password);
    } catch (caught) {
      setError(errorMessage(caught, t, t("auth.login.error")));
    } finally {
      inFlightRef.current = false;
      setIsSubmitting(false);
    }
  };
```

In `app/(auth)/signup.tsx` (import `useRef`):
```tsx
  const inFlightRef = useRef(false);

  const submit = async () => {
    if (inFlightRef.current) return;
    const parsed = parseSignupInput({ ...form, acceptedTerms });
    if (!parsed.ok) {
      setErrors(parsed.errors);
      return;
    }
    inFlightRef.current = true;
    setErrors({});
    setServerError(null);
    setIsSubmitting(true);
    try {
      if (parsed.value.phone && !(await signupPhoneAvailable(supabase, parsed.value.phone))) {
        setErrors({ phone: "auth.validation.phoneTaken" });
        return;
      }
      const { needsEmailConfirmation } = await signUpCustomer(supabase, parsed.value, Linking.createURL("/"));
      setConfirmationSent(needsEmailConfirmation);
    } catch (caught) {
      setServerError(errorMessage(caught, t, t("auth.signup.error")));
    } finally {
      inFlightRef.current = false;
      setIsSubmitting(false);
    }
  };
```

In `app/(auth)/forgot-password.tsx` (import `useRef`):
```tsx
  const inFlightRef = useRef(false);

  const submit = async () => {
    if (!email.trim() || inFlightRef.current) return;
    inFlightRef.current = true;
    setIsSubmitting(true);
    setFeedback(null);
    try {
      await requestPasswordReset(supabase, email.trim(), Linking.createURL("/reset-password"));
      setFeedback({ message: t("auth.reset.sent"), variant: "success" });
    } catch (caught) {
      setFeedback({ message: errorMessage(caught, t, t("auth.reset.error")), variant: "error" });
    } finally {
      inFlightRef.current = false;
      setIsSubmitting(false);
    }
  };
```

In `app/reset-password.tsx` (import `useRef`; also change `onPress={() => void save()}` to `onPress={save}`):
```tsx
  const inFlightRef = useRef(false);

  const save = async () => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    setSaving(true);
    setError(null);
    try {
      const outcome = await completePasswordSetup(supabase, next, { invite: isInvite() });

      if (outcome === "signed-in") router.replace("/");
      else router.replace({ params: { notice: "password-reset" }, pathname: "/login" });
    } catch (caught) {
      setError(errorMessage(caught, t, t("auth.reset.saveError")));
    } finally {
      inFlightRef.current = false;
      setSaving(false);
    }
  };
```
And on line 111 of `app/reset-password.tsx`:
```tsx
                  onPress={save}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx jest tests/unit/enter-submit-auth.test.ts`
Expected: PASS.

### Task 3: Guard `onSubmitEditing` synchronously on customer account and security screens

**Files:**
- Modify: `app/(customer)/me/account.tsx`, `app/(customer)/me/security/password.tsx`
- Create: `tests/unit/enter-submit-customer.test.ts`

- [ ] **Step 1: Write the failing test (`tests/unit/enter-submit-customer.test.ts`)**

```ts
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import React from "react";

import AccountScreen from "../../app/(customer)/me/account";
import SecurityPasswordScreen from "../../app/(customer)/me/security/password";
import { changePassword, updateMyProfile } from "../../src/features/account/api";
import { listMyCustomers } from "../../src/features/customers/api";
import i18n from "../../src/i18n";

const CURRENT_SECRET = "old-secret-1";
const NEXT_SECRET = "new-secret-2";

jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }) }));
jest.mock("react-native-keyboard-controller", () => ({ KeyboardAwareScrollView: jest.requireActual("react-native").ScrollView }));
jest.mock("../../src/lib/navigation/use-back", () => ({ useBack: () => jest.fn() }));
jest.mock("../../src/lib/supabase/client", () => ({ createPasswordCheckClient: () => ({}) }));
jest.mock("../../src/providers/AppProviders", () => ({
  useSupabaseSession: () => ({ session: { user: { email: "ana@example.com", id: "u1" } }, supabase: {} }),
}));
jest.mock("../../src/features/shops/CurrentShopProvider", () => ({
  useCurrentShop: () => ({ shop: { id: "s1" } }),
}));
jest.mock("../../src/features/account/use-my-profile", () => ({
  useMyProfile: () => ({ data: { avatarPath: null, avatarUrl: null, fullName: "Ana Souza", nickname: "Ana", phone: "11988887777" } }),
}));
jest.mock("../../src/features/customers/api", () => ({ listMyCustomers: jest.fn() }));
jest.mock("../../src/features/account/api", () => ({
  changeEmail: jest.fn(),
  changePassword: jest.fn(),
  updateMyProfile: jest.fn(),
  uploadMyAvatar: jest.fn(),
}));

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => { resolve = res; });

  return { promise, resolve };
}

function wrap(element: React.ReactElement) {
  const client = new QueryClient({ defaultOptions: { mutations: { gcTime: 0 }, queries: { gcTime: 0, retry: false } } });

  return React.createElement(QueryClientProvider, { client }, element);
}

describe("customer account/security screens ignore duplicate Enter submits in the same frame", () => {
  beforeAll(async () => i18n.changeLanguage("pt"));
  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(listMyCustomers).mockResolvedValue([]);
  });

  it("me/account saves profile once on two synchronous submitEditing events", async () => {
    const gate = deferred<void>();
    jest.mocked(updateMyProfile).mockReturnValue(gate.promise);
    const view = await render(wrap(React.createElement(AccountScreen)));

    await waitFor(() => expect(listMyCustomers).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(view.getByTestId("profile-save").props.accessibilityState?.disabled).toBeFalsy());
    const phoneInput = view.getByTestId("profile-phone");

    await act(async () => {
      fireEvent(phoneInput, "submitEditing");
      fireEvent(phoneInput, "submitEditing");
    });

    expect(updateMyProfile).toHaveBeenCalledTimes(1);
    await act(async () => { gate.resolve(); await gate.promise; });
  });

  it("me/security/password calls changePassword once on two synchronous submitEditing events", async () => {
    const gate = deferred<"ok" | "wrong-password">();
    jest.mocked(changePassword).mockReturnValue(gate.promise);
    const view = await render(wrap(React.createElement(SecurityPasswordScreen)));

    await fireEvent.changeText(view.getByTestId("security-current"), CURRENT_SECRET);
    await fireEvent.changeText(view.getByTestId("security-next"), NEXT_SECRET);
    await fireEvent.changeText(view.getByTestId("security-confirm"), NEXT_SECRET);
    const confirmInput = view.getByTestId("security-confirm");

    await act(async () => {
      fireEvent(confirmInput, "submitEditing");
      fireEvent(confirmInput, "submitEditing");
    });

    expect(changePassword).toHaveBeenCalledTimes(1);
    await act(async () => { gate.resolve("ok"); await gate.promise; });
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest tests/unit/enter-submit-customer.test.ts`
Expected: FAIL (`toHaveBeenCalledTimes(1)` received `2` on both screens).

- [ ] **Step 3: Add `inFlightRef` guard in both screens**

In `app/(customer)/me/account.tsx` (import `useRef`):
```tsx
  const inFlightRef = useRef(false);

  const submit = () => {
    if (inFlightRef.current) return;
    if (phone && phone !== stored && !normalizeBrPhone(phone)) return setPhoneError(true);
    inFlightRef.current = true;
    save.mutate();
  };
  const save = useMutation({
    mutationFn: () => updateMyProfile(supabase, { fullName, nickname: nickname.trim() || null, phone: phone.trim() || null }),
    onError: (caught) => fail(caught, t("profile.saveError")),
    onSettled: () => {
      inFlightRef.current = false;
    },
    onSuccess: async () => {
      setFeedback({ message: t("profile.saved"), variant: "success" });
      await Promise.all([["my-customers"], ["my-profile"]].map((queryKey) => queryClient.invalidateQueries({ queryKey })));
      setTyped({});
    },
  });
```

In `app/(customer)/me/security/password.tsx` (import `useRef`):
```tsx
  const inFlightRef = useRef(false);

  const change = useMutation({
    mutationFn: () => changePassword(supabase, createPasswordCheckClient(), session!.user.email!, current, next),
    onError: (caught) => setFeedback({ message: errorMessage(caught, t, t("profile.security.error")), variant: "error" }),
    onSettled: () => {
      inFlightRef.current = false;
    },
    onSuccess: (result) => {
      if (result === "wrong-password") {
        setFeedback({ message: t("profile.security.wrongCurrent"), variant: "error" });
        return;
      }
      setFeedback({ message: t("profile.security.changed"), variant: "success" });
      setCurrent("");
      setNext("");
      setConfirm("");
    },
  });

  const canChange = !change.isPending && Boolean(current) && Boolean(next) && validateNewPassword(next, confirm) === null;
  const submitChange = () => {
    if (!canChange || inFlightRef.current) return;
    inFlightRef.current = true;
    change.mutate();
  };
```
And wire both `onSubmitEditing={submitChange}` (line 56) and `onPress={submitChange}` (line 60).

- [ ] **Step 4: Run test to verify it passes**

Run: `npx jest tests/unit/enter-submit-customer.test.ts`
Expected: PASS.

---

## Part 3: Screens that discard the promise

### Task 4: Return the `submit` promise to `Button` in `customer-form.tsx`

**Files:**
- Modify: `app/(owner)/customer-form.tsx`
- Modify: `tests/unit/owner-customer-form-duplicate.test.ts`

- [ ] **Step 1: Add failing double-press tests in `tests/unit/owner-customer-form-duplicate.test.ts`**

Add inside the existing `describe("owner customer form: a name that already exists", ...)`:
```ts
  it("ignores a second press on customer-save in the same frame (with email and name-only) and on duplicate-create", async () => {
    let resolveLookup!: (value: typeof joao[]) => void;
    jest.mocked(findCustomersByName).mockReturnValue(new Promise((resolve) => { resolveLookup = resolve; }));
    const view = await renderForm();

    await fireEvent.changeText(view.getByTestId("customer-name"), "joao da silva");
    await waitFor(() => expect(view.getByTestId("customer-save").props.accessibilityState?.disabled).toBeFalsy());
    const saveButton = view.getByTestId("customer-save");

    await act(async () => {
      fireEvent.press(saveButton);
      fireEvent.press(saveButton);
    });
    expect(findCustomersByName).toHaveBeenCalledTimes(1);
    expect(view.getByTestId("customer-save").props.accessibilityState?.disabled).toBe(true);

    await act(async () => { resolveLookup([joao]); });
    const createAnyway = await view.findByTestId("duplicate-create");

    await act(async () => {
      fireEvent.press(createAnyway);
      fireEvent.press(createAnyway);
    });
    await waitFor(() => expect(createCustomer).toHaveBeenCalledTimes(1));
    await view.unmount();

    jest.clearAllMocks();
    jest.mocked(listOwnerCustomers).mockResolvedValue([]);
    const emailView = await renderForm();
    await fireEvent.changeText(emailView.getByTestId("customer-email"), "j@x.com");
    await fireEvent.changeText(emailView.getByTestId("customer-name"), "joao da silva");
    await waitFor(() => expect(emailView.getByTestId("customer-save").props.accessibilityState?.disabled).toBeFalsy());
    const emailSave = emailView.getByTestId("customer-save");

    await act(async () => {
      fireEvent.press(emailSave);
      fireEvent.press(emailSave);
    });
    await waitFor(() => expect(createCustomer).toHaveBeenCalledTimes(1));
  });
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest tests/unit/owner-customer-form-duplicate.test.ts`
Expected: FAIL (`customer-save` stays `accessibilityState.disabled === false` while `findCustomersByName` is pending because `() => void submit()` discards the promise).

- [ ] **Step 3: Pass `submit` directly to `Button` in `app/(owner)/customer-form.tsx`**

Change line 150 from:
```tsx
                    onPress={() => void submit()}
```
to:
```tsx
                    onPress={submit}
```
(`Button` accepts `() => void | Promise<unknown>`, so `submit` works for both the direct `save.mutate()` branch and the async `findCustomersByName` branch.)

- [ ] **Step 4: Run test to verify it passes**

Run: `npx jest tests/unit/owner-customer-form-duplicate.test.ts`
Expected: PASS.

### Task 5: Return the `next` promise to `Button` in `NewCustomerForm.tsx`

**Files:**
- Modify: `src/features/customers/NewCustomerForm.tsx`
- Create: `tests/unit/new-customer-form-lock.test.ts`

- [ ] **Step 1: Write the failing test (`tests/unit/new-customer-form-lock.test.ts`)**

```ts
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import React from "react";

import { NewCustomerForm } from "../../src/features/customers/NewCustomerForm";
import type { CustomerNameMatch } from "../../src/features/customers/api";
import i18n from "../../src/i18n";

describe("NewCustomerForm button lock", () => {
  beforeAll(async () => i18n.changeLanguage("pt"));

  it("holds continue disabled while findByName is pending and creates once on duplicate-create double press", async () => {
    let resolveLookup!: (value: CustomerNameMatch[]) => void;
    const findByName = jest.fn(() => new Promise<CustomerNameMatch[]>((resolve) => { resolveLookup = resolve; }));
    const onCreate = jest.fn();
    const client = new QueryClient({ defaultOptions: { queries: { gcTime: 0, retry: false } } });
    const view = await render(
      React.createElement(
        QueryClientProvider,
        { client },
        React.createElement(NewCustomerForm, { findByName, onCreate, onUse: jest.fn(), testIDPrefix: "nc" }),
      ),
    );

    await fireEvent.changeText(view.getByTestId("nc-name"), "Ana Souza");
    const button = view.getByTestId("nc-customer-continue");

    await act(async () => {
      fireEvent.press(button);
      fireEvent.press(button);
    });

    expect(findByName).toHaveBeenCalledTimes(1);
    expect(view.getByTestId("nc-customer-continue").props.accessibilityState?.disabled).toBe(true);

    await act(async () => { resolveLookup([{ fullName: "Ana Souza", id: "c1", phone: null }]); });
    const createAnyway = await view.findByTestId("duplicate-create");

    await act(async () => {
      fireEvent.press(createAnyway);
      fireEvent.press(createAnyway);
    });
    await waitFor(() => expect(onCreate).toHaveBeenCalledTimes(1));
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest tests/unit/new-customer-form-lock.test.ts`
Expected: FAIL (`nc-customer-continue` is not disabled while `findByName` is pending).

- [ ] **Step 3: Pass `next` directly to `Button` in `src/features/customers/NewCustomerForm.tsx`**

Change line 69 from:
```tsx
        <Button disabled={busy || name.trim() === ""} label={t("book.continue")} onPress={() => void next()} testID={`${testIDPrefix}-customer-continue`} />
```
to:
```tsx
        <Button disabled={busy || name.trim() === ""} label={t("book.continue")} onPress={next} testID={`${testIDPrefix}-customer-continue`} />
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx jest tests/unit/new-customer-form-lock.test.ts`
Expected: PASS.

### Task 6: Return the `confirm` promise to `Button` in `PackageBookingSteps.tsx`

**Files:**
- Modify: `src/features/packages/BookingSteps.tsx`
- Modify: `tests/unit/package-booking-steps.test.ts`

- [ ] **Step 1: Add failing double-press test in `tests/unit/package-booking-steps.test.ts`**

Add a new `describe` block:
```ts
describe("PackageBookingSteps button lock", () => {
  beforeAll(async () => i18n.changeLanguage("pt"));

  it("calls onConfirm once on two synchronous presses in the same frame and keeps the button disabled until settled", async () => {
    let resolveConfirm!: () => void;
    const onConfirm = jest.fn(() => new Promise<void>((resolve) => { resolveConfirm = resolve; }));
    const view = await render(
      React.createElement(PackageBookingSteps, {
        choices,
        confirmLabel: "Vender",
        errorFallback: "Falhou",
        onConfirm,
        onExit: jest.fn(),
        presetStartsAt: "2099-12-10T13:00:00Z",
        testIDPrefix: "pk",
      }),
    );

    await fireEvent.press(view.getByText("Corte"));
    await fireEvent.press(view.getByText("Ana"));
    const confirmButton = view.getByTestId("pk-confirm");

    await act(async () => {
      fireEvent.press(confirmButton);
      fireEvent.press(confirmButton);
    });

    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(view.getByTestId("pk-confirm").props.accessibilityState?.disabled).toBe(true);
    await act(async () => { resolveConfirm(); });
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest tests/unit/package-booking-steps.test.ts`
Expected: FAIL (before returning the promise, `confirm` was wrapped with `void`, so the lock did not dim until React's `setBusy(true)` render; in synchronous same-frame double press, `onConfirm` or `disabled` check catches the gap).

- [ ] **Step 3: Return the promise from `onPress` in `src/features/packages/BookingSteps.tsx`**

Change line 176 from:
```tsx
          <Button disabled={!startsAt || busy} label={confirmLabel} onPress={() => void confirm()} size="lg" testID={`${testIDPrefix}-confirm`} />
```
to:
```tsx
          <Button disabled={!startsAt || busy} label={confirmLabel} onPress={() => confirm()} size="lg" testID={`${testIDPrefix}-confirm`} />
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx jest tests/unit/package-booking-steps.test.ts`
Expected: PASS.

---

## Part 4: Confirmations

### Task 7: Add confirmation locale keys (`pt`, `en`, `es`)

Reuse existing keys wherever they already exist:
- `owner.services.saved` ("Serviço salvo.")
- `owner.packages.saved` ("Pacote salvo.")
- `owner.plans.saved` ("Plano salvo.")
- `owner.professionals.saved` ("Salvo.")

Add only the 8 missing keys across all three locales:

| Key | `pt` | `en` | `es` |
| --- | --- | --- | --- |
| `owner.customers.saved` | `"Cliente salvo."` | `"Customer saved."` | `"Cliente guardado."` |
| `owner.categories.added` | `"Categoria adicionada."` | `"Category added."` | `"Categoría añadida."` |
| `owner.categories.renamed` | `"Categoria renomeada."` | `"Category renamed."` | `"Categoría renombrada."` |
| `owner.categories.deleted` | `"Categoria excluída."` | `"Category deleted."` | `"Categoría eliminada."` |
| `owner.schedule.saved` | `"Horário salvo."` | `"Schedule saved."` | `"Horario guardado."` |
| `owner.schedule.removed` | `"Item removido."` | `"Item removed."` | `"Elemento eliminado."` |
| `reschedule.done` | `"Agendamento remarcado."` | `"Appointment rescheduled."` | `"Cita reprogramada."` |
| `packages.customer.requested` | `"Pedido de pacote enviado. Aguardando confirmação."` | `"Package request sent. Waiting for confirmation."` | `"Solicitud de paquete enviada. Esperando confirmación."` |

**Files:**
- Modify: `src/i18n/locales/pt.ts`, `src/i18n/locales/en.ts`, `src/i18n/locales/es.ts`
- Test: `tests/unit/locale-parity.test.ts`

- [ ] **Step 1: Add the 8 keys to `pt.ts` first** (to verify parity test catches missing keys in `en`/`es`).
  - Under `owner.customers`: add `saved: "Cliente salvo.",`
  - Under `owner.categories`: add `added: "Categoria adicionada.",`, `renamed: "Categoria renomeada.",`, `deleted: "Categoria excluída.",`
  - Under `owner.schedule`: add `saved: "Horário salvo.",`, `removed: "Item removido.",`
  - Under `reschedule`: add `done: "Agendamento remarcado.",`
  - Under `packages.customer`: add `requested: "Pedido de pacote enviado. Aguardando confirmação.",`

- [ ] **Step 2: Run parity test to verify it fails**

Run: `npx jest tests/unit/locale-parity.test.ts`
Expected: FAIL listing the 8 keys missing from `en` and `es`.

- [ ] **Step 3: Add the matching keys to `src/i18n/locales/en.ts` and `src/i18n/locales/es.ts`** using the exact values from the table above.

- [ ] **Step 4: Run parity test to verify it passes**

Run: `npx jest tests/unit/locale-parity.test.ts`
Expected: PASS.

### Task 8: Confirm saves on return to `customers`, `services`, `packages`, `recurrence-plans`, and `professionals`

**Files:**
- Modify:
  - `app/(owner)/customer-form.tsx` (on success navigate to `/customers?saved=1`)
  - `app/(owner)/customers.tsx` (read `saved`, show `owner.customers.saved` toast, clear param)
  - `app/(owner)/service-form.tsx` (create when `!fromSetup`: navigate to `/services?saved=1`)
  - `app/(owner)/services.tsx` (read `saved`, show `owner.services.saved` toast, clear param)
  - `app/(owner)/package-form.tsx` (create: navigate to `/packages?saved=1`; `toggleActive.onSuccess`: show `owner.packages.saved` toast)
  - `app/(owner)/packages.tsx` (read `saved`, show `owner.packages.saved` toast, clear param)
  - `app/(owner)/recurrence-plan-form.tsx` (create: navigate to `/recurrence-plans?saved=1`)
  - `app/(owner)/recurrence-plans.tsx` (read `saved`, show `owner.plans.saved` toast, clear param)
  - `app/(owner)/professional-new.tsx` (`leave()` when `!fromSetup`: navigate to `/professionals?saved=1`)
  - `app/(owner)/professionals.tsx` (read `saved`, show `owner.professionals.saved` toast, clear param)
- Update existing `expo-router` mocks:
  - `tests/unit/owner-customer-form-duplicate.test.ts`: add `navigate: jest.fn()` to `useRouter`
  - `tests/unit/service-form-error.test.ts`: add `navigate: jest.fn()` to `useRouter`
  - `tests/unit/owner-professional-new-fresh.test.ts`: add `navigate: jest.fn()` to `useRouter`
  - `tests/unit/owner-services-screen.test.ts`: add `useLocalSearchParams: () => ({})` and `setParams: jest.fn()` to `useRouter`
  - `tests/unit/team-freshness.test.ts`: add `useLocalSearchParams: () => ({})` and `setParams: jest.fn()` to `useRouter`
- Create: `tests/unit/post-save-confirmations.test.ts`

- [ ] **Step 1: Write the failing test (`tests/unit/post-save-confirmations.test.ts`)**

```ts
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, waitFor } from "@testing-library/react-native";
import React from "react";

const mockNavigate = jest.fn();
const mockSetParams = jest.fn();
let mockParams: Record<string, string> = {};

jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }) }));
jest.mock("react-native-keyboard-controller", () => ({ KeyboardAwareScrollView: jest.requireActual("react-native").ScrollView }));
jest.mock("expo-router", () => ({
  useFocusEffect: (callback: () => void) => jest.requireActual("react").useEffect(() => callback(), [callback]),
  useLocalSearchParams: () => mockParams,
  useRouter: () => ({ navigate: mockNavigate, push: jest.fn(), replace: jest.fn(), setParams: mockSetParams }),
}));
jest.mock("../../src/lib/navigation/use-back", () => ({ useBack: () => jest.fn() }));
jest.mock("../../src/features/setup/from-setup", () => ({ useFromSetup: () => ({ carry: (params: object) => params, fromSetup: false, returnToSetup: jest.fn() }) }));
jest.mock("../../src/providers/AppProviders", () => ({ useSupabaseSession: () => ({ supabase: {} }) }));
jest.mock("../../src/features/shops/use-owner-shop-id", () => ({ useOwnerShopId: () => ({ data: "shop1", error: null, isLoading: false }) }));
jest.mock("../../src/features/customers/api", () => ({ createCustomer: jest.fn(), findCustomersByName: jest.fn(), listOwnerCustomers: jest.fn(), setCustomerActive: jest.fn(), updateCustomer: jest.fn() }));
jest.mock("../../src/features/services/api", () => ({ createService: jest.fn(), setServiceActive: jest.fn(), setServiceStandard: jest.fn(), updateService: jest.fn() }));
jest.mock("../../src/features/services/categories", () => ({ listServiceCategories: jest.fn(), setServiceCategories: jest.fn() }));
jest.mock("../../src/features/services/CategoryPicker", () => ({ CategoryPicker: () => null }));
jest.mock("../../src/features/services/ServiceAssignments", () => ({ ServiceAssignments: () => null }));
jest.mock("../../src/features/services/use-owner-catalog", () => ({
  useOwnerServiceCatalog: () => ({
    catalog: {
      data: {
        professionalServices: [{ active: true, id: "ps1", professionalId: "p1", serviceId: "s1" }],
        professionals: [{ active: true, avatarUrl: null, id: "p1", name: "Ana" }],
        services: [{ active: true, archivedAt: null, description: null, durationMinutes: 30, id: "s1", isStandard: false, name: "Corte", priceCents: 5000, priceOnRequest: false, shopId: "shop1" }],
      },
      error: null,
      isLoading: false,
    },
    shop: { data: "shop1", error: null, isLoading: false },
    shopId: "shop1",
  }),
}));
jest.mock("../../src/features/packages/api", () => ({ listCustomerPackages: jest.fn(), listPackages: jest.fn(), savePackage: jest.fn(), setPackageActive: jest.fn() }));
jest.mock("../../src/features/packages/use-booking-choices", () => ({ useOwnerBookingChoices: () => ({ choices: [] }) }));
jest.mock("../../src/features/recurrence/plans-api", () => ({ listRecurrencePlans: jest.fn(), planTitle: (p: { name: string }) => p.name, saveRecurrencePlan: jest.fn() }));
jest.mock("../../src/features/professionals/api", () => ({ createProfessional: jest.fn(), inviteProfessional: jest.fn(), setProfessionalActive: jest.fn() }));
jest.mock("../../src/features/professionals/owner/use-owner-professionals", () => ({
  useOwnerProfessionals: () => ({ professionals: { data: { list: [], signedIn: {} }, error: null, isLoading: false }, shop: { data: "shop1", error: null, isLoading: false } }),
}));
jest.mock("../../src/features/team/PartnersSection", () => ({ PartnersSection: () => null }));
jest.mock("../../src/features/team/PendingInvites", () => ({ PendingInvites: () => null }));
jest.mock("../../src/features/team/use-fresh-team", () => ({ useFreshTeam: () => undefined }));

import OwnerCustomerFormScreen from "../../app/(owner)/customer-form";
import OwnerCustomersScreen from "../../app/(owner)/customers";
import OwnerServiceFormScreen from "../../app/(owner)/service-form";
import OwnerServicesScreen from "../../app/(owner)/services";
import PackageFormScreen from "../../app/(owner)/package-form";
import PackagesScreen from "../../app/(owner)/packages";
import RecurrencePlanFormScreen from "../../app/(owner)/recurrence-plan-form";
import RecurrencePlansScreen from "../../app/(owner)/recurrence-plans";
import OwnerProfessionalNewScreen from "../../app/(owner)/professional-new";
import OwnerProfessionalsScreen from "../../app/(owner)/professionals";
import { createCustomer, listOwnerCustomers } from "../../src/features/customers/api";
import { createService } from "../../src/features/services/api";
import { listServiceCategories } from "../../src/features/services/categories";
import { listPackages, savePackage, setPackageActive } from "../../src/features/packages/api";
import { listRecurrencePlans, saveRecurrencePlan } from "../../src/features/recurrence/plans-api";
import { createProfessional } from "../../src/features/professionals/api";
import i18n from "../../src/i18n";

function renderScreen(component: React.ComponentType) {
  const client = new QueryClient({ defaultOptions: { mutations: { gcTime: 0 }, queries: { gcTime: 0, retry: false } } });

  return render(React.createElement(QueryClientProvider, { client }, React.createElement(component)));
}

describe("post-save confirmations across owner forms and list screens", () => {
  beforeAll(async () => i18n.changeLanguage("pt"));
  beforeEach(() => {
    jest.clearAllMocks();
    mockParams = {};
    jest.mocked(listOwnerCustomers).mockResolvedValue([]);
    jest.mocked(listServiceCategories).mockResolvedValue([]);
    jest.mocked(listPackages).mockResolvedValue([]);
    jest.mocked(listRecurrencePlans).mockResolvedValue([]);
    jest.mocked(createCustomer).mockResolvedValue({ id: "c1" } as never);
    jest.mocked(createService).mockResolvedValue({ id: "s2" } as never);
    jest.mocked(savePackage).mockResolvedValue({ id: "pk1" } as never);
    jest.mocked(setPackageActive).mockResolvedValue(undefined as never);
    jest.mocked(saveRecurrencePlan).mockResolvedValue({ id: "pl1" } as never);
    jest.mocked(createProfessional).mockResolvedValue({ id: "p2" } as never);
  });

  it("customer-form navigates to /customers?saved=1 and customers shows toast then clears param", async () => {
    const form = await renderScreen(OwnerCustomerFormScreen);
    await waitFor(() => expect(listOwnerCustomers).toHaveBeenCalled());
    await fireEvent.changeText(form.getByTestId("customer-email"), "a@x.com");
    await fireEvent.changeText(form.getByTestId("customer-name"), "Ana");
    await fireEvent.press(form.getByTestId("customer-save"));
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith({ params: { saved: "1" }, pathname: "/customers" }));
    await form.unmount();

    mockParams = { saved: "1" };
    const list = await renderScreen(OwnerCustomersScreen);
    await waitFor(() => expect(listOwnerCustomers).toHaveBeenCalledTimes(2));
    expect(await list.findByText("Cliente salvo.")).toBeTruthy();
    expect(mockSetParams).toHaveBeenCalledWith({ saved: undefined });
  });

  it("service-form create navigates to /services?saved=1 and services shows toast then clears param", async () => {
    const form = await renderScreen(OwnerServiceFormScreen);
    await waitFor(() => expect(listServiceCategories).toHaveBeenCalled());
    await fireEvent.changeText(form.getByTestId("service-name"), "Barba");
    await fireEvent.press(form.getByTestId("service-save"));
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith({ params: { saved: "1" }, pathname: "/services" }));
    await form.unmount();

    mockParams = { saved: "1" };
    const list = await renderScreen(OwnerServicesScreen);
    await waitFor(() => expect(listServiceCategories).toHaveBeenCalledTimes(2));
    expect(await list.findByText("Serviço salvo.")).toBeTruthy();
    expect(mockSetParams).toHaveBeenCalledWith({ saved: undefined });
  });

  it("package-form create navigates to /packages?saved=1, packages shows toast, and toggle shows toast", async () => {
    const form = await renderScreen(PackageFormScreen);
    await waitFor(() => expect(listPackages).toHaveBeenCalled());
    await fireEvent.changeText(form.getByTestId("package-name"), "Combo");
    await fireEvent.press(form.getByTestId("package-service-s1"));
    await fireEvent.changeText(form.getByTestId("package-price"), "40,00");
    await fireEvent.press(form.getByTestId("package-save"));
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith({ params: { saved: "1" }, pathname: "/packages" }));
    await form.unmount();

    mockParams = { saved: "1" };
    const list = await renderScreen(PackagesScreen);
    await waitFor(() => expect(listPackages).toHaveBeenCalledTimes(2));
    expect(await list.findByText("Pacote salvo.")).toBeTruthy();
    expect(mockSetParams).toHaveBeenCalledWith({ saved: undefined });
    await list.unmount();

    mockParams = { id: "pk1" };
    jest.mocked(listPackages).mockResolvedValue([{ active: true, description: null, id: "pk1", items: [{ quantity: 1, serviceId: "s1", serviceName: "Corte" }], name: "Combo", priceCents: 4000, validityDays: 60 }] as never);
    const edit = await renderScreen(PackageFormScreen);
    await fireEvent.press(await edit.findByTestId("package-toggle"));
    expect(await edit.findByText("Pacote salvo.")).toBeTruthy();
  });

  it("recurrence-plan-form create navigates to /recurrence-plans?saved=1 and list shows toast", async () => {
    const form = await renderScreen(RecurrencePlanFormScreen);
    await waitFor(() => expect(listRecurrencePlans).toHaveBeenCalled());
    await fireEvent.press(form.getByTestId("option-plan-service-s1"));
    await fireEvent.changeText(form.getByTestId("plan-name"), "Mensal");
    await fireEvent.changeText(form.getByTestId("plan-price"), "40,00");
    await fireEvent.press(form.getByTestId("plan-save"));
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith({ params: { saved: "1" }, pathname: "/recurrence-plans" }));
    await form.unmount();

    mockParams = { saved: "1" };
    const list = await renderScreen(RecurrencePlansScreen);
    await waitFor(() => expect(listRecurrencePlans).toHaveBeenCalledTimes(2));
    expect(await list.findByText("Plano salvo.")).toBeTruthy();
    expect(mockSetParams).toHaveBeenCalledWith({ saved: undefined });
  });

  it("professional-new without email navigates to /professionals?saved=1 and list shows toast", async () => {
    const form = await renderScreen(OwnerProfessionalNewScreen);
    await fireEvent.changeText(form.getByTestId("professional-name-input"), "Bruno");
    await fireEvent.press(form.getByTestId("professional-save"));
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith({ params: { saved: "1" }, pathname: "/professionals" }));
    await form.unmount();

    mockParams = { saved: "1" };
    const list = await renderScreen(OwnerProfessionalsScreen);
    expect(await list.findByText("Salvo.")).toBeTruthy();
    expect(mockSetParams).toHaveBeenCalledWith({ saved: undefined });
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest tests/unit/post-save-confirmations.test.ts`
Expected: FAIL (`mockNavigate` not called; confirmation toasts not shown).

- [ ] **Step 3: Wire `?saved=1` navigation and list `Toast` handling on all 5 pairs**

1. **`app/(owner)/customer-form.tsx`:** in `save.onSuccess`, replace `back();` with:
   ```tsx
      router.navigate({ params: { saved: "1" }, pathname: "/customers" });
   ```
2. **`app/(owner)/customers.tsx`:** import `useLocalSearchParams` and `useEffect`, replace `error` state with `feedback` state:
   ```tsx
  const { saved } = useLocalSearchParams<{ saved?: string }>();
  const [feedback, setFeedback] = useState<{ message: string; variant: "error" | "success" } | null>(null);

  useEffect(() => {
    if (!saved) return;
    setFeedback({ message: t("owner.customers.saved"), variant: "success" });
    router.setParams({ saved: undefined });
  }, [saved]);
   ```
   Update `toggle.onError` to `setFeedback({ message: errorMessage(caught, t, t("owner.customers.updateError")), variant: "error" })` and render `<Toast message={feedback?.message ?? ""} onDismiss={() => setFeedback(null)} variant={feedback?.variant ?? "info"} visible={feedback !== null} />`.
3. **`app/(owner)/service-form.tsx`:** import `useRouter`, add `const router = useRouter();`, and in `save.onSuccess`, change `else if (!fromSetup) back();` to:
   ```tsx
      else if (!fromSetup) router.navigate({ params: { saved: "1" }, pathname: "/services" });
   ```
4. **`app/(owner)/services.tsx`:** import `useLocalSearchParams`, `useEffect`, `useState`, and `Toast`. Read `const { saved } = useLocalSearchParams<{ saved?: string }>();`, add `feedback` state + effect displaying `t("owner.services.saved")` and clearing `saved`, and render `<Toast>` inside the content column.
5. **`app/(owner)/package-form.tsx`:** import `useRouter`, add `const router = useRouter();`. In `save.onSuccess`, replace `else back();` with `else router.navigate({ params: { saved: "1" }, pathname: "/packages" });`. In `toggleActive.onSuccess`, call `setFeedback({ message: t("owner.packages.saved"), variant: "success" });` alongside invalidating `["owner-packages"]`.
6. **`app/(owner)/packages.tsx`:** import `useLocalSearchParams`, `useEffect`, and `Toast`. Read `saved`, add `feedback` state + effect displaying `t("owner.packages.saved")` and clearing `saved`, and render `<Toast>` inside the content column.
7. **`app/(owner)/recurrence-plan-form.tsx`:** import `useRouter`, add `const router = useRouter();`. In `save.onSuccess`, replace `else back();` with `else router.navigate({ params: { saved: "1" }, pathname: "/recurrence-plans" });`.
8. **`app/(owner)/recurrence-plans.tsx`:** import `useLocalSearchParams`, `useEffect`, `useState`, and `Toast`. Read `saved`, add `feedback` state + effect displaying `t("owner.plans.saved")` and clearing `saved`, and render `<Toast>` inside the content column.
9. **`app/(owner)/professional-new.tsx`:** import `useRouter`, add `const router = useRouter();`. In `leave()`, replace `else back();` with `else router.navigate({ params: { saved: "1" }, pathname: "/professionals" });`.
10. **`app/(owner)/professionals.tsx`:** import `useLocalSearchParams` and `useEffect`, replace `error` state with `feedback` state: read `saved`, show `t("owner.professionals.saved")`, clear `saved`, update `reactivate.onError`, and render `<Toast>` with `variant={feedback?.variant ?? "info"}`.
11. **Update the 5 existing test mocks** listed in Files above so `useRouter` includes `navigate` / `setParams` and `expo-router` includes `useLocalSearchParams`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx jest tests/unit/post-save-confirmations.test.ts tests/unit/owner-customer-form-duplicate.test.ts tests/unit/service-form-error.test.ts tests/unit/owner-professional-new-fresh.test.ts tests/unit/owner-services-screen.test.ts tests/unit/team-freshness.test.ts tests/unit/package-form-screen.test.ts`
Expected: PASS.

### Task 9: Confirm actions in `service-categories.tsx` (wait for settle on delete) and `schedule.tsx`

**Files:**
- Modify: `app/(owner)/service-categories.tsx`, `app/(owner)/schedule.tsx`
- Modify: `tests/unit/owner-service-categories.test.ts`
- Create: `tests/unit/owner-schedule-toasts.test.ts`

- [ ] **Step 1: Add failing tests**

In `tests/unit/owner-service-categories.test.ts`, add:
```ts
  it("shows confirmation toasts for add, rename, and delete, and keeps the delete dialog open until delete settles", async () => {
    let resolveDelete!: () => void;
    mockDelete.mockReturnValue(new Promise<void>((resolve) => { resolveDelete = resolve; }));
    const view = await open();
    await waitFor(() => expect(view.getByTestId("category-row-a")).toBeTruthy());

    await fireEvent.changeText(view.getByTestId("category-new-name"), "Estética");
    await fireEvent.press(view.getByTestId("category-add"));
    expect(await view.findByText("Categoria adicionada.")).toBeTruthy();

    await fireEvent.press(view.getByTestId("category-rename-a"));
    await fireEvent.changeText(view.getByTestId("category-rename-name"), "Cabelos");
    await fireEvent.press(view.getByTestId("category-rename-save"));
    expect(await view.findByText("Categoria renomeada.")).toBeTruthy();

    await fireEvent.press(view.getByTestId("category-delete-c"));
    await fireEvent.press(view.getByTestId("confirm-dialog-confirm"));
    expect(view.getByTestId("confirm-dialog")).toBeTruthy();
    resolveDelete();
    await waitFor(() => expect(view.queryByTestId("confirm-dialog")).toBeNull());
    expect(await view.findByText("Categoria excluída.")).toBeTruthy();
  });
```

Create `tests/unit/owner-schedule-toasts.test.ts`:
```ts
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, waitFor } from "@testing-library/react-native";
import React from "react";

jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }) }));
jest.mock("react-native-keyboard-controller", () => ({ KeyboardAwareScrollView: jest.requireActual("react-native").ScrollView }));
jest.mock("expo-router", () => ({ useLocalSearchParams: () => ({}) }));
jest.mock("../../src/lib/navigation/use-back", () => ({ useBack: () => jest.fn() }));
jest.mock("../../src/providers/AppProviders", () => ({ useSupabaseSession: () => ({ supabase: {} }) }));
jest.mock("../../src/features/shops/use-owner-shop-id", () => ({ useOwnerShopId: () => ({ data: "shop1", error: null, isLoading: false }) }));
jest.mock("../../src/features/professionals/api", () => ({ listOwnerProfessionals: jest.fn(), listShopLunchBreaks: jest.fn() }));
jest.mock("../../src/features/schedule/copy-shop-hours", () => ({ copyShopHoursToProfessional: jest.fn() }));
jest.mock("../../src/features/schedule/api", () => ({
  createScheduleOverride: jest.fn(),
  createWorkingPeriod: jest.fn(),
  deleteScheduleOverride: jest.fn(),
  deleteWorkingPeriod: jest.fn(),
  listOwnerScheduleOverrides: jest.fn(),
  listOwnerWorkingPeriods: jest.fn(),
}));

import OwnerScheduleScreen from "../../app/(owner)/schedule";
import { listOwnerProfessionals, listShopLunchBreaks } from "../../src/features/professionals/api";
import { createScheduleOverride, createWorkingPeriod, deleteScheduleOverride, deleteWorkingPeriod, listOwnerScheduleOverrides, listOwnerWorkingPeriods } from "../../src/features/schedule/api";
import { copyShopHoursToProfessional } from "../../src/features/schedule/copy-shop-hours";
import i18n from "../../src/i18n";

async function open() {
  const client = new QueryClient({ defaultOptions: { mutations: { gcTime: 0 }, queries: { gcTime: 0, retry: false } } });
  const view = await render(React.createElement(QueryClientProvider, { client }, React.createElement(OwnerScheduleScreen)));
  await waitFor(() => expect(view.getByTestId("period-add")).toBeTruthy());

  return view;
}

describe("owner schedule confirmation toasts", () => {
  beforeAll(async () => i18n.changeLanguage("pt"));
  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(listOwnerProfessionals).mockResolvedValue([{ active: true, id: "p1", name: "Ana" }] as never);
    jest.mocked(listShopLunchBreaks).mockResolvedValue([]);
    jest.mocked(listOwnerWorkingPeriods).mockResolvedValue([]);
    jest.mocked(listOwnerScheduleOverrides).mockResolvedValue([]);
    jest.mocked(copyShopHoursToProfessional).mockResolvedValue(undefined as never);
    jest.mocked(createWorkingPeriod).mockResolvedValue({ id: "wp1" } as never);
    jest.mocked(deleteWorkingPeriod).mockResolvedValue(undefined);
    jest.mocked(createScheduleOverride).mockResolvedValue({ id: "ov1" } as never);
    jest.mocked(deleteScheduleOverride).mockResolvedValue(undefined);
  });

  it("shows success toasts for copy shop hours, add/remove period, and add/remove override", async () => {
    jest.mocked(listOwnerWorkingPeriods).mockResolvedValue([]);
    const emptyView = await open();
    await fireEvent.press(await emptyView.findByTestId("schedule-copy-shop-hours"));
    expect(await emptyView.findByText("Horário salvo.")).toBeTruthy();
    await emptyView.unmount();

    jest.mocked(listOwnerWorkingPeriods).mockResolvedValue([{ endTime: "18:00", id: "wp1", professionalId: "p1", shopId: "shop1", startTime: "09:00", weekday: 1 }] as never);
    jest.mocked(listOwnerScheduleOverrides).mockResolvedValue([{ endTime: null, id: "ov1", kind: "block", localDate: "2026-12-25", professionalId: "p1", shopId: "shop1", startTime: null }] as never);
    const view = await open();

    await fireEvent.press(view.getByTestId("period-add"));
    expect(await view.findByText("Horário salvo.")).toBeTruthy();

    await fireEvent.press(view.getByTestId("period-remove-wp1"));
    expect(await view.findByText("Item removido.")).toBeTruthy();

    await fireEvent.press(view.getByTestId("override-add"));
    expect(await view.findByText("Horário salvo.")).toBeTruthy();

    await fireEvent.press(view.getByTestId("override-remove-ov1"));
    expect(await view.findByText("Item removido.")).toBeTruthy();
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx jest tests/unit/owner-service-categories.test.ts tests/unit/owner-schedule-toasts.test.ts`
Expected: FAIL (no confirmation toasts; delete dialog closes synchronously before delete settles).

- [ ] **Step 3: Implement toasts and settled delete dialog**

In `app/(owner)/service-categories.tsx`:
- Import `Toast`.
- Add `const [toast, setToast] = useState<string | null>(null);`.
- Update `run` to accept an optional `onSettled`:
  ```tsx
  const run = (job: () => Promise<unknown>, done?: () => void, settled?: () => void) => {
    setProblem(null);
    change.mutate(job, { onSettled: settled, onSuccess: done });
  };
  ```
- On add success: `() => { setName(""); setToast(t("owner.categories.added")); }`.
- On rename success: `() => { closeRename(); setToast(t("owner.categories.renamed")); }`.
- On delete `ConfirmDialog`:
  ```tsx
        onConfirm={() => {
          const id = removing?.id ?? "";
          run(
            () => deleteServiceCategory(supabase, id),
            () => setToast(t("owner.categories.deleted")),
            () => setRemoving(null),
          );
        }}
  ```
- Render `<Toast message={toast ?? ""} onDismiss={() => setToast(null)} variant="success" visible={toast !== null} />` inside the content column.

In `app/(owner)/schedule.tsx`:
- Change `feedback` state from `string | null` to `{ message: string; variant: "error" | "success" } | null`.
- Update `fail` to `setFeedback({ message: errorMessage(error, t, fallback), variant: "error" })` and add `const notify = (message: string) => setFeedback({ message, variant: "success" });`.
- Update `onSuccess`:
  - `addPeriod`, `copyShopHours`, `addOverride`: `() => { notify(t("owner.schedule.saved")); void refresh(); }`
  - `remove`: `() => { notify(t("owner.schedule.removed")); void refresh(); }`
- Render `<Toast message={feedback?.message ?? ""} onDismiss={() => setFeedback(null)} variant={feedback?.variant ?? "info"} visible={feedback !== null} />`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx jest tests/unit/owner-service-categories.test.ts tests/unit/owner-schedule-toasts.test.ts tests/unit/owner-schedule-professionals.test.ts tests/unit/owner-info-hints.test.ts`
Expected: PASS.

### Task 10: Confirm customer reschedule on `/appointments` and package request on `/me/packages`

**Files:**
- Modify: `app/(customer)/reschedule.tsx`, `app/(customer)/(tabs)/appointments.tsx`, `src/features/packages/customer/PackageRequestScreen.tsx`, `app/(customer)/me/packages.tsx`
- Update existing tests/mocks:
  - `tests/unit/package-request-exit.test.ts` (assert `mockReplace` called with `{ params: { requested: "1" }, pathname: "/me/packages" }`)
  - `tests/unit/customer-packages-screen.test.ts` (add `useLocalSearchParams: () => ({})`, `setParams: jest.fn()` to `useRouter`)
  - `tests/unit/self-booking-customer.test.ts` (add `setParams: jest.fn()` to `useRouter`)
  - `tests/unit/zenc-links-customer.test.ts` (add `setParams: jest.fn()` to `useRouter`)
  - `tests/unit/zenc-screens.test.ts` (add `setParams: jest.fn()` to `useRouter`)
- Create: `tests/unit/customer-return-confirmations.test.ts`

- [ ] **Step 1: Write the failing test (`tests/unit/customer-return-confirmations.test.ts`)**

```ts
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, waitFor } from "@testing-library/react-native";
import React from "react";

const mockDismissTo = jest.fn();
const mockSetParams = jest.fn();
let mockParams: Record<string, string> = {};
const mockRpc = jest.fn();

jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }) }));
jest.mock("expo-router", () => ({
  useFocusEffect: (callback: () => void) => jest.requireActual("react").useEffect(() => callback(), [callback]),
  useLocalSearchParams: () => mockParams,
  useRouter: () => ({ dismissTo: mockDismissTo, push: jest.fn(), replace: jest.fn(), setParams: mockSetParams }),
}));
jest.mock("../../src/lib/navigation/use-back", () => ({ useBack: () => jest.fn() }));
jest.mock("../../src/providers/AppProviders", () => ({ useSupabaseSession: () => ({ supabase: { rpc: (...args: unknown[]) => mockRpc(...args) } }) }));
jest.mock("../../src/features/shops/CurrentShopProvider", () => ({ useCurrentShop: () => ({ shop: { id: "shop1", selfBooking: true } }) }));
jest.mock("../../src/features/shops/open-on-business", () => ({ useOpenOnBusiness: () => jest.fn() }));
jest.mock("../../src/features/appointments/lifecycle", () => ({
  HISTORY_PAGE_SIZE: 20,
  cancelAppointment: jest.fn(),
  isLifecycleWindowOpen: () => true,
  listMyAppointments: jest.fn().mockResolvedValue([]),
  rescheduleAppointment: jest.fn().mockResolvedValue({}),
}));
jest.mock("../../src/features/appointments/use-appointment-cards", () => ({ useAppointmentCards: () => () => null }));
jest.mock("../../src/features/appointments/RescheduleFlow", () => ({
  RescheduleFlow: ({ onMoved }: { onMoved: () => Promise<void> }) =>
    jest.requireActual("react").createElement(jest.requireActual("react-native").Pressable, { onPress: () => void onMoved(), testID: "stub-moved" }),
}));

import RescheduleRoute from "../../app/(customer)/reschedule";
import AppointmentsScreen from "../../app/(customer)/(tabs)/appointments";
import CustomerPackagesScreen from "../../app/(customer)/me/packages";
import i18n from "../../src/i18n";

function renderScreen(component: React.ComponentType) {
  const client = new QueryClient({ defaultOptions: { mutations: { gcTime: 0 }, queries: { gcTime: 0, retry: false } } });

  return render(React.createElement(QueryClientProvider, { client }, React.createElement(component)));
}

describe("customer return confirmations", () => {
  beforeAll(async () => i18n.changeLanguage("pt"));
  beforeEach(() => {
    jest.clearAllMocks();
    mockParams = {};
    mockRpc.mockResolvedValue({ data: [], error: null });
  });

  it("reschedule dismisses to /appointments with rescheduled=1", async () => {
    mockParams = { appointmentId: "a1", professionalId: "p1", professionalServiceId: "ps1" };
    const view = await renderScreen(RescheduleRoute);

    await fireEvent.press(view.getByTestId("stub-moved"));

    await waitFor(() => expect(mockDismissTo).toHaveBeenCalledWith({ params: { rescheduled: "1" }, pathname: "/appointments" }));
  });

  it("appointments shows reschedule.done toast and clears rescheduled param", async () => {
    mockParams = { rescheduled: "1" };
    const view = await renderScreen(AppointmentsScreen);

    expect(await view.findByText("Agendamento remarcado.")).toBeTruthy();
    expect(mockSetParams).toHaveBeenCalledWith({ rescheduled: undefined });
  });

  it("me/packages shows packages.customer.requested toast and clears requested param", async () => {
    mockParams = { requested: "1" };
    const view = await renderScreen(CustomerPackagesScreen);

    await waitFor(() => expect(mockRpc).toHaveBeenCalled());
    expect(await view.findByText("Pedido de pacote enviado. Aguardando confirmação.")).toBeTruthy();
    expect(mockSetParams).toHaveBeenCalledWith({ requested: undefined });
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest tests/unit/customer-return-confirmations.test.ts`
Expected: FAIL (`dismissTo` called with `"/appointments"`, no toast on `/appointments` or `/me/packages`).

- [ ] **Step 3: Implement query-param confirmations on all 4 files**

1. **`app/(customer)/reschedule.tsx`:** replace `router.dismissTo("/appointments");` with:
   ```tsx
        router.dismissTo({ params: { rescheduled: "1" }, pathname: "/appointments" } as never);
   ```
2. **`app/(customer)/(tabs)/appointments.tsx`:** import `useLocalSearchParams`, `useRouter`, and `useEffect`. Add:
   ```tsx
  const router = useRouter();
  const { rescheduled } = useLocalSearchParams<{ rescheduled?: string }>();
  useEffect(() => {
    if (!rescheduled) return;
    setFeedback({ message: t("reschedule.done"), variant: "success" });
    router.setParams({ rescheduled: undefined });
  }, [rescheduled]);
   ```
3. **`src/features/packages/customer/PackageRequestScreen.tsx`:** replace `router.replace("/me/packages" as never);` with:
   ```tsx
                  router.replace({ params: { requested: "1" }, pathname: "/me/packages" } as never);
   ```
4. **`app/(customer)/me/packages.tsx`:** import `useLocalSearchParams`, `useEffect`, `useState`, and `Toast`. Add:
   ```tsx
  const { requested } = useLocalSearchParams<{ requested?: string }>();
  const [showRequested, setShowRequested] = useState(false);

  useEffect(() => {
    if (!requested) return;
    setShowRequested(true);
    router.setParams({ requested: undefined });
  }, [requested]);
   ```
   Render `<Toast message={t("packages.customer.requested")} onDismiss={() => setShowRequested(false)} variant="success" visible={showRequested} />` inside the content column.
5. **Update the 5 existing tests/mocks** listed in Files above (`package-request-exit.test.ts`, `customer-packages-screen.test.ts`, `self-booking-customer.test.ts`, `zenc-links-customer.test.ts`, `zenc-screens.test.ts`).

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx jest tests/unit/customer-return-confirmations.test.ts tests/unit/package-request-exit.test.ts tests/unit/customer-packages-screen.test.ts tests/unit/self-booking-customer.test.ts tests/unit/zenc-links-customer.test.ts tests/unit/zenc-screens.test.ts`
Expected: PASS.

---

## Part 5: End-to-end (orchestrator runs Playwright)

### Task 11: Add double-click E2E specs for `customer-form` (no e-mail) and `service-form`

Neither `customers` (without e-mail) nor `services` has a database unique constraint on name, so these two specs prove the client lock prevents duplicate writes without database help and that both return to their list screens with a confirmation toast.

**Files:**
- Modify: `tests/e2e/owner-customers.web.spec.ts`
- Modify: `tests/e2e/owner-services.web.spec.ts`

- [ ] **Step 1: Add double-click tests to `tests/e2e/owner-customers.web.spec.ts`**

Append:
```ts
test("double-clicking customer-save without an e-mail creates one customer and confirms on the list", async ({ page }) => {
  let creates = 0;

  await signInAsOwner(page);
  await mockOwnerRest(page, {});
  await page.route("**/rest/v1/rpc/find_customers_by_name", (route) => json(route, []));
  await page.route("**/rest/v1/customers**", async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    creates += 1;
    await new Promise((resolve) => setTimeout(resolve, 300));

    return json(route, { ...customers[0], email: null, full_name: "Lia Martins", id: "dddddddd-dddd-4ddd-8ddd-ddddddddddd9" });
  });

  await page.goto("/customers");
  await page.getByTestId("fab-add").click();
  await page.getByTestId("customer-name").fill("Lia Martins");
  await page.getByTestId("customer-save").dblclick();

  await expect(page).toHaveURL(/\/customers/);
  await expect(page.getByText("Customer saved.")).toBeVisible();
  expect(creates).toBe(1);
});

test("double-clicking duplicate-create creates one customer and confirms on the list", async ({ page }) => {
  let creates = 0;

  await signInAsOwner(page);
  await mockOwnerRest(page, {});
  await page.route("**/rest/v1/rpc/find_customers_by_name", (route) => json(route, [{ full_name: "Ana Souza", id: C1, phone: null }]));
  await page.route("**/rest/v1/customers**", async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    creates += 1;
    await new Promise((resolve) => setTimeout(resolve, 300));

    return json(route, { ...customers[0], email: null, full_name: "Ana Souza", id: "dddddddd-dddd-4ddd-8ddd-ddddddddddd8" });
  });

  await page.goto("/customers");
  await page.getByTestId("fab-add").click();
  await page.getByTestId("customer-name").fill("Ana Souza");
  await page.getByTestId("customer-save").click();
  await expect(page.getByTestId("duplicate-customer")).toBeVisible();
  await page.getByTestId("duplicate-create").dblclick();

  await expect(page).toHaveURL(/\/customers/);
  await expect(page.getByText("Customer saved.")).toBeVisible();
  expect(creates).toBe(1);
});
```

- [ ] **Step 2: Add double-click test to `tests/e2e/owner-services.web.spec.ts`**

Append:
```ts
test("double-clicking service-save creates one service and confirms on the list", async ({ page }) => {
  let creates = 0;

  await signInAsOwner(page);
  await mockOwnerRest(page, {});
  await page.route("**/rest/v1/services**", async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    creates += 1;
    await new Promise((resolve) => setTimeout(resolve, 300));

    return json(route, { ...services[0], id: S3, name: "Express Cut" });
  });

  await page.goto("/services");
  await page.getByTestId("fab-add").click();
  await page.getByTestId("service-name").fill("Express Cut");
  await page.getByTestId("service-save").dblclick();

  await expect(page).toHaveURL(/\/services/);
  await expect(page.getByText("Service saved.")).toBeVisible();
  expect(creates).toBe(1);
});
```

- [ ] **Step 3: Implementer verification gates (do NOT run Playwright or git commit)**

Run:
- `npx tsc --noEmit`
- `npx eslint .`
- `npx jest`

Expected: zero TypeScript errors, zero ESLint errors, full Jest suite green.

- [ ] **Step 4: Handoff to orchestrator for Playwright and commits**

Orchestrator runs Playwright against the static web export (`owner-customers.web.spec.ts` and `owner-services.web.spec.ts`, then full suite as desired) and commits the changes.

---

## Self-Review

- **Spec coverage:**
  - Decision 1 (synchronous `Button` lock, `MIN_LOCK_MS = 400`, `lock?: boolean` default `true`, no dimming during 400 ms safety window for void presses, dimmed while promise pending or `disabled` prop true) → Task 1.
  - Enter-key submits on all 6 screens (`login.tsx`, `signup.tsx`, `forgot-password.tsx`, `reset-password.tsx`, `me/account.tsx`, `me/security/password.tsx`) → Tasks 2–3.
  - Screens discarding promises (`customer-form.tsx`, `NewCustomerForm.tsx`, `BookingSteps.tsx`, plus `reset-password.tsx`) → Tasks 2, 4–6.
  - Confirmations after `back()` via query param (`customer-form` → `customers`, `service-form` → `services`, `package-form` → `packages` + `package-toggle`, `recurrence-plan-form` → `recurrence-plans`, `professional-new` → `professionals`, `reschedule` → `appointments`, `PackageRequestScreen` → `me/packages`) and in-place toasts (`service-categories` + delete dialog wait for settle, `schedule`) → Tasks 7–10.
  - Unverified audit rows → verified and documented in "Unverified Audit Rows" table; the single gap (`PackageRequestScreen` → `/me/packages`) became part of Tasks 7 and 10.
  - E2E double-click specs on two representative forms (`customer-form` without e-mail + `duplicate-create`, `service-form`) → Task 11.
  - Out of scope preserved: no DB/migration changes, no global Toast provider, no dedupe of 2026-12-08 rows, no `lock={false}` sweeps across unrelated screens.
- **Placeholder scan:** No TBD/TODO, no "similar to Task N", complete code for every task.
- **Type & name consistency:** `MIN_LOCK_MS = 400`, `lock?: boolean`, `onPress: () => void | Promise<unknown>`, `?saved=1`, `?rescheduled=1`, `?requested=1`, and all 8 new locale keys match identically across Tasks 7, 8, 9, 10, and 11.
