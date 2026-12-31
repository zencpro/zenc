import { createContext, useContext, useId, useLayoutEffect, useSyncExternalStore } from "react";

// The error cards of one screen, in the order they came up. Without internet several requests fail together: only the first card is drawn, and it
// speaks for all of them.
export function createScreenErrors() {
  let ids: string[] = [];
  const listeners = new Set<() => void>();
  const change = (next: string[]) => {
    ids = next;
    listeners.forEach((listener) => listener());
  };

  return {
    add: (id: string) => {
      change([...ids, id]);

      return () => change(ids.filter((other) => other !== id));
    },
    ids: () => ids,
    subscribe: (listener: () => void) => {
      listeners.add(listener);

      return () => { listeners.delete(listener); };
    },
  };
}

const alone = createScreenErrors();
export const ScreenErrorsContext = createContext<ReturnType<typeof createScreenErrors> | null>(null);

// Outside a Screen every card stands on its own.
export function useScreenError() {
  const errors = useContext(ScreenErrorsContext);
  const id = useId();
  const ids = useSyncExternalStore((errors ?? alone).subscribe, (errors ?? alone).ids, (errors ?? alone).ids);

  useLayoutEffect(() => errors?.add(id), [errors, id]);

  return { hidden: ids.length > 0 && ids.includes(id) && ids[0] !== id, several: ids.length > 1 };
}
