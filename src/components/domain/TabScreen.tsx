import type { PropsWithChildren } from "react";

import { Screen } from "../ui/Screen";
import { AppBand } from "./AppBand";

export type TabScreenProps = PropsWithChildren<{ bell?: boolean; testID?: string }>;

export function TabScreen({ bell = true, children, testID }: TabScreenProps) {
  return (
    <Screen className="flex-1 bg-canvas" edges={["left", "right"]} testID={testID}>
      <AppBand bell={bell} />
      {children}
    </Screen>
  );
}
