import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";

import { Card } from "../../components/ui/Card";
import { Toggle } from "../../components/ui/Toggle";

// Estabelecimento: whether customers book by themselves. Saved with the screen's Save button, like the rest of it.
export function SelfBookingCard({ onChange, value }: { onChange: (value: boolean) => void; value: boolean }) {
  const { t } = useTranslation();
  const title = t("owner.shop.selfBooking.title");

  return (
    <Card variant="outlined">
      <View className="gap-2">
        <View className="flex-row items-center gap-3">
          <Text className="flex-1 text-base font-sans-semibold text-ink">{title}</Text>
          <Toggle accessibilityLabel={title} onValueChange={onChange} testID="shop-self-booking" value={value} />
        </View>
        <Text className="text-sm font-sans text-neutral-600">{t("owner.shop.selfBooking.hint")}</Text>
      </View>
    </Card>
  );
}
