import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ScrollView, Text, View } from "react-native";

import { EmptyState } from "../../../src/components/domain/EmptyState";
import { ErrorRetry } from "../../../src/components/domain/ErrorRetry";
import { priceText } from "../../../src/features/services/price-text";
import { ScreenHeader } from "../../../src/components/domain/ScreenHeader";
import { SkeletonBlock } from "../../../src/components/domain/SkeletonLoader";
import { Toast } from "../../../src/components/domain/Toast";
import { Card } from "../../../src/components/ui/Card";
import { Screen } from "../../../src/components/ui/Screen";
import { Toggle } from "../../../src/components/ui/Toggle";
import { getMyProfessionalProfile, listMyServiceOptions, setMyServiceEnabled } from "../../../src/features/professionals/api";
import { CategorySections } from "../../../src/features/services/CategorySections";
import { CategoryTags } from "../../../src/features/services/CategoryTags";
import { groupByCategory } from "../../../src/features/services/group-by-category";
import { useServiceCategories } from "../../../src/features/services/use-service-categories";
import { errorMessage } from "../../../src/i18n/errors";
import { useBack } from "../../../src/lib/navigation/use-back";
import { useSupabaseSession } from "../../../src/providers/AppProviders";

export default function ProfessionalServicesScreen() {
  const { t } = useTranslation();
  const back = useBack();
  const queryClient = useQueryClient();
  const { profile, supabase } = useSupabaseSession();
  const [error, setError] = useState<string | null>(null);
  const options = useQuery({ queryFn: () => listMyServiceOptions(supabase), queryKey: ["my-service-options"] });
  const professional = useQuery({ queryFn: () => getMyProfessionalProfile(supabase), queryKey: ["my-professional-profile", profile?.userId] });
  const categories = useServiceCategories(professional.data?.shopId);

  const toggle = useMutation({
    mutationFn: (input: { enabled: boolean; id: string }) => setMyServiceEnabled(supabase, input.id, input.enabled),
    onError: (caught) => setError(errorMessage(caught, t, t("professional.myServices.toggleError"))),
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ["my-service-options"] });
      // The agenda's free times and the booking sheet depend on which services are on.
      void queryClient.invalidateQueries({ queryKey: ["professional-slots"] });
      void queryClient.invalidateQueries({ queryKey: ["my-professional-services"] });
    },
  });

  return (
    <Screen className="flex-1 bg-canvas" edges={["top", "left", "right"]}>
      <ScrollView className="flex-1">
        <View className="items-center p-5">
          <View className="w-full max-w-[420px] gap-3">
            <ScreenHeader backLabel={t("common.back")} onBack={back} title={t("professional.myServices.title")} />
            {options.isLoading ? <SkeletonBlock height={96} width={320} /> : null}
            {options.error ? (
              <ErrorRetry message={errorMessage(options.error, t, t("professional.myServices.loadError"))} onRetry={() => void options.refetch()} testID="my-services-retry" />
            ) : null}
            {!options.error && options.data?.length === 0 ? <EmptyState title={t("professional.myServices.empty")} /> : null}
            <CategorySections groups={groupByCategory(options.data ?? [], (service) => service.serviceId, categories.data ?? [], t("categories.other"))}>
              {(services) =>
                services.map((service) => (
                  <Card key={service.serviceId} variant="outlined">
                    <View className="flex-row items-center justify-between gap-3">
                      <View className="flex-1 gap-1">
                        <Text className="text-base font-sans-semibold text-ink">{service.serviceName}</Text>
                        <CategoryTags categories={categories.data ?? []} serviceId={service.serviceId} />
                        {/* list_my_service_options (0035_standard_services.sql:51) omits price_on_request; priceText treats null priceCents as on-request. */}
                        <Text className="text-sm font-sans text-neutral-600" style={{ fontVariant: ["tabular-nums"] }}>
                          {t("professional.profile.serviceLine", { duration: service.durationMinutes, price: priceText(t, service.priceCents) })}
                        </Text>
                        <Text className="text-xs font-sans text-neutral-600">
                          {service.isStandard ? t("professional.myServices.standardHint") : t("professional.myServices.optionalHint")}
                        </Text>
                      </View>
                      {service.isStandard ? (
                        <Text className="text-xs font-sans-semibold uppercase text-primary-600" testID={`service-standard-${service.serviceId}`}>
                          {t("professional.myServices.standard")}
                        </Text>
                      ) : (
                        <Toggle
                          accessibilityLabel={service.serviceName}
                          disabled={toggle.isPending}
                          onValueChange={(enabled) => toggle.mutate({ enabled, id: service.serviceId })}
                          testID={`service-switch-${service.serviceId}`}
                          value={service.enabled}
                        />
                      )}
                    </View>
                  </Card>
                ))
              }
            </CategorySections>
            <Toast message={error ?? ""} onDismiss={() => setError(null)} variant="error" visible={error !== null} />
          </View>
        </View>
      </ScrollView>
    </Screen>
  );
}
