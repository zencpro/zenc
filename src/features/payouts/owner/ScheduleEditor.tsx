import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";

import { Button } from "../../../components/ui/Button";
import { DateInput } from "../../../components/ui/MaskedInputs";
import { errorMessage } from "../../../i18n/errors";
import { useSupabaseSession } from "../../../providers/AppProviders";
import { setProfessionalPayoutSchedule } from "../api";
import { isValidSchedule, scheduleText } from "../schedule";
import type { PayoutScheduleConfig } from "../types";
import { ScheduleFields, toScheduleConfig, toScheduleDraft } from "./ScheduleFields";

type Props = {
  professionalId: string;
  current: { config: PayoutScheduleConfig; trackingStart: string | null };
  onFeedback: (message: string, variant: "error" | "success") => void;
};

export function ScheduleEditor({ professionalId, current, onFeedback }: Props) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { supabase } = useSupabaseSession();
  const [draft, setDraft] = useState(() => toScheduleDraft(current.config));
  const [trackingStart, setTrackingStart] = useState(current.trackingStart ?? "");

  const config = toScheduleConfig(draft);
  const dateOk = trackingStart === "" || /^\d{4}-\d{2}-\d{2}$/.test(trackingStart);
  const valid = isValidSchedule(config) && dateOk;

  const save = useMutation({
    mutationFn: () => setProfessionalPayoutSchedule(supabase, professionalId, config, trackingStart === "" ? null : trackingStart),
    onError: (error) => onFeedback(errorMessage(error, t, t("owner.professionals.compensationError")), "error"),
    onSuccess: () => {
      onFeedback(t("payouts.schedule.saved"), "success");
      void queryClient.invalidateQueries({ queryKey: ["owner-professionals"] });
      void queryClient.invalidateQueries({ queryKey: ["payout-overview"] });
    },
  });

  return (
    <View className="gap-2">
      <Text accessibilityRole="header" className="text-base font-display-semibold text-ink">{t("payouts.schedule.label")}</Text>
      <Text className="text-sm font-sans text-neutral-600" testID="payout-schedule-summary">{scheduleText(t, current.config)}</Text>
      <ScheduleFields allowNone onChange={setDraft} value={draft} />
      <DateInput label={t("payouts.schedule.trackingStart")} onChangeValue={setTrackingStart} testID="payout-tracking-start" value={trackingStart} />
      <Button disabled={!valid || save.isPending} label={t("payouts.schedule.save")} onPress={() => save.mutate()} size="sm" testID="payout-schedule-save" />
    </View>
  );
}
