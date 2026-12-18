import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";

import { Button } from "../../components/ui/Button";
import type { HubMissing } from "./hub-missing";

// What the owner still needs for the hub (nothing is drawn when the switch is off: pass visible=false). Part 1 ships before the hub, so the
// wording never says the business is already on it.
export function HubMissingNotice({ missing, onComplete, visible }: { missing: HubMissing[]; onComplete?: () => void; visible: boolean }) {
  const { t } = useTranslation();

  if (!visible) return null;

  const items = missing.map((item) => t(`owner.shopProfile.missingItems.${item}`)).join(", ");

  return (
    <View className="gap-3 rounded-[20px] border border-accent bg-accent/10 p-4" testID="hub-missing-notice">
      <Text className="text-sm font-sans text-ink">{missing.length === 0 ? t("owner.shopProfile.ready") : t("owner.shopProfile.missing", { items })}</Text>
      {onComplete && missing.length > 0 ? <Button label={t("owner.shopProfile.complete")} onPress={onComplete} size="sm" testID="hub-missing-complete" variant="outline" /> : null}
    </View>
  );
}
