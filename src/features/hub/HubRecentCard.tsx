import { Image, Pressable, Text, View } from "react-native";

import { useSupabaseSession } from "../../providers/AppProviders";
import { shopPhotoUrl } from "../shops/shop-photos";
import type { HubShop } from "./types";

export function HubRecentCard({ onPress, shop, testID }: { onPress: () => void; shop: HubShop; testID?: string }) {
  const { supabase } = useSupabaseSession();
  const photoUrl = shopPhotoUrl(supabase, shop.thumbPath);

  return (
    <Pressable accessibilityRole="button" className="w-[116px] gap-1.5" onPress={onPress} testID={testID ?? `hub-recent-${shop.slug}`}>
      <View className="h-[72px] w-full overflow-hidden rounded-2xl bg-neutral-100">
        {photoUrl ? <Image resizeMode="cover" source={{ uri: photoUrl }} style={{ height: "100%", width: "100%" }} /> : null}
      </View>
      <Text className="text-xs font-sans-medium text-ink" numberOfLines={1}>{shop.name}</Text>
    </Pressable>
  );
}
