import React from "react";
import { View } from "react-native";

import { useHardwareBack } from "../../src/lib/navigation/use-back";
import { NavContext, ScreenContext, current, go, store } from "./book-type-router";

// The layout around the screens: it owns Android's Back for the whole navigator, as app/(owner)/_layout.tsx does.
function Navigator() {
  useHardwareBack();
  React.useContext(NavContext);
  const front = current().pathname;

  return React.createElement(
    React.Fragment,
    null,
    store.visited.map((pathname) =>
      React.createElement(
        ScreenContext.Provider,
        { key: pathname, value: { focused: pathname === front, pathname } },
        React.createElement(View, { style: { display: pathname === front ? "flex" : "none" }, testID: `screen-${pathname.slice(1)}` }, React.createElement(store.screens[pathname])),
      ),
    ),
  );
}

export function Host() {
  const [version, setVersion] = React.useState(store.version);

  React.useEffect(() => {
    const listener = () => setVersion(store.version);

    store.listeners.add(listener);

    return () => { store.listeners.delete(listener); };
  }, []);

  return React.createElement(NavContext.Provider, { value: version }, React.createElement(Navigator));
}

// Start a new session of the app: `group` is the role's route group, `screens` maps a route to its screen, `start` is the first route.
export function startApp(group: "(owner)" | "(professional)", screens: Record<string, React.ComponentType>, start: string) {
  store.group = group;
  store.screens = screens;
  store.history = [];
  store.visited = [];
  store.paramsOf = {};
  store.listeners.clear();
  go(start);
}

export const open = (href: unknown) => go(href);
export const where = () => current();
export const historyDepth = () => store.history.length;
