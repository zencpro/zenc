import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";

import type { PackageStatus } from "./types";

const CLASSNAME: Record<PackageStatus, { box: string; text: string }> = {
  active: { box: "bg-success-500/10", text: "text-success-500" },
  completed: { box: "bg-neutral-100", text: "text-neutral-600" },
  ended: { box: "bg-neutral-100", text: "text-neutral-500" },
  expired: { box: "bg-neutral-100", text: "text-neutral-500" },
  pending: { box: "bg-accent/10", text: "text-accent" },
};

// Package status pill (the appointment StatusBadge has other statuses): active green, pending in the shop accent, the rest neutral.
export function PackageStatusBadge({ status, testID }: { status: PackageStatus; testID?: string }) {
  const { t } = useTranslation();
  const label = t(`packages.status.${status}`);

  return (
    <View accessibilityLabel={label} className={`self-start rounded-full px-3 py-1 ${CLASSNAME[status].box}`} testID={testID}>
      <Text className={`text-xs font-sans-semibold ${CLASSNAME[status].text}`}>{label}</Text>
    </View>
  );
}

// "Pago" / "A pagar": business-only information.
export function PaidBadge({ paid, testID }: { paid: boolean; testID?: string }) {
  const { t } = useTranslation();

  return (
    <View className={`self-start rounded-full px-3 py-1 ${paid ? "bg-success-500/10" : "bg-warning-400/30"}`} testID={testID}>
      <Text className={`text-xs font-sans-semibold ${paid ? "text-success-500" : "text-ink"}`}>{paid ? t("packages.paid") : t("packages.unpaid")}</Text>
    </View>
  );
}
