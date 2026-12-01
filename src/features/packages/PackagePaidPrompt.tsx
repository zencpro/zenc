import { useTranslation } from "react-i18next";
import { Modal, Pressable, Text, View } from "react-native";

import { Button } from "../../components/ui/Button";

// "Pacote pago?" after the first appointment of an unpaid package is completed (owner only). A centred card; tapping outside is "Agora não".
export function PackagePaidPrompt({ busy, onLater, onYes, packageName, visible }: { busy: boolean; onLater: () => void; onYes: () => void; packageName: string; visible: boolean }) {
  const { t } = useTranslation();

  if (!visible) return null;

  return (
    <Modal animationType="fade" onRequestClose={onLater} transparent visible>
      <Pressable className="flex-1 items-center justify-center bg-black/40 p-5" onPress={onLater}>
        <Pressable className="w-full max-w-[360px] gap-3 rounded-2xl bg-surface p-5" onPress={() => undefined} testID="package-paid-prompt">
          <Text accessibilityRole="header" className="text-xl font-display-semibold text-ink">{t("owner.packages.paidPromptTitle")}</Text>
          <Text className="text-base font-sans text-neutral-700">{t("owner.packages.paidPromptBody", { name: packageName })}</Text>
          <View className="gap-2">
            <Button disabled={busy} label={t("owner.packages.paidPromptYes")} onPress={onYes} testID="package-paid-yes" variant="dark" />
            <Button disabled={busy} label={t("owner.packages.paidPromptLater")} onPress={onLater} testID="package-paid-later" variant="outline" />
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}
