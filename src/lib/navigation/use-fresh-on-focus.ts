import { useFocusEffect } from "expo-router";
import { useCallback, useRef, useState } from "react";

// Screens that stay mounted as hidden tabs keep their state: a multi-step flow would reopen on its last step. Use the returned `generation`
// as the `key` of the flow, so it starts over every time the screen is focused again, and call `restart()` once the flow is done.
export function useFreshOnFocus(): { generation: number; restart: () => void } {
  const [generation, setGeneration] = useState(0);
  const first = useRef(true);
  const restart = useCallback(() => setGeneration((value) => value + 1), []);

  useFocusEffect(
    useCallback(() => {
      if (first.current) first.current = false;
      else restart();
    }, [restart]),
  );

  return { generation, restart };
}
