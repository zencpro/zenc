import { Redirect } from "expo-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ActivityIndicator, Text, View } from "react-native";

import { BandScreen } from "../src/components/domain/BandScreen";
import { Toast } from "../src/components/domain/Toast";
import { Button } from "../src/components/ui/Button";
import { signOut } from "../src/features/auth/api";
import { readPendingBookingHref } from "../src/features/booking/pending-booking";
import { HubScreen } from "../src/features/hub/HubScreen";
import { useCurrentShop } from "../src/features/shops/CurrentShopProvider";
import { toWorkPlaceState, useMyWorkPlace } from "../src/features/shops/my-shop";
import { useAtOwnShop } from "../src/features/shops/use-at-own-shop";
import { errorMessage } from "../src/i18n/errors";
import { useSupabaseSession } from "../src/providers/AppProviders";

export default function HomeScreen() {
  const { t } = useTranslation();
  const { profile, session, supabase } = useSupabaseSession();
  const { shop, status } = useCurrentShop();
  const mine = useMyWorkPlace();
  const [feedback, setFeedback] = useState<string | null>(null);
  const staff = session !== null && (profile?.role === "owner" || profile?.role === "professional");
  const workPlaceState = toWorkPlaceState(staff, mine);
  const atOwnShop = useAtOwnShop();
  const isPanelShop = atOwnShop || workPlaceState === "error";

  // Bare domain: render the public hub for everyone (visitors, customers, and staff).
  if (status === "no-slug") return <HubScreen />;

  // Wait while the work place or shop loads so staff are never flashed to /home or the wrong panel.
  if (status === "loading" || (staff && workPlaceState === "loading")) {
    return (
      <View className="flex-1 items-center justify-center bg-canvas">
        <ActivityIndicator />
      </View>
    );
  }

  const pendingHref = shop ? readPendingBookingHref(Date.now(), shop.id) : null;

  // Right after login the navigator starts here: a stored booking choice wins over the panel or Início (0.5).
  if (profile?.role === "customer") return <Redirect href={(pendingHref ?? "/home") as never} />;
  if (profile?.role === "professional") return <Redirect href={(pendingHref ?? (isPanelShop ? "/my-agenda" : "/home")) as never} />;
  if (profile?.role === "owner") return <Redirect href={(pendingHref ?? (isPanelShop ? "/agenda" : "/home")) as never} />;

  // An account without a known role: nothing to show but a way out.
  return (
    <BandScreen bell={false} bottomInset left="none" logoLink={false} signIn={false}>
      <View className="flex-1 items-center justify-center gap-4 p-5">
        <Text className="text-base font-sans text-neutral-700">{t("owner.hub.signedInAs", { role: t("owner.roles.account") })}</Text>
        <Button
          label={t("common.signOut")}
          onPress={async () => {
            try {
              setFeedback(null);
              await signOut(supabase);
            } catch (error) {
              setFeedback(errorMessage(error, t, t("profile.signOutError")));
            }
          }}
        />
        <Toast message={feedback ?? ""} onDismiss={() => setFeedback(null)} variant="error" visible={feedback !== null} />
      </View>
    </BandScreen>
  );
}
