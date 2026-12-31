import { useSyncExternalStore } from "react";

import { isDemoEnvironment } from "../../lib/demo";

// Matches min-h-14 in AppBand so overlays (like ToastHost) clear the band without importing it.
export const APP_BAND_HEIGHT = 56;

let activeCount = 0;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((fn) => fn());
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
};
const getSnapshot = () => activeCount > 0;

export function enterBand(): () => void {
  activeCount += 1;
  emit();
  let released = false;
  return () => {
    if (released) return;
    released = true;
    queueMicrotask(() => {
      activeCount = Math.max(0, activeCount - 1);
      emit();
    });
  };
}

export function useBandStatusLight(): boolean {
  const active = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  return active && !isDemoEnvironment(process.env.EXPO_PUBLIC_APP_ENV);
}
