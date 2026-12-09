// The router half of a tiny stand-in for the navigator, so a test can enter a flow THROUGH "O que agendar?" the way the app does. What matters for Back is kept:
//  - a screen opened for the first time mounts in the same render as the route change, and stays mounted afterwards (a hidden tab);
//  - focus is per screen (useFocusEffect runs when the screen comes to the front);
//  - the route in front decides useSegments / useGlobalSearchParams, so the real parent map and the real useHardwareBack apply.
// Use it through jest.mock("expo-router", () => require("./book-type-router").routerMock). The screens and layout half is book-type-harness.ts.
import React from "react";

type Params = Record<string, string>;
type Entry = { params: Params; pathname: string };

export const store = {
  group: "(owner)",
  history: [] as Entry[],
  listeners: new Set<() => void>(),
  screens: {} as Record<string, React.ComponentType>,
  version: 0,
  visited: [] as string[],
  paramsOf: {} as Record<string, Params>,
};

export const NavContext = React.createContext(0);
export const ScreenContext = React.createContext<{ focused: boolean; pathname: string }>({ focused: true, pathname: "/" });
export const current = (): Entry => store.history[store.history.length - 1] ?? { params: {}, pathname: "/" };
const emit = () => {
  store.version += 1;
  store.listeners.forEach((listener) => listener());
};

function parse(href: unknown): Entry {
  if (typeof href === "object" && href !== null) {
    const { params = {}, pathname } = href as { params?: Record<string, unknown>; pathname: string };

    return { params: Object.fromEntries(Object.entries(params).map(([key, value]) => [key, String(value)])), pathname };
  }
  const [pathname, query = ""] = String(href).split("?");

  return { params: Object.fromEntries(new URLSearchParams(query)), pathname };
}

export function go(href: unknown, replace = false) {
  const entry = parse(href);

  if (!store.screens[entry.pathname]) return;
  if (!store.visited.includes(entry.pathname)) store.visited.push(entry.pathname);
  store.paramsOf[entry.pathname] = entry.params;
  if (replace) store.history[store.history.length - 1] = entry;
  else store.history.push(entry);
  emit();
}

export const routerMock = {
  Redirect: () => null,
  useFocusEffect: (callback: () => (() => void) | undefined) => {
    const { focused } = React.useContext(ScreenContext);

    React.useEffect(() => (focused ? callback() : undefined), [focused, callback]);
  },
  useGlobalSearchParams: () => {
    React.useContext(NavContext);

    return current().params;
  },
  useLocalSearchParams: () => {
    React.useContext(NavContext);

    return store.paramsOf[React.useContext(ScreenContext).pathname] ?? {};
  },
  usePathname: () => {
    React.useContext(NavContext);

    return current().pathname;
  },
  useRouter: () => ({
    back: () => { store.history.pop(); emit(); },
    canGoBack: () => store.history.length > 1,
    dismissAll: () => undefined,
    dismissTo: (href: unknown) => go(href),
    navigate: (href: unknown) => go(href),
    push: (href: unknown) => go(href),
    replace: (href: unknown) => go(href, true),
  }),
  useSegments: () => {
    React.useContext(NavContext);

    return [store.group, current().pathname.replace(/^\//, "")];
  },
};

