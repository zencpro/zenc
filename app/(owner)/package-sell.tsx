import { useQuery } from "@tanstack/react-query";
import { useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { View } from "react-native";

import { EmptyState } from "../../src/components/domain/EmptyState";
import { ErrorRetry } from "../../src/components/domain/ErrorRetry";
import { ScreenHeader } from "../../src/components/domain/ScreenHeader";
import { SkeletonBlock } from "../../src/components/domain/SkeletonLoader";
import { Screen } from "../../src/components/ui/Screen";
import { findCustomersByName, listOwnerCustomers, ownerFindOrCreateCustomer } from "../../src/features/customers/api";
import { listPackages } from "../../src/features/packages/api";
import { PackageSellFlow, type SellCustomer } from "../../src/features/packages/PackageSellFlow";
import { useOwnerBookingChoices } from "../../src/features/packages/use-booking-choices";
import { useOwnerShopId } from "../../src/features/shops/use-owner-shop-id";
import { errorMessage } from "../../src/i18n/errors";
import { useBack } from "../../src/lib/navigation/use-back";
import { useSupabaseSession } from "../../src/providers/AppProviders";

export default function OwnerPackageSellScreen() {
  const { customerId: raw } = useLocalSearchParams<{ customerId?: string }>();
  const customerId = typeof raw === "string" && raw.trim() !== "" ? raw.trim() : undefined;

  return <OwnerPackageSellBody customerId={customerId} key={customerId ?? ""} />;
}

function OwnerPackageSellBody({ customerId }: { customerId?: string }) {
  const { t } = useTranslation();
  const back = useBack();
  const { supabase } = useSupabaseSession();
  const shop = useOwnerShopId();
  const shopId = shop.data ?? null;
  const catalogue = useQuery({ enabled: shopId !== null, queryFn: () => listPackages(supabase, shopId ?? ""), queryKey: ["owner-packages", shopId] });
  const customers = useQuery({ enabled: shopId !== null && customerId !== undefined, queryFn: () => listOwnerCustomers(supabase, shopId ?? ""), queryKey: ["owner-customers", shopId] });
  const { choices, error: choicesError, isLoading: choicesLoading } = useOwnerBookingChoices();
  const [locked, setLocked] = useState<SellCustomer | undefined>(undefined);
  const found = customerId ? customers.data?.find((candidate) => candidate.id === customerId && candidate.active && !candidate.anonymizedAt) : undefined;
  useEffect(() => {
    if (!locked && found) setLocked({ email: found.email, fullName: found.fullName, id: found.id });
  }, [found, locked]);
  const fixedCustomer = locked ?? (found ? { email: found.email, fullName: found.fullName, id: found.id } : undefined);

  if (customerId && !fixedCustomer) {
    return (
      <Screen className="flex-1 bg-canvas" edges={["top", "left", "right"]}>
        <View className="items-center p-5">
          <View className="w-full max-w-[420px] gap-4">
            <ScreenHeader backLabel={t("common.back")} onBack={back} title={t("owner.packages.sellTitles.package")} />
            {shop.isLoading || customers.isLoading ? (
              <View testID="package-sell-loading">
                <SkeletonBlock height={96} width={320} />
              </View>
            ) : shop.error || customers.error ? (
              <ErrorRetry
                message={errorMessage(shop.error ?? customers.error, t, t("owner.packages.sellError"))}
                onRetry={() => {
                  if (shop.error) void shop.refetch();
                  else void customers.refetch();
                }}
                testID="package-sell-retry"
              />
            ) : shop.data === null ? (
              <EmptyState title={t("common.noShop")} />
            ) : customers.data ? (
              <EmptyState testID="package-sell-customer-not-found" title={t("customers.notFound")} />
            ) : null}
          </View>
        </View>
      </Screen>
    );
  }

  return (
    <PackageSellFlow
      choices={choices}
      createCustomer={async (input) => {
        const created = await ownerFindOrCreateCustomer(supabase, { ...input, shopId: shopId ?? "" });

        return { id: created.id, name: created.fullName };
      }}
      detailPath="/package-detail"
      error={shop.error ?? catalogue.error ?? choicesError}
      findCustomersByName={(name) => findCustomersByName(supabase, name)}
      fixedCustomer={fixedCustomer}
      loading={shop.isLoading || catalogue.isLoading || choicesLoading}
      shopId={shopId ?? undefined}
      packages={(catalogue.data ?? []).filter((pkg) => pkg.active)}
    />
  );
}
