import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, Text, View } from "react-native";

import { Card } from "../../components/ui/Card";
import { Input } from "../../components/ui/Input";
import { isPreset, parseCustomWindow, WINDOW_PRESETS } from "./booking-window";

function Chip({ label, onPress, selected, testID }: { label: string; onPress: () => void; selected: boolean; testID: string }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      className={`min-h-[40px] items-center justify-center rounded-full border px-4 ${selected ? "border-ink bg-ink" : "border-neutral-300 bg-transparent"}`}
      onPress={onPress}
      testID={testID}
    >
      <Text className={`text-sm font-sans-semibold ${selected ? "text-white" : "text-ink"}`}>{label}</Text>
    </Pressable>
  );
}

// "Agenda aberta": chips for the presets and "Outro" with a free number. `onChange` gets the chosen days, or null while the number is invalid.
export function BookingWindowSection({ onChange, saved }: { onChange: (days: number | null) => void; saved: number }) {
  const { t } = useTranslation();
  const [days, setDays] = useState<number | null>(saved);
  const [custom, setCustom] = useState(!isPreset(saved));
  const [text, setText] = useState(String(saved));
  const choose = (value: number | null) => {
    setDays(value);
    onChange(value);
  };
  const invalid = custom && text.trim() !== "" && days === null;

  return (
    <Card testID="shop-window" variant="outlined">
      <View className="gap-3">
        <Text accessibilityRole="header" className="text-lg font-display-semibold text-ink">{t("owner.shop.window.title")}</Text>
        <View className="flex-row flex-wrap gap-2">
          {WINDOW_PRESETS.map((preset) => (
            <Chip key={preset} label={t("owner.shop.window.chip", { count: preset })} onPress={() => { setCustom(false); choose(preset); }} selected={!custom && days === preset} testID={`window-chip-${preset}`} />
          ))}
          <Chip label={t("owner.shop.window.other")} onPress={() => { setCustom(true); choose(parseCustomWindow(text)); }} selected={custom} testID="window-chip-other" />
        </View>
        {custom ? (
          <Input
            error={invalid ? t("owner.shop.window.invalid") : undefined}
            keyboardType="number-pad"
            label={t("owner.shop.window.custom")}
            onChangeText={(value) => { setText(value); choose(parseCustomWindow(value)); }}
            placeholder={t("examples.windowDays")}
            testID="window-custom"
            value={text}
          />
        ) : null}
        {days !== null ? <Text className="text-sm font-sans text-neutral-600" testID="window-helper">{t("owner.shop.window.helper", { count: days })}</Text> : null}
      </View>
    </Card>
  );
}
