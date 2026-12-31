import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react-native";
import { createElement, type ReactNode } from "react";

import { REFRESH_LIMIT_MS, useIsRefreshing, useRefresh, useRefreshAll } from "../../src/lib/use-refresh";

describe("useRefresh", () => {
  it("runs every refetcher and toggles refreshing, even if one rejects", async () => {
    const ok = jest.fn().mockResolvedValue(1);
    const bad = jest.fn().mockRejectedValue(new Error("x"));
    const { result } = await renderHook(() => useRefresh([ok, bad]));

    await act(async () => {
      await result.current.onRefresh();
    });

    expect(ok).toHaveBeenCalled();
    expect(bad).toHaveBeenCalled();
    expect(result.current.refreshing).toBe(false);
  });
});

describe("while a screen refreshes", () => {
  afterEach(() => jest.useRealTimers());

  it("everybody knows it, until it ends", async () => {
    let finish: () => void = () => undefined;
    const { result } = await renderHook(() => ({ any: useIsRefreshing(), own: useRefresh([() => new Promise<void>((resolve) => { finish = resolve; })]) }));

    expect(result.current.any).toBe(false);
    await act(async () => void result.current.own.onRefresh());
    expect(result.current.any).toBe(true);
    await act(async () => finish());
    expect(result.current.any).toBe(false);
  });

  it("the wheel stops at the limit even if a request never ends", async () => {
    jest.useFakeTimers();
    const { result } = await renderHook(() => useRefresh([() => new Promise(() => undefined)]));

    await act(async () => void result.current.onRefresh());
    await act(async () => jest.advanceTimersByTimeAsync(REFRESH_LIMIT_MS - 100));
    expect(result.current.refreshing).toBe(true);
    await act(async () => jest.advanceTimersByTimeAsync(200));
    expect(result.current.refreshing).toBe(false);
  });

  it("leaving the screen in the middle does not leave the others waiting", async () => {
    const other = await renderHook(() => useIsRefreshing());
    const { result, unmount } = await renderHook(() => useRefresh([() => new Promise(() => undefined)]));

    await act(async () => void result.current.onRefresh());
    expect(other.result.current).toBe(true);
    await act(async () => unmount());
    expect(other.result.current).toBe(false);
  });
});

describe("useRefreshAll", () => {
  it("refetches every active query of the screen", async () => {
    const client = new QueryClient();
    const spy = jest.spyOn(client, "invalidateQueries").mockResolvedValue(undefined);
    const wrapper = ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client }, children);
    const { result } = await renderHook(() => useRefreshAll(), { wrapper });

    await act(async () => {
      await result.current.onRefresh();
    });

    expect(spy).toHaveBeenCalledTimes(1);
    expect(result.current.refreshing).toBe(false);
  });
});
