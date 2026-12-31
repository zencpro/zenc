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

  // A real little browser history: the router's `back()` asks for it, the screen comes back at once, and the browser moves only afterwards.
  function browser() {
    const listeners: Array<() => void> = [];
    const entries: unknown[] = [{ id: "flow" }];
    const history = {
      back: () => { entries.pop(); listeners.forEach((fn) => fn()); },
      pushState: (state: unknown) => { entries.push(state); },
      get state() { return entries[entries.length - 1]; },
    };

    (globalThis as { window?: unknown }).window = { addEventListener: (_: string, fn: () => void) => listeners.push(fn), history };
    let fresh = stepHistory;
    jest.isolateModules(() => { fresh = (jest.requireActual("../../src/lib/navigation/step-history") as { stepHistory: typeof stepHistory }).stepHistory; });

    return { entries, history, stepHistory: fresh };
  }

  it("coming back to a flow from another screen keeps its step, and the next Back goes one step back", () => {
    jest.useFakeTimers();
    const web = browser();
    let step = 2;
    const handler = { canPop: () => step > 1, pop: () => { step -= 1; } };

    const before = web.stepHistory.register(handler);
    before.changed();
    before.unregister();
    web.history.pushState({ id: "notifications" });

    // The arrow of Notifications: the flow is focused again BEFORE the browser goes back (seen in a real browser).
    web.stepHistory.expectRouterBack();
    web.stepHistory.register(handler).changed();
    web.history.back();
    expect(step).toBe(2);

    web.history.back();
    jest.runAllTimers();
    expect(step).toBe(1);
  });

  it("a router's back that moved nothing does not swallow a later Back", () => {
    jest.useFakeTimers();
    const web = browser();
    let step = 2;

    web.stepHistory.register({ canPop: () => step > 1, pop: () => { step -= 1; } }).changed();
    web.stepHistory.expectRouterBack();
    jest.runAllTimers();
    web.history.back();
    expect(step).toBe(1);
  });

  it("a router's back before any flow was opened leaves nothing behind", () => {
    jest.useFakeTimers();
    const web = browser();
    let step = 2;

    web.stepHistory.expectRouterBack();
    web.stepHistory.register({ canPop: () => step > 1, pop: () => { step -= 1; } }).changed();
    web.history.back();
    expect(step).toBe(1);
  });

  it("coming back with the browser's Back does not leave a Back that does nothing", () => {
    jest.useFakeTimers();
    const web = browser();
    let step = 2;
    const handler = { canPop: () => step > 1, pop: () => { step -= 1; } };

    const before = web.stepHistory.register(handler);
    before.changed();
    before.unregister();
    web.history.pushState({ id: "notifications" });

    web.history.back();
    web.stepHistory.register(handler).changed();
    jest.runAllTimers();
    expect(step).toBe(2);

    web.history.back();
    jest.runAllTimers();
    expect(step).toBe(1);
  });
});
