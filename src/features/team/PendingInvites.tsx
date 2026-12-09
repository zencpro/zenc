import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";

import { ConfirmDialog } from "../../components/domain/ConfirmDialog";
import { Button } from "../../components/ui/Button";
import { Card } from "../../components/ui/Card";
import { errorMessage } from "../../i18n/errors";
import { useLanguage } from "../../i18n/use-language";
import { formatInstantInShopTime } from "../../lib/dates/shop-time";
import { formatDateNumeric } from "../../lib/i18n/format";
import { useSupabaseSession } from "../../providers/AppProviders";
import { cancelInvite, listTeamInvites, resendInvite } from "./api";
import type { PendingInvite } from "./api";
import { useSentNote } from "./use-sent-note";

export function PendingInvites() {
  const { t } = useTranslation();
  const language = useLanguage();
  const queryClient = useQueryClient();
  const { supabase } = useSupabaseSession();
  const invites = useQuery({ queryFn: () => listTeamInvites(supabase), queryKey: ["team-invites"] });
  const [cancelling, setCancelling] = useState<PendingInvite | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const sent = useSentNote(invites);
  const message = problem ? { error: true, text: problem } : sent.text ? { error: false, text: sent.text } : null;
  const clearMessage = () => {
    setProblem(null);
    sent.clear();
  };
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ["team-invites"] });
    void queryClient.invalidateQueries({ queryKey: ["owner-professionals"] });
    void queryClient.invalidateQueries({ queryKey: ["shop-partners"] });
  };
  // A refusal usually means the list is old (already answered or cancelled), so read it again.
  const fail = (error: unknown) => {
    setProblem(errorMessage(error, t, t("team.pending.error")));
    refresh();
  };
  const resend = useMutation({
    mutationFn: (invite: PendingInvite) => resendInvite(supabase, invite),
    onError: fail,
    onSuccess: (_data, invite) => {
      sent.show(invite.email, t("owner.professionals.inviteSentTo", { email: invite.email }));
      refresh();
    },
  });
  const cancel = useMutation({
    mutationFn: (invite: PendingInvite) => cancelInvite(supabase, invite),
    onError: fail,
    onSettled: () => setCancelling(null),
    onSuccess: () => {
      clearMessage();
      refresh();
    },
  });

  // The message outlives the list: the refused invite may have been the last one.
  if (!invites.data?.length && !message) return null;

  return (
    <View className="gap-3" testID="pending-invites">
      <Text accessibilityRole="header" className="text-xl font-display-semibold text-ink">{t("team.pending.title")}</Text>
      {(invites.data ?? []).map((invite) => (
        <Card key={invite.id} testID={`pending-${invite.id}`} variant="outlined">
          <View className="gap-2">
            <Text className="text-base font-sans-semibold text-ink">{invite.email}</Text>
            <Text className="text-sm font-sans text-neutral-600">
              {t(`team.pending.level.${invite.level}`)} · {formatDateNumeric(formatInstantInShopTime(new Date(invite.createdAt)).localDate, language)}
              {invite.expired ? ` · ${t("team.pending.expired")}` : ""}
            </Text>
            <View className="flex-row flex-wrap gap-2">
              <Button disabled={resend.isPending} label={t("team.pending.resend")} onPress={() => { clearMessage(); resend.mutate(invite); }} size="sm" testID={`pending-resend-${invite.id}`} variant="outline" />
              <Button label={t("team.pending.cancel")} onPress={() => setCancelling(invite)} size="sm" testID={`pending-cancel-${invite.id}`} variant="ghost" />
            </View>
          </View>
        </Card>
      ))}
      {message ? <Text accessibilityLiveRegion="polite" className={`text-sm font-sans-medium ${message.error ? "text-danger-500" : "text-success-500"}`} testID="pending-message">{message.text}</Text> : null}
      <ConfirmDialog
        body={t("team.pending.cancelBody", { email: cancelling?.email ?? "" })}
        busy={cancel.isPending}
        cancelLabel={t("common.back")}
        confirmLabel={t("team.pending.cancel")}
        onCancel={() => setCancelling(null)}
        onConfirm={() => cancelling && cancel.mutate(cancelling)}
        title={t("team.pending.cancelTitle")}
        visible={cancelling !== null}
      />
    </View>
  );
}
