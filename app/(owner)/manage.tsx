import { useRouter } from "expo-router";
import { AlertTriangle, ClipboardList, Clock, Contact, IdCard, Package, Palette, QrCode as QrCodeIcon, Repeat, Store, Tags, Users, Wallet } from "lucide-react-native";
import { useTranslation } from "react-i18next";
import { ScrollView, Text, View } from "react-native";

import { HubMissingNotice } from "../../src/features/directory/HubMissingNotice";
import { hubMissing } from "../../src/features/directory/hub-missing";
import { useCurrentShop } from "../../src/features/shops/CurrentShopProvider";
import { MenuBlock } from "../../src/components/domain/MenuBlock";
import { Screen } from "../../src/components/ui/Screen";

export default function OwnerManageScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const go = (path: string) => () => router.push(path as never);
  const { shop } = useCurrentShop();
  const missing = shop ? hubMissing(shop) : [];

  return (
    <Screen className="flex-1 bg-canvas" edges={["top", "left", "right"]}>
      <ScrollView className="flex-1">
        <View className="items-center p-5">
          <View className="w-full max-w-[420px] gap-5">
            <Text accessibilityRole="header" className="text-3xl leading-[44px] font-display-bold text-ink">{t("owner.manage.title")}</Text>
            <HubMissingNotice missing={missing} onComplete={go("/shop-profile")} visible={missing.length > 0} />
            <MenuBlock
              items={[
                { icon: Users, key: "professionals", label: t("owner.hub.manageProfessionals"), onPress: go("/professionals") },
                { icon: ClipboardList, key: "services", label: t("owner.hub.manageServices"), onPress: go("/services") },
                { icon: Contact, key: "customers", label: t("owner.hub.manageCustomers"), onPress: go("/customers") },
                { icon: Repeat, key: "monthly-customers", label: t("owner.manage.recurring"), onPress: go("/monthly-customers") },
                { icon: Tags, key: "recurrence-plans", label: t("owner.manage.plans"), onPress: go("/recurrence-plans") },
                { icon: Package, key: "packages", label: t("owner.manage.packages"), onPress: go("/packages") },
                { icon: Wallet, key: "payouts", label: t("owner.manage.payouts"), onPress: go("/payouts") },
              ]}
            />
            <MenuBlock
              items={[
                { icon: Clock, key: "schedule", label: t("owner.hub.manageSchedule"), onPress: go("/schedule") },
                { icon: IdCard, key: "shop-profile", label: t("owner.settings.profileLink"), onPress: go("/shop-profile") },
                { icon: Store, key: "shop", label: t("owner.settings.shopLink"), onPress: go("/shop") },
                { icon: QrCodeIcon, key: "shop-link", label: t("owner.manage.linkQr"), onPress: go("/shop-link") },
                { icon: Palette, key: "appearance", label: t("owner.settings.appearanceLink"), onPress: go("/appearance") },
                { icon: AlertTriangle, key: "recurrence-conflicts", label: t("owner.manage.conflicts"), onPress: go("/recurrence-conflicts") },
              ]}
            />
          </View>
        </View>
      </ScrollView>
    </Screen>
  );
}
