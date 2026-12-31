import type { PropsWithChildren } from "react";
import { useTranslation } from "react-i18next";
import { ScrollView, Text, View } from "react-native";

import { ScreenHeader } from "../../components/domain/ScreenHeader";
import { ShopContactButtons, ShopInfoCard } from "../../components/domain/ShopInfoCard";
import { TabScreen } from "../../components/domain/TabScreen";
import { Screen } from "../../components/ui/Screen";
import { useBack } from "../../lib/navigation/use-back";
import { useCurrentShop } from "./CurrentShopProvider";
import { useShopInfo } from "./use-shop-info";

// The business turned customer self-booking off: the customer's booking controls give way to this. The server refuses them too.
export function useSelfBookingOff() {
  return useCurrentShop().shop?.selfBooking === false;
}

// `business`: the item's own, when it is not the business of the address.
export function SelfBookingOffNotice({ business }: { business?: { phone: string | null; whatsapp: string | null } }) {
  const { t } = useTranslation();
  const current = useCurrentShop().shop;
  const shop = business ?? current;

  return (
    <View className="gap-3 rounded-[20px] border border-neutral-200 bg-surface p-4" testID="self-booking-off">
      <Text className="text-base font-sans-semibold text-ink">{t("shop.bookedByBusiness")}</Text>
      {shop ? <ShopContactButtons phone={shop.phone} whatsapp={shop.whatsapp} /> : null}
    </View>
  );
}

// For the screens that only exist to book or move something (they are reachable by old links).
export function SelfBookingGate({ children, tab = false }: PropsWithChildren<{ tab?: boolean }>) {
  const { t } = useTranslation();
  const back = useBack();

  if (!useSelfBookingOff()) return <>{children}</>;

  if (tab) {
    return (
      <TabScreen>
        <ScrollView className="flex-1">
          <View className="items-center p-5">
            <View className="w-full max-w-[420px] gap-4">
              <Text accessibilityRole="header" className="text-3xl leading-[44px] font-display-bold text-ink">{t("tabs.book")}</Text>
              <SelfBookingOffNotice />
            </View>
          </View>
        </ScrollView>
      </TabScreen>
    );
  }

  return (
    <Screen className="flex-1 bg-canvas" edges={["top", "left", "right"]}>
      <ScrollView className="flex-1">
        <View className="items-center p-5">
          <View className="w-full max-w-[420px] gap-4">
            <ScreenHeader backLabel={t("common.back")} onBack={back} title={t("tabs.book")} />
            <SelfBookingOffNotice />
          </View>
        </View>
      </ScrollView>
    </Screen>
  );
}

// The link/QR page is the sign-in screen: a visitor also gets who books and the business itself.
export function SelfBookingOffBusiness() {
  const { hours, shop } = useShopInfo();

  return (
    <View className="gap-3">
      <SelfBookingOffNotice />
      {shop ? <ShopInfoCard hideContact hours={hours} shop={shop} /> : null}
    </View>
  );
}
