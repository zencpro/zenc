import { useTranslation } from "react-i18next";
import { Pressable, Text, View } from "react-native";

import { Card } from "../../components/ui/Card";
import { useLanguage } from "../../i18n/use-language";
import { formatDateNumeric } from "../../lib/i18n/format";
import { remainingServicesText } from "./format";
import { PackageStatusBadge, PaidBadge } from "./PackageStatusBadge";
import type { SoldPackage } from "./types";

// A row of the "Vendidos" list. `showPayment` and `showCustomer` are the business's view (the customer sees neither payment nor their own name).
export function SoldPackageCard({ onPress, showCustomer = true, showPayment = true, sold }: { onPress: () => void; showCustomer?: boolean; showPayment?: boolean; sold: SoldPackage }) {
  const { t } = useTranslation();
  const language = useLanguage();
  const running = sold.status === "active";

  return (
    <Pressable accessibilityRole="button" onPress={onPress} testID={`sold-package-${sold.id}`}>
      <Card variant="outlined">
        <View className="gap-2">
          <View className="flex-row flex-wrap items-center gap-2">
            <PackageStatusBadge status={sold.status} testID={`sold-status-${sold.id}`} />
            {showPayment && sold.status !== "ended" && sold.status !== "expired" ? <PaidBadge paid={sold.paidAt !== null} testID={`sold-paid-${sold.id}`} /> : null}
          </View>
          <Text className="text-lg font-display-semibold text-ink">{sold.name}</Text>
          {!showCustomer && sold.shopName ? <Text className="text-sm font-sans-medium text-neutral-700">{sold.shopName}</Text> : null}
          {showCustomer ? <Text className="text-sm font-sans-medium text-neutral-700">{sold.customerName}</Text> : null}
          {running ? <Text className="text-sm font-sans text-neutral-600">{remainingServicesText(t, sold.remainingTotal)}</Text> : null}
          {sold.expiresOn ? <Text className="text-xs font-sans text-neutral-500">{t("owner.packages.validUntil", { date: formatDateNumeric(sold.expiresOn, language) })}</Text> : null}
          {sold.noShowCount > 0 ? <Text className="text-xs font-sans text-danger-500" testID={`sold-noshows-${sold.id}`}>{t("owner.packages.noShows", { count: sold.noShowCount })}</Text> : null}
        </View>
      </Card>
    </Pressable>
  );
}
