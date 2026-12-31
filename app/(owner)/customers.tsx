import { useQuery } from "@tanstack/react-query";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, Text, View } from "react-native";

import { Avatar } from "../../src/components/domain/Avatar";
import { BandScreen } from "../../src/components/domain/BandScreen";
import { EmptyState } from "../../src/components/domain/EmptyState";
import { ErrorRetry } from "../../src/components/domain/ErrorRetry";
import { ScreenHeader } from "../../src/components/domain/ScreenHeader";
import { SkeletonBlock } from "../../src/components/domain/SkeletonLoader";
import { Toast } from "../../src/components/domain/Toast";
import { Card } from "../../src/components/ui/Card";
import { FabAdd } from "../../src/components/ui/FabAdd";
import { SearchInput } from "../../src/components/ui/SearchInput";
import { RefreshableScrollView } from "../../src/components/ui/RefreshableScrollView";
import { formatPhone } from "../../src/features/account/phone";
import { listOwnerCustomers } from "../../src/features/customers/api";
import { prefillFrom } from "../../src/features/customers/contact";
import { matchesCustomerQuery } from "../../src/features/customers/match-customer";
import { setNewCustomerPrefill } from "../../src/features/customers/new-customer-prefill";
import type { Customer } from "../../src/features/customers/types";
import { useOwnerShopId } from "../../src/features/shops/use-owner-shop-id";
import { errorMessage } from "../../src/i18n/errors";
import { useBack } from "../../src/lib/navigation/use-back";
import { useSupabaseSession } from "../../src/providers/AppProviders";
import { useRefreshAll } from "../../src/lib/use-refresh";

export default function OwnerCustomersScreen() {
  const { t } = useTranslation();
  const pull = useRefreshAll();
  const router = useRouter();
  const back = useBack();
  const { session, supabase } = useSupabaseSession();
  const userId = session?.user.id ?? null;
  const shop = useOwnerShopId();
  const shopId = shop.data ?? null;
  const { saved } = useLocalSearchParams<{ saved?: string }>();
  const [feedback, setFeedback] = useState<{ message: string; variant: "error" | "success" } | null>(null);
  const [search, setSearch] = useState("");

  useEffect(() => {
    if (!saved) return;
    setFeedback({ message: t("owner.customers.saved"), variant: "success" });
    router.setParams({ saved: undefined });
  }, [saved]);

  const customers = useQuery({
    enabled: shopId !== null,
    queryFn: () => listOwnerCustomers(supabase, shopId ?? ""),
    queryKey: ["owner-customers", shopId],
  });

  const loading = shop.isLoading || customers.isLoading;
  const loadError = shop.error ?? customers.error;
  const visible = useMemo(
    () => (customers.data ?? []).filter((customer: Customer) => !userId || customer.userId !== userId),
    [customers.data, userId],
  );
  const shown = useMemo(
    () => visible.filter((customer: Customer) => matchesCustomerQuery(customer, search)),
    [visible, search],
  );
  const ready = !loading && !loadError && shop.data !== null && customers.data !== undefined;
  const isEmpty = ready && visible.length === 0;
  const noMatch = ready && visible.length > 0 && search.trim() !== "" && shown.length === 0;

  const badge = (customer: Customer) => {
    if (customer.anonymizedAt) return ` ${t("customers.removed")}`;
    return customer.active ? "" : ` ${t("common.archived")}`;
  };

  return (
    <BandScreen left="back" onBack={back}>
      <RefreshableScrollView className="flex-1" contentContainerStyle={{ paddingBottom: 96 }} keyboardShouldPersistTaps="handled" onRefresh={pull.onRefresh} refreshing={pull.refreshing}>
        <View className="items-center p-5">
          <View className="w-full max-w-[420px] gap-4">
            <ScreenHeader title={t("customers.title")} />
            <SearchInput label={t("customers.searchLabel")} onChangeText={setSearch} placeholder={t("common.searchPeople")} testID="customer-search" value={search} />
            {loading ? <SkeletonBlock height={96} width={320} /> : null}
            {loadError ? (
              <ErrorRetry
                message={errorMessage(loadError, t, t("owner.customers.loadError"))}
                onRetry={() => {
                  if (shop.error) void shop.refetch();
                  else void customers.refetch();
                }}
                testID="customers-retry"
              />
            ) : null}
            {shop.data === null ? <EmptyState title={t("common.noShop")} /> : null}
            {isEmpty ? <EmptyState testID="customers-empty" title={t("customers.empty")} /> : null}
            {noMatch ? <EmptyState testID="customer-search-empty" title={t("common.noCustomerMatch")} /> : null}

            {shown.map((customer: Customer) => (
              <Pressable
                accessibilityRole="button"
                key={customer.id}
                onPress={() => router.push({ params: { id: customer.id }, pathname: "/customer-detail" })}
                testID={`owner-customer-${customer.id}`}
              >
                <Card variant="outlined">
                  <View className="flex-row items-center gap-3">
                    <Avatar name={customer.fullName} size={44} />
                    <View className="flex-1 gap-0.5">
                      <Text className="text-base font-sans-semibold text-ink">{customer.fullName}{badge(customer)}</Text>
                      <Text className="text-sm font-sans text-neutral-600">{customer.email ?? t("owner.customers.noEmail")} · {customer.phone ? formatPhone(customer.phone) : t("owner.customers.noPhone")}</Text>
                    </View>
                  </View>
                </Card>
              </Pressable>
            ))}
            <Toast message={feedback?.message ?? ""} onDismiss={() => setFeedback(null)} variant={feedback?.variant ?? "info"} visible={feedback !== null} />
          </View>
        </View>
      </RefreshableScrollView>
      <FabAdd
        label={t("customers.add")}
        onPress={() => {
          setNewCustomerPrefill(search.trim() ? prefillFrom(search) : null);
          router.push("/customer-form");
        }}
      />
    </BandScreen>
  );
}
