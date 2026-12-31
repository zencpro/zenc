import { useQuery } from "@tanstack/react-query";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";

import { ProfessionalCard } from "../../../../src/components/domain/ProfessionalCard";
import { EmptyState } from "../../../../src/components/domain/EmptyState";
import { ErrorRetry } from "../../../../src/components/domain/ErrorRetry";
import { SkeletonBlock } from "../../../../src/components/domain/SkeletonLoader";
import { StepIndicator } from "../../../../src/components/domain/StepIndicator";
import { TabScreen } from "../../../../src/components/domain/TabScreen";
import { savePendingBooking } from "../../../../src/features/booking/pending-booking";
import { stepHref } from "../../../../src/features/booking/steps";
import { useBookingShopId } from "../../../../src/features/booking/use-booking-shop-id";
import { useSpendPendingBooking } from "../../../../src/features/booking/use-spend-pending-booking";
import { listPublicProfessionals } from "../../../../src/features/professionals/api";
import { listShopServiceOfferings } from "../../../../src/features/services/service-offerings";
import { useMyWorkPlace } from "../../../../src/features/shops/my-shop";
import { useRefresh } from "../../../../src/lib/use-refresh";
import { useSupabaseSession } from "../../../../src/providers/AppProviders";
import { RefreshableScrollView } from "../../../../src/components/ui/RefreshableScrollView";

export default function BookProfessionalScreen() {
  const params = useLocalSearchParams<{ serviceId?: string }>();
  const serviceId = typeof params.serviceId === "string" ? params.serviceId : "";
  const shopId = useBookingShopId();
  const router = useRouter();
  const { t } = useTranslation();
  const { supabase } = useSupabaseSession();
  useSpendPendingBooking();
  const professionals = useQuery({
    enabled: Boolean(shopId),
    queryFn: () => listPublicProfessionals(supabase, shopId),
    queryKey: ["public-professionals", shopId],
  });
  const offerings = useQuery({
    enabled: Boolean(shopId && serviceId),
    queryFn: () => listShopServiceOfferings(supabase, shopId),
    queryKey: ["public-service-offerings", shopId],
  });

  const workPlace = useMyWorkPlace();
  const myProId = workPlace.data?.professionalId ?? null;
  const offeringsForService = serviceId ? (offerings.data ?? []).filter((offering) => offering.serviceId === serviceId) : [];
  const offeringByPro = new Map(offeringsForService.map((offering) => [offering.professionalId, offering]));
  // Exclude self before matching so the no-match fallback never brings the caller back (0.7).
  const allProfessionals = (professionals.data ?? []).filter((professional) => professional.id !== myProId);
  const matching = serviceId ? allProfessionals.filter((professional) => offeringByPro.has(professional.id)) : allProfessionals;
  const noMatch = Boolean(serviceId && !professionals.isLoading && !offerings.isLoading && !offerings.error && matching.length === 0 && allProfessionals.length > 0);
  const displayed = noMatch ? allProfessionals : matching;
  const isLoading = professionals.isLoading || (Boolean(serviceId) && offerings.isLoading);

  const refresh = useRefresh([professionals.refetch, ...(serviceId ? [offerings.refetch] : [])]);
  const onSignIn = () => savePendingBooking({ step: "professional", shopId, ...(serviceId ? { serviceId } : {}) });

  return (
    <TabScreen onSignIn={onSignIn}>
      <RefreshableScrollView className="flex-1" onRefresh={refresh.onRefresh} refreshing={refresh.refreshing}>
      <View className="items-center gap-4 p-5">
        <Text accessibilityRole="header" className="w-full max-w-[420px] text-3xl leading-[44px] font-display-bold text-ink">
          {t("book.professionalTitle")}
        </Text>
        <StepIndicator current="professional" ids={{ shopId, ...(serviceId && !noMatch ? { serviceId } : {}) }} />
        <View className="w-full max-w-[420px] gap-3">
          {isLoading ? (
            <>
              <SkeletonBlock height={72} width={320} />
              <SkeletonBlock height={72} width={320} />
            </>
          ) : null}
          {professionals.error ? (
            <ErrorRetry message={t("book.professionalsError")} onRetry={() => void professionals.refetch()} testID="professionals-retry" />
          ) : null}
          {!isLoading && !professionals.error && displayed.length === 0 ? (
            <EmptyState title={t("book.noProfessionals")} />
          ) : null}
          {noMatch ? (
            <Text className="text-sm font-sans text-neutral-600" testID="service-no-match-notice">
              {t("book.serviceNoMatch")}
            </Text>
          ) : null}
          {!isLoading && displayed.map((professional) => (
            <ProfessionalCard
              key={professional.id}
              avatarUrl={professional.avatarUrl}
              name={professional.name}
              onPress={() => {
                if (serviceId && !noMatch) {
                  const offering = offeringByPro.get(professional.id);
                  if (offering) {
                    router.push(
                      stepHref("date", {
                        professionalId: professional.id,
                        professionalServiceId: offering.professionalServiceId,
                        serviceId,
                        shopId,
                      }) as never,
                    );
                    return;
                  }
                }
                router.push(
                  `/book/category?shopId=${encodeURIComponent(shopId)}&professionalId=${encodeURIComponent(professional.id)}`,
                );
              }}
              testID={`professional-card-${professional.id}`}
            />
          ))}
        </View>
      </View>
      </RefreshableScrollView>
    </TabScreen>
  );
}
