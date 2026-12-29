import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";

import { Button } from "../../components/ui/Button";
import { TimeInput } from "../../components/ui/MaskedInputs";

// "HH:MM" on a 5-minute mark, or null.
export function parseStaffTime(value: string): string | null {
  const match = /^(\d{2}):(\d{2})$/.exec(value);
  if (!match) return null;

  const hours = Number(match[1]);
  const minutes = Number(match[2]);

  return hours < 24 && minutes < 60 && minutes % 5 === 0 ? value : null;
}

// "Outro horário": any start on a 5-minute mark, for the staff. The parent decides whether it needs the confirmation.
export function OtherTimeField({ busy = false, onUse }: { busy?: boolean; onUse: (localTime: string) => void | Promise<unknown> }) {
  const { t } = useTranslation();
  const [value, setValue] = useState("");
  const time = parseStaffTime(value);
  const typedFully = value.length === 5;

  return (
    <View className="gap-2" testID="other-time">
      <TimeInput label={t("staffOverride.otherTimeLabel")} onChangeValue={setValue} testID="other-time-input" value={value} />
      {typedFully && time === null ? <Text className="text-sm font-sans text-neutral-600">{t("staffOverride.otherTimeHint")}</Text> : null}
      <Button disabled={busy || time === null} label={t("staffOverride.otherTimeUse")} onPress={() => { if (time) return onUse(time); }} testID="other-time-use" />
    </View>
  );
}
