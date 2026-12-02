import { act, render } from "@testing-library/react-native";
import React from "react";
import { Platform } from "react-native";

import { useStepBack } from "../../src/lib/navigation/use-step-back";
import { hardwareBack } from "./hardware-back";

let mockFocused = true;
const mockFocusCleanups: Array<() => void> = [];

jest.mock("expo-router", () => ({
  useFocusEffect: (callback: () => (() => void) | undefined) => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    require("react").useEffect(() => {
      if (!mockFocused) return undefined;
      const cleanup = callback();

      return cleanup;
    }, [callback]);
  },
}));

const back = hardwareBack();

function Probe({ canPop, pop }: { canPop: boolean; pop: () => void }) {
  useStepBack(canPop, pop);

  return null;
}

describe("useStepBack", () => {
  beforeEach(() => { back.install(); mockFocused = true; mockFocusCleanups.length = 0; });
  afterEach(() => { jest.restoreAllMocks(); Platform.OS = "ios"; });

  it("pops one step and consumes the press while there is a step to pop", async () => {
    const pop = jest.fn();

    await render(React.createElement(Probe, { canPop: true, pop }));

    expect(back.press()).toBe(true);
    expect(pop).toHaveBeenCalledTimes(1);
  });

  it("leaves the press to the router on the first step", async () => {
    const pop = jest.fn();

    await render(React.createElement(Probe, { canPop: false, pop }));

    expect(back.press()).toBe(false);
    expect(pop).not.toHaveBeenCalled();
  });

  it("follows the latest step without re-registering", async () => {
    const pop = jest.fn();
    const view = await render(React.createElement(Probe, { canPop: false, pop }));

    expect(back.count()).toBe(1);
    await act(async () => { view.rerender(React.createElement(Probe, { canPop: true, pop })); });
    expect(back.count()).toBe(1);
    expect(back.press()).toBe(true);
  });

  it("does nothing while the screen is not focused, and on other platforms", async () => {
    mockFocused = false;
    await render(React.createElement(Probe, { canPop: true, pop: jest.fn() }));
    expect(back.count()).toBe(0);

    mockFocused = true;
    Platform.OS = "ios";
    await render(React.createElement(Probe, { canPop: true, pop: jest.fn() }));
    expect(back.count()).toBe(0);
  });

  it("a flow opened later (a child) is asked first", async () => {
    const outer = jest.fn();
    const inner = jest.fn();

    await render(React.createElement(Probe, { canPop: true, pop: outer }));
    await render(React.createElement(Probe, { canPop: true, pop: inner }));

    expect(back.press()).toBe(true);
    expect(inner).toHaveBeenCalled();
    expect(outer).not.toHaveBeenCalled();
  });
});
