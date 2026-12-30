import { ChevronRight, MessageCircle, Phone, X } from "lucide-react-native";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Modal, Pressable, Text, View } from "react-native";

import { isOpenStatus } from "../../features/appointments/agenda-actions";
import { telUrl, whatsappUrl } from "../../features/clients/format";
import { useColors } from "../../lib/design/theme/ThemeProvider";
import { Button } from "../ui/Button";
import { ConfirmDialog } from "./ConfirmDialog";
import { ContactLink } from "./ContactLink";
import { formatPriceBRL } from "./ServiceCard";
import { StatusBadge } from "./StatusBadge";
import type { AppointmentStatus } from "./StatusBadge";
import { WarningMark } from "./WarningMark";

export type SheetAppointment = {
  linkMark?: string | null;
  linkWarning?: string | null;
  professionalName?: string;
  customerName: string;
  customerPhone: string | null;
  dateLabel: string;
  id: string;
  notes: string | null;
  packageName?: string | null;
  priceCents: number | null;
  priceOnRequest?: boolean;
  serviceName: string;
  status: AppointmentStatus;
  timeLabel: string;
};

export type AppointmentSheetProps = {
  appointment: SheetAppointment | null;
  busy: boolean;
  onCancel: () => void;
  onClose: () => void;
  onCorrectPrice?: () => void;
  onMove?: () => void;
  onOpenCustomer?: () => void;
  // The pre-filled WhatsApp link to agree the price of a price-on-request appointment that has none yet.
  priceMessageUrl?: string | null;
  remindUrl?: string | null;
  testPrefix: "professional" | "owner";
};

