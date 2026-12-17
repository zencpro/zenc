import { stepHistory } from "../../src/lib/navigation/step-history";

// A fake window: pushState/back are spies, and the popstate listener is kept so the test can fire the browser Back.
function fakeWindow() {
  const listeners: Array<() => void> = [];
  const history = { back: jest.fn(), pushState: jest.fn() };

  (globalThis as { window?: unknown }).window = { addEventListener: (_: string, fn: () => void) => listeners.push(fn), history };

  return { fire: () => listeners.forEach((fn) => fn()), history };
}

describe("stepHistory (web Back inside a flow)", () => {
  afterEach(() => {
    delete (globalThis as { window?: unknown }).window;
    jest.useRealTimers();
  });

  it("Back pops one step, puts the entry again while a step remains, and stops at the first step", () => {
    jest.useFakeTimers();
    const win = fakeWindow();
    let step = 3;
    const entry = stepHistory.register({ canPop: () => step > 1, pop: () => { step -= 1; } });

    entry.changed();
    expect(win.history.pushState).toHaveBeenCalledTimes(1);

    win.fire();
    expect(step).toBe(2);
    jest.runAllTimers();
    expect(win.history.pushState).toHaveBeenCalledTimes(2);

    win.fire();
    expect(step).toBe(1);
    jest.runAllTimers();
    expect(win.history.pushState).toHaveBeenCalledTimes(2);
    win.fire();
    expect(step).toBe(1);
    entry.unregister();
  });

  it("when the on-screen arrow runs the steps out, the entry is consumed once and its popstate is ignored", () => {
    const win = fakeWindow();
    let step = 2;
    const entry = stepHistory.register({ canPop: () => step > 1, pop: () => { step -= 1; } });

    entry.changed();
    step = 1;
    entry.changed();
    expect(win.history.back).toHaveBeenCalledTimes(1);
    win.fire();
    expect(step).toBe(1);
    entry.unregister();
  });

  it("a flow that goes away never calls history.back", () => {
    const win = fakeWindow();
    const entry = stepHistory.register({ canPop: () => true, pop: jest.fn() });

    entry.changed();
    entry.unregister();
    expect(win.history.back).not.toHaveBeenCalled();
  });
});
