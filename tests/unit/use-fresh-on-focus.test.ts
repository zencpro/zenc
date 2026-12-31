import { act, renderHook } from "@testing-library/react-native";

let mockPathname = "/package-sell";
const mockFocus: Array<() => void | (() => void)> = [];

jest.mock("expo-router", () => ({
  useFocusEffect: (callback: () => void | (() => void)) => {
    const { useEffect } = jest.requireActual("react") as typeof import("react");
    useEffect(() => {
      mockFocus.push(callback);
      return callback();
    }, [callback]);
  },
  usePathname: () => mockPathname,
}));

import { clearKeepFreshFlow, keepFreshFlowOnce, useFreshOnFocus } from "../../src/lib/navigation/use-fresh-on-focus";

const refocus = () => act(async () => { mockFocus[mockFocus.length - 1]?.(); });

describe("useFreshOnFocus", () => {
  beforeEach(() => {
    mockPathname = "/package-sell";
    mockFocus.length = 0;
    clearKeepFreshFlow();
  });

  it("restarts on subsequent focus by default", async () => {
    const hook = await renderHook(() => useFreshOnFocus());

    expect(hook.result.current.generation).toBe(0);
    await refocus();
    expect(hook.result.current.generation).toBe(1);
    await refocus();
    expect(hook.result.current.generation).toBe(2);
  });

  it("keeps the flow once when returning from notifications arrow to the same screen", async () => {
    mockPathname = "/package-sell";
    const hook = await renderHook(() => useFreshOnFocus());

    expect(hook.result.current.generation).toBe(0);
    keepFreshFlowOnce("/package-sell?customerId=c1");
    await refocus();
    expect(hook.result.current.generation).toBe(0);

    // Coming back a second time without the notifications arrow restarts as usual.
    await refocus();
    expect(hook.result.current.generation).toBe(1);
  });

  it("never leaves the mark for a later visit to another flow (bell from non-flow screen, back, then open flow)", async () => {
    mockPathname = "/package-sell";
    const hook = await renderHook(() => useFreshOnFocus());

    expect(hook.result.current.generation).toBe(0);
    // User went to /revenue, tapped bell, tapped Notifications arrow back to /revenue.
    keepFreshFlowOnce("/revenue");
    // Later, user opens /package-sell (left half-made before): must restart and clear the mark.
    await refocus();
    expect(hook.result.current.generation).toBe(1);

    // Even if another focus happens, the old mark is gone.
    await refocus();
    expect(hook.result.current.generation).toBe(2);
  });

  it("uses the screen's own pathname captured on first focus even if global pathname changed while unfocused", async () => {
    mockPathname = "/package-sell";
    const hook = await renderHook(() => useFreshOnFocus());

    // While hidden, global pathname changed to /owner-notifications.
    mockPathname = "/owner-notifications";
    await hook.rerender({});
    keepFreshFlowOnce("/package-sell");
    await refocus();
    expect(hook.result.current.generation).toBe(0);
  });

  it("clears a stale mark when another flow mounts for the first time", async () => {
    keepFreshFlowOnce("/revenue");
    mockPathname = "/package-sell";
    const hook = await renderHook(() => useFreshOnFocus());

    expect(hook.result.current.generation).toBe(0);
    // Now even if user somehow hits /revenue flow later, the mark was cleared.
    await refocus();
    expect(hook.result.current.generation).toBe(1);
  });
});
