import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { View } from "react-native";

import { ConfirmDialog } from "../../components/domain/ConfirmDialog";
import { EmptyState } from "../../components/domain/EmptyState";
import { ScreenHeader } from "../../components/domain/ScreenHeader";
import { SkeletonBlock } from "../../components/domain/SkeletonLoader";
import { Toast } from "../../components/domain/Toast";
import { Screen } from "../../components/ui/Screen";
import { RefreshableScrollView } from "../../components/ui/RefreshableScrollView";
import { invalidateAgendaEffects } from "../appointments/agenda-query-keys";
import { endPackage, getCustomerPackage, setPackagePaid } from "./api";
import { PackageDetail } from "./PackageDetail";
import { errorMessage } from "../../i18n/errors";
import { useBack } from "../../lib/navigation/use-back";
import { useRefreshAll } from "../../lib/use-refresh";
import { useSupabaseSession } from "../../providers/AppProviders";

// The sold package as a screen (owner and professional): the owner may also mark it paid and end it; both can book the next item.
export function PackageDetailScreen({ bookPath, role }: { bookPath: string; role: "owner" | "professional" }) {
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
    invalidateAgendaEffects(queryClient);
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
      <RefreshableScrollView className="flex-1" contentContainerStyle={{ paddingBottom: 48 }} onRefresh={pull.onRefresh} refreshing={pull.refreshing}>
        <View className="items-center p-5">
          <View className="w-full max-w-[420px] gap-4">
            <ScreenHeader backLabel={t("common.back")} onBack={back} title={t("owner.packages.detailTitle")} />
            {detail.isLoading ? <SkeletonBlock height={120} width={320} /> : null}
            {detail.error ? <EmptyState title={errorMessage(detail.error, t, t("owner.packages.notFound"))} /> : null}
            {detail.data ? (
              <PackageDetail
                busy={paid.isPending || end.isPending}
                detail={detail.data}
                onBookNext={() => router.push({ params: { id: detail.data.id }, pathname: bookPath as never })}
                onEnd={role === "owner" ? () => setConfirmEnd(true) : undefined}
                onTogglePaid={role === "owner" ? () => paid.mutate(detail.data.paidAt === null) : undefined}
                role={role}
              />
            ) : null}
            <Toast message={feedback?.message ?? ""} onDismiss={() => setFeedback(null)} variant={feedback?.variant ?? "info"} visible={feedback !== null} />
          </View>
        </View>
      </RefreshableScrollView>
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
