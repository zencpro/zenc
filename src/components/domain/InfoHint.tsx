import { Info } from "lucide-react-native";
import { useState } from "react";
import { Pressable } from "react-native";

import { useColors } from "../../lib/design/theme/ThemeProvider";
import { InfoPopup } from "./InfoPopup";

// A small (i) next to a title or a caption: a tap opens the floating pop-up with the full explanation, so the page itself stays short.
// `corner` pins it to the top-right corner of its container (a StatTile or Card with a `corner` slot, the same 12px inset on both sides as the content's
// padding); otherwise it sits in the line. Either way: a 24px box with a 10px hit slop, 44 x 44 to touch.
// testIDs: `${testID}-info` (the button), `${testID}-popup`, `-popup-close`, `-popup-backdrop`.
export function InfoHint({ accessibilityLabel, body, corner = false, testID, title }: { accessibilityLabel: string; body: string; corner?: boolean; testID: string; title: string }) {
  const colors = useColors();
  const [open, setOpen] = useState(false);

  return (
    <>
      <Pressable accessibilityLabel={accessibilityLabel} accessibilityRole="button" className={`${corner ? "absolute right-3 top-3 " : ""}h-6 w-6 items-center justify-center`} hitSlop={10} onPress={() => setOpen(true)} testID={`${testID}-info`}>
        <Info color={colors.neutral[500]} size={14} />
      </Pressable>
      <InfoPopup body={body} onClose={() => setOpen(false)} testID={`${testID}-popup`} title={title} visible={open} />
    </>
  );
}
