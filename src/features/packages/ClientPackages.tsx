import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";

import { Button } from "../../components/ui/Button";
import { useMyShop } from "../shops/my-shop";
import { useSupabaseSession } from "../../providers/AppProviders";
import { listCustomerPackages } from "./api";
import { SoldPackageCard } from "./SoldPackageCard";

// The professional's view of a client's packages (client screen): the packages with their progress and the paid state (read only), a way to
// open each one ("Agendar próximo" is there) and "Vender pacote". The professional never marks paid or ends a package.
export function ClientPackages({ customerId }: { customerId: string }) {
  const { t } = useTranslation();
  const router = useRouter();
  const { supabase } = useSupabaseSession();
  const shop = useMyShop();
  const shopId = shop.data?.shopId ?? null;
  const packages = useQuery({ enabled: shopId !== null, queryFn: () => listCustomerPackages(supabase, { customerId, shopId: shopId ?? "" }), queryKey: ["client-packages", shopId, customerId] });

  return (
    <View className="gap-3" testID="client-packages">
      <Text accessibilityRole="header" className="text-lg font-display-semibold text-ink">{t("packages.clientTitle")}</Text>
      {packages.data && packages.data.length === 0 ? <Text className="text-sm font-sans text-neutral-600">{t("packages.clientEmpty")}</Text> : null}
      {(packages.data ?? []).map((sold) => (
        <SoldPackageCard key={sold.id} onPress={() => router.push({ params: { id: sold.id }, pathname: "/professional-package-detail" })} sold={sold} />
      ))}
      <Button label={t("owner.packages.sell")} onPress={() => router.push({ params: { customerId }, pathname: "/professional-package-sell" })} testID="client-sell-package" />
    </View>
  );
}
