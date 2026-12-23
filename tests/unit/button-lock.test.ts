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

function getHandler(instance: { props?: Record<string, unknown>; unstable_fiber?: unknown }, prop: string) {
  if (typeof instance.props?.[prop] === "function") {
    return instance.props[prop] as (...args: unknown[]) => unknown;
  }
  let fiber = instance.unstable_fiber as { memoizedProps?: Record<string, unknown>; return?: unknown } | null | undefined;
  while (fiber) {
    if (typeof fiber.memoizedProps?.[prop] === "function") {
      return fiber.memoizedProps[prop] as (...args: unknown[]) => unknown;
    }
    fiber = fiber.return as typeof fiber;
  }
  throw new Error(`No ${prop} handler found`);
}

async function pressTwiceSameFrame(instance: { props?: Record<string, unknown>; unstable_fiber?: unknown }) {
  const handler = getHandler(instance, "onPress");
  await act(async () => {
    handler();
    handler();
  });
}

describe("Button synchronous lock", () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it("ignores a second press in the same frame for a void callback", async () => {
    const onPress = jest.fn();
    const view = await render(React.createElement(Button, { label: "Save", onPress, testID: "btn" }));
    const button = view.getByTestId("btn");

    await pressTwiceSameFrame(button);

    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it("for a void callback that never flips disabled: no dimming, the same frame is ignored, the next tick is free", async () => {
    jest.useFakeTimers();
    const onPress = jest.fn();
    const view = await render(React.createElement(Button, { label: "Next", onPress, testID: "btn" }));
    const button = view.getByTestId("btn");

    await fireEvent.press(button);

    expect(button.props.accessibilityState).toEqual(expect.objectContaining({ disabled: false }));
    expect(button.props.className).not.toContain("opacity-50");

    // Before the lock is released (same tick), a second press is ignored.
    await fireEvent.press(button);
    expect(onPress).toHaveBeenCalledTimes(1);

    // Released on the next tick: a deliberate second tap ("tap again to cancel") goes through.
    await act(async () => {
      jest.advanceTimersByTime(1);
    });
    await fireEvent.press(button);
    expect(onPress).toHaveBeenCalledTimes(2);
    expect(MIN_LOCK_MS).toBe(0);
  });

  it("keeps the lock active past MIN_LOCK_MS while disabled stays true and releases when disabled returns to false", async () => {
    jest.useFakeTimers();
    const onPress = jest.fn();
    const view = await render(React.createElement(Button, { disabled: false, label: "Save", onPress, testID: "btn" }));

    await pressTwiceSameFrame(view.getByTestId("btn"));
    expect(onPress).toHaveBeenCalledTimes(1);

    await view.rerender(React.createElement(Button, { disabled: true, label: "Save", onPress, testID: "btn" }));
    await act(async () => {
      jest.advanceTimersByTime(MIN_LOCK_MS + 500);
    });
    await fireEvent.press(view.getByTestId("btn"));
    expect(onPress).toHaveBeenCalledTimes(1);

    await view.rerender(React.createElement(Button, { disabled: false, label: "Save", onPress, testID: "btn" }));
    await fireEvent.press(view.getByTestId("btn"));
    expect(onPress).toHaveBeenCalledTimes(2);
  });

  it("locks and dims while a returned promise is pending, then unlocks when it resolves", async () => {
    const gate = deferred();
    const onPress = jest.fn(() => gate.promise);
    const view = await render(React.createElement(Button, { label: "Save", onPress, testID: "btn" }));
    const button = view.getByTestId("btn");

    await pressTwiceSameFrame(button);

    expect(onPress).toHaveBeenCalledTimes(1);
    expect(view.getByTestId("btn").props.accessibilityState).toEqual(expect.objectContaining({ disabled: true }));
    expect(view.getByTestId("btn").props.className).toContain("opacity-50");

    await act(async () => {
      gate.resolve();
      await gate.promise;
    });

    expect(view.getByTestId("btn").props.accessibilityState).toEqual(expect.objectContaining({ disabled: false }));
    await fireEvent.press(view.getByTestId("btn"));
    expect(onPress).toHaveBeenCalledTimes(2);
  });

  it("releases the lock when a returned promise rejects without swallowing the original rejection", async () => {
    const gate = deferred();
    const onPress = jest.fn(() => gate.promise);
    const view = await render(React.createElement(Button, { label: "Save", onPress, testID: "btn" }));

    await fireEvent.press(view.getByTestId("btn"));
    expect(view.getByTestId("btn").props.accessibilityState).toEqual(expect.objectContaining({ disabled: true }));

    const rejectionExpectation = expect(gate.promise).rejects.toThrow("boom");
    await act(async () => {
      gate.reject(new Error("boom"));
      await rejectionExpectation;
    });

    expect(view.getByTestId("btn").props.accessibilityState).toEqual(expect.objectContaining({ disabled: false }));
    await fireEvent.press(view.getByTestId("btn"));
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

    await expect(fireEvent.press(view.getByTestId("btn"))).rejects.toThrow("sync boom");

    await fireEvent.press(view.getByTestId("btn"));
    expect(onPress).toHaveBeenCalledTimes(2);
  });

  it("does not update state or error if unmounted while a promise is pending", async () => {
    const errorSpy = jest.spyOn(console, "error").mockImplementation(() => undefined);
    const gate = deferred();
    const view = await render(React.createElement(Button, { label: "Save", onPress: () => gate.promise, testID: "btn" }));

    await fireEvent.press(view.getByTestId("btn"));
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

    await fireEvent.press(view.getByTestId("btn"));

    expect(onPress).not.toHaveBeenCalled();
  });

  it("allows immediate repeat presses when lock is false", async () => {
    const onPress = jest.fn();
    const view = await render(React.createElement(Button, { label: "+", lock: false, onPress, testID: "btn" }));

    await pressTwiceSameFrame(view.getByTestId("btn"));

    expect(onPress).toHaveBeenCalledTimes(2);
  });
});
