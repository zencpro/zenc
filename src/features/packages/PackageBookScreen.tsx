import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useTranslation } from "react-i18next";
import { View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";

import { BandScreen } from "../../components/domain/BandScreen";
import { ErrorRetry } from "../../components/domain/ErrorRetry";
import { EmptyState } from "../../components/domain/EmptyState";
import { ScreenHeader } from "../../components/domain/ScreenHeader";
import { SkeletonBlock } from "../../components/domain/SkeletonLoader";
import { WorkConflictBanner } from "../../components/domain/WorkConflictNotice";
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
  const side = hideCustomer ? "customer" : "staff";
  const detail = useQuery({ enabled: Boolean(id), queryFn: () => getCustomerPackage(supabase, id ?? "", hideCustomer), queryKey: ["package-detail", side, id] });
  const options = (detail.data ? bookableChoices(detail.data, choices) : []).filter((choice) => !serviceId || choice.serviceId === serviceId);
  // The hint tells the business to turn a service on for a professional: not for a customer.
  const unserved = detail.data && !hideCustomer ? unservedOpenItems(detail.data, choices) : [];
  const hints = unserved.map((item) => <NoProfessionalHint key={item.itemId} service={item.serviceName} testID={`package-book-unserved-${item.serviceId}`} />);

  const failure = detail.error ?? choicesError;

  if (detail.data && options.length > 0) {
    return (
      <PackageBookingSteps
        notice={failure || hints.length > 0 ? (
          <>
            {failure ? <ErrorRetry message={errorMessage(failure, t, t("packages.customer.loadError"))} testID="package-book-retry" /> : null}
            {hints}
          </>
        ) : undefined}
        bottomInset={hideCustomer}
        choices={options}
        confirmLabel={t("owner.packages.bookNext")}
        errorFallback={t("owner.packages.bookNextError")}
        initialServiceId={serviceId || undefined}
        key={generation}
        onConfirm={async (booking) => {
          await bookPackageItem(supabase, { asCustomer: hideCustomer, customerPackageId: detail.data.id, notes: booking.notes, override: booking.override, professionalServiceId: booking.professionalServiceId, startsAt: booking.startsAt });
          void queryClient.invalidateQueries({ queryKey: ["package-detail", side, detail.data.id] });
          void queryClient.invalidateQueries({ queryKey: ["owner-sold-packages"] });
          void queryClient.invalidateQueries({ queryKey: ["my-packages"] });
          void queryClient.invalidateQueries({ queryKey: ["available-slots"] });
          void queryClient.invalidateQueries({ queryKey: ["owner-agenda"] });
          restart();
          router.replace({ params: { id: detail.data.id }, pathname: detailPath as never });
        }}
        onExit={back}
        reviewTitle={hideCustomer ? t("packages.customer.reviewTitleBook") : undefined}
        reviewWarning={hideCustomer ? ({ durationMinutes, startsAt }) => <WorkConflictBanner durationMinutes={durationMinutes} startsAt={startsAt} /> : undefined}
        signIn={!hideCustomer}
        staff={!hideCustomer}
        summary={[...(hideCustomer ? [] : [[t("owner.packages.customerLabel"), detail.data.customerName] as [string, string]]), [t("packages.summaryPackage"), detail.data.name]]}
        testIDPrefix="package-book"
      />
    );
  }

  return (
    <BandScreen bottomInset={hideCustomer} left="back" onBack={back} signIn={!hideCustomer}>
      <KeyboardAwareScrollView bottomOffset={24} className="flex-1" keyboardShouldPersistTaps="handled">
        <View className="items-center p-5">
          <View className="w-full max-w-[420px] gap-4">
            <ScreenHeader title={t("owner.packages.bookNext")} />
            {detail.isLoading || choicesLoading ? <SkeletonBlock height={96} width={320} /> : null}
            {failure ? <ErrorRetry message={errorMessage(failure, t, t("packages.customer.loadError"))} testID="package-book-retry" /> : null}
            {detail.data && !choicesLoading && options.length === 0 ? (unserved.length > 0 ? hints : <EmptyState title={t("packages.nothingLeft")} />) : null}
          </View>
        </View>
      </KeyboardAwareScrollView>
    </BandScreen>
  );
}
