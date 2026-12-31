import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { Compass, Info, Lock, Package, Repeat, Settings, ShieldCheck, User } from "lucide-react-native";
import { useTranslation } from "react-i18next";
import { ScrollView, Text, View } from "react-native";

import { Avatar } from "../../components/domain/Avatar";
import { BandScreen } from "../../components/domain/BandScreen";
import { MenuBlock } from "../../components/domain/MenuBlock";
import { ScreenHeader } from "../../components/domain/ScreenHeader";
import { TabScreen } from "../../components/domain/TabScreen";
import { useSupabaseSession } from "../../providers/AppProviders";
import { listMyCustomers } from "../customers/api";
import { MyWorkCard } from "../hub/MyWorkCard";
import { InstallPrompt } from "../install/InstallPrompt";
import { canLeaveBusiness } from "../shops/can-leave-business";
import { useCurrentShop } from "../shops/CurrentShopProvider";
import { useMyWorkPlace } from "../shops/my-shop";
import { useOpenHub } from "../shops/use-open-hub";
import { useMyProfile } from "./use-my-profile";

export function CustomerProfileMenu({ onClose, showHeader = false }: { onClose?: () => void; showHeader?: boolean }) {
  const router = useRouter();
  const { t } = useTranslation();
  const openHub = useOpenHub();
  const { session, supabase } = useSupabaseSession();
  const profile = useMyProfile();
  const workPlace = useMyWorkPlace();
  const currentShop = useCurrentShop().shop;
  const shopId = currentShop?.id ?? "";
  const userId = session?.user.id ?? "";
  const customers = useQuery({ enabled: Boolean(shopId && userId), queryFn: () => listMyCustomers(supabase, shopId, userId), queryKey: ["my-customers", userId, shopId] });
  const name = profile.data?.nickname || profile.data?.fullName || customers.data?.[0]?.fullName || "";
  const atOwnShop = Boolean(
    workPlace.data && currentShop && (currentShop.slug ? currentShop.slug === workPlace.data.slug : currentShop.id === workPlace.data.shopId),
  );
  const showMyWork = Boolean(workPlace.data && (atOwnShop || canLeaveBusiness()));
  const openMyWork = () => {
    if (!workPlace.data || !atOwnShop) return;
    router.replace((workPlace.data.role === "professional" ? "/my-agenda" : "/agenda") as never);
  };

  const body = (
      <ScrollView className="flex-1">
        <View className="items-center p-5">
          <View className="w-full max-w-[420px] gap-6">
            {showHeader && onClose ? <ScreenHeader title={t("tabs.profile")} /> : null}
            <InstallPrompt />
            <View className="items-center gap-1 pt-4">
              <Avatar
                accessibilityLabel={t("profile.menu.account")}
                name={name}
                onPress={() => router.push("/me/account")}
                testID="profile-avatar"
                uri={profile.data?.avatarUrl}
              />
              <Text accessibilityRole={showHeader ? undefined : "header"} className="pt-3 text-2xl font-display-bold text-ink">{name}</Text>
              <Text className="text-sm font-sans text-neutral-600">{session?.user.email}</Text>
            </View>

            {showMyWork && workPlace.data ? (
              <MyWorkCard onPress={atOwnShop ? openMyWork : undefined} testID="menu-my-work" workPlace={workPlace.data} />
            ) : null}

            <MenuBlock
              items={[
                { icon: User, key: "account", label: t("profile.menu.account"), onPress: () => router.push("/me/account") },
                { icon: ShieldCheck, key: "security", label: t("profile.menu.security"), onPress: () => router.push("/me/security") },
              ]}
            />
            <MenuBlock
              items={[
                { icon: Repeat, key: "recurrence", label: t("profile.menu.recurrence"), onPress: () => router.push("/me/recurrence") },
                { icon: Package, key: "packages", label: t("profile.menu.packages"), onPress: () => router.push("/me/packages") },
              ]}
            />
            <MenuBlock
              items={[
                { icon: Settings, key: "settings", label: t("profile.menu.settings"), onPress: () => router.push("/me/settings") },
                { icon: Lock, key: "privacy", label: t("profile.menu.privacy"), onPress: () => router.push("/me/privacy") },
                { icon: Info, key: "about", label: t("profile.menu.about"), onPress: () => router.push("/me/about") },
              ]}
            />
            {shopId && canLeaveBusiness() ? (
              <MenuBlock items={[{ icon: Compass, key: "hub", label: t("hub.backToHub"), onPress: openHub }]} />
            ) : null}
          </View>
        </View>
      </ScrollView>
  );

  if (!showHeader) return <TabScreen>{body}</TabScreen>;

  return (
    <BandScreen bottomInset left="back" onBack={onClose} signIn={false}>
      {body}
    </BandScreen>
  );
}
