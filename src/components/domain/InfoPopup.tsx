import { X } from "lucide-react-native";
import type { PropsWithChildren } from "react";
import { useTranslation } from "react-i18next";
import { Modal, Pressable, Text, View } from "react-native";

import { useColors } from "../../lib/design/theme/ThemeProvider";

// A short explanation, or a short choice (`children`), in the project's floating window (the AppointmentSheet pattern): a centred card, an X at the top right, a tap outside closes it.
export function InfoPopup({ body, children, onClose, testID, title, visible }: PropsWithChildren<{ body?: string; onClose: () => void; testID: string; title: string; visible: boolean }>) {
  const colors = useColors();
  const { t } = useTranslation();

  if (!visible) return null;

  return (
    <Modal animationType="fade" onRequestClose={onClose} transparent visible>
      <Pressable className="flex-1 items-center justify-center bg-black/40 p-5" onPress={onClose} testID={`${testID}-backdrop`}>
        <Pressable className="w-full max-w-[420px] gap-3 rounded-2xl bg-surface p-5" onPress={() => undefined} testID={testID}>
          <View className="flex-row items-start justify-between gap-2">
            <Text accessibilityRole="header" className="flex-1 text-xl font-display-semibold text-ink">{title}</Text>
            <Pressable accessibilityLabel={t("agendaCard.close")} accessibilityRole="button" className="h-11 w-11 items-center justify-center" hitSlop={8} onPress={onClose} testID={`${testID}-close`}>
              <X color={colors.ink} size={22} />
            </Pressable>
          </View>
          {body ? <Text className="text-base font-sans text-neutral-700">{body}</Text> : null}
          {children}
        </Pressable>
      </Pressable>
    </Modal>
  );
}
