import { BriefcaseBusiness, ChevronRight } from "lucide-react-native";
import { useTranslation } from "react-i18next";
import { Linking, Platform, Pressable, Text, View } from "react-native";

import { useColors } from "../../lib/design/theme/ThemeProvider";
import { shopBaseDomain } from "../shops/host";
import type { MyWorkPlace } from "../shops/my-shop";
import { shopUrl } from "../shops/resolve-slug";

type Props = {
  onPress?: () => void;
  testID?: string;
  workPlace: MyWorkPlace;
};

export function MyWorkCard({ onPress, testID = "hub-my-work", workPlace }: Props) {
  const { t } = useTranslation();
  const colors = useColors();

  const openPanel = () => {
    if (onPress) {
      onPress();
      return;
    }
    const baseDomain = shopBaseDomain();
    const url =
      Platform.OS === "web" && typeof window !== "undefined"
        ? shopUrl(workPlace.slug, baseDomain, window.location)
        : `https://${workPlace.slug}.${baseDomain}/`;

    if (Platform.OS === "web" && typeof window !== "undefined") window.location.assign(url);
    else void Linking.openURL(url);
  };

  return (
    <Pressable
      accessibilityHint={t("hub.myWork.openPanel")}
      accessibilityRole={onPress ? "button" : "link"}
      className="min-h-[56px] flex-row items-center gap-3 rounded-[20px] border border-neutral-200 bg-surface px-4 py-3"
      onPress={openPanel}
      testID={testID}
    >
      <BriefcaseBusiness color={colors.primary[600]} size={22} />
      <View className="flex-1 gap-0.5">
        <Text className="text-base font-sans-medium text-ink">{t("hub.myWork.title")}</Text>
        <Text className="text-xs font-sans text-neutral-600" numberOfLines={1}>{workPlace.shopName}</Text>
        <Text className="text-xs font-sans-medium uppercase text-primary-600">{t(`owner.roles.${workPlace.role}`)}</Text>
      </View>
      <ChevronRight color={colors.neutral[400]} size={20} />
    </Pressable>
  );
}
