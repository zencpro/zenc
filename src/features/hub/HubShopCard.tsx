import { MapPin } from "lucide-react-native";
import { useTranslation } from "react-i18next";
import { Image, Pressable, Text, View } from "react-native";

import { useColors } from "../../lib/design/theme/ThemeProvider";
import { useSupabaseSession } from "../../providers/AppProviders";
import { SHOP_CATEGORIES } from "../directory/categories";
import { shopPhotoUrl } from "../shops/shop-photos";
import type { HubShop } from "./types";

type Props = {
  horizontal?: boolean;
  matchLine?: string;
  onPress: () => void;
  shop: HubShop;
  testID?: string;
};

export function HubShopCard({ horizontal = false, matchLine, onPress, shop, testID }: Props) {
  const { t } = useTranslation();
  const colors = useColors();
  const { supabase } = useSupabaseSession();
  const photoUrl = shopPhotoUrl(supabase, shop.thumbPath);
  const categoryLabels = SHOP_CATEGORIES.filter((cat) => shop.categories.includes(cat.key))
    .map((cat) => t(`directory.categories.${cat.key}`))
    .join(" · ");
  const place = [shop.district, shop.city || shop.state].filter(Boolean).join(", ");

  if (horizontal) {
    return (
      <Pressable
        accessibilityRole="button"
        className="flex-row items-center gap-3 rounded-[20px] border border-neutral-200 bg-surface p-3"
        onPress={onPress}
        testID={testID ?? `hub-shop-${shop.slug}`}
      >
        <View className="h-20 w-24 overflow-hidden rounded-xl bg-neutral-100">
          {photoUrl ? <Image resizeMode="cover" source={{ uri: photoUrl }} style={{ height: "100%", width: "100%" }} /> : null}
        </View>
        <View className="flex-1 gap-0.5">
          <Text className="text-base font-sans-semibold text-ink" numberOfLines={1}>{shop.name}</Text>
          {categoryLabels ? <Text className="text-xs font-sans text-neutral-600" numberOfLines={1}>{categoryLabels}</Text> : null}
          {place ? (
            <View className="flex-row items-center gap-1">
              <MapPin color={colors.neutral[500]} size={12} />
              <Text className="text-xs font-sans text-neutral-500" numberOfLines={1}>{place}</Text>
            </View>
          ) : null}
          {matchLine ? <Text className="pt-0.5 text-xs font-sans-semibold text-primary-700" numberOfLines={2}>{matchLine}</Text> : null}
        </View>
      </Pressable>
    );
  }

  return (
    <Pressable
      accessibilityRole="button"
      className="flex-1 overflow-hidden rounded-[20px] border border-neutral-200 bg-surface"
      onPress={onPress}
      testID={testID ?? `hub-shop-${shop.slug}`}
    >
      <View className="aspect-video w-full bg-neutral-100">
        {photoUrl ? <Image resizeMode="cover" source={{ uri: photoUrl }} style={{ height: "100%", width: "100%" }} /> : null}
      </View>
      <View className="gap-1 p-4">
        <Text className="text-base font-sans-semibold text-ink" numberOfLines={1}>{shop.name}</Text>
        {categoryLabels ? <Text className="text-sm font-sans text-neutral-600" numberOfLines={1}>{categoryLabels}</Text> : null}
        {place ? (
          <View className="flex-row items-center gap-1">
            <MapPin color={colors.neutral[500]} size={13} />
            <Text className="text-xs font-sans text-neutral-500" numberOfLines={1}>{place}</Text>
          </View>
        ) : null}
      </View>
    </Pressable>
  );
}
