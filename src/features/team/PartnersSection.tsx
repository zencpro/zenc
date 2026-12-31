import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { X } from "lucide-react-native";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Modal, Pressable, Text, View } from "react-native";

import { ErrorRetry } from "../../components/domain/ErrorRetry";
import { ConfirmDialog } from "../../components/domain/ConfirmDialog";
import { Button } from "../../components/ui/Button";
import { Card } from "../../components/ui/Card";
import { Input } from "../../components/ui/Input";
import { errorMessage } from "../../i18n/errors";
import { useColors } from "../../lib/design/theme/ThemeProvider";
import { useSupabaseSession } from "../../providers/AppProviders";
import { demotePartner, invitePartner, leaveBusiness, listShopPartners, listTeamInvites, removePartner } from "./api";
import type { Partner } from "./api";
import { useSentNote } from "./use-sent-note";

type Asking = { action: "demote" | "remove"; partner: Partner } | { action: "leave" };

export function PartnersSection() {
  const { t } = useTranslation();
  const colors = useColors();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { refreshProfile, supabase } = useSupabaseSession();
  const partners = useQuery({ queryFn: () => listShopPartners(supabase), queryKey: ["shop-partners"] });
  const [asking, setAsking] = useState<Asking | null>(null);
  const [inviting, setInviting] = useState(false);
  const [email, setEmail] = useState("");
  const [inviteProblem, setInviteProblem] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const sent = useSentNote(useQuery({ queryFn: () => listTeamInvites(supabase), queryKey: ["team-invites"] }));
  const message = problem ? { error: true, text: problem } : sent.text ? { error: false, text: sent.text } : null;
  const clearMessage = () => {
    setProblem(null);
    sent.clear();
  };
  const refresh = () => {
    for (const key of ["shop-partners", "team-invites", "owner-professionals"]) void queryClient.invalidateQueries({ queryKey: [key] });
  };
  const closeInvite = () => {
    setInviting(false);
    setEmail("");
    setInviteProblem(null);
  };
  const act = useMutation({
    mutationFn: (what: Asking) =>
      what.action === "leave" ? leaveBusiness(supabase) : (what.action === "demote" ? demotePartner : removePartner)(supabase, what.partner.userId),
    onError: (error) => setProblem(errorMessage(error, t, t("team.partners.error"))),
    onSettled: () => setAsking(null),
    onSuccess: async (_data, what) => {
      if (what.action !== "leave") return refresh();
      // No longer part of the business: nothing cached belongs to this account any more.
      queryClient.clear();
      await refreshProfile();
      router.replace("/");
    },
  });
  const invite = useMutation({
    mutationFn: () => invitePartner(supabase, email.trim()),
    onError: (error) => setInviteProblem(errorMessage(error, t, t("team.partners.inviteError"))),
    onSuccess: (result) => {
      const address = result.email ?? email.trim();
      sent.show(address, t(result.invited ? "team.partners.invitedAccount" : "team.partners.invitedNew", { email: address }));
      closeInvite();
      refresh();
    },
  });
  const list = partners.data ?? [];

  return (
    <View className="gap-3">
      <Text accessibilityRole="header" className="text-xl font-display-semibold text-ink">{t("team.partners.title")}</Text>
      {partners.error ? <ErrorRetry message={errorMessage(partners.error, t, t("team.partners.error"))} testID="partners-retry" /> : null}
      {list.map((partner) => (
        <Card key={partner.userId} testID={`partner-${partner.userId}`} variant="outlined">
          <View className="gap-2">
            <Text className="text-base font-sans-semibold text-ink">{partner.fullName}{partner.isMe ? ` · ${t("team.partners.you")}` : ""}</Text>
            <Text className="text-sm font-sans text-neutral-600">{partner.email}</Text>
            {partner.isMe ? null : (
              <View className="flex-row flex-wrap gap-2">
                <Button label={t("team.partners.demote")} onPress={() => setAsking({ action: "demote", partner })} size="sm" testID={`partner-demote-${partner.userId}`} variant="outline" />
                <Button label={t("team.partners.remove")} onPress={() => setAsking({ action: "remove", partner })} size="sm" testID={`partner-remove-${partner.userId}`} variant="danger" />
              </View>
            )}
          </View>
        </Card>
      ))}
      {message ? <Text accessibilityLiveRegion="polite" className={`text-sm font-sans-medium ${message.error ? "text-danger-500" : "text-success-500"}`} testID="partners-message">{message.text}</Text> : null}
      <Button label={t("team.partners.invite")} onPress={() => { clearMessage(); setInviting(true); }} size="sm" testID="partner-invite" variant="outline" />
      {list.length > 1 ? <Button label={t("team.partners.leave")} onPress={() => { clearMessage(); setAsking({ action: "leave" }); }} size="sm" testID="partner-leave" variant="ghost" /> : null}

      {inviting ? (
        <Modal animationType="fade" onRequestClose={closeInvite} transparent visible>
          <Pressable className="flex-1 items-center justify-center bg-black/40 p-5" onPress={closeInvite}>
            <Pressable className="w-full max-w-[420px] gap-3 rounded-2xl bg-surface p-5" onPress={() => undefined} testID="partner-invite-window">
              <View className="flex-row items-start justify-between gap-2">
                <Text accessibilityRole="header" className="flex-1 text-xl font-display-semibold text-ink">{t("team.partners.invite")}</Text>
                <Pressable accessibilityLabel={t("agendaCard.close")} accessibilityRole="button" className="h-11 w-11 items-center justify-center" hitSlop={8} onPress={closeInvite} testID="partner-invite-close">
                  <X color={colors.ink} size={22} />
                </Pressable>
              </View>
              <Text className="text-sm font-sans text-neutral-600">{t("team.partners.inviteHint")}</Text>
              <Input autoCapitalize="none" keyboardType="email-address" label={t("team.partners.email")} onChangeText={setEmail} placeholder={t("examples.email")} testID="partner-invite-email" value={email} />
              {inviteProblem ? <Text accessibilityRole="alert" className="text-sm font-sans text-danger-500">{inviteProblem}</Text> : null}
              <Button disabled={invite.isPending || !email.includes("@")} label={t("owner.professionals.sendInvite")} onPress={() => { setInviteProblem(null); invite.mutate(); }} testID="partner-invite-send" />
            </Pressable>
          </Pressable>
        </Modal>
      ) : null}
      <ConfirmDialog
        body={asking ? t(`team.partners.confirm.${asking.action}.body`, { name: asking.action === "leave" ? "" : asking.partner.fullName }) : ""}
        busy={act.isPending}
        cancelLabel={t("common.cancel")}
        confirmLabel={asking ? t(`team.partners.${asking.action}`) : ""}
        onCancel={() => setAsking(null)}
        onConfirm={() => asking && act.mutate(asking)}
        title={asking ? t(`team.partners.confirm.${asking.action}.title`) : ""}
        visible={asking !== null}
      />
    </View>
  );
}
