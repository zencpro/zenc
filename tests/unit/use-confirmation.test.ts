import { act, render } from "@testing-library/react-native";
import React from "react";

import { ConfirmDialog } from "../../src/components/domain/ConfirmDialog";
import { useConfirmation } from "../../src/lib/use-confirmation";

let current: ReturnType<typeof useConfirmation<string>>;
function Probe({ busy }: { busy: boolean }) {
  current = useConfirmation<string>(busy);

  return null;
}
const probe = (busy: boolean) => React.createElement(Probe, { busy });

it("runs the action once and closes only when it ends", async () => {
  const run = jest.fn();
  const view = await render(probe(false));

  await act(async () => current.ask("a1"));
  await act(async () => { current.confirm(run); current.confirm(run); });
  expect(run).toHaveBeenCalledTimes(1);
  expect(run).toHaveBeenCalledWith("a1");
  await view.rerender(probe(true));
  expect(current.target).toBe("a1");
  await view.rerender(probe(false));
  expect(current.target).toBeNull();
});

it("closes when the action ended too fast to be seen as busy", async () => {
  await render(probe(false));
  await act(async () => current.ask("a1"));
  await act(async () => current.confirm(jest.fn()));
  expect(current.target).toBe("a1");
  await act(() => new Promise((resolve) => setTimeout(resolve, 350)));
  expect(current.target).toBeNull();
});

it("stays open when another action of the same screen ends", async () => {
  const view = await render(probe(false));

  await act(async () => current.ask("a1"));
  await view.rerender(probe(true));
  await view.rerender(probe(false));
  expect(current.target).toBe("a1");
  await act(async () => current.cancel());
  expect(current.target).toBeNull();
});

it("a dialog whose action is running cannot be dismissed", async () => {
  const onCancel = jest.fn();
  const props = { body: "b", busy: true, cancelLabel: "No", confirmLabel: "Yes", onCancel, onConfirm: jest.fn(), title: "t", visible: true };
  const view = await render(React.createElement(ConfirmDialog, props));

  expect(view.getByTestId("confirm-dialog-cancel").props.accessibilityState?.disabled).toBe(true);
  await view.rerender(React.createElement(ConfirmDialog, { ...props, busy: false }));
  expect(view.getByTestId("confirm-dialog-cancel").props.accessibilityState?.disabled).toBeFalsy();
});
