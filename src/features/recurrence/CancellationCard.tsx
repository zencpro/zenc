import { MessageCircle } from "lucide-react-native";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";

import { ConfirmDialog } from "../../components/domain/ConfirmDialog";
import { ContactLink } from "../../components/domain/ContactLink";
import { Button } from "../../components/ui/Button";
import { Card } from "../../components/ui/Card";
import { whatsappUrl } from "../clients/format";
import { PlanSummary } from "./PlanSummary";
import { recurrenceLabel } from "./pricing";
import type { CancellationRequest } from "./requests-api";

// A customer asked to cancel an active plan: Accept ends it, Keep plan declines. Shared by the owner and professional screens.
export function CancellationCard({ busy, onDecide, request }: { busy: boolean; onDecide: (accept: boolean) => void; request: CancellationRequest }) {
  const { t } = useTranslation();
  const [confirmingAccept, setConfirmingAccept] = useState(false);

  return (
    <Card testID={`cancellation-${request.seriesId}`} variant="outlined">
      <View className="gap-2">
        <PlanSummary periodicity={recurrenceLabel(t, request.weeks)} title={request.serviceName} />
        <Text className="text-sm font-sans text-neutral-700">{request.customerName}</Text>
        <Text className="text-sm font-sans text-neutral-700">{request.professionalName}</Text>
        <View className="flex-row flex-wrap items-center gap-2">
          <Button disabled={busy} label={t("recurrence.acceptCancellation")} onPress={() => setConfirmingAccept(true)} size="sm" testID={`cancellation-accept-${request.seriesId}`} variant="danger" />
          <Button disabled={busy} label={t("recurrence.keepPlan")} onPress={() => onDecide(false)} size="sm" testID={`cancellation-decline-${request.seriesId}`} variant="outline" />
          {request.customerPhone ? (
            <ContactLink fill={false} icon={MessageCircle} testID={`cancellation-whatsapp-${request.seriesId}`} url={whatsappUrl(request.customerPhone)}>{t("professional.clients.whatsapp")}</ContactLink>
          ) : null}
        </View>
      </View>
      <ConfirmDialog
        body={t("confirm.acceptCancellation.body")}
        busy={busy}
        cancelLabel={t("common.back")}
        confirmLabel={t("recurrence.acceptCancellation")}
        onCancel={() => setConfirmingAccept(false)}
        onConfirm={() => {
          setConfirmingAccept(false);
          onDecide(true);
        }}
        title={t("confirm.acceptCancellation.title")}
        visible={confirmingAccept}
      />
    </Card>
  );
}
