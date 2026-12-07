import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

export function useRefresh(refetchers: Array<() => Promise<unknown>>) {
  const [refreshing, setRefreshing] = useState(false);
  const onRefresh = async () => {
    setRefreshing(true);
    try {
      await Promise.allSettled(refetchers.map((refetch) => refetch()));
    } finally {
      setRefreshing(false);
    }
  };

  return { onRefresh, refreshing };
}

// Pull-to-refresh for a whole screen: refetches every query that is currently on screen (inactive ones stay cached).
export function useRefreshAll() {
  const queryClient = useQueryClient();

  return useRefresh([() => queryClient.invalidateQueries()]);
}
