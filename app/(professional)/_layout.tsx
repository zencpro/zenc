import { useQuery } from "@tanstack/react-query";
import { Tabs } from "expo-router";
import { CalendarDays, Coins, User, Users } from "lucide-react-native";
import { useTranslation } from "react-i18next";
import { View } from "react-native";

import { BottomTabBar } from "../../src/components/domain/BottomTabBar";
import { ErrorRetry } from "../../src/components/domain/ErrorRetry";
import { SkeletonBlock } from "../../src/components/domain/SkeletonLoader";
import { TabScreen } from "../../src/components/domain/TabScreen";
import { Screen } from "../../src/components/ui/Screen";
import { selectTab } from "../../src/lib/navigation/select-tab";
import { getMyProfessionalProfile } from "../../src/features/professionals/api";
import { usePushRegistration } from "../../src/features/notifications/use-push-registration";
import { errorMessage } from "../../src/i18n/errors";
import { useHardwareBack } from "../../src/lib/navigation/use-back";
import { useSupabaseSession } from "../../src/providers/AppProviders";

// The tab a hidden route belongs to in the bar: Agendar's flows under Agenda (a plan started from "O que agendar?" has from=type), a plan started in Perfil under Perfil.
const activeTab = (route: { name: string; params?: object }) => {
  if (route.name.startsWith("professional-package-")) return "clients";
  if (route.name.startsWith("professional-book")) return "my-agenda";
  if (route.name === "professional-recurrence-manual") return (route.params as { from?: string } | undefined)?.from === "type" ? "my-agenda" : "my-profile";

  return route.name;
};

export default function ProfessionalLayout() {
  const { t } = useTranslation();
  const { profile, supabase } = useSupabaseSession();
  const items = [
    { icon: CalendarDays, key: "my-agenda", label: t("tabs.agenda") },
    { icon: Users, key: "clients", label: t("tabs.clients") },
    { icon: Coins, key: "earnings", label: t("tabs.earnings") },
    { icon: User, key: "my-profile", label: t("tabs.profile") },
  ];
  // Also proves the account is linked to an active professional row before any tab renders.
  const professional = useQuery({
    enabled: profile?.role === "professional",
    queryFn: () => getMyProfessionalProfile(supabase),
    queryKey: ["my-professional-profile", profile?.userId],
  });

  usePushRegistration(Boolean(professional.data));
  useHardwareBack();

  // Only what leaves nothing to show takes the screens away: no profile yet, or an account that is no longer linked. A refresh that failed (no
  // internet) keeps them, or the tabs would unmount and the person would lose their place.
  if (professional.isError && (!professional.data || (professional.error as { code?: string }).code === "PROFESSIONAL_NOT_LINKED")) {
    return (
      <TabScreen bell={false}>
        <Screen className="flex-1" edges={["bottom"]}>
          <View className="flex-1 items-center justify-center p-5">
            <View className="w-full max-w-[420px]">
              <ErrorRetry message={errorMessage(professional.error, t, t("professional.profile.loadError"))} onRetry={() => void professional.refetch()} testID="professional-layout-retry" />
            </View>
          </View>
        </Screen>
      </TabScreen>
    );
  }

  if (!professional.data) {
    return (
      <TabScreen bell={false}>
        <Screen className="flex-1" edges={["bottom"]}>
          <View className="items-center gap-3 p-5">
            <SkeletonBlock height={56} width={320} />
            <SkeletonBlock height={56} width={320} />
          </View>
        </Screen>
      </TabScreen>
    );
  }

  return (
    <Tabs
      backBehavior="history"
      screenOptions={{ headerShown: false }}
      tabBar={({ emitter, navigateToTab, state }) => (
        <Screen className="bg-surface" edges={["bottom", "left", "right"]}>
          <BottomTabBar activeKey={activeTab(state.routes[state.index])} items={items} onSelect={(key) => selectTab({ emitter, navigateToTab, state }, key)} />
        </Screen>
      )}
    >
      <Tabs.Screen name="my-agenda" />
      <Tabs.Screen name="clients" />
      <Tabs.Screen name="earnings" />
      <Tabs.Screen name="my-profile" />
      {/* Declared WITHOUT `href: null`: since SDK 58 a hidden or undeclared route is not navigable (the navigator redirects to the
          first tab), and the custom tab bar already shows only the four items above. */}
      <Tabs.Screen name="move-appointment" />
      <Tabs.Screen name="professional-book" />
      <Tabs.Screen name="professional-book-type" />
      <Tabs.Screen name="professional-notifications" />
      <Tabs.Screen name="professional-package-book" />
      <Tabs.Screen name="professional-package-detail" />
      <Tabs.Screen name="professional-package-sell" />
      <Tabs.Screen name="professional-recurrence-manual" />
    </Tabs>
  );
}
