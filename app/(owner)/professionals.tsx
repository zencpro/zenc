import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";

import { ErrorRetry } from "../../src/components/domain/ErrorRetry";
import { Avatar } from "../../src/components/domain/Avatar";
import { BandScreen } from "../../src/components/domain/BandScreen";
import { EmptyState } from "../../src/components/domain/EmptyState";
import { ScreenHeader } from "../../src/components/domain/ScreenHeader";
import { SkeletonBlock } from "../../src/components/domain/SkeletonLoader";
import { Toast } from "../../src/components/domain/Toast";
import { Button } from "../../src/components/ui/Button";
import { Card } from "../../src/components/ui/Card";
import { FabAdd } from "../../src/components/ui/FabAdd";
import { RefreshableScrollView } from "../../src/components/ui/RefreshableScrollView";
import { setProfessionalActive } from "../../src/features/professionals/api";
import { PartnersSection } from "../../src/features/team/PartnersSection";
import { PendingInvites } from "../../src/features/team/PendingInvites";
import { useFreshTeam } from "../../src/features/team/use-fresh-team";
import { splitByActive } from "../../src/features/professionals/owner-list";
import { compensationSummary } from "../../src/features/professionals/summary";
import { invalidateProfessionalsEffects } from "../../src/features/professionals/owner/invalidate-professionals";
import { useOwnerProfessionals } from "../../src/features/professionals/owner/use-owner-professionals";
import type { OwnerProfessional } from "../../src/features/professionals/types";
import { errorMessage } from "../../src/i18n/errors";
import { useBack } from "../../src/lib/navigation/use-back";
import { useRefreshAll } from "../../src/lib/use-refresh";
import { useSupabaseSession } from "../../src/providers/AppProviders";

export default function OwnerProfessionalsScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const back = useBack();
  const queryClient = useQueryClient();
  const { supabase } = useSupabaseSession();
  const { professionals, shop } = useOwnerProfessionals();
  const pull = useRefreshAll();
  useFreshTeam();
  const { saved } = useLocalSearchParams<{ saved?: string }>();
  const [showInactive, setShowInactive] = useState(false);
  const [feedback, setFeedback] = useState<{ message: string; variant: "error" | "success" } | null>(null);

  useEffect(() => {
    if (!saved) return;
    setFeedback({ message: t("owner.professionals.saved"), variant: "success" });
    router.setParams({ saved: undefined });
  }, [saved]);

  const reactivate = useMutation({
    mutationFn: (professional: OwnerProfessional) => setProfessionalActive(supabase, professional.id, true),
    onError: (caught) => setFeedback({ message: errorMessage(caught, t, t("owner.professionals.updateError")), variant: "error" }),
    onSuccess: () => {
      setFeedback({ message: t("owner.professionals.saved"), variant: "success" });
      invalidateProfessionalsEffects(queryClient);
    },
  });

  const { active, inactive } = splitByActive(professionals.data?.list ?? []);
  const loading = shop.isLoading || professionals.isLoading;
  const loadError = shop.error ?? professionals.error;

  const accountStatus = (professional: OwnerProfessional) =>
    !professional.userId ? "owner.professionals.statusNone" : professionals.data?.signedIn[professional.id] ? "owner.professionals.statusActive" : "owner.professionals.statusInvited";

  const row = (professional: OwnerProfessional) => (
    <Card key={professional.id} testID={`owner-professional-${professional.id}`} variant="outlined">
      <View className="gap-3">
        <View className="flex-row items-center gap-3">
          <Avatar name={professional.name} size={44} uri={professional.avatarUrl} />
          <View className="flex-1 gap-0.5">
            <Text className="text-base font-sans-semibold text-ink">{professional.name}{professional.active ? "" : ` ${t("common.archived")}`}</Text>
            <Text className="text-sm font-sans text-neutral-600">{t(accountStatus(professional))}</Text>
            <Text className="text-sm font-sans text-neutral-600">{compensationSummary(t, professional.compensation)}</Text>
          </View>
        </View>
        <View className="flex-row flex-wrap gap-2">
          <Button label={t("common.edit")} onPress={() => router.push({ params: { id: professional.id }, pathname: "/professional-profile" })} size="sm" testID={`professional-edit-${professional.id}`} variant="outline" />
          {professional.active ? null : <Button disabled={reactivate.isPending} label={t("owner.professionals.reactivate")} onPress={() => reactivate.mutate(professional)} size="sm" testID={`professional-toggle-${professional.id}`} />}
        </View>
      </View>
    </Card>
  );

  return (
    <BandScreen left="back" onBack={back}>
      <RefreshableScrollView className="flex-1" contentContainerStyle={{ paddingBottom: 96 }} onRefresh={pull.onRefresh} refreshing={pull.refreshing}>
        <View className="items-center p-5">
          <View className="w-full max-w-[420px] gap-4">
            <ScreenHeader title={t("owner.professionals.title")} />
            <PartnersSection />
            <PendingInvites />
            <Text accessibilityRole="header" className="text-xl font-display-semibold text-ink">{t("owner.professionals.listTitle")}</Text>
            {loading ? <SkeletonBlock height={96} width={320} /> : null}
            {loadError ? <ErrorRetry message={errorMessage(loadError, t, t("owner.professionals.loadError"))} testID="professionals-retry" /> : null}
            {shop.data === null ? <EmptyState title={t("common.noShop")} /> : null}
            {professionals.data && active.length === 0 ? <EmptyState title={t("owner.professionals.empty")} /> : null}
            {active.map(row)}
            {inactive.length > 0 ? (
              <>
                <Button label={showInactive ? t("owner.professionals.hideInactive") : t("owner.professionals.showInactive", { count: inactive.length })} onPress={() => setShowInactive((current) => !current)} size="sm" testID="professionals-show-inactive" variant="ghost" />
                {showInactive ? inactive.map(row) : null}
              </>
            ) : null}
            <Toast message={feedback?.message ?? ""} onDismiss={() => setFeedback(null)} variant={feedback?.variant ?? "info"} visible={feedback !== null} />
          </View>
        </View>
      </RefreshableScrollView>
      <FabAdd label={t("owner.professionals.add")} onPress={() => router.push("/professional-new")} />
    </BandScreen>
  );
}
