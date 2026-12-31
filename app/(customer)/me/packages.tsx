import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";

import { EmptyState } from "../../../src/components/domain/EmptyState";
import { ErrorRetry } from "../../../src/components/domain/ErrorRetry";
import { ScreenHeader } from "../../../src/components/domain/ScreenHeader";
import { SkeletonBlock } from "../../../src/components/domain/SkeletonLoader";
import { Toast } from "../../../src/components/domain/Toast";
import { RefreshableScrollView } from "../../../src/components/ui/RefreshableScrollView";
import { Screen } from "../../../src/components/ui/Screen";
import { PackageCard } from "../../../src/features/packages/PackageCard";
import { SoldPackageCard } from "../../../src/features/packages/SoldPackageCard";
import { isCurrentPackage } from "../../../src/features/packages/customer/summary";
import { useActivePackages, useMyPackages } from "../../../src/features/packages/customer/use-my-packages";
import { useCurrentShop } from "../../../src/features/shops/CurrentShopProvider";
import { SelfBookingOffNotice, useSelfBookingOff } from "../../../src/features/shops/SelfBookingOff";
import { errorMessage } from "../../../src/i18n/errors";
import { useBack } from "../../../src/lib/navigation/use-back";
import { useRefreshAll } from "../../../src/lib/use-refresh";

// Customer > Pacotes: the business's active catalogue (request one) and "Meus pacotes" (current first, then the history). No payment information.
export default function CustomerPackagesScreen() {
  const { t } = useTranslation();
  const back = useBack();
  const router = useRouter();
  const { requested } = useLocalSearchParams<{ requested?: string }>();
  const [showRequested, setShowRequested] = useState(false);

  useEffect(() => {
    if (!requested) return;
    setShowRequested(true);
    router.setParams({ requested: undefined });
  }, [requested]);
  const shopId = useCurrentShop().shop?.id ?? "";
  const offers = useActivePackages();
  const mine = useMyPackages();
  const refresh = useRefreshAll();
  const current = (mine.data ?? []).filter(isCurrentPackage);
  const history = (mine.data ?? []).filter((sold) => !isCurrentPackage(sold));
  const bookingOff = useSelfBookingOff();
  const open = (id: string) => router.push(`/me/package?id=${id}` as never);

  return (
    <Screen className="flex-1 bg-canvas" edges={["top", "left", "right"]}>
      <RefreshableScrollView className="flex-1" contentContainerStyle={{ paddingBottom: 24 }} onRefresh={refresh.onRefresh} refreshing={refresh.refreshing}>
        <View className="items-center p-5">
          <View className="w-full max-w-[420px] gap-4">
            <ScreenHeader backLabel={t("common.back")} onBack={back} title={t("packages.customer.title")} />

            {shopId ? (
              <>
                {offers.error && !offers.data ? null : <Text accessibilityRole="header" className="text-xl font-display-semibold text-ink">{t("packages.customer.offers")}</Text>}
                {offers.isLoading ? <SkeletonBlock height={120} width={320} /> : null}
                {offers.error ? <ErrorRetry message={errorMessage(offers.error, t, t("packages.customer.loadError"))} onRetry={() => void offers.refetch()} testID="packages-offers-retry" /> : null}
                {!offers.error && offers.data?.length === 0 ? <EmptyState title={t("packages.customer.emptyCatalogue")} /> : null}
                {bookingOff ? <SelfBookingOffNotice /> : null}
                {offers.data?.map((pkg) => <PackageCard key={pkg.id} onRequest={bookingOff ? undefined : () => router.push(`/me/package-request?packageId=${pkg.id}` as never)} pkg={pkg} />)}
              </>
            ) : null}

            {mine.error && !mine.data ? null : <Text accessibilityRole="header" className="pt-2 text-xl font-display-semibold text-ink">{t("packages.customer.mine")}</Text>}
            {mine.isLoading ? <SkeletonBlock height={96} width={320} /> : null}
            {mine.error ? <ErrorRetry message={errorMessage(mine.error, t, t("packages.customer.loadError"))} onRetry={() => void mine.refetch()} testID="packages-mine-retry" /> : null}
            {!mine.error && mine.data?.length === 0 ? <EmptyState title={t("packages.customer.emptyMine")} /> : null}
            {current.map((sold) => <SoldPackageCard key={sold.id} onPress={() => open(sold.id)} showCustomer={false} showPayment={false} sold={sold} />)}
            {history.length > 0 ? (
              <>
                <Text accessibilityRole="header" className="pt-2 text-lg font-display-semibold text-ink">{t("packages.customer.history")}</Text>
                {history.map((sold) => <SoldPackageCard key={sold.id} onPress={() => open(sold.id)} showCustomer={false} showPayment={false} sold={sold} />)}
              </>
            ) : null}
            <Toast message={t("packages.customer.requested")} onDismiss={() => setShowRequested(false)} variant="success" visible={showRequested} />
          </View>
        </View>
      </RefreshableScrollView>
    </Screen>
  );
}
