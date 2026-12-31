import { useIsFetching, useQueryClient } from "@tanstack/react-query";
import type { Query } from "@tanstack/react-query";
import { TriangleAlert } from "lucide-react-native";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";

import { useColors } from "../../lib/design/theme/ThemeProvider";
import { useScreenError } from "../../lib/screen-errors";
import { REFRESH_LIMIT_MS, useIsRefreshing } from "../../lib/use-refresh";
import { Button } from "../ui/Button";

export type ErrorRetryProps = {
  message: string;
  // Only for what is not a query: a tap already asks again for every query on screen that failed.
  onRetry?: () => void;
  testID?: string;
};

// The bell's unread count lives on every screen, so its failure does not count as a screen query failure.
const FAILED = { predicate: (query: Query) => query.state.status === "error" && query.queryKey[0] !== "notifications-unread", type: "active" } as const;

// After the tap, until what failed answers again. A retry that starts nothing (or ends at once) gives the button back too.
function useTrying(onRetry: (() => void) | undefined) {
  const queryClient = useQueryClient();
  const [trying, setTrying] = useState(false);
  const fetching = useIsFetching(FAILED) > 0;
  const wasFetching = useRef(false);

  useEffect(() => {
    if (!trying) return undefined;
    if (fetching) {
      wasFetching.current = true;

      return undefined;
    }
    if (wasFetching.current) {
      setTrying(false);

      return undefined;
    }
    const timer = setTimeout(() => setTrying(false), 300);

    return () => clearTimeout(timer);
  }, [fetching, trying]);

  // Never longer than the wheel at the top.
  useEffect(() => {
    if (!trying) return undefined;
    const limit = setTimeout(() => setTrying(false), REFRESH_LIMIT_MS);

    return () => clearTimeout(limit);
  }, [trying]);

  return {
    retry: () => {
      wasFetching.current = false;
      setTrying(true);
      // One tap is enough, however many requests failed.
      if (queryClient.getQueryCache().findAll(FAILED).length > 0) void queryClient.refetchQueries(FAILED);
      else onRetry?.();
    },
    trying,
  };
}

// What every screen shows when something did not load: what failed, and the way to ask again. A card of its own, so it is not missed above old data;
// one per screen, even when several requests failed.
export function ErrorRetry({ message, onRetry, testID }: ErrorRetryProps) {
  const colors = useColors();
  const { t } = useTranslation();
  const refreshing = useIsRefreshing();
  const { retry, trying } = useTrying(onRetry);
  const { hidden, several } = useScreenError();

  if (refreshing || hidden) return null;

  return (
    <View accessibilityLiveRegion="polite" accessibilityRole="alert" className="w-full gap-4 rounded-[20px] border border-danger-500 bg-danger-50 p-4" testID={testID}>
      <View className="flex-row items-center gap-3">
        <View className="h-11 w-11 items-center justify-center rounded-full bg-surface">
          <TriangleAlert color={colors.danger[500]} size={24} />
        </View>
        <Text className="flex-1 text-base font-sans-semibold text-ink">{several ? t("loadFailed.several") : message}</Text>
      </View>
      <Button label={trying ? t("common.trying") : t("common.tryAgain")} loading={trying} onPress={retry} variant="dark" />
    </View>
  );
}
