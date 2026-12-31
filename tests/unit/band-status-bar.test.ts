import { act, renderHook } from "@testing-library/react-native";

import { enterBand, useBandStatusLight } from "../../src/components/domain/band-status-bar";

const flushMicrotasks = async () => {
  await Promise.resolve();
  await Promise.resolve();
};

const pendingReleases: Array<() => void> = [];
const enter = () => {
  const release = enterBand();
  pendingReleases.push(release);
  return release;
};

describe("band-status-bar", () => {
  const originalEnv = process.env.EXPO_PUBLIC_APP_ENV;

  beforeEach(() => {
    delete process.env.EXPO_PUBLIC_APP_ENV;
  });

  afterEach(async () => {
    await act(async () => {
      while (pendingReleases.length > 0) pendingReleases.pop()?.();
      await flushMicrotasks();
    });
    if (originalEnv === undefined) delete process.env.EXPO_PUBLIC_APP_ENV;
    else process.env.EXPO_PUBLIC_APP_ENV = originalEnv;
  });

  it("stays dark initially and emits light when a band enters", async () => {
    const { result, unmount } = await renderHook(() => useBandStatusLight());
    expect(result.current).toBe(false);

    let release!: () => void;
    await act(async () => {
      release = enter();
    });
    expect(result.current).toBe(true);

    await act(async () => {
      release();
      await flushMicrotasks();
    });
    expect(result.current).toBe(false);
    unmount();
  });

  it("does not flicker to dark when switching from one band tab to another", async () => {
    const seen: boolean[] = [];
    const { result, unmount } = await renderHook(() => {
      const value = useBandStatusLight();
      seen.push(value);
      return value;
    });

    let releaseA!: () => void;
    let releaseB!: () => void;
    await act(async () => {
      releaseA = enter();
    });
    expect(result.current).toBe(true);
    seen.length = 0;

    await act(async () => {
      releaseA();
      releaseB = enter();
      await flushMicrotasks();
    });
    expect(result.current).toBe(true);
    expect(seen).not.toContain(false);

    await act(async () => {
      releaseB();
      await flushMicrotasks();
    });
    expect(result.current).toBe(false);
    unmount();
  });

  it("stays dark in demo environment even when a band is active", async () => {
    process.env.EXPO_PUBLIC_APP_ENV = "dev";
    const { result, unmount } = await renderHook(() => useBandStatusLight());

    let release!: () => void;
    await act(async () => {
      release = enter();
    });
    expect(result.current).toBe(false);

    await act(async () => {
      release();
      await flushMicrotasks();
    });
    expect(result.current).toBe(false);
    unmount();
  });

  it("ignores duplicate release calls", async () => {
    const { result, unmount } = await renderHook(() => useBandStatusLight());

    let releaseA!: () => void;
    let releaseB!: () => void;
    await act(async () => {
      releaseA = enter();
      releaseB = enter();
    });
    expect(result.current).toBe(true);

    await act(async () => {
      releaseA();
      releaseA();
      await flushMicrotasks();
    });
    expect(result.current).toBe(true);

    await act(async () => {
      releaseB();
      await flushMicrotasks();
    });
    expect(result.current).toBe(false);
    unmount();
  });
});
