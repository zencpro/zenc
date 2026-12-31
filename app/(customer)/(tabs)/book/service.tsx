import { useLocalSearchParams, useRouter } from "expo-router";
import { useTranslation } from "react-i18next";
import { ScrollView, View } from "react-native";

import { BandScreen } from "../../../../src/components/domain/BandScreen";
import { EmptyState } from "../../../../src/components/domain/EmptyState";
import { ErrorRetry } from "../../../../src/components/domain/ErrorRetry";
import { ServiceCard } from "../../../../src/components/domain/ServiceCard";
import { ScreenHeader } from "../../../../src/components/domain/ScreenHeader";
import { SkeletonBlock } from "../../../../src/components/domain/SkeletonLoader";
import { StepIndicator } from "../../../../src/components/domain/StepIndicator";
import { servicesIn } from "../../../../src/features/services/category-step";
import { useProfessionalServices } from "../../../../src/features/services/use-professional-services";
import { useServiceCategories } from "../../../../src/features/services/use-service-categories";
import { useBack } from "../../../../src/lib/navigation/use-back";
import { savePendingBooking } from "../../../../src/features/booking/pending-booking";
import { stepHref } from "../../../../src/features/booking/steps";
import { useBookingShopId } from "../../../../src/features/booking/use-booking-shop-id";
import { useSpendPendingBooking } from "../../../../src/features/booking/use-spend-pending-booking";

function param(value: string | string[] | undefined) {
  return typeof value === "string" ? value : "";
}

export default function BookServiceScreen() {
  const params = useLocalSearchParams<{ categoryId?: string; professionalId?: string }>();
  const professionalId = param(params.professionalId);
  const categoryId = param(params.categoryId);
  const shopId = useBookingShopId();
  const router = useRouter();
  const { t } = useTranslation();
  const back = useBack();
  useSpendPendingBooking();
  const services = useProfessionalServices(professionalId);
  const categories = useServiceCategories(shopId);
  const loading = services.isLoading || categories.pending;
  const list = servicesIn(services.data ?? [], (service) => service.serviceId, (service) => service.name ?? "", categories.data ?? [], categoryId || null);

  const onSignIn = () => savePendingBooking({ step: "service", shopId, professionalId, ...(categoryId ? { categoryId } : {}) });

  return (
    <BandScreen left="back" onBack={back} onSignIn={onSignIn}>
      <ScrollView className="flex-1">
      <View className="items-center gap-4 p-5">
        <View className="w-full max-w-[420px]">
          <ScreenHeader title={t("book.serviceTitle")} />
        </View>
        <StepIndicator current="service" ids={{ categoryId, professionalId, shopId }} />
        <View className="w-full max-w-[420px] gap-3">
          {loading ? (
            <>
              <SkeletonBlock height={76} width={320} />
              <SkeletonBlock height={76} width={320} />
            </>
          ) : null}
          {services.error ? (
            <ErrorRetry
              message={t("book.servicesError")}
              onRetry={() => void services.refetch()}
              testID="book-service-retry"
            />
          ) : null}
          {!services.isLoading && !services.error && services.data?.length === 0 ? (
            <EmptyState title={t("book.noServices")} />
          ) : null}
          {loading ? null : list.map((service) => (
            <ServiceCard
              durationMinutes={service.durationMinutes}
              key={service.professionalServiceId}
              name={service.name ?? t("book.fallbackService")}
              onPress={() => router.push(
                stepHref("date", { categoryId, professionalId, professionalServiceId: service.professionalServiceId, shopId }) as never,
              )}
              priceCents={service.priceCents}
              testID={`service-card-${service.professionalServiceId}`}
            />
          ))}
        </View>
      </View>
      </ScrollView>
    </BandScreen>
  );
}
