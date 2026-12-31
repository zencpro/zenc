import { useFocusEffect, usePathname } from "expo-router";
import { useCallback, useRef, useState } from "react";

let keepNextPath: string | null = null;

function pathOf(href: string): string {
  return href.split(/[?#]/, 1)[0] ?? "";
}

// Called only by Notifications' Back arrow before returning to `targetHref`, so a staff flow in progress is not restarted on that one return.
export function keepFreshFlowOnce(targetHref: string): void {
  const path = pathOf(targetHref);
  keepNextPath = path || null;
}

export function clearKeepFreshFlow(): void {
  keepNextPath = null;
}

function consumeKeep(pathname: string | null): boolean {
  const kept = keepNextPath;
  keepNextPath = null;

  return kept !== null && pathname !== null && kept === pathname;
}

// Screens that stay mounted as hidden tabs keep their state: a multi-step flow would reopen on its last step. Use the returned `generation`
// as the `key` of the flow, so it starts over every time the screen is focused again, and call `restart()` once the flow is done.
export function useFreshOnFocus(): { generation: number; restart: () => void } {
  const [generation, setGeneration] = useState(0);
  const first = useRef(true);
  const ownPath = useRef<string | null>(null);
  const pathnameRef = useRef(usePathname());
  pathnameRef.current = usePathname();
  const restart = useCallback(() => setGeneration((value) => value + 1), []);

  useFocusEffect(
    useCallback(() => {
      if (first.current) {
        first.current = false;
        ownPath.current = pathOf(pathnameRef.current);
        keepNextPath = null;

        return;
      }
      if (consumeKeep(ownPath.current)) return;
      restart();
    }, [restart]),
  );

  return { generation, restart };
}
