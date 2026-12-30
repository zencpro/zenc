import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { ScrollView, Text, View } from "react-native";

import { Avatar } from "../../src/components/domain/Avatar";
import { EmptyState } from "../../src/components/domain/EmptyState";
import { ErrorRetry } from "../../src/components/domain/ErrorRetry";
import { ScreenHeader } from "../../src/components/domain/ScreenHeader";
import { Toast } from "../../src/components/domain/Toast";
import { CategorySections } from "../../src/features/services/CategorySections";
import { CategoryTags } from "../../src/features/services/CategoryTags";
import { groupByCategory } from "../../src/features/services/group-by-category";
import { offeredBy } from "../../src/features/services/offered-by";
import { priceText } from "../../src/features/services/price-text";
import { SkeletonBlock } from "../../src/components/domain/SkeletonLoader";
import { Button } from "../../src/components/ui/Button";
import { Card } from "../../src/components/ui/Card";
import { FabAdd } from "../../src/components/ui/FabAdd";
import { Screen } from "../../src/components/ui/Screen";
import type { Service } from "../../src/features/services/types";
import { useOwnerServiceCatalog } from "../../src/features/services/use-owner-catalog";
import { useServiceCategories } from "../../src/features/services/use-service-categories";
import { errorMessage } from "../../src/i18n/errors";
import { useFromSetup } from "../../src/features/setup/from-setup";
import { useBack } from "../../src/lib/navigation/use-back";

export default function OwnerServicesScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const back = useBack();
  const { saved } = useLocalSearchParams<{ saved?: string }>();
  const [feedback, setFeedback] = useState<{ message: string; variant: "error" | "success" } | null>(null);
  const { carry } = useFromSetup();

  useEffect(() => {
    if (!saved) return;
    setFeedback({ message: t("owner.services.saved"), variant: "success" });
    router.setParams({ saved: undefined });
  }, [saved]);
  const { catalog, shop, shopId } = useOwnerServiceCatalog();
  const categories = useServiceCategories(shopId);
  const loading = shop.isLoading || catalog.isLoading;
  const loadError = shop.error ?? catalog.error;

  const doneBy = (service: Service) => {
    const people = offeredBy(service.id, catalog.data?.professionals ?? [], catalog.data?.professionalServices ?? []);

    if (people.length === 0) return <Text className="text-sm font-sans-semibold text-danger-500" testID={`service-no-one-${service.id}`}>{t("owner.services.noOne")}</Text>;

    return (
      <View className="flex-row items-center gap-2">
        <View className="flex-row gap-1">
          {people.map((person) => (
            <Avatar key={person.id} name={person.name} size={20} testID={`service-by-${service.id}-${person.id}`} uri={person.avatarUrl} />
          ))}
        </View>
        <Text className="flex-1 text-sm font-sans text-neutral-600">{t("owner.services.doneBy", { names: people.map((person) => person.name).join(", ") })}</Text>
      </View>
    );
  };

  return (
    <Screen className="flex-1 bg-canvas" edges={["top", "left", "right"]}>
      <ScrollView className="flex-1" contentContainerStyle={{ paddingBottom: 96 }}>
        <View className="items-center p-5">
          <View className="w-full max-w-[420px] gap-4">
            <ScreenHeader backLabel={t("common.back")} onBack={back} title={t("owner.services.title")} />
            {loading ? <SkeletonBlock height={96} width={320} /> : null}
            {loadError ? (
              <ErrorRetry
                message={errorMessage(loadError, t, t("owner.services.loadError"))}
                onRetry={() => {
                  if (shop.error) void shop.refetch();
                  if (catalog.error) void catalog.refetch();
                }}
                testID="services-retry"
              />
            ) : null}
            {!shop.error && shop.data === null ? <EmptyState title={t("common.noShop")} /> : null}
            {shop.data ? (
              <View className="flex-row">
                <Button label={t("owner.categories.button")} onPress={() => router.push("/service-categories")} size="sm" testID="services-categories" variant="outline" />
              </View>
            ) : null}
            {!loadError && shop.data !== null && catalog.data && catalog.data.services.length === 0 ? <EmptyState title={t("owner.services.empty")} /> : null}

            <CategorySections groups={groupByCategory(catalog.data?.services ?? [], (service) => service.id, categories.data ?? [], t("categories.other"))}>
              {(services) =>
                services.map((service) => (
                  <Card key={service.id} testID={`owner-service-${service.id}`} variant="outlined">
                    <View className="gap-3">
                      <View className="gap-1">
                        <Text className="text-base font-sans-semibold text-ink">
                          {service.name}{service.active ? "" : ` ${t("common.archived")}`}{service.isStandard ? ` · ${t("owner.services.standardBadge")}` : ""}
                        </Text>
                        <Text className="text-sm font-sans text-neutral-600" style={{ fontVariant: ["tabular-nums"] }}>{service.durationMinutes} min · {priceText(t, service.priceCents, service.priceOnRequest)}</Text>
                        <CategoryTags categories={categories.data ?? []} serviceId={service.id} />
                        {service.description ? <Text className="text-sm font-sans text-neutral-500">{service.description}</Text> : null}
                        {service.active ? doneBy(service) : null}
                      </View>
                      <View className="flex-row">
                        <Button label={t("common.edit")} onPress={() => router.push({ params: carry({ id: service.id }), pathname: "/service-form" })} size="sm" testID={`service-edit-${service.id}`} variant="outline" />
                      </View>
                    </View>
                  </Card>
                ))
              }
            </CategorySections>
            <Toast message={feedback?.message ?? ""} onDismiss={() => setFeedback(null)} variant={feedback?.variant ?? "info"} visible={feedback !== null} />
          </View>
        </View>
      </ScrollView>
      <FabAdd label={t("owner.services.add")} onPress={() => router.push({ params: carry({}), pathname: "/service-form" })} />
    </Screen>
  );
}
