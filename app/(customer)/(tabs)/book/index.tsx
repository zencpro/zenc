import { Redirect } from "expo-router";
import { View } from "react-native";

import { SkeletonBlock } from "../../../../src/components/domain/SkeletonLoader";
import { TabScreen } from "../../../../src/components/domain/TabScreen";
import { useCurrentShop } from "../../../../src/features/shops/CurrentShopProvider";

// Booking always starts at the shop of the current address.
export default function BookIndexScreen() {
  const { shop } = useCurrentShop();

  if (shop) return <Redirect href={`/book/professional?shopId=${encodeURIComponent(shop.id)}`} />;

  return (
    <TabScreen>
      <View className="flex-1 items-center gap-4 p-5">
        <SkeletonBlock height={60} width={320} />
      </View>
    </TabScreen>
  );
}
