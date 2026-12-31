import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";

// How long the wheel may turn. A request can take 8 s to be given up (see read-timeout), plus one quick second try.
export const REFRESH_LIMIT_MS = 10_000;

// The refreshes running now, whatever the screen: the error cards step aside meanwhile, so the wheel and "it failed" are never shown together.
let running = 0;
const listeners = new Set<() => void>();
const change = (by: number) => {
  running += by;
  listeners.forEach((listener) => listener());
};
const subscribe = (listener: () => void) => {
  listeners.add(listener);

  return () => { listeners.delete(listener); };
};
const isRunning = () => running > 0;

export const useIsRefreshing = () => useSyncExternalStore(subscribe, isRunning, () => false);

export function useRefresh(refetchers: Array<() => Promise<unknown>>) {
  const [refreshing, setRefreshing] = useState(false);
  const stop = useRef<(() => void) | null>(null);

  useEffect(() => () => stop.current?.(), []);

  const onRefresh = async () => {
    if (stop.current) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const limit = new Promise<void>((resolve) => { timer = setTimeout(resolve, REFRESH_LIMIT_MS); });

    change(1);
    stop.current = () => {
      clearTimeout(timer);
      stop.current = null;
      change(-1);
    };
    setRefreshing(true);
    await Promise.race([Promise.allSettled(refetchers.map((refetch) => refetch())), limit]);
    if (!stop.current) return; // the screen was left
    stop.current();
    setRefreshing(false);
  };

  return { onRefresh, refreshing };
}

// Pull-to-refresh for a whole screen: refetches every query that is currently on screen (inactive ones stay cached).
export function useRefreshAll() {
  const queryClient = useQueryClient();

  return useRefresh([() => queryClient.invalidateQueries()]);
}
