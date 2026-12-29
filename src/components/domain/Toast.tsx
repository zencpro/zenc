import { useContext, useEffect, useId, useRef } from "react";

import { ToastBox, ToastHostContext } from "./ToastHost";

export type ToastVariant = "success" | "error" | "info";

export type ToastProps = {
  variant: ToastVariant;
  message: string;
  visible: boolean;
  onDismiss: () => void;
  testID?: string;
};

const AUTO_DISMISS_MS = 3000;

export function Toast({ variant, message, visible, onDismiss, testID }: ToastProps) {
  const host = useContext(ToastHostContext);
  const id = useId();
  const onDismissRef = useRef(onDismiss);

  // Keep the latest callback so inline arrows do not restart the timer.
  useEffect(() => {
    onDismissRef.current = onDismiss;
  }, [onDismiss]);

  useEffect(() => {
    if (!visible) {
      return;
    }

    const timer = setTimeout(() => onDismissRef.current(), AUTO_DISMISS_MS);

    return () => clearTimeout(timer);
  }, [visible, message]);

  useEffect(() => {
    if (!host || !visible) {
      return;
    }

    host.show({ id, message, testID, variant });

    return () => host.hide(id);
  }, [host, id, message, testID, variant, visible]);

  if (!visible || host) {
    return null;
  }

  return <ToastBox message={message} testID={testID} variant={variant} />;
}
