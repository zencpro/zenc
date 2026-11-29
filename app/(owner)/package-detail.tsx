import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ScrollView, View } from "react-native";

import { ConfirmDialog } from "../../src/components/domain/ConfirmDialog";
import { EmptyState } from "../../src/components/domain/EmptyState";
import { ScreenHeader } from "../../src/components/domain/ScreenHeader";
import { SkeletonBlock } from "../../src/components/domain/SkeletonLoader";
import { Toast } from "../../src/components/domain/Toast";
import { Screen } from "../../src/components/ui/Screen";
import { endPackage, getCustomerPackage, setPackagePaid } from "../../src/features/packages/api";
import { PackageDetail } from "../../src/features/packages/PackageDetail";
import { errorMessage } from "../../src/i18n/errors";
import { useBack } from "../../src/lib/navigation/use-back";
import { pullToRefresh, useRefreshAll } from "../../src/lib/use-refresh";
import { useSupabaseSession } from "../../src/providers/AppProviders";

// A sold package for the owner: progress, appointments, "Agendar próximo", paid / unpaid and ending (with a confirmation).
export default function PackageDetailScreen() {
  const { t } = useTranslation();
  const back = useBack();
  const router = useRouter();
  const pull = useRefreshAll();
  const queryClient = useQueryClient();
  const { supabase } = useSupabaseSession();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const detail = useQuery({ enabled: Boolean(id), queryFn: () => getCustomerPackage(supabase, id ?? ""), queryKey: ["package-detail", id] });
  const [confirmEnd, setConfirmEnd] = useState(false);
  const [feedback, setFeedback] = useState<{ message: string; variant: "error" | "success" } | null>(null);
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ["package-detail", id] });
    void queryClient.invalidateQueries({ queryKey: ["owner-sold-packages"] });
    void queryClient.invalidateQueries({ queryKey: ["owner-agenda"] });
  };
  const paid = useMutation({
    mutationFn: (value: boolean) => setPackagePaid(supabase, id ?? "", value),
    onError: (error) => setFeedback({ message: errorMessage(error, t, t("owner.packages.saveError")), variant: "error" }),
    onSuccess: refresh,
  });
  const end = useMutation({
    mutationFn: () => endPackage(supabase, id ?? ""),
    onError: (error) => setFeedback({ message: errorMessage(error, t, t("owner.packages.saveError")), variant: "error" }),
    onSettled: () => setConfirmEnd(false),
    onSuccess: refresh,
  });

  return (
    <Screen className="flex-1 bg-canvas" edges={["top", "left", "right"]}>
      <ScrollView className="flex-1" contentContainerStyle={{ paddingBottom: 48 }} refreshControl={pullToRefresh(pull)}>
        <View className="items-center p-5">
          <View className="w-full max-w-[420px] gap-4">
            <ScreenHeader backLabel={t("common.back")} onBack={back} title={t("owner.packages.detailTitle")} />
            {detail.isLoading ? <SkeletonBlock height={120} width={320} /> : null}
            {detail.error ? <EmptyState title={errorMessage(detail.error, t, t("owner.packages.notFound"))} /> : null}
            {detail.data ? (
              <PackageDetail
                busy={paid.isPending || end.isPending}
                detail={detail.data}
                onBookNext={() => router.push({ params: { id: detail.data.id }, pathname: "/package-book" })}
                onEnd={() => setConfirmEnd(true)}
                onTogglePaid={() => paid.mutate(detail.data.paidAt === null)}
                role="owner"
              />
            ) : null}
            <Toast message={feedback?.message ?? ""} onDismiss={() => setFeedback(null)} variant={feedback?.variant ?? "info"} visible={feedback !== null} />
          </View>
        </View>
      </ScrollView>
      <ConfirmDialog
        body={t("owner.packages.endBody")}
        busy={end.isPending}
        cancelLabel={t("common.cancel")}
        confirmLabel={t("owner.packages.endConfirm")}
        onCancel={() => setConfirmEnd(false)}
        onConfirm={() => end.mutate()}
        title={t("owner.packages.endTitle")}
        visible={confirmEnd}
      />
    </Screen>
  );
}
