import { Package } from "lucide-react-native";
import { useTranslation } from "react-i18next";
import { Pressable, Text, View } from "react-native";

import { Card } from "../../../components/ui/Card";
import { useLanguage } from "../../../i18n/use-language";
import { useColors } from "../../../lib/design/theme/ThemeProvider";
import { packageSummary } from "./summary";
import type { SoldPackage } from "../types";

// An active or pending package on the customer's Home, below the next appointment: "Pacote Noiva · faltam 3 serviços · válido até 15/02/2027".
export function HomePackageCard({ onPress, sold }: { onPress: () => void; sold: SoldPackage }) {
  const { t } = useTranslation();
  const language = useLanguage();
  const colors = useColors();

  return (
    <Pressable accessibilityRole="button" onPress={onPress} testID={`home-package-${sold.id}`}>
      <Card variant="outlined">
        <View className="flex-row items-center gap-3">
          <Package color={colors.primary[600]} size={22} />
          <View className="flex-1">
            <Text className="text-base font-sans-medium text-ink">{packageSummary(t, language, sold)}</Text>
            {sold.shopName ? <Text className="text-sm font-sans text-neutral-600">{sold.shopName}</Text> : null}
          </View>
        </View>
      </Card>
    </Pressable>
  );
}
