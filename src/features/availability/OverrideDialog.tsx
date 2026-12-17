import { useTranslation } from "react-i18next";
import { Modal, Pressable, Text, View } from "react-native";

import { Button } from "../../components/ui/Button";

// The confirmation of every staff booking that is not free: a centred card, tapping outside (or Android Back) is "Cancelar". `reasons` come from
// the server (occupied / blocked / closed_day / outside_hours); `extend` is the wording of making an appointment longer; `message` replaces the wording (the service that only runs into the next appointment).
export function OverrideDialog({ busy = false, extend = false, message: customMessage, onCancel, onConfirm, reasons, visible }: { busy?: boolean; extend?: boolean; message?: string; onCancel: () => void; onConfirm: () => void; reasons: readonly string[]; visible: boolean }) {
  const { t } = useTranslation();

  if (!visible) return null;

  const occupied = reasons.includes("occupied");
  const outside = reasons.some((reason) => reason !== "occupied");
  const message = customMessage ?? (extend && occupied ? t("staffOverride.extendConfirm") : occupied && outside ? t("staffOverride.bothConfirm") : occupied ? t("staffOverride.occupiedConfirm") : t("staffOverride.outsideConfirm"));

  return (
    <Modal animationType="fade" onRequestClose={onCancel} transparent visible>
      <Pressable className="flex-1 items-center justify-center bg-black/40 p-5" onPress={onCancel}>
        <Pressable className="w-full max-w-[360px] gap-4 rounded-2xl bg-surface p-5" onPress={() => undefined} testID="override-dialog">
          <Text accessibilityRole="header" className="text-lg font-display-semibold text-ink">{message}</Text>
          <View className="gap-2">
            <Button disabled={busy} label={extend ? t("staffOverride.extendYes") : t("staffOverride.confirm")} onPress={onConfirm} testID="override-confirm" variant="dark" />
            <Button disabled={busy} label={t("staffOverride.cancel")} onPress={onCancel} testID="override-cancel" variant="outline" />
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}
