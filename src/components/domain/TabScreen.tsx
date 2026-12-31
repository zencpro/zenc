import type { PropsWithChildren } from "react";

import { Screen } from "../ui/Screen";
import { AppBand } from "./AppBand";

export type TabScreenProps = PropsWithChildren<{ testID?: string }>;

export function TabScreen({ children, testID }: TabScreenProps) {
  return (
    <Screen className="flex-1 bg-canvas" edges={["left", "right"]} testID={testID}>
      <AppBand />
      {children}
    </Screen>
  );
}