export function AppointmentSheet({ appointment, busy, onCancel, onClose, onCorrectPrice, onMove, onOpenCustomer, priceMessageUrl, remindUrl, testPrefix }: AppointmentSheetProps) {
  const colors = useColors();
  const { t } = useTranslation();
  const [confirmingCancel, setConfirmingCancel] = useState(false);
  const wasBusyRef = useRef(false);

  // Opening another appointment or closing the sheet resets the cancel confirmation.
  useEffect(() => {
    setConfirmingCancel(false);
    wasBusyRef.current = false;
  }, [appointment?.id]);

  // Close the confirmation dialog once the action finishes, whether it succeeded or failed.
  useEffect(() => {
    if (wasBusyRef.current && !busy) {
      setConfirmingCancel(false);
    }
    wasBusyRef.current = busy;
  }, [busy]);

  if (!appointment) return null;
  const id = appointment.id;
  const open = isOpenStatus(appointment.status);
  const handleClose = () => {
    setConfirmingCancel(false);
    onClose();
  };

  return (
    <Modal
      animationType="fade"
      onRequestClose={() => (confirmingCancel ? setConfirmingCancel(false) : handleClose())}
      transparent
      visible
    >
      <Pressable className="flex-1 items-center justify-center bg-black/40 p-5" onPress={handleClose} testID={`${testPrefix}-sheet-backdrop`}>
        <Pressable className="w-full max-w-[420px] gap-3 rounded-2xl bg-surface p-5" onPress={() => undefined} testID={`${testPrefix}-sheet`}>
          <View className="flex-row items-start justify-between gap-2">
            <View className="flex-1 gap-1">
              <Text className="text-xl font-display-semibold text-ink" style={{ fontVariant: ["tabular-nums"] }}>{appointment.dateLabel} · {appointment.timeLabel}</Text>
              <StatusBadge status={appointment.status} />
              {appointment.linkWarning ? <WarningMark testID={`${testPrefix}-sheet-refused`} text={appointment.linkWarning} /> : null}
              {appointment.linkMark ? <Text className="text-sm font-sans text-neutral-700" testID={`${testPrefix}-sheet-link-mark`}>{appointment.linkMark}</Text> : null}
            </View>
            <Pressable accessibilityLabel={t("agendaCard.close")} accessibilityRole="button" className="h-11 w-11 items-center justify-center" hitSlop={8} onPress={handleClose} testID={`${testPrefix}-sheet-close`}>
              <X color={colors.ink} size={22} />
            </Pressable>
          </View>

          {onOpenCustomer ? (
            <Pressable accessibilityRole="button" className="min-h-[44px] flex-row items-center justify-between rounded-xl border border-neutral-200 px-4" onPress={onOpenCustomer} testID={`${testPrefix}-appointment-customer-${id}`}>
              <View>
                <Text className="text-xs font-sans text-neutral-500">{t("agendaCard.customer")}</Text>
                <Text className="text-base font-sans-semibold text-ink">{appointment.customerName}</Text>
              </View>
              <ChevronRight color={colors.neutral[500]} size={20} />
            </Pressable>
          ) : (
            <View className="min-h-[44px] justify-center rounded-xl border border-neutral-200 px-4" testID={`${testPrefix}-appointment-customer-${id}`}>
              <Text className="text-xs font-sans text-neutral-500">{t("agendaCard.customer")}</Text>
              <Text className="text-base font-sans-semibold text-ink">{appointment.customerName}</Text>
            </View>
          )}

          <View className="gap-1">
            <Text className="text-base font-sans-medium text-ink">{appointment.serviceName} · {appointment.priceCents === null ? t("common.priceOnRequest") : formatPriceBRL(appointment.priceCents)}</Text>
            {appointment.packageName ? <Text className="text-sm font-sans text-accent" testID={`${testPrefix}-appt-package-${id}`}>{appointment.packageName}</Text> : null}
            {appointment.professionalName ? <Text className="text-sm font-sans text-neutral-600">{t("agendaCard.professional")}: {appointment.professionalName}</Text> : null}
            {appointment.notes ? <Text className="text-sm font-sans text-neutral-600">{t("agendaCard.notes")}: {appointment.notes}</Text> : null}
          </View>

          <View className="flex-row gap-3">
            <ContactLink icon={MessageCircle} testID={`${testPrefix}-appt-whatsapp-${id}`} url={whatsappUrl(appointment.customerPhone)}>{t("professional.clients.whatsapp")}</ContactLink>
            <ContactLink icon={Phone} testID={`${testPrefix}-appt-call-${id}`} url={telUrl(appointment.customerPhone)}>{t("professional.clients.call")}</ContactLink>
          </View>
          {appointment.priceCents === null && priceMessageUrl ? (
            <View className="flex-row">
              <ContactLink icon={MessageCircle} testID={`${testPrefix}-appt-whatsapp-price-${id}`} url={priceMessageUrl}>{t("professional.agenda.priceWhatsapp")}</ContactLink>
            </View>
          ) : null}
          {remindUrl ? (
            <View className="flex-row">
              <ContactLink icon={MessageCircle} testID={`${testPrefix}-remind-${id}`} url={remindUrl}>{t("professional.agenda.remind")}</ContactLink>
            </View>
          ) : null}

          {open && appointment.priceOnRequest && appointment.priceCents !== null && onCorrectPrice ? <Button disabled={busy} label={t("professional.agenda.correctPrice")} onPress={onCorrectPrice} testID={`${testPrefix}-correct-price-${id}`} variant="outline" /> : null}
          {open && onMove ? <Button disabled={busy} label={t("professional.agenda.moveAppointment")} onPress={onMove} testID={`${testPrefix}-move-${id}`} variant="outline" /> : null}
          {open ? (
            <Button
              disabled={busy}
              label={t("professional.agenda.cancelAppointment")}
              onPress={() => setConfirmingCancel(true)}
              testID={`${testPrefix}-cancel-${id}`}
              variant="danger"
            />
          ) : null}
        </Pressable>
      </Pressable>
      <ConfirmDialog
        body={t("confirm.cancelAppointment.bodyStaff")}
        busy={busy}
        cancelLabel={t("confirm.cancelAppointment.keep")}
        confirmLabel={t("confirm.cancelAppointment.confirm")}
        inline
        onCancel={() => setConfirmingCancel(false)}
        onConfirm={onCancel}
        title={t("confirm.cancelAppointment.title")}
        visible={confirmingCancel}
      />
    </Modal>
  );
}
