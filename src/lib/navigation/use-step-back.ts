import { useFocusEffect } from "expo-router";
import { useCallback, useRef } from "react";
import { BackHandler, Platform } from "react-native";

// Android's hardware Back inside a flow of steps: the layout sends it to the screen's parent (route-parents), which would skip every step. While
// the screen is focused and there is a step to go back to, this takes the press and pops one step, like the on-screen Back; on the first step it lets
// the press through to the layout. The listener is registered once per focus (the latest `canPop`/`pop` are read through a ref), so a flow
// mounted later (a step component inside a screen) is asked before the screen around it.
export function useStepBack(canPop: boolean, pop: () => void) {
  const latest = useRef({ canPop, pop });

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
}
