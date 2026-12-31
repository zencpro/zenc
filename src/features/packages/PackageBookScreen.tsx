import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useTranslation } from "react-i18next";
import { View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";

import { ErrorRetry } from "../../components/domain/ErrorRetry";
import { EmptyState } from "../../components/domain/EmptyState";
import { ScreenHeader } from "../../components/domain/ScreenHeader";
import { SkeletonBlock } from "../../components/domain/SkeletonLoader";
import { Screen } from "../../components/ui/Screen";
import { bookPackageItem, getCustomerPackage } from "./api";
import { PackageBookingSteps } from "./BookingSteps";
import { NoProfessionalHint } from "./NoProfessionalHint";
import { bookableChoices, unservedOpenItems } from "./rules";
import type { BookingChoice } from "./rules";
import { errorMessage } from "../../i18n/errors";
import { useBack } from "../../lib/navigation/use-back";
import { useFreshOnFocus } from "../../lib/navigation/use-fresh-on-focus";
import { useSupabaseSession } from "../../providers/AppProviders";

// "Agendar próximo" (owner and professional): book an open item of a sold package with the usual steps. `choices` are the professional
// services the caller may book (the owner: all; a professional: their own).
export function PackageBookScreen({ choices, choicesError, choicesLoading, detailPath, hideCustomer = false }: { choices: BookingChoice[]; choicesError: unknown; choicesLoading: boolean; detailPath: string; hideCustomer?: boolean }) {
  const { t } = useTranslation();
  const back = useBack();
  const router = useRouter();
  const queryClient = useQueryClient();
  // The screen stays mounted as a hidden tab: the steps start over each time it is focused again and after a booking.
  const { generation, restart } = useFreshOnFocus();
  const { supabase } = useSupabaseSession();
  const { id, serviceId } = useLocalSearchParams<{ id?: string; serviceId?: string }>();
  const detail = useQuery({ enabled: Boolean(id), queryFn: () => getCustomerPackage(supabase, id ?? ""), queryKey: ["package-detail", id] });
  const options = (detail.data ? bookableChoices(detail.data, choices) : []).filter((choice) => !serviceId || choice.serviceId === serviceId);
  // The hint tells the business to turn a service on for a professional: not for a customer.
  const unserved = detail.data && !hideCustomer ? unservedOpenItems(detail.data, choices) : [];
  const hints = unserved.map((item) => <NoProfessionalHint key={item.itemId} service={item.serviceName} testID={`package-book-unserved-${item.serviceId}`} />);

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
            {detail.error || choicesError ? <ErrorRetry message={errorMessage(detail.error ?? choicesError, t, t("packages.customer.loadError"))} testID="package-book-retry" /> : null}
            {detail.data && !choicesLoading && options.length === 0 ? (
              <>
                <ScreenHeader backLabel={t("common.back")} onBack={back} title={t("owner.packages.bookNext")} />
                {unserved.length > 0 ? hints : <EmptyState title={t("packages.nothingLeft")} />}
              </>
            ) : null}
            {detail.data && options.length > 0 ? (
              <>
                {hints}
                <PackageBookingSteps
                  key={generation}
                  choices={options}
                  initialServiceId={serviceId || undefined}
                  staff={!hideCustomer}
                  reviewTitle={hideCustomer ? t("packages.customer.reviewTitleBook") : undefined}
                  confirmLabel={t("owner.packages.bookNext")}
                  errorFallback={t("owner.packages.bookNextError")}
                  onConfirm={async (booking) => {
                    await bookPackageItem(supabase, { customerPackageId: detail.data.id, notes: booking.notes, override: booking.override, professionalServiceId: booking.professionalServiceId, startsAt: booking.startsAt });
                    void queryClient.invalidateQueries({ queryKey: ["package-detail", detail.data.id] });
                    void queryClient.invalidateQueries({ queryKey: ["owner-sold-packages"] });
                    void queryClient.invalidateQueries({ queryKey: ["my-packages"] });
                    void queryClient.invalidateQueries({ queryKey: ["available-slots"] });
                    void queryClient.invalidateQueries({ queryKey: ["owner-agenda"] });
                    restart();
                    router.replace({ params: { id: detail.data.id }, pathname: detailPath as never });
                  }}
                  onExit={back}
                  summary={[...(hideCustomer ? [] : [[t("owner.packages.customerLabel"), detail.data.customerName] as [string, string]]), [t("packages.summaryPackage"), detail.data.name]]}
                  testIDPrefix="package-book"
                />
              </>
            ) : null}
          </View>
        </View>
      </KeyboardAwareScrollView>
    </Screen>
  );
}
