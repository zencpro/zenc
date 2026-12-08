import { useLocalSearchParams, useRouter } from "expo-router";
import { useTranslation } from "react-i18next";
import { ScrollView, Text, View } from "react-native";

import { EmptyState } from "../../../../src/components/domain/EmptyState";
import { ServiceCard } from "../../../../src/components/domain/ServiceCard";
import { ScreenHeader } from "../../../../src/components/domain/ScreenHeader";
import { SkeletonBlock } from "../../../../src/components/domain/SkeletonLoader";
import { StepIndicator } from "../../../../src/components/domain/StepIndicator";
import { CategorySections } from "../../../../src/features/services/CategorySections";
import { groupByCategory } from "../../../../src/features/services/group-by-category";
import { useProfessionalServices } from "../../../../src/features/services/use-professional-services";
import { useServiceCategories } from "../../../../src/features/services/use-service-categories";
import { Screen } from "../../../../src/components/ui/Screen";
import { useBack } from "../../../../src/lib/navigation/use-back";
import { useBookingShopId } from "../../../../src/features/booking/use-booking-shop-id";

function param(value: string | string[] | undefined) {
  return typeof value === "string" ? value : "";
}

export default function BookServiceScreen() {
  const { professionalId: rawProfessionalId } = useLocalSearchParams<{ professionalId?: string }>();
  const professionalId = param(rawProfessionalId);
  const shopId = useBookingShopId();
  const router = useRouter();
  const { t } = useTranslation();
  const back = useBack();
  const services = useProfessionalServices(professionalId);
  const categories = useServiceCategories(shopId);

  return (
    <Screen edges={["top", "left", "right"]} className="flex-1 bg-canvas">
      <ScrollView className="flex-1">
      <View className="items-center gap-4 p-5">
        <View className="w-full max-w-[420px]">
          <ScreenHeader backLabel={t("common.back")} onBack={back} title={t("book.serviceTitle")} />
        </View>
        <StepIndicator current="service" ids={{ professionalId, shopId }} />
        <View className="w-full max-w-[420px] gap-3">
          {services.isLoading ? (
            <>
              <SkeletonBlock height={76} width={320} />
              <SkeletonBlock height={76} width={320} />
            </>
          ) : null}
          {services.error ? (
            <Text className="text-sm font-sans text-danger-500">{t("book.servicesError")}</Text>
          ) : null}
          {!services.isLoading && !services.error && services.data?.length === 0 ? (
            <EmptyState title={t("book.noServices")} />
          ) : null}
          <CategorySections groups={groupByCategory(services.data ?? [], (service) => service.serviceId, categories.data ?? [], t("categories.other"))}>
            {(options) =>
              options.map((service) => (
                <ServiceCard
                  durationMinutes={service.durationMinutes}
                  key={service.professionalServiceId}
                  name={service.name ?? t("book.fallbackService")}
                  onPress={() => router.push(
                    `/book/date?shopId=${encodeURIComponent(shopId)}&professionalId=${encodeURIComponent(professionalId)}&professionalServiceId=${encodeURIComponent(service.professionalServiceId)}`,
                  )}
                  priceCents={service.priceCents}
                  testID={`service-card-${service.professionalServiceId}`}
                />
              ))
            }
          </CategorySections>
        </View>
      </View>
      </ScrollView>
    </Screen>
  );
}
