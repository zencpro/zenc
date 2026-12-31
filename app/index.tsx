import { Redirect } from "expo-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";

import { BandScreen } from "../src/components/domain/BandScreen";
import { Toast } from "../src/components/domain/Toast";
import { Button } from "../src/components/ui/Button";
import { signOut } from "../src/features/auth/api";
import { readPendingBookingHref } from "../src/features/booking/pending-booking";
import { HubScreen } from "../src/features/hub/HubScreen";
import { useCurrentShop } from "../src/features/shops/CurrentShopProvider";
import { errorMessage } from "../src/i18n/errors";
import { useSupabaseSession } from "../src/providers/AppProviders";

export default function HomeScreen() {
  const { t } = useTranslation();
  const { profile, supabase } = useSupabaseSession();
  const { shop, status } = useCurrentShop();
  const [feedback, setFeedback] = useState<string | null>(null);

  // Bare domain: render the public hub for signed-out visitors and customers. Staff continue to redirect to their agenda.
  if (status === "no-slug" && (!profile || profile.role === "customer")) return <HubScreen />;

  // Right after login the navigator starts here: a stored booking choice wins over Início (this runs before the root layout's redirect).
  if (profile?.role === "customer") return <Redirect href={(readPendingBookingHref(Date.now(), shop?.id) ?? "/home") as never} />;
  if (profile?.role === "professional") return <Redirect href="/my-agenda" />;
  if (profile?.role === "owner") return <Redirect href="/agenda" />;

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
