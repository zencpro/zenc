import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";

import { formatPriceBRL } from "../../components/domain/ServiceCard";
import { Button } from "../../components/ui/Button";
import { Card } from "../../components/ui/Card";
import { discountPercent } from "./shares";
import { validityText } from "./format";
import type { Package } from "./types";

// One catalogue package: name, what is in it, validity, the total with the discount against the services' normal prices.
export function PackageCard({ onEdit, onRequest, pkg }: { onEdit?: () => void; onRequest?: () => void; pkg: Package }) {
  const { t } = useTranslation();
  const discount = discountPercent(pkg.normalCents, pkg.priceCents);

  return (
    <Card testID={`package-${pkg.id}`} variant="outlined">
      <View className="gap-2">
        <Text className="text-lg font-display-semibold text-ink">{pkg.name}{pkg.active ? "" : ` ${t("owner.packages.inactive")}`}</Text>
        {pkg.description ? <Text className="text-sm font-sans text-neutral-600">{pkg.description}</Text> : null}
        <View className="gap-1">
          {pkg.items.map((item) => (
            <Text className="text-sm font-sans text-neutral-700" key={item.serviceId}>{item.quantity}× {item.serviceName}</Text>
          ))}
        </View>
        <Text className="text-sm font-sans text-neutral-600">{validityText(t, pkg.validityDays)}</Text>
        <View className="flex-row flex-wrap items-baseline gap-x-2">
          <Text className="text-xl font-display-semibold text-ink" testID={`package-price-${pkg.id}`}>{formatPriceBRL(pkg.priceCents)}</Text>
          {discount !== null && discount > 0 ? <Text className="text-sm font-sans-medium text-success-500">{t("owner.packages.discount", { percent: discount })}</Text> : null}
        </View>
        <Text className="text-xs font-sans text-neutral-500">{t("owner.packages.reference", { normal: formatPriceBRL(pkg.normalCents), total: formatPriceBRL(pkg.priceCents) })}</Text>
        {onRequest ? <Button label={t("packages.customer.request")} onPress={onRequest} testID={`package-request-${pkg.id}`} /> : null}
        {onEdit ? (
          <View className="flex-row">
            <Button label={t("common.edit")} onPress={onEdit} size="sm" testID={`package-edit-${pkg.id}`} variant="outline" />
          </View>
        ) : null}
      </View>
    </Card>
  );
}
