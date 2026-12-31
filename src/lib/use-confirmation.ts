import { useEffect, useRef, useState } from "react";

// State of a ConfirmDialog whose action runs in the parent: `ask` opens it for something, `confirm` runs the action once, and the dialog closes when
// that action ends (`busy` goes back to false), well or badly. Another action of the same parent ending does not close it.
export function useConfirmation<T>(busy: boolean) {
  const [target, setTarget] = useState<T | null>(null);
  const sent = useRef(false);
  const wasBusy = useRef(busy);

  useEffect(() => {
    if (wasBusy.current && !busy && sent.current) {
      sent.current = false;
      setTarget(null);
    }
    wasBusy.current = busy;
  }, [busy]);
  // An action that ends before the screen draws it as busy never flips `busy`: close then too.
  const quick = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (quick.current) clearTimeout(quick.current); }, []);

  return {
    ask: (next: T) => {
      sent.current = false;
      setTarget(next);
    },
    cancel: () => {
      sent.current = false;
      setTarget(null);
    },
    confirm: (run: (confirmed: T) => void) => {
      if (target === null || sent.current || busy) return;
      sent.current = true;
      run(target);
      if (quick.current) clearTimeout(quick.current);
      quick.current = setTimeout(() => {
        if (!sent.current || wasBusy.current) return;
        sent.current = false;
        setTarget(null);
      }, 300);
    },
    target,
  };
}
