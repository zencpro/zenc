import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";

import { StatusBadge } from "../../components/domain/StatusBadge";
import { formatPriceBRL } from "../../components/domain/ServiceCard";
import { Button } from "../../components/ui/Button";
import { Card } from "../../components/ui/Card";
import { useLanguage } from "../../i18n/use-language";
import { formatInstantInShopTime } from "../../lib/dates/shop-time";
import { formatDateNumeric } from "../../lib/i18n/format";
import { remainingServicesText } from "./format";
import { PackageStatusBadge, PaidBadge } from "./PackageStatusBadge";
import { canBookNext, canEnd } from "./rules";
import type { PackageItemProgress, SoldPackageDetail } from "./types";

export type PackageRole = "customer" | "owner" | "professional";

// The sold package as one screen body: status, progress per item, the package's appointments and the actions each role may take.
// Owner: mark paid / unpaid and end. Owner and professional: book the next item. Customer (Part B): book the next item only, no payment.
export function PackageDetail({ busy = false, detail, onBookItem, onBookNext, onEnd, onTogglePaid, role }: {
  busy?: boolean;
  detail: SoldPackageDetail;
  onBookItem?: (item: PackageItemProgress) => void;
  onBookNext?: () => void;
  onEnd?: () => void;
  onTogglePaid?: () => void;
  role: PackageRole;
}) {
  const { t } = useTranslation();
  const language = useLanguage();
  const showPayment = role !== "customer";

  return (
    <View className="gap-4" testID="package-detail">
      <Card variant="outlined">
        <View className="gap-2">
          <View className="flex-row flex-wrap items-center gap-2">
            <PackageStatusBadge status={detail.status} testID="detail-status" />
            {showPayment && detail.status !== "ended" && detail.status !== "expired" ? <PaidBadge paid={detail.paidAt !== null} testID="detail-paid" /> : null}
          </View>
          <Text className="text-xl font-display-semibold text-ink">{detail.name}</Text>
          {role !== "customer" ? <Text className="text-sm font-sans-medium text-neutral-700">{t("owner.packages.customerLabel")}: {detail.customerName}</Text> : null}
          <Text className="text-lg font-display-semibold text-ink">{formatPriceBRL(detail.priceCents)}</Text>
          {detail.expiresOn ? <Text className="text-sm font-sans text-neutral-600">{t("owner.packages.validUntil", { date: formatDateNumeric(detail.expiresOn, language) })}</Text> : null}
          {detail.noShowCount > 0 ? <Text className="text-sm font-sans text-danger-500">{t("owner.packages.noShows", { count: detail.noShowCount })}</Text> : null}
          {detail.status === "active" ? <Text className="text-sm font-sans text-neutral-600">{remainingServicesText(t, detail.remainingTotal)}</Text> : null}
        </View>
      </Card>

      <View className="gap-2" testID="package-progress">
        {detail.items.map((item) => (
          <Card key={item.itemId} testID={`progress-${item.serviceId}`} variant="flat">
            <View className="flex-row items-center justify-between gap-3">
              <Text className="flex-1 text-base font-sans-medium text-ink">{item.serviceName}</Text>
              <Text className="text-base font-sans-semibold text-ink" testID={`progress-count-${item.serviceId}`}>{item.completed}/{item.quantity}</Text>
              {onBookItem && detail.status === "active" && item.remaining > 0 ? (
                <Button disabled={busy} label={t("packages.customer.book")} onPress={() => onBookItem(item)} size="sm" testID={`package-book-item-${item.serviceId}`} variant="outline" />
              ) : null}
            </View>
          </Card>
        ))}
      </View>

      <Text accessibilityRole="header" className="text-lg font-display-semibold text-ink">{t("owner.packages.appointments")}</Text>
      {detail.appointments.length === 0 ? <Text className="text-sm font-sans text-neutral-600">{t("owner.packages.noAppointments")}</Text> : null}
      {detail.appointments.map((appointment) => {
        const when = formatInstantInShopTime(new Date(appointment.startsAt), detail.shopTimezone);

        return (
          <Card key={appointment.id} testID={`package-appointment-${appointment.id}`} variant="outlined">
            <View className="gap-1">
              <View className="flex-row items-center justify-between gap-2">
                <Text className="text-base font-sans-semibold text-ink">{formatDateNumeric(when.localDate, language)} {when.localTime}</Text>
                <StatusBadge status={appointment.status} />
              </View>
              <Text className="text-sm font-sans text-neutral-600">{appointment.serviceName} · {appointment.professionalName}</Text>
            </View>
          </Card>
        );
      })}

      <View className="gap-2">
        {onBookNext && canBookNext(detail) ? <Button disabled={busy} label={t("owner.packages.bookNext")} onPress={onBookNext} size="lg" testID="package-book-next" /> : null}
        {role === "owner" && onTogglePaid && detail.status !== "ended" && detail.status !== "expired" ? (
          <Button disabled={busy} label={detail.paidAt ? t("owner.packages.unmarkPaid") : t("owner.packages.markPaid")} onPress={onTogglePaid} testID="package-toggle-paid" variant="outline" />
        ) : null}
        {role === "owner" && onEnd && canEnd(detail) ? <Button disabled={busy} label={t("owner.packages.end")} onPress={onEnd} testID="package-end" variant="danger" /> : null}
      </View>
    </View>
  );
}
