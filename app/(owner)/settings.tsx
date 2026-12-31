import { useRouter } from "expo-router";
import { BriefcaseBusiness, CalendarPlus, Info, Lock, Settings, ShieldCheck, Store, User } from "lucide-react-native";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ScrollView, Text, View } from "react-native";

import { Avatar } from "../../src/components/domain/Avatar";
import { MenuBlock, type MenuRowItem } from "../../src/components/domain/MenuBlock";
import { TabScreen } from "../../src/components/domain/TabScreen";
import { Toast } from "../../src/components/domain/Toast";
import { Card } from "../../src/components/ui/Card";
import { Toggle } from "../../src/components/ui/Toggle";
import { useMyProfile } from "../../src/features/account/use-my-profile";
import { useOwnerAsProfessional } from "../../src/features/professionals/owner/use-owner-as-professional";
import { useSetupPending } from "../../src/features/setup/use-setup-pending";
import { canLeaveBusiness } from "../../src/features/shops/can-leave-business";
import { useOpenHub } from "../../src/features/shops/use-open-hub";
import { errorMessage } from "../../src/i18n/errors";
import { useColors } from "../../src/lib/design/theme/ThemeProvider";
import { useSupabaseSession } from "../../src/providers/AppProviders";
import { InstallPrompt } from "../../src/features/install/InstallPrompt";
import { OwnerProfessionalGuide } from "../../src/features/professionals/owner/OwnerProfessionalGuide";

export default function OwnerSettingsScreen() {
  const colors = useColors();
  const { t } = useTranslation();
  const router = useRouter();
  const openHub = useOpenHub();
  const setupPending = useSetupPending();
  const { profile: sessionProfile, session } = useSupabaseSession();
  const profile = useMyProfile();
  const asProfessional = useOwnerAsProfessional();
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const name = profile.data?.nickname || profile.data?.fullName || sessionProfile?.fullName || t("owner.settings.ownerFallback");
  const topItems: MenuRowItem[] = [
    ...(canLeaveBusiness() ? [{ icon: CalendarPlus, key: "book-for-me", label: t("staffMenu.bookForMe"), onPress: openHub }] : []),
    ...(!setupPending ? [{ icon: Store, key: "view-my-business", label: t("staffMenu.viewMyBusiness"), onPress: () => router.push("/business" as never) }] : []),
  ];

  return (
    <TabScreen>
      <ScrollView className="flex-1">
        <View className="items-center p-5">
          <View className="w-full max-w-[420px] gap-6">
            <InstallPrompt />
            <View className="items-center gap-1 pt-4">
              <Avatar accessibilityLabel={t("profile.menu.account")} name={name} onPress={() => router.push("/owner-profile/account")} testID="profile-avatar" uri={profile.data?.avatarUrl} />
              <Text accessibilityRole="header" className="pt-3 text-2xl font-display-bold text-ink">{name}</Text>
              <Text className="text-sm font-sans text-neutral-600">{session?.user.email}</Text>
              <Text className="text-xs font-sans-medium uppercase text-primary-600">{t("owner.roles.owner")}</Text>
            </View>

            {topItems.length > 0 ? <MenuBlock items={topItems} /> : null}

            <MenuBlock
              items={[
                { icon: User, key: "account", label: t("profile.menu.account"), onPress: () => router.push("/owner-profile/account") },
                { icon: ShieldCheck, key: "security", label: t("profile.menu.security"), onPress: () => router.push("/owner-profile/security") },
              ]}
            />

            <Card variant="outlined">
              <View className="gap-2">
                <View className="flex-row items-center gap-3">
                  <BriefcaseBusiness color={colors.primary[600]} size={22} />
                  <Text className="flex-1 text-base font-sans-medium text-ink">{t("owner.profile.asProfessional")}</Text>
                  <Toggle
                    accessibilityLabel={t("owner.profile.asProfessional")}
                    disabled={asProfessional.isLoading || asProfessional.toggle.isPending}
                    onValueChange={(on) => asProfessional.toggle.mutate(on, { onError: (caught) => setError(errorMessage(caught, t, t("owner.professionals.updateError"))), onSuccess: (result) => setCopied((result?.copied ?? 0) > 0) })}
                    testID="owner-as-professional"
                    value={asProfessional.active}
                  />
                </View>
                <Text className="text-xs font-sans text-neutral-600">{t("owner.profile.asProfessionalHint")}</Text>
              </View>
            </Card>
            {asProfessional.active && asProfessional.professionalId ? <OwnerProfessionalGuide professionalId={asProfessional.professionalId} /> : null}
            {asProfessional.active && asProfessional.professionalId ? (
              <MenuBlock items={[{ icon: BriefcaseBusiness, key: "my-professional", label: t("owner.profile.myProfessional"), onPress: () => router.push({ params: { id: asProfessional.professionalId ?? "" }, pathname: "/professional-profile" }) }]} />
            ) : null}

            <MenuBlock
              items={[
                { icon: Settings, key: "settings", label: t("profile.menu.settings"), onPress: () => router.push("/owner-profile/settings") },
                { icon: Lock, key: "privacy", label: t("profile.menu.privacy"), onPress: () => router.push("/owner-profile/privacy") },
                { icon: Info, key: "about", label: t("profile.menu.about"), onPress: () => router.push("/owner-profile/about") },
              ]}
            />
            <Toast message={error ?? ""} onDismiss={() => setError(null)} variant="error" visible={error !== null} />
            <Toast message={t("owner.profile.shopHoursCopied")} onDismiss={() => setCopied(false)} variant="success" visible={copied} />
          </View>
        </View>
      </ScrollView>
    </TabScreen>
  );
}
