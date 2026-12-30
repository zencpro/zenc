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
import { useConfirmation } from "../../lib/use-confirmation";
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
  const [feedback, setFeedback] = useState<{ message: string; variant: "error" | "success" } | null>(null);
  const refresh = (customerId?: string | null) => {
    void queryClient.invalidateQueries({ queryKey: ["package-detail", id] });
    void queryClient.invalidateQueries({ queryKey: ["owner-sold-packages"] });
    invalidateAgendaEffects(queryClient, customerId);
  };
  const paid = useMutation({
    mutationFn: (input: { customerId: string; id: string; value: boolean }) => setPackagePaid(supabase, input.id, input.value),
    onError: (error) => setFeedback({ message: errorMessage(error, t, t("owner.packages.saveError")), variant: "error" }),
    onSuccess: (_data, input) => refresh(input.customerId),
  });
  const end = useMutation({
    mutationFn: (target: { customerId: string; id: string }) => endPackage(supabase, target.id),
    onError: (error) => setFeedback({ message: errorMessage(error, t, t("owner.packages.saveError")), variant: "error" }),
    onSuccess: (_data, target) => refresh(target.customerId),
  });
  const confirmEnd = useConfirmation<{ customerId: string; id: string }>(end.isPending);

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
                onEnd={role === "owner" ? () => confirmEnd.ask({ customerId: detail.data.customerId, id: detail.data.id }) : undefined}
                onTogglePaid={role === "owner" ? () => paid.mutate({ customerId: detail.data.customerId, id: detail.data.id, value: detail.data.paidAt === null }) : undefined}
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
        onCancel={confirmEnd.cancel}
        onConfirm={() => confirmEnd.confirm((target) => end.mutate(target))}
        title={t("owner.packages.endTitle")}
        visible={confirmEnd.target !== null}
      />
    </Screen>
  );
}
