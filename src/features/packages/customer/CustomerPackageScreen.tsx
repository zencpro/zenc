import { useQuery } from "@tanstack/react-query";
import { useLocalSearchParams } from "expo-router";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";

import { EmptyState } from "../../../components/domain/EmptyState";
import { ScreenHeader } from "../../../components/domain/ScreenHeader";
import { SkeletonBlock } from "../../../components/domain/SkeletonLoader";
import { Screen } from "../../../components/ui/Screen";
import { RefreshableScrollView } from "../../../components/ui/RefreshableScrollView";
import { errorMessage } from "../../../i18n/errors";
import { RefuseItem } from "../../account/RefuseItem";
import { BusinessContact } from "../../shops/BusinessContact";
import { useCurrentShop } from "../../shops/CurrentShopProvider";
import { useOpenOnBusiness } from "../../shops/open-on-business";
import { SelfBookingOffNotice, useSelfBookingOff } from "../../shops/SelfBookingOff";
import { useBack } from "../../../lib/navigation/use-back";
import { useRefreshAll } from "../../../lib/use-refresh";
import { useSupabaseSession } from "../../../providers/AppProviders";
import { getCustomerPackage } from "../api";
import { PackageDetail } from "../PackageDetail";

// My package: progress per item, its appointments, the validity, and "Marcar" on every item that still has something open. No payment information.
export function CustomerPackageScreen() {
  const { t } = useTranslation();
  const back = useBack();
  const openOn = useOpenOnBusiness();
  const current = useCurrentShop().shop?.slug;
  const pull = useRefreshAll();
  const { supabase } = useSupabaseSession();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const offHere = useSelfBookingOff();
  const detail = useQuery({ enabled: Boolean(id), queryFn: () => getCustomerPackage(supabase, id ?? ""), queryKey: ["package-detail", id] });
  // Booking follows the package's business; whether it books online is answered on its own address.
  const business = detail.data?.shopSlug;
  const bookingOff = offHere && (!business || business === current);

  return (
    <Screen className="flex-1 bg-canvas" edges={["top", "left", "right"]}>
      <RefreshableScrollView className="flex-1" contentContainerStyle={{ paddingBottom: 48 }} onRefresh={pull.onRefresh} refreshing={pull.refreshing}>
        <View className="items-center p-5">
          <View className="w-full max-w-[420px] gap-4">
            <ScreenHeader backLabel={t("common.back")} onBack={back} title={t("packages.customer.package")} />
            {detail.isLoading ? <SkeletonBlock height={120} width={320} /> : null}
            {detail.error ? <EmptyState title={errorMessage(detail.error, t, t("owner.packages.notFound"))} /> : null}
            {bookingOff && detail.data?.status === "active" ? <SelfBookingOffNotice /> : null}
            {detail.data?.shopName ? <Text className="text-base font-sans-semibold text-ink">{detail.data.shopName}</Text> : null}
            {detail.data?.locked && detail.data.status === "active" && detail.data.shopContact ? <BusinessContact contact={detail.data.shopContact} /> : null}
            {detail.data ? <PackageDetail detail={detail.data} onBookItem={bookingOff || detail.data.locked ? undefined : (item) => openOn(business, `/me/package-book?id=${detail.data.id}&serviceId=${item.serviceId}`)} role="customer" /> : null}
            {detail.data?.refusable ? <RefuseItem onDone={back} packageId={detail.data.id} /> : null}
          </View>
        </View>
      </RefreshableScrollView>
    </Screen>
  );
}
