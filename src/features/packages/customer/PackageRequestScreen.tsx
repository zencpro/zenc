import { useQueryClient } from "@tanstack/react-query";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useTranslation } from "react-i18next";
import { View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";

import { BandScreen } from "../../../components/domain/BandScreen";
import { ErrorRetry } from "../../../components/domain/ErrorRetry";
import { EmptyState } from "../../../components/domain/EmptyState";
import { ScreenHeader } from "../../../components/domain/ScreenHeader";
import { formatPriceBRL } from "../../../components/domain/ServiceCard";
import { SkeletonBlock } from "../../../components/domain/SkeletonLoader";
import { WorkConflictBanner } from "../../../components/domain/WorkConflictNotice";
import { errorMessage } from "../../../i18n/errors";
import { useBack } from "../../../lib/navigation/use-back";
import { useSupabaseSession } from "../../../providers/AppProviders";
import { useBookAsCustomer } from "../../account/use-book-as-customer";
import { requestPackage } from "../api";
import { PackageBookingSteps } from "../BookingSteps";
import { useActivePackages } from "./use-my-packages";
import { useCustomerBookingChoices } from "./use-customer-booking-choices";

// Request a package: the first service, professional, date and time of the normal booking steps; the business confirms the package and that first
// service together, so nothing is active until then.
export function PackageRequestScreen() {
  const { t } = useTranslation();
  const back = useBack();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { supabase } = useSupabaseSession();
  const { packageId } = useLocalSearchParams<{ packageId?: string }>();
  const catalogue = useActivePackages();
  const choices = useCustomerBookingChoices();
  const bookAsCustomer = useBookAsCustomer();
  const pkg = catalogue.data?.find((candidate) => candidate.id === packageId) ?? null;
  const services = new Set(pkg?.items.map((item) => item.serviceId));
  const options = (choices.data ?? []).filter((choice) => services.has(choice.serviceId));
  const loading = catalogue.isLoading || choices.isLoading;
  const failure = catalogue.error ?? choices.error;

  if (pkg && options.length > 0) {
    return (
      <PackageBookingSteps
        notice={failure ? <ErrorRetry message={errorMessage(failure, t, t("packages.customer.loadError"))} testID="package-request-retry" /> : undefined}
        bottomInset
        choices={options}
        confirmLabel={t("packages.customer.request")}
        errorFallback={t("packages.customer.requestError")}
        onConfirm={async (booking) => {
          await bookAsCustomer(() => requestPackage(supabase, { notes: booking.notes, packageId: pkg.id, professionalServiceId: booking.professionalServiceId, startsAt: booking.startsAt }));
          void queryClient.invalidateQueries({ queryKey: ["my-packages"] });
          void queryClient.invalidateQueries({ queryKey: ["available-slots"] });
          void queryClient.invalidateQueries({ queryKey: ["my-appointments"] });
          void queryClient.invalidateQueries({ queryKey: ["owner-agenda"] });
          void queryClient.invalidateQueries({ queryKey: ["owner-sold-packages"] });
          router.replace({ params: { requested: "1" }, pathname: "/me/packages" } as never);
        }}
        onExit={back}
        reviewNote={t("packages.customer.reviewNote")}
        reviewTitle={t("packages.customer.reviewTitleRequest")}
        reviewWarning={({ durationMinutes, startsAt }) => <WorkConflictBanner durationMinutes={durationMinutes} startsAt={startsAt} />}
        signIn={false}
        summary={[[t("packages.summaryPackage"), pkg.name], [t("packages.customer.total"), formatPriceBRL(pkg.priceCents)]]}
        testIDPrefix="package-request"
      />
    );
  }

  return (
    <BandScreen bottomInset left="back" onBack={back} signIn={false}>
      <KeyboardAwareScrollView bottomOffset={24} className="flex-1" keyboardShouldPersistTaps="handled">
        <View className="items-center p-5">
          <View className="w-full max-w-[420px] gap-4">
            <ScreenHeader title={t("packages.customer.request")} />
            {loading ? <SkeletonBlock height={96} width={320} /> : null}
            {failure ? <ErrorRetry message={errorMessage(failure, t, t("packages.customer.loadError"))} testID="package-request-retry" /> : null}
            {!loading && !failure && !pkg ? <EmptyState title={t("errors.codes.PACKAGE_NOT_AVAILABLE")} /> : null}
            {pkg && options.length === 0 && !loading ? <EmptyState title={t("packages.customer.noProfessionals")} /> : null}
          </View>
        </View>
      </KeyboardAwareScrollView>
    </BandScreen>
  );
}
