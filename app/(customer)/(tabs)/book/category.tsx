import { Redirect, useLocalSearchParams, useRouter } from "expo-router";
import { useTranslation } from "react-i18next";
import { ScrollView, View } from "react-native";

import { BandScreen } from "../../../../src/components/domain/BandScreen";
import { ScreenHeader } from "../../../../src/components/domain/ScreenHeader";
import { SkeletonBlock } from "../../../../src/components/domain/SkeletonLoader";
import { StepIndicator } from "../../../../src/components/domain/StepIndicator";
import { savePendingBooking } from "../../../../src/features/booking/pending-booking";
import { stepHref } from "../../../../src/features/booking/steps";
import { useBookingShopId } from "../../../../src/features/booking/use-booking-shop-id";
import { useSpendPendingBooking } from "../../../../src/features/booking/use-spend-pending-booking";
import { CategoryCards } from "../../../../src/features/services/CategoryCards";
import { categoryCards } from "../../../../src/features/services/category-step";
import { useProfessionalServices } from "../../../../src/features/services/use-professional-services";
import { useServiceCategories } from "../../../../src/features/services/use-service-categories";
import { useBack } from "../../../../src/lib/navigation/use-back";

export default function BookCategoryScreen() {
  const { professionalId: rawProfessionalId } = useLocalSearchParams<{ professionalId?: string }>();
  const professionalId = typeof rawProfessionalId === "string" ? rawProfessionalId : "";
  const shopId = useBookingShopId();
  const router = useRouter();
  const { t } = useTranslation();
  const back = useBack();
  useSpendPendingBooking();
  const services = useProfessionalServices(professionalId);
  const categories = useServiceCategories(shopId);
  const loading = !shopId || services.isLoading || categories.pending;
  const cards = categoryCards(services.data ?? [], (service) => service.serviceId, categories.data ?? []);

  // Nothing to choose from: this step does not exist, and Back from the services goes to the professional.
  if (!loading && cards.length === 0) return <Redirect href={stepHref("service", { professionalId, shopId }) as never} />;

  const onSignIn = () => savePendingBooking({ step: "category", shopId, professionalId });

  return (
    <BandScreen left="back" onBack={back} onSignIn={onSignIn}>
      <ScrollView className="flex-1">
        <View className="items-center gap-4 p-5">
          <View className="w-full max-w-[420px]">
            <ScreenHeader title={t("book.categoryTitle")} />
          </View>
          <StepIndicator current="category" ids={{ professionalId, shopId }} />
          <View className="w-full max-w-[420px] gap-3">
            {loading ? (
              <>
                <SkeletonBlock height={56} width={320} />
                <SkeletonBlock height={56} width={320} />
              </>
            ) : (
              <CategoryCards cards={cards} onChoose={(categoryId) => router.push(stepHref("service", { categoryId, professionalId, shopId }) as never)} />
            )}
          </View>
        </View>
      </ScrollView>
    </BandScreen>
  );
}
