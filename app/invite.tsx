import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ScrollView, Text, View } from "react-native";

import { BandScreen } from "../src/components/domain/BandScreen";
import { ErrorRetry } from "../src/components/domain/ErrorRetry";
import { ConfirmDialog } from "../src/components/domain/ConfirmDialog";
import { EmptyState } from "../src/components/domain/EmptyState";
import { ScreenHeader } from "../src/components/domain/ScreenHeader";
import { SkeletonBlock } from "../src/components/domain/SkeletonLoader";
import { Button } from "../src/components/ui/Button";
import { clearPendingBooking } from "../src/features/booking/pending-booking";
import { acceptTeamInvite, declineTeamInvite, getMyTeamInvites } from "../src/features/team/api";
import type { MyInvite } from "../src/features/team/api";
import { rememberInviteEntry } from "../src/features/team/invite-entry";
import { errorMessage } from "../src/i18n/errors";
import { useBack } from "../src/lib/navigation/use-back";
import { useSupabaseSession } from "../src/providers/AppProviders";

type Answer = { accept: boolean; invite: MyInvite };

// Where the invite e-mail leads: sign in as usual, then accept or decline.
export default function InviteScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const back = useBack();
  const queryClient = useQueryClient();
  const { refreshProfile, session, supabase } = useSupabaseSession();
  const [asking, setAsking] = useState<Answer | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [declined, setDeclined] = useState<string | null>(null);
  const invites = useQuery({ enabled: session !== null, queryFn: () => getMyTeamInvites(supabase), queryKey: ["my-team-invites"] });
  const answer = useMutation({
    mutationFn: ({ accept, invite }: Answer) => (accept ? acceptTeamInvite : declineTeamInvite)(supabase, invite.id),
    onError: (error) => {
      setProblem(errorMessage(error, t, t("team.invite.error")));
      // Cancelled, expired or already answered elsewhere: the card on screen no longer holds.
      void queryClient.invalidateQueries({ queryKey: ["my-team-invites"] });
    },
    onSettled: () => setAsking(null),
    onSuccess: async (_data, { accept, invite }) => {
      if (!accept) {
        setDeclined(invite.shopName);

        return void queryClient.invalidateQueries({ queryKey: ["my-team-invites"] });
      }
      // The account is staff now: everything cached as a customer is stale, and the profile decides which area opens.
      queryClient.clear();
      await refreshProfile();
      router.replace("/");
    },
  });
  const warnings = (invite: MyInvite) =>
    [
      invite.upcomingBookings > 0 ? t("team.invite.bookings", { count: invite.upcomingBookings }) : null,
      invite.activePlans > 0 ? t("team.invite.plans", { count: invite.activePlans }) : null,
      invite.packagesWithSessions > 0 ? t("team.invite.packages", { count: invite.packagesWithSessions }) : null,
    ].filter(Boolean);

  return (
    <BandScreen bottomInset left="back" onBack={back} signIn={false}>
      <ScrollView className="flex-1">
        <View className="items-center p-5">
          <View className="w-full max-w-[420px] gap-4">
            <ScreenHeader title={t("team.invite.title")} />
            {session === null ? (
              <>
                <Text className="text-base font-sans text-neutral-700">{t("team.invite.signInBody")}</Text>
                <Button label={t("team.invite.signIn")} onPress={() => { clearPendingBooking(); rememberInviteEntry(); router.push("/login" as never); }} testID="invite-sign-in" />
              </>
            ) : null}
            {invites.isLoading ? <SkeletonBlock height={120} width={320} /> : null}
            {invites.error ? <ErrorRetry message={errorMessage(invites.error, t, t("team.invite.error"))} testID="invite-retry" /> : null}
            {declined ? <Text accessibilityRole="alert" className="text-base font-sans-semibold text-ink" testID="invite-declined">{t("team.invite.declined", { shop: declined })}</Text> : null}
            {invites.data?.length === 0 ? (
              <>
                <View testID="invite-none">
                  <EmptyState title={t("team.invite.none")} />
                </View>
                <Button label={t("team.invite.goHome")} onPress={() => router.replace("/")} variant="outline" />
              </>
            ) : null}
            {problem ? <Text accessibilityRole="alert" className="text-sm font-sans text-danger-500">{problem}</Text> : null}
            {(invites.data ?? []).map((invite) => (
              <View className="gap-3 rounded-[20px] border border-neutral-200 bg-surface p-4" key={invite.id} testID={`invite-${invite.id}`}>
                <Text className="text-lg font-sans-semibold text-ink">{invite.shopName}</Text>
                <Text className="text-base font-sans text-neutral-700">{t(`team.invite.as.${invite.level}`)}</Text>
                {warnings(invite).length > 0 ? (
                  <View className="gap-1 rounded-xl bg-neutral-50 p-3" testID={`invite-warning-${invite.id}`}>
                    {warnings(invite).map((line) => <Text className="text-sm font-sans-medium text-ink" key={line}>{line}</Text>)}
                    <Text className="text-sm font-sans text-neutral-600">{t("team.invite.warningBody")}</Text>
                  </View>
                ) : null}
                <Button disabled={answer.isPending} label={t("team.invite.accept")} onPress={() => { setProblem(null); setAsking({ accept: true, invite }); }} testID={`invite-accept-${invite.id}`} />
                <Button disabled={answer.isPending} label={t("team.invite.decline")} onPress={() => { setProblem(null); setAsking({ accept: false, invite }); }} testID={`invite-decline-${invite.id}`} variant="outline" />
              </View>
            ))}
          </View>
        </View>
      </ScrollView>
      <ConfirmDialog
        body={asking ? t(asking.accept ? "team.invite.acceptBody" : "team.invite.declineBody", { shop: asking.invite.shopName }) : ""}
        busy={answer.isPending}
        cancelLabel={t("common.cancel")}
        confirmLabel={asking?.accept ? t("team.invite.accept") : t("team.invite.decline")}
        confirmVariant={asking?.accept ? "dark" : "danger"}
        onCancel={() => setAsking(null)}
        onConfirm={() => asking && answer.mutate(asking)}
        title={t(asking?.accept ? "team.invite.acceptTitle" : "team.invite.declineTitle")}
        visible={asking !== null}
      />
    </BandScreen>
  );
}
