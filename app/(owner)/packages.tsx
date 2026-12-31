import { useQuery } from "@tanstack/react-query";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { View } from "react-native";

import { ErrorRetry } from "../../src/components/domain/ErrorRetry";
import { EmptyState } from "../../src/components/domain/EmptyState";
import { ScreenHeader } from "../../src/components/domain/ScreenHeader";
import { SkeletonBlock } from "../../src/components/domain/SkeletonLoader";
import { Toast } from "../../src/components/domain/Toast";
import { Button } from "../../src/components/ui/Button";
import { FabAdd } from "../../src/components/ui/FabAdd";
import { Screen } from "../../src/components/ui/Screen";
import { RefreshableScrollView } from "../../src/components/ui/RefreshableScrollView";
import { listCustomerPackages, listPackages } from "../../src/features/packages/api";
import { PackageCard } from "../../src/features/packages/PackageCard";
import { STATUS_FILTERS } from "../../src/features/packages/rules";
import { SoldPackageCard } from "../../src/features/packages/SoldPackageCard";
import type { PackageStatus } from "../../src/features/packages/types";
import { useOwnerShopId } from "../../src/features/shops/use-owner-shop-id";
import { errorMessage } from "../../src/i18n/errors";
import { useBack } from "../../src/lib/navigation/use-back";
import { useRefreshAll } from "../../src/lib/use-refresh";
import { useSupabaseSession } from "../../src/providers/AppProviders";

type Tab = "catalogue" | "sold";

// Manage > Pacotes: the catalogue the owner defines and the packages already sold (filter by status).
export default function PackagesScreen() {
  const { t } = useTranslation();
  const pull = useRefreshAll();
  const router = useRouter();
  const back = useBack();
  const { supabase } = useSupabaseSession();
  const shop = useOwnerShopId();
  const shopId = shop.data ?? null;
  const [tab, setTab] = useState<Tab>("catalogue");
  const [status, setStatus] = useState<PackageStatus | null>(null);
  const { saved } = useLocalSearchParams<{ saved?: string }>();
  const [feedback, setFeedback] = useState<{ message: string; variant: "error" | "success" } | null>(null);

  useEffect(() => {
    if (!saved) return;
    setFeedback({ message: t("owner.packages.saved"), variant: "success" });
    router.setParams({ saved: undefined });
  }, [saved]);
  const packages = useQuery({ enabled: shopId !== null && tab === "catalogue", queryFn: () => listPackages(supabase, shopId ?? ""), queryKey: ["owner-packages", shopId] });
  const sold = useQuery({ enabled: shopId !== null && tab === "sold", queryFn: () => listCustomerPackages(supabase, { shopId: shopId ?? "", status: status ?? undefined }), queryKey: ["owner-sold-packages", shopId, status] });
  const current = tab === "catalogue" ? packages : sold;
  const loading = shop.isLoading || current.isLoading;
  const loadError = shop.error ?? current.error;

  return (
    <Screen className="flex-1 bg-canvas" edges={["top", "left", "right"]}>
      <RefreshableScrollView className="flex-1" contentContainerStyle={{ paddingBottom: 96 }} onRefresh={pull.onRefresh} refreshing={pull.refreshing}>
        <View className="items-center p-5">
          <View className="w-full max-w-[420px] gap-4">
            <ScreenHeader backLabel={t("common.back")} onBack={back} title={t("owner.packages.title")} />
            <View className="flex-row gap-2">
              <Button label={t("owner.packages.tabCatalogue")} onPress={() => setTab("catalogue")} size="sm" testID="packages-tab-catalogue" variant={tab === "catalogue" ? "dark" : "outline"} />
              <Button label={t("owner.packages.tabSold")} onPress={() => setTab("sold")} size="sm" testID="packages-tab-sold" variant={tab === "sold" ? "dark" : "outline"} />
            </View>
            {tab === "sold" ? (
              <View className="flex-row flex-wrap gap-2" testID="sold-filters">
                {STATUS_FILTERS.map((value) => (
                  <Button key={value ?? "all"} label={value === null ? t("owner.packages.filterAll") : t(`packages.status.${value}`)} onPress={() => setStatus(value)} size="sm" testID={`sold-filter-${value ?? "all"}`} variant={status === value ? "dark" : "outline"} />
                ))}
              </View>
            ) : null}
            {loading ? <SkeletonBlock height={96} width={320} /> : null}
            {loadError ? <ErrorRetry message={errorMessage(loadError, t, t("packages.customer.loadError"))} testID="packages-retry" /> : null}
            {tab === "catalogue" && packages.data && packages.data.length === 0 ? <EmptyState title={t("owner.packages.empty")} /> : null}
            {tab === "catalogue" ? (packages.data ?? []).map((pkg) => <PackageCard key={pkg.id} onEdit={() => router.push({ params: { id: pkg.id }, pathname: "/package-form" })} pkg={pkg} />) : null}
            {tab === "sold" && sold.data && sold.data.length === 0 ? <EmptyState title={t("owner.packages.soldEmpty")} /> : null}
            {tab === "sold" ? (sold.data ?? []).map((item) => <SoldPackageCard key={item.id} onPress={() => router.push({ params: { id: item.id }, pathname: "/package-detail" })} sold={item} />) : null}
            <Toast message={feedback?.message ?? ""} onDismiss={() => setFeedback(null)} variant={feedback?.variant ?? "info"} visible={feedback !== null} />
          </View>
        </View>
      </RefreshableScrollView>
      <FabAdd label={tab === "catalogue" ? t("owner.packages.add") : t("owner.packages.sell")} onPress={() => router.push(tab === "catalogue" ? "/package-form" : "/package-sell")} testID={tab === "catalogue" ? "packages-add" : "packages-sell"} />
    </Screen>
  );
}
