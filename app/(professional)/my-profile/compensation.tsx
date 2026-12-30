import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";

import { ErrorRetry } from "../../../src/components/domain/ErrorRetry";
import { formatPriceBRL } from "../../../src/components/domain/ServiceCard";
import { ScreenHeader } from "../../../src/components/domain/ScreenHeader";
import { SkeletonBlock } from "../../../src/components/domain/SkeletonLoader";
import { Card } from "../../../src/components/ui/Card";
import { RefreshableScrollView } from "../../../src/components/ui/RefreshableScrollView";
import { Screen } from "../../../src/components/ui/Screen";
import { getMyProfessionalProfile } from "../../../src/features/professionals/api";
import { MyPayoutSection } from "../../../src/features/payouts/professional/MyPayoutSection";
import { errorMessage } from "../../../src/i18n/errors";
import { useBack } from "../../../src/lib/navigation/use-back";
import { useRefreshAll } from "../../../src/lib/use-refresh";
import { useSupabaseSession } from "../../../src/providers/AppProviders";

export default function ProfessionalCompensationScreen() {
  const { t } = useTranslation();
  const back = useBack();
  const pull = useRefreshAll();
  const { profile, supabase } = useSupabaseSession();
  const professional = useQuery({ queryFn: () => getMyProfessionalProfile(supabase), queryKey: ["my-professional-profile", profile?.userId] });
  const compensation = professional.data?.compensation;

  return (
    <Screen className="flex-1 bg-canvas" edges={["top", "left", "right"]}>
      <RefreshableScrollView className="flex-1" onRefresh={pull.onRefresh} refreshing={pull.refreshing}>
        <View className="items-center p-5">
          <View className="w-full max-w-[420px] gap-4">
            <ScreenHeader backLabel={t("common.back")} onBack={back} title={t("professional.hub.menu.compensation")} />
            {professional.isLoading ? <SkeletonBlock height={96} width={320} /> : null}
            {professional.error ? <ErrorRetry message={errorMessage(professional.error, t, t("professional.profile.loadError"))} onRetry={() => void professional.refetch()} testID="compensation-retry" /> : null}
            {compensation ? (
              <Card variant="outlined">
                <View className="gap-2">
                  <Text className="text-base font-sans text-ink" testID="professional-compensation">
                    {compensation.type === "commission"
                      ? t("professional.profile.commission", { percent: compensation.commissionPercent })
                      : compensation.type === "chair_rental"
                        ? t("professional.profile.chairRental", {
                            amount: formatPriceBRL(compensation.amountCents),
                            frequency: t(`professional.frequency.${compensation.frequency}`),
                          })
                        : [
                            t("professional.profile.salary", {
                              amount: formatPriceBRL(compensation.amountCents),
                              schedule: t(`payouts.schedule.options.${compensation.config.schedule}`).toLowerCase(),
                            }),
                            ...(compensation.commissionPercent > 0 ? [t("professional.profile.salaryCommission", { percent: compensation.commissionPercent })] : []),
                          ].join(" ")}
                  </Text>
                  <Text className="text-sm font-sans text-neutral-600">{t("professional.compensation.ownerHint")}</Text>
                </View>
              </Card>
            ) : null}
            <MyPayoutSection />
          </View>
        </View>
      </RefreshableScrollView>
    </Screen>
  );
}
