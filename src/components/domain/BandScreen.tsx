import type { PropsWithChildren } from "react";

import { Screen } from "../ui/Screen";
import { AppBand } from "./AppBand";
import type { AppBandProps } from "./AppBand";

export type BandScreenProps = PropsWithChildren<
  AppBandProps & {
    /** Pad bottom safe area (screens without a tab bar: root, auth, setup, customer Stack). */
    bottomInset?: boolean;
    testID?: string;
  }
>;

export function BandScreen({ bottomInset = false, children, testID, ...band }: BandScreenProps) {
  return (
    <Screen className="flex-1 bg-canvas" edges={bottomInset ? ["left", "right", "bottom"] : ["left", "right"]} testID={testID}>
      <AppBand {...band} />
      {children}
    </Screen>
  );
}
