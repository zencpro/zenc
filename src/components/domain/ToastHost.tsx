import { createContext, useCallback, useMemo, useState, type PropsWithChildren } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { shadows } from "../../lib/design/shadows";
import { APP_BAND_HEIGHT } from "./band-status-bar";
import type { ToastVariant } from "./Toast";

export type ToastEntry = {
  id: string;
  message: string;
  testID?: string;
  variant: ToastVariant;
};

type ToastHostContextValue = {
  hide: (id: string) => void;
  show: (entry: ToastEntry) => void;
};

const VARIANT_CLASSNAME: Record<ToastVariant, string> = {
  success: "bg-success-500",
  error: "bg-danger-500",
  info: "bg-ink",
};

export const ToastHostContext = createContext<ToastHostContextValue | null>(null);

export function ToastBox({ message, testID, variant }: Omit<ToastEntry, "id">) {
  return (
    <View
      accessibilityLiveRegion="polite"
      className={`rounded-2xl p-4 ${VARIANT_CLASSNAME[variant]}`}
      style={shadows.level2}
      testID={testID}
    >
      <Text className="text-sm font-sans-medium text-white">{message}</Text>
    </View>
  );
}

// Renders the newest visible toast above all screens so it stays in sight on long lists.
export function ToastHost({ children }: PropsWithChildren) {
  const insets = useSafeAreaInsets();
  const [entries, setEntries] = useState<ToastEntry[]>([]);

  const show = useCallback((entry: ToastEntry) => {
    setEntries((prev) => {
      const last = prev[prev.length - 1];
      if (
        last &&
        last.id === entry.id &&
        last.message === entry.message &&
        last.testID === entry.testID &&
        last.variant === entry.variant
      ) {
        return prev;
      }

      return [...prev.filter((item) => item.id !== entry.id), entry];
    });
  }, []);

  const hide = useCallback((id: string) => {
    setEntries((prev) => {
      if (!prev.some((item) => item.id === id)) {
        return prev;
      }

      return prev.filter((item) => item.id !== id);
    });
  }, []);

  const value = useMemo(() => ({ hide, show }), [hide, show]);
  const current = entries[entries.length - 1] ?? null;

  return (
    <ToastHostContext.Provider value={value}>
      <View style={styles.container}>
        {children}
        <View
          pointerEvents="none"
          style={[styles.overlay, { top: insets.top + APP_BAND_HEIGHT + 12 }]}
          testID="toast-host"
        >
          {current ? (
            <View style={styles.content}>
              <ToastBox message={current.message} testID={current.testID} variant={current.variant} />
            </View>
          ) : null}
        </View>
      </View>
    </ToastHostContext.Provider>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  content: {
    maxWidth: 420,
    width: "100%",
  },
  overlay: {
    alignItems: "center",
    elevation: 1000,
    left: 0,
    paddingHorizontal: 16,
    position: "absolute",
    right: 0,
    zIndex: 1000,
  },
});
