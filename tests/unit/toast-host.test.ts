import React, { useState } from "react";
import { Pressable, Text } from "react-native";
import { act, fireEvent, render, within } from "@testing-library/react-native";

const mockTopInset = 24;

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: mockTopInset }),
}));

import { Toast } from "../../src/components/domain/Toast";
import { ToastHost } from "../../src/components/domain/ToastHost";

describe("ToastHost", () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it("renders the overlay with pointerEvents none and top inset offset", async () => {
    const view = await render(
      React.createElement(ToastHost, null, React.createElement(Text, null, "Body")),
    );

    const overlay = view.getByTestId("toast-host");

    expect(overlay.props.pointerEvents).toBe("none");
    expect(overlay.props.style).toEqual(
      expect.arrayContaining([expect.objectContaining({ top: mockTopInset + 56 + 12 })]),
    );
  });

  it("shows a toast once inside toast-host with live region and caller testID", async () => {
    const view = await render(
      React.createElement(
        ToastHost,
        null,
        React.createElement(Toast, {
          message: "Customer saved.",
          onDismiss: jest.fn(),
          testID: "save-toast",
          variant: "success",
          visible: true,
        }),
      ),
    );

    const overlay = view.getByTestId("toast-host");

    expect(view.getAllByText("Customer saved.")).toHaveLength(1);
    expect(view.getAllByTestId("save-toast")).toHaveLength(1);
    expect(within(overlay).getByText("Customer saved.")).toBeTruthy();
    expect(within(overlay).getByTestId("save-toast").props.accessibilityLiveRegion).toBe("polite");
  });

  it("removes a toast when hidden or unmounted", async () => {
    const view = await render(
      React.createElement(
        ToastHost,
        null,
        React.createElement(Toast, {
          message: "Saved.",
          onDismiss: jest.fn(),
          variant: "success",
          visible: true,
        }),
      ),
    );

    expect(view.getByText("Saved.")).toBeTruthy();

    await view.rerender(
      React.createElement(
        ToastHost,
        null,
        React.createElement(Toast, {
          message: "Saved.",
          onDismiss: jest.fn(),
          variant: "success",
          visible: false,
        }),
      ),
    );

    expect(view.queryByText("Saved.")).toBeNull();

    await view.rerender(
      React.createElement(
        ToastHost,
        null,
        React.createElement(Toast, {
          message: "Updated.",
          onDismiss: jest.fn(),
          variant: "info",
          visible: true,
        }),
      ),
    );

    expect(view.getByText("Updated.")).toBeTruthy();

    await view.rerender(React.createElement(ToastHost, null, null));

    expect(view.queryByText("Updated.")).toBeNull();
  });

  it("shows the newest toast and restores the older one when the newer leaves", async () => {
    const onDismiss = jest.fn();
    const view = await render(
      React.createElement(
        ToastHost,
        null,
        React.createElement(Toast, { message: "First.", onDismiss, variant: "info", visible: true }),
        React.createElement(Toast, { message: "Second.", onDismiss, variant: "success", visible: false }),
      ),
    );

    expect(view.getByText("First.")).toBeTruthy();
    expect(view.queryByText("Second.")).toBeNull();

    await view.rerender(
      React.createElement(
        ToastHost,
        null,
        React.createElement(Toast, { message: "First.", onDismiss, variant: "info", visible: true }),
        React.createElement(Toast, { message: "Second.", onDismiss, variant: "success", visible: true }),
      ),
    );

    expect(view.queryByText("First.")).toBeNull();
    expect(view.getByText("Second.")).toBeTruthy();

    // Hiding the newer toast brings the older one back.
    await view.rerender(
      React.createElement(
        ToastHost,
        null,
        React.createElement(Toast, { message: "First.", onDismiss, variant: "info", visible: true }),
        React.createElement(Toast, { message: "Second.", onDismiss, variant: "success", visible: false }),
      ),
    );

    expect(view.getByText("First.")).toBeTruthy();
    expect(view.queryByText("Second.")).toBeNull();

    // Unmounting the newer toast also brings the older one back.
    await view.rerender(
      React.createElement(
        ToastHost,
        null,
        React.createElement(Toast, { message: "First.", onDismiss, variant: "info", visible: true }),
        React.createElement(Toast, { message: "Third.", onDismiss, variant: "error", visible: true }),
      ),
    );

    expect(view.getByText("Third.")).toBeTruthy();

    await view.rerender(
      React.createElement(
        ToastHost,
        null,
        React.createElement(Toast, { message: "First.", onDismiss, variant: "info", visible: true }),
      ),
    );

    expect(view.getByText("First.")).toBeTruthy();
    expect(view.queryByText("Third.")).toBeNull();
  });

  it("updates the shown toast when message or variant change", async () => {
    const view = await render(
      React.createElement(
        ToastHost,
        null,
        React.createElement(Toast, {
          message: "Saving...",
          onDismiss: jest.fn(),
          testID: "status-toast",
          variant: "info",
          visible: true,
        }),
      ),
    );

    const beforeClass = view.getByTestId("status-toast").props.className;

    await view.rerender(
      React.createElement(
        ToastHost,
        null,
        React.createElement(Toast, {
          message: "Saved!",
          onDismiss: jest.fn(),
          testID: "status-toast",
          variant: "success",
          visible: true,
        }),
      ),
    );

    expect(view.queryByText("Saving...")).toBeNull();
    expect(view.getByText("Saved!")).toBeTruthy();
    expect(view.getByTestId("status-toast").props.className).not.toBe(beforeClass);
  });

  it("neither loops nor restarts the 3s timer when parent re-renders with a new inline onDismiss", async () => {
    const dismissed = jest.fn();
    let renders = 0;

    function Parent() {
      const [count, setCount] = useState(0);
      renders += 1;

      return React.createElement(
        ToastHost,
        null,
        React.createElement(Pressable, {
          onPress: () => setCount((c) => c + 1),
          testID: "bump",
        }),
        React.createElement(Toast, {
          message: "Auto dismiss.",
          onDismiss: () => dismissed(count),
          variant: "success",
          visible: true,
        }),
      );
    }

    const view = await render(React.createElement(Parent));

    expect(renders).toBeLessThan(10);

    await act(async () => {
      jest.advanceTimersByTime(2000);
    });
    await fireEvent.press(view.getByTestId("bump"));
    await fireEvent.press(view.getByTestId("bump"));

    expect(dismissed).not.toHaveBeenCalled();

    // Only 1000ms remains from the original 3000ms timer.
    await act(async () => {
      jest.advanceTimersByTime(1000);
    });

    expect(dismissed).toHaveBeenCalledTimes(1);
    expect(dismissed).toHaveBeenCalledWith(2);
  });
});
