import { useQuery } from "@tanstack/react-query";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, Text } from "react-native";

import { useSupabaseSession } from "../../providers/AppProviders";
import { getMyTeamInvites } from "./api";

// On the customer home of any business: someone asked this account to join their team.
export function InviteCard() {
  const { t } = useTranslation();
  const router = useRouter();
  const { session, supabase } = useSupabaseSession();
  const invites = useQuery({ enabled: Boolean(session), queryFn: () => getMyTeamInvites(supabase), queryKey: ["my-team-invites"] });
  const invite = invites.data?.[0];
  const { refetch } = invites;
  // The home is a tab that stays mounted, and the invite is made (or cancelled) by someone else.
  useFocusEffect(useCallback(() => { if (session) void refetch(); }, [refetch, session]));

  if (!invite) return null;

  return (
    <Pressable accessibilityRole="button" className="gap-1 rounded-[20px] border border-primary-500 bg-surface p-4" onPress={() => router.push("/invite" as never)} testID="home-team-invite">
      <Text className="text-base font-sans-semibold text-ink">{t("team.invite.cardTitle", { shop: invite.shopName })}</Text>
      <Text className="text-sm font-sans text-neutral-600">{t("team.invite.cardBody")}</Text>
    </Pressable>
  );
}
