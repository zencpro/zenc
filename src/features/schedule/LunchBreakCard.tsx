import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";

import { ConfirmDialog } from "../../components/domain/ConfirmDialog";
import { Button } from "../../components/ui/Button";
import { Card } from "../../components/ui/Card";
import { TimeInput } from "../../components/ui/MaskedInputs";
import { errorMessage } from "../../i18n/errors";
import { useConfirmation } from "../../lib/use-confirmation";
import { useSupabaseSession } from "../../providers/AppProviders";
import { setMyLunchBreak } from "../professionals/api";

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

export const LUNCH_SAVE_MUTATION_KEY = ["set-my-lunch-break"] as const;

export type LunchBreakCardProps = {
  busy?: boolean;
  lunch: { end: string; start: string } | null;
  notice?: ReactNode;
  onFeedback: (message: string, variant: "error" | "success") => void;
  testID?: string;
};

export function LunchBreakCard({ busy = false, lunch, notice, onFeedback, testID }: LunchBreakCardProps) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { supabase } = useSupabaseSession();
  // Keep typed drafts separate so late refetches never replace what the user is typing.
  const [typed, setTyped] = useState<{ end?: string; start?: string }>({});

  const start = typed.start ?? lunch?.start ?? "";
  const end = typed.end ?? lunch?.end ?? "";
  const lunchValid = TIME.test(start) && TIME.test(end) && start < end;

  const saveLunch = useMutation({
    mutationFn: (value: { end: string; start: string } | null) => setMyLunchBreak(supabase, value),
    mutationKey: LUNCH_SAVE_MUTATION_KEY,
    onError: (caught) => onFeedback(errorMessage(caught, t, t("professional.availability.lunchError")), "error"),
    onSuccess: async (_data, sent) => {
      onFeedback(t("professional.availability.lunchSaved"), "success");
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["my-lunch"] }),
        queryClient.invalidateQueries({ queryKey: ["owner-lunch"] }),
        queryClient.invalidateQueries({ queryKey: ["professional-slots"] }),
        queryClient.invalidateQueries({ queryKey: ["available-slots"] }),
      ]);
      // Keep any field edited again while the save or refetch was running.
      setTyped((current) => {
        if (!sent) return {};
        const next = { ...current };
        if (next.start === sent.start) delete next.start;
        if (next.end === sent.end) delete next.end;

        return next;
      });
    },
  });

  const lunchConfirm = useConfirmation<true>(saveLunch.isPending);
  const disabled = busy || saveLunch.isPending;

  return (
    <>
      <Text accessibilityRole="header" className="text-xl font-display-semibold text-ink">{t("schedule.lunchTitle")}</Text>
      {notice}
      <Card testID={testID} variant="outlined">
        <View className="gap-3">
          <Text className="text-sm font-sans text-neutral-600">{t("professional.availability.lunchHint")}</Text>
          <View className="flex-row items-end gap-2">
            <View className="flex-1"><TimeInput editable={!busy} label={t("common.startTime")} onChangeValue={(value) => setTyped((current) => ({ ...current, start: value }))} testID="lunch-start" value={start} /></View>
            <View className="flex-1"><TimeInput editable={!busy} label={t("common.endTime")} onChangeValue={(value) => setTyped((current) => ({ ...current, end: value }))} testID="lunch-end" value={end} /></View>
          </View>
          <Button disabled={disabled || !lunchValid} label={t("professional.availability.lunchSave")} onPress={() => saveLunch.mutate({ end, start })} testID="lunch-save" />
          {lunch ? <Button disabled={disabled} label={t("professional.availability.lunchRemove")} onPress={() => lunchConfirm.ask(true)} testID="lunch-remove" variant="outline" /> : null}
        </View>
      </Card>
      <ConfirmDialog
        body={t("confirm.removeLunch.body")}
        busy={saveLunch.isPending}
        cancelLabel={t("common.cancel")}
        confirmLabel={t("common.remove")}
        onCancel={lunchConfirm.cancel}
        onConfirm={() => lunchConfirm.confirm(() => saveLunch.mutate(null, { onSettled: lunchConfirm.cancel }))}
        title={t("confirm.removeLunch.title")}
        visible={lunchConfirm.target !== null}
      />
    </>
  );
}
