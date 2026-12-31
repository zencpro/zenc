import type { PropsWithChildren } from "react";

import { BandScreen } from "./BandScreen";

export type TabScreenProps = PropsWithChildren<{ bell?: boolean; onSignIn?: () => void; testID?: string }>;

export function TabScreen({ bell = true, children, onSignIn, testID }: TabScreenProps) {
  return (
    <BandScreen bell={bell} onSignIn={onSignIn} testID={testID}>
      {children}
    </BandScreen>
  );
}
