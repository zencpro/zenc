import { BackHandler, Platform } from "react-native";

type Listener = () => boolean | null | undefined;

// Android's hardware Back in a test: handlers registered later run first, and the first one that returns true consumes the press (what the
// real BackHandler does). Call `install()` in a beforeEach and `press()` returns whether something consumed it.
export function hardwareBack() {
  let listeners: Listener[] = [];

  return {
    install() {
      listeners = [];
      Platform.OS = "android";
      jest.spyOn(BackHandler, "addEventListener").mockImplementation(((_event: string, listener: Listener) => {
        listeners.push(listener);

        return { remove: () => { listeners = listeners.filter((candidate) => candidate !== listener); } };
      }) as never);
    },
    press() {
      for (const listener of [...listeners].reverse()) if (listener()) return true;

      return false;
    },
    count: () => listeners.length,
  };
}
