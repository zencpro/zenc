import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";

import { EmptyState } from "../../src/components/domain/EmptyState";
import { ScreenHeader } from "../../src/components/domain/ScreenHeader";
import { SkeletonBlock } from "../../src/components/domain/SkeletonLoader";
import { Screen } from "../../src/components/ui/Screen";
import { bookPackageItem, getCustomerPackage } from "../../src/features/packages/api";
import { PackageBookingSteps } from "../../src/features/packages/BookingSteps";
import { bookableChoices } from "../../src/features/packages/rules";
import { useOwnerBookingChoices } from "../../src/features/packages/use-booking-choices";
import { errorMessage } from "../../src/i18n/errors";
import { useBack } from "../../src/lib/navigation/use-back";
import { useSupabaseSession } from "../../src/providers/AppProviders";

// "Agendar próximo": book an open item of a sold package with the usual steps (service, professional, date, time, review).
export default function PackageBookScreen() {
  const { t } = useTranslation();
  const back = useBack();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { supabase } = useSupabaseSession();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const detail = useQuery({ enabled: Boolean(id), queryFn: () => getCustomerPackage(supabase, id ?? ""), queryKey: ["package-detail", id] });
  const { choices, error: choicesError, isLoading: choicesLoading } = useOwnerBookingChoices();
  const options = detail.data ? bookableChoices(detail.data, choices) : [];

  return (
    <Screen className="flex-1 bg-canvas" edges={["top", "left", "right"]}>
      <KeyboardAwareScrollView bottomOffset={24} className="flex-1" keyboardShouldPersistTaps="handled">
        <View className="items-center p-5">
          <View className="w-full max-w-[420px] gap-4">
            {detail.isLoading || choicesLoading ? (
              <>
                <ScreenHeader backLabel={t("common.back")} onBack={back} title={t("owner.packages.bookNext")} />
                <SkeletonBlock height={96} width={320} />
              </>
            ) : null}
            {detail.error || choicesError ? <Text className="text-sm font-sans text-danger-500">{errorMessage(detail.error ?? choicesError, t, t("owner.packages.bookNextError"))}</Text> : null}
            {detail.data && !choicesLoading && options.length === 0 ? (
              <>
                <ScreenHeader backLabel={t("common.back")} onBack={back} title={t("owner.packages.bookNext")} />
                <EmptyState title={t("packages.nothingLeft")} />
              </>
            ) : null}
            {detail.data && options.length > 0 ? (
              <PackageBookingSteps
                choices={options}
                confirmLabel={t("owner.packages.bookNext")}
                errorFallback={t("owner.packages.bookNextError")}
                onConfirm={async (booking) => {
                  await bookPackageItem(supabase, { customerPackageId: detail.data.id, notes: booking.notes, professionalServiceId: booking.professionalServiceId, startsAt: booking.startsAt });
                  void queryClient.invalidateQueries({ queryKey: ["package-detail", detail.data.id] });
                  void queryClient.invalidateQueries({ queryKey: ["owner-sold-packages"] });
                  void queryClient.invalidateQueries({ queryKey: ["available-slots"] });
                  void queryClient.invalidateQueries({ queryKey: ["owner-agenda"] });
                  router.replace({ params: { id: detail.data.id }, pathname: "/package-detail" });
                }}
                onExit={back}
                summary={[[t("owner.packages.customerLabel"), detail.data.customerName], [t("packages.summaryPackage"), detail.data.name]]}
                testIDPrefix="package-book"
              />
            ) : null}
          </View>
        </View>
      </KeyboardAwareScrollView>
    </Screen>
  );
}
