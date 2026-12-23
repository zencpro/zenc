import { X } from "lucide-react-native";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Modal, Pressable, Text, View } from "react-native";

import { Button } from "../../components/ui/Button";
import { IntegerInput, MoneyInput } from "../../components/ui/MaskedInputs";
import { useColors } from "../../lib/design/theme/ThemeProvider";
import { centsToReaisInput, parseReaisToCents } from "../../lib/money";

export type PricePromptAppointment = { durationMinutes: number; id: string; priceCents: number | null; serviceName: string };

// "Definir valor e confirmar" / "Corrigir valor": the agreed price of a price-on-request appointment (required) and its duration, which starts as the
// estimate. A centred card: X top-right, tap outside closes.
export function PricePrompt({ appointment, busy, confirm, error, onClose, onSubmit }: {
  appointment: PricePromptAppointment | null;
  busy: boolean;
  confirm: boolean;
  error: string | null;
  onClose: () => void;
  onSubmit: (input: { durationMinutes: number | null; priceCents: number }) => void;
}) {
  const { t } = useTranslation();
  const colors = useColors();
  const [price, setPrice] = useState("");
  const [duration, setDuration] = useState("");

  useEffect(() => {
    if (!appointment) return;
    setPrice(appointment.priceCents === null ? "" : centsToReaisInput(appointment.priceCents));
    setDuration(String(appointment.durationMinutes));
  }, [appointment?.id]);

  if (!appointment) return null;

  const priceCents = parseReaisToCents(price);
  const minutes = /^\d{1,4}$/.test(duration.trim()) ? Number(duration.trim()) : null;
  const valid = priceCents !== null && minutes !== null && minutes > 0;

  return (
    <Modal animationType="fade" onRequestClose={onClose} transparent visible>
      <Pressable className="flex-1 items-center justify-center bg-black/40 p-5" onPress={onClose} testID="price-prompt-backdrop">
        <Pressable className="w-full max-w-[360px] gap-3 rounded-2xl bg-surface p-5" onPress={() => undefined} testID="price-prompt">
          <View className="flex-row items-start justify-between gap-2">
            <View className="flex-1 gap-1">
              <Text accessibilityRole="header" className="text-xl font-display-semibold text-ink">{t(confirm ? "professional.agenda.setPriceAndConfirm" : "professional.agenda.correctPrice")}</Text>
              <Text className="text-sm font-sans text-neutral-600">{appointment.serviceName}</Text>
            </View>
            <Pressable accessibilityLabel={t("agendaCard.close")} accessibilityRole="button" className="h-11 w-11 items-center justify-center" hitSlop={8} onPress={onClose} testID="price-prompt-close">
              <X color={colors.ink} size={22} />
            </Pressable>
          </View>
          <MoneyInput label={t("professional.agenda.priceLabel")} onChangeValue={setPrice} testID="price-prompt-price" value={price} />
          <IntegerInput label={t("professional.agenda.priceDurationLabel")} maxDigits={4} onChangeValue={setDuration} placeholder={t("examples.minutes")} testID="price-prompt-duration" value={duration} />
          {error ? <Text className="text-sm font-sans text-danger-500" testID="price-prompt-error">{error}</Text> : null}
          <Button
            disabled={!valid || busy}
            label={t(confirm ? "professional.agenda.priceSubmitConfirm" : "professional.agenda.priceSubmitCorrect")}
            onPress={() => { if (valid) onSubmit({ durationMinutes: minutes === appointment.durationMinutes ? null : minutes, priceCents }); }}
            testID="price-prompt-submit"
            variant="dark"
          />
        </Pressable>
      </Pressable>
    </Modal>
  );
}
