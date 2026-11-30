import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";

import { IntegerInput, MoneyInput } from "../../components/ui/MaskedInputs";

// The two fields a business fills when it books a price-on-request service: the agreed price and the duration (pre-filled with the estimate).
export function AgreedPriceFields({ duration, onDuration, onPrice, price, testPrefix }: { duration: string; onDuration: (value: string) => void; onPrice: (value: string) => void; price: string; testPrefix: string }) {
  const { t } = useTranslation();

  return (
    <View className="gap-3" testID={`${testPrefix}-agreed`}>
      <Text className="text-sm font-sans text-neutral-600">{t("professional.agenda.agreedPriceHint")}</Text>
      <MoneyInput label={t("professional.agenda.priceLabel")} onChangeValue={onPrice} testID={`${testPrefix}-price`} value={price} />
      <IntegerInput label={t("professional.agenda.priceDurationLabel")} maxDigits={4} onChangeValue={onDuration} placeholder={t("examples.minutes")} testID={`${testPrefix}-duration`} value={duration} />
    </View>
  );
}
