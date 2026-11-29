import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useTranslation } from "react-i18next";
import { ScrollView, Text, View } from "react-native";

import { EmptyState } from "../../src/components/domain/EmptyState";
import { ScreenHeader } from "../../src/components/domain/ScreenHeader";
import { SkeletonBlock } from "../../src/components/domain/SkeletonLoader";
import { FabAdd } from "../../src/components/ui/FabAdd";
import { Screen } from "../../src/components/ui/Screen";
import { listPackages } from "../../src/features/packages/api";
import { PackageCard } from "../../src/features/packages/PackageCard";
import { useOwnerShopId } from "../../src/features/shops/use-owner-shop-id";
import { errorMessage } from "../../src/i18n/errors";
import { useBack } from "../../src/lib/navigation/use-back";
import { pullToRefresh, useRefreshAll } from "../../src/lib/use-refresh";
import { useSupabaseSession } from "../../src/providers/AppProviders";

export default function PackagesScreen() {
  const { t } = useTranslation();
  const pull = useRefreshAll();
  const router = useRouter();
  const back = useBack();
  const { supabase } = useSupabaseSession();
  const shop = useOwnerShopId();
  const shopId = shop.data ?? null;
  const packages = useQuery({ enabled: shopId !== null, queryFn: () => listPackages(supabase, shopId ?? ""), queryKey: ["owner-packages", shopId] });
  const loading = shop.isLoading || packages.isLoading;
  const loadError = shop.error ?? packages.error;

  return (
    <Screen className="flex-1 bg-canvas" edges={["top", "left", "right"]}>
      <ScrollView className="flex-1" contentContainerStyle={{ paddingBottom: 96 }} refreshControl={pullToRefresh(pull)}>
        <View className="items-center p-5">
          <View className="w-full max-w-[420px] gap-4">
            <ScreenHeader backLabel={t("common.back")} onBack={back} title={t("owner.packages.title")} />
            {loading ? <SkeletonBlock height={96} width={320} /> : null}
            {loadError ? <Text className="text-sm font-sans text-danger-500">{errorMessage(loadError, t, t("owner.packages.saveError"))}</Text> : null}
            {packages.data && packages.data.length === 0 ? <EmptyState title={t("owner.packages.empty")} /> : null}
            {(packages.data ?? []).map((pkg) => (
              <PackageCard key={pkg.id} onEdit={() => router.push({ params: { id: pkg.id }, pathname: "/package-form" })} pkg={pkg} />
            ))}
          </View>
        </View>
      </ScrollView>
      <FabAdd label={t("owner.packages.add")} onPress={() => router.push("/package-form")} testID="packages-add" />
    </Screen>
  );
}
