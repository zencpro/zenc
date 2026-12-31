import { useTranslation } from "react-i18next";
import { ScrollView, View } from "react-native";

import { BandScreen } from "../../../src/components/domain/BandScreen";
import { ScreenHeader } from "../../../src/components/domain/ScreenHeader";
import { ShopLinkCard } from "../../../src/features/shops/ShopLinkCard";
import { useBack } from "../../../src/lib/navigation/use-back";

export default function ProfessionalShopLinkScreen() {
  const { t } = useTranslation();
  const back = useBack();

  return (
    <BandScreen left="back" onBack={back}>
      <ScrollView className="flex-1">
        <View className="items-center p-5">
          <View className="w-full max-w-[420px] gap-4">
            <ScreenHeader title={t("shopLinkScreen.title")} />
            <ShopLinkCard audience="professional" />
          </View>
        </View>
      </ScrollView>
    </BandScreen>
  );
}
