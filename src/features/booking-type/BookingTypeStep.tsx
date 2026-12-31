import { useTranslation } from "react-i18next";
import { Pressable, Text, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";

import { ScreenHeader } from "../../components/domain/ScreenHeader";
import { Card } from "../../components/ui/Card";
import { Screen } from "../../components/ui/Screen";

export type BookingType = "package" | "plan" | "service";

const OPTIONS: Record<"owner" | "professional", BookingType[]> = {
  // The professional's plan is the manual one of Perfil > Planos: create_recurrence_for_customer allows the shop's owner and the professional of the service.
  owner: ["service", "plan", "package"],
  professional: ["service", "plan", "package"],
};

// "O que agendar?": the first step in front of the booking flows. Each choice continues into the flow that already exists.
export function BookingTypeStep({ onBack, onChoose, role }: { onBack: () => void; onChoose: (type: BookingType) => void; role: "owner" | "professional" }) {
  const { t } = useTranslation();

  return (
    <Screen className="flex-1 bg-canvas" edges={["top", "left", "right"]}>
      <KeyboardAwareScrollView bottomOffset={24} className="flex-1" keyboardShouldPersistTaps="handled">
        <View className="items-center p-5">
          <View className="w-full max-w-[420px] gap-4">
            <ScreenHeader backLabel={t("common.back")} onBack={onBack} title={t("bookingType.title")} />
            {OPTIONS[role].map((type) => (
              <Pressable
                accessibilityRole="button"
                key={type}
                onPress={() => onChoose(type)}
                testID={`booking-type-${type}`}
              >
                <Card variant="outlined">
                  <View className="gap-1">
                    <Text className="text-base font-sans-semibold text-ink">{t(`bookingType.${type}`)}</Text>
                    <Text className="text-sm font-sans text-neutral-600">{t(`bookingType.${type}Hint`)}</Text>
                  </View>
                </Card>
              </Pressable>
            ))}
          </View>
        </View>
      </KeyboardAwareScrollView>
    </Screen>
  );
}
