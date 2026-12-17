import { useFocusEffect } from "expo-router";
import { useCallback, useEffect, useRef } from "react";
import { BackHandler, Platform } from "react-native";

import { stepHistory } from "./step-history";

// Back inside a flow of steps. Android's hardware Back: the layout sends it to the screen's parent (route-parents), which would skip every step.
// While the screen is focused and there is a step to go back to, this takes the press and pops one step, like the on-screen Back; on the first step
// it lets the press through to the layout. The listener is registered once per focus (the latest `canPop`/`pop` are read through a ref), so a flow
// mounted later (a step component inside a screen) is asked before the screen around it.
// On the web the browser Back (and the mouse button) does the same through step-history: one history entry stands for "there is a step behind".
export function useStepBack(canPop: boolean, pop: () => void) {
  const latest = useRef({ canPop, pop });
  const entry = useRef<ReturnType<typeof stepHistory.register> | null>(null);

  latest.current = { canPop, pop };
  useFocusEffect(
    useCallback(() => {
      if (Platform.OS !== "android") return undefined;
      const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
        if (!latest.current.canPop) return false;
        latest.current.pop();

        return true;
      });

      return () => subscription.remove();
    }, []),
  );
  useFocusEffect(
    useCallback(() => {
      if (Platform.OS !== "web") return undefined;
      entry.current = stepHistory.register({ canPop: () => latest.current.canPop, pop: () => latest.current.pop() });
      entry.current.changed();

      return () => {
        entry.current?.unregister();
        entry.current = null;
      };
    }, []),
  );
  useEffect(() => {
    entry.current?.changed();
  }, [canPop]);
}
