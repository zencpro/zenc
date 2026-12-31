import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { CalendarPlus, ClipboardList, Clock, Coins, Repeat, Info, Lock, QrCode as QrCodeIcon, Settings, ShieldCheck, Store, User } from "lucide-react-native";
import { useTranslation } from "react-i18next";
import { ScrollView, Text, View } from "react-native";

import { Avatar } from "../../../src/components/domain/Avatar";
import { MenuBlock, type MenuRowItem } from "../../../src/components/domain/MenuBlock";
import { TabScreen } from "../../../src/components/domain/TabScreen";
import { useMyProfile } from "../../../src/features/account/use-my-profile";
import { getMyProfessionalProfile } from "../../../src/features/professionals/api";
import { canLeaveBusiness } from "../../../src/features/shops/can-leave-business";
import { useOpenHub } from "../../../src/features/shops/use-open-hub";
import { useSupabaseSession } from "../../../src/providers/AppProviders";
import { InstallPrompt } from "../../../src/features/install/InstallPrompt";

export default function ProfessionalProfileHub() {
  const router = useRouter();
  const openHub = useOpenHub();
  const { t } = useTranslation();
  const { profile: sessionProfile, session, supabase } = useSupabaseSession();
  const profile = useMyProfile();
  const professional = useQuery({ queryFn: () => getMyProfessionalProfile(supabase), queryKey: ["my-professional-profile", sessionProfile?.userId] });
  const name = profile.data?.nickname || professional.data?.name || profile.data?.fullName || "";
  const topItems: MenuRowItem[] = [
    ...(canLeaveBusiness() ? [{ icon: CalendarPlus, key: "book-for-me", label: t("staffMenu.bookForMe"), onPress: openHub }] : []),
    { icon: Store, key: "view-my-business", label: t("staffMenu.viewMyBusiness"), onPress: () => router.push("/business" as never) },
  ];

  return (
    <TabScreen>
      <ScrollView className="flex-1">
        <View className="items-center p-5">
          <View className="w-full max-w-[420px] gap-6">
            <InstallPrompt />
            <View className="items-center gap-1 pt-4">
              <Avatar
                accessibilityLabel={t("profile.menu.account")}
                name={name}
                onPress={() => router.push("/my-profile/account")}
                testID="profile-avatar"
                uri={profile.data?.avatarUrl ?? professional.data?.avatarUrl}
              />
              <Text accessibilityRole="header" className="pt-3 text-2xl font-display-bold text-ink">{name}</Text>
              <Text className="text-sm font-sans text-neutral-600">{session?.user.email}</Text>
              <Text className="text-xs font-sans-medium uppercase text-primary-600">{t("professional.hub.role")}</Text>
            </View>

            <MenuBlock items={topItems} />
            <MenuBlock
              items={[
                { icon: User, key: "account", label: t("profile.menu.account"), onPress: () => router.push("/my-profile/account") },
                { icon: ShieldCheck, key: "security", label: t("profile.menu.security"), onPress: () => router.push("/my-profile/security") },
              ]}
            />
            <MenuBlock
              items={[
                { icon: QrCodeIcon, key: "shop-link", label: t("professional.hub.menu.linkQr"), onPress: () => router.push("/my-profile/shop-link") },
                { icon: ClipboardList, key: "services", label: t("professional.hub.menu.services"), onPress: () => router.push("/my-profile/services") },
                { icon: Clock, key: "availability", label: t("professional.hub.menu.availability"), onPress: () => router.push("/my-profile/availability") },
                { icon: Repeat, key: "recurrence", label: t("professional.hub.menu.recurrence"), onPress: () => router.push("/my-profile/recurrence") },
                { icon: Coins, key: "compensation", label: t("professional.hub.menu.compensation"), onPress: () => router.push("/my-profile/compensation") },
              ]}
            />
            <MenuBlock
              items={[
                { icon: Settings, key: "settings", label: t("profile.menu.settings"), onPress: () => router.push("/my-profile/settings") },
                { icon: Lock, key: "privacy", label: t("profile.menu.privacy"), onPress: () => router.push("/my-profile/privacy") },
                { icon: Info, key: "about", label: t("profile.menu.about"), onPress: () => router.push("/my-profile/about") },
              ]}
            />
          </View>
        </View>
      </ScrollView>
    </TabScreen>
  );
}
