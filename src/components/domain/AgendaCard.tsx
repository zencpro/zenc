import { useTranslation } from "react-i18next";
import { Pressable, Text, View } from "react-native";

import type { QuickActions } from "../../features/appointments/agenda-actions";
import { Button } from "../ui/Button";
import { Card } from "../ui/Card";
import { StatusBadge } from "./StatusBadge";
import type { AppointmentStatus } from "./StatusBadge";
import { WarningMark } from "./WarningMark";

export type AgendaCardProps = {
  actions: QuickActions;
  // A price-on-request appointment whose price is still to be agreed: tagged "A combinar", and confirming it asks for the price.
  awaitingPrice?: boolean;
  appointmentId: string;
  busy: boolean;
  customerName: string;
  // "Agendado pela conta …" or "Telefone não reconhecido …".
  note?: string | null;
  // "Telefone não reconhecido pelo cliente": stands out, unlike the note.
  warning?: string | null;
  onComplete: () => void;
  onConfirm: () => void;
  onNoShow: () => void;
  onOpen: () => void;
  // The package this appointment belongs to, shown as a tag.
  packageName?: string | null;
  status: AppointmentStatus;
  subtitle?: string;
  testPrefix: "professional" | "owner";
  timeLabel: string;
};

// Only what the day needs at a glance; tapping the top part opens the details pop-up.
export function AgendaCard({ actions, awaitingPrice = false, appointmentId, busy, customerName, note, onComplete, onConfirm, onNoShow, onOpen, packageName, status, subtitle, testPrefix, timeLabel, warning }: AgendaCardProps) {
  const { t } = useTranslation();
  const hasActions = actions.confirm || actions.complete || actions.noShow;

  return (
    <Card testID={`${testPrefix}-appointment-${appointmentId}`}>
      <View className="gap-3">
        <Pressable accessibilityRole="button" className="gap-1" onPress={onOpen} testID={`${testPrefix}-appointment-card-${appointmentId}`}>
          <View className="flex-row items-center justify-between">
            <Text className="text-lg font-display-semibold text-ink" style={{ fontVariant: ["tabular-nums"] }}>{timeLabel}</Text>
            <StatusBadge status={status} />
          </View>
          <Text className="text-base font-sans-medium text-ink">{customerName}</Text>
          {note ? <Text className="text-sm font-sans text-neutral-700" testID={`${testPrefix}-link-mark-${appointmentId}`}>{note}</Text> : null}
          {warning ? <WarningMark testID={`${testPrefix}-refused-${appointmentId}`} text={warning} /> : null}
          {subtitle ? <Text className="text-sm font-sans text-neutral-600">{subtitle}</Text> : null}
          {awaitingPrice ? (
            <View className="flex-row self-start rounded-full bg-warning-400/30 px-3 py-1" testID={`${testPrefix}-price-tag-${appointmentId}`}>
              <Text className="text-xs font-sans-semibold text-ink">{t("professional.agenda.priceTag")}</Text>
            </View>
          ) : null}
          {packageName ? (
            <View className="flex-row self-start rounded-full bg-accent/10 px-3 py-1" testID={`${testPrefix}-package-tag-${appointmentId}`}>
              <Text className="text-xs font-sans-semibold text-accent">{packageName}</Text>
            </View>
          ) : null}
        </Pressable>
        {hasActions ? (
          <View className="flex-row flex-wrap gap-2">
            {actions.confirm ? <Button disabled={busy} label={t(awaitingPrice ? "professional.agenda.setPriceAndConfirm" : "professional.agenda.confirm")} onPress={onConfirm} size="sm" testID={`${testPrefix}-confirm-${appointmentId}`} /> : null}
            {actions.complete ? <Button disabled={busy} label={t("professional.agenda.complete")} onPress={onComplete} size="sm" testID={`${testPrefix}-complete-${appointmentId}`} /> : null}
            {actions.noShow ? <Button disabled={busy} label={t("professional.agenda.noShow")} onPress={onNoShow} size="sm" testID={`${testPrefix}-noshow-${appointmentId}`} variant="outline" /> : null}
          </View>
        ) : null}
      </View>
    </Card>
  );
}
