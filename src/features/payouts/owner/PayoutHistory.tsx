import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";

import { ConfirmDialog } from "../../../components/domain/ConfirmDialog";
import { formatPriceBRL } from "../../../components/domain/ServiceCard";
import { Button } from "../../../components/ui/Button";
import { formatDayMonth } from "../format";
import type { PayoutListItem } from "../types";

export function PayoutHistory({ busy = false, items, onDelete }: { busy?: boolean; items: PayoutListItem[]; onDelete: (id: string) => void }) {
  const { t } = useTranslation();
  const [removing, setRemoving] = useState<PayoutListItem | null>(null);

  if (items.length === 0) return <Text className="text-sm font-sans text-neutral-600">{t("payouts.historyEmpty")}</Text>;

  return (
    <View className="gap-2">
      {items.map((item) => (
        <View key={item.id} className="flex-row items-center justify-between gap-2" testID={`payout-row-${item.id}`}>
          <Text className="flex-1 text-sm font-sans text-ink">{`${formatDayMonth(item.paidOn)} · ${item.professionalName} · ${formatPriceBRL(item.amountCents)}${item.note ? ` · ${item.note}` : ""}`}</Text>
          <Button
            disabled={busy}
            label={t("payouts.delete")}
            onPress={() => setRemoving(item)}
            size="sm"
            testID={`payout-delete-${item.id}`}
            variant="outline"
          />
        </View>
      ))}
      <ConfirmDialog
        body={t("confirm.deletePayout.body")}
        busy={busy}
        cancelLabel={t("common.cancel")}
        confirmLabel={t("payouts.delete")}
        onCancel={() => setRemoving(null)}
        onConfirm={() => {
          if (!removing) return;
          const id = removing.id;
          setRemoving(null);
          onDelete(id);
        }}
        title={t("confirm.deletePayout.title")}
        visible={removing !== null}
      />
    </View>
  );
}
