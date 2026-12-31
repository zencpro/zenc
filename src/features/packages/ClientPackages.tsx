import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";

import { Button } from "../../components/ui/Button";
import { useMyWorkPlace } from "../shops/my-shop";
import { useSupabaseSession } from "../../providers/AppProviders";
import { listCustomerPackages } from "./api";
import { SoldPackageCard } from "./SoldPackageCard";

// A customer's packages on their record: progress and paid state (read only), links to open each one, and optionally "Sell package".
export function ClientPackages({
  canSell = true,
  customerId,
  detailPath = "/professional-package-detail",
  sellPath = "/professional-package-sell",
}: {
  canSell?: boolean;
  customerId: string;
  detailPath?: string;
  sellPath?: string;
}) {
  const { t } = useTranslation();
  const router = useRouter();
  const { supabase } = useSupabaseSession();
  const shop = useMyWorkPlace();
  const shopId = shop.data?.shopId ?? null;
  const packages = useQuery({ enabled: shopId !== null, queryFn: () => listCustomerPackages(supabase, { customerId, shopId: shopId ?? "" }), queryKey: ["client-packages", shopId, customerId] });

  return (
    <View className="gap-3" testID="client-packages">
      <Text accessibilityRole="header" className="text-lg font-display-semibold text-ink">{t("packages.clientTitle")}</Text>
      {packages.data && packages.data.length === 0 ? <Text className="text-sm font-sans text-neutral-600">{t("packages.clientEmpty")}</Text> : null}
      {(packages.data ?? []).map((sold) => (
        <SoldPackageCard key={sold.id} onPress={() => router.push({ params: { id: sold.id }, pathname: detailPath } as never)} sold={sold} />
      ))}
      {canSell ? (
        <Button label={t("owner.packages.sell")} onPress={() => router.push({ params: { customerId }, pathname: sellPath } as never)} testID="client-sell-package" />
      ) : null}
    </View>
  );
}
