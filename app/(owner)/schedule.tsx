import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocalSearchParams } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";

import { EmptyState } from "../../src/components/domain/EmptyState";
import { InfoHint } from "../../src/components/domain/InfoHint";
import { ScreenHeader } from "../../src/components/domain/ScreenHeader";
import { SkeletonBlock } from "../../src/components/domain/SkeletonLoader";
import { Toast } from "../../src/components/domain/Toast";
import { Button } from "../../src/components/ui/Button";
import { Card } from "../../src/components/ui/Card";
import { DateInput, TimeInput } from "../../src/components/ui/MaskedInputs";
import { Screen } from "../../src/components/ui/Screen";
import { listOwnerProfessionals, listShopLunchBreaks } from "../../src/features/professionals/api";
import type { OwnerProfessional } from "../../src/features/professionals/types";
import {
  createScheduleOverride,
  createWorkingPeriod,
  deleteScheduleOverride,
  deleteWorkingPeriod,
  listOwnerScheduleOverrides,
  listOwnerWorkingPeriods,
} from "../../src/features/schedule/api";
import { copyShopHoursToProfessional } from "../../src/features/schedule/copy-shop-hours";
import type { ScheduleOverrideKind } from "../../src/features/schedule/types";
import { assertNoOverlappingWorkingPeriod, parseWorkingPeriodInput } from "../../src/features/schedule/validation";
import { useOwnerShopId } from "../../src/features/shops/use-owner-shop-id";
import { useLanguage } from "../../src/i18n/use-language";
import { errorMessage } from "../../src/i18n/errors";
import { formatInstantInShopTime } from "../../src/lib/dates/shop-time";
import { formatDateNumeric } from "../../src/lib/i18n/format";
import { useBack } from "../../src/lib/navigation/use-back";
import { useSupabaseSession } from "../../src/providers/AppProviders";

const WEEKDAY_KEYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"] as const;

export default function OwnerScheduleScreen() {
  const { t } = useTranslation();
  const language = useLanguage();
  const queryClient = useQueryClient();
  const { supabase } = useSupabaseSession();
  const { professional: wanted } = useLocalSearchParams<{ professional?: string }>();
  const shop = useOwnerShopId();
  const shopId = shop.data ?? null;
  const [feedback, setFeedback] = useState<{ message: string; variant: "error" | "success" } | null>(null);
  const [selectedProfessionalId, setSelectedProfessionalId] = useState<string | null>(null);
  const [weekday, setWeekday] = useState(1);
  const [startTime, setStartTime] = useState("09:00");
  const [endTime, setEndTime] = useState("18:00");
  const [localDate, setLocalDate] = useState(formatInstantInShopTime(new Date()).localDate);
  const [overrideKind, setOverrideKind] = useState<ScheduleOverrideKind>("block");
  const [isAllDayBlock, setIsAllDayBlock] = useState(true);
  const [overrideStartTime, setOverrideStartTime] = useState("16:00");
  const [overrideEndTime, setOverrideEndTime] = useState("18:00");

  const data = useQuery({
    enabled: shopId !== null,
    queryFn: async () => {
      const id = shopId ?? "";
      const [professionals, periods, overrides] = await Promise.all([listOwnerProfessionals(supabase, id), listOwnerWorkingPeriods(supabase, id), listOwnerScheduleOverrides(supabase, id)]);

      return { professionals, overrides, periods };
    },
    queryKey: ["owner-schedule", shopId],
  });
  const lunches = useQuery({ enabled: shopId !== null, queryFn: () => listShopLunchBreaks(supabase, shopId ?? ""), queryKey: ["owner-lunch", shopId] });
  // Only active professionals: archived and deactivated ones are not offered (their stored hours stay as they are).
  const professionals = useMemo(() => (data.data?.professionals ?? []).filter((item: OwnerProfessional) => item.active), [data.data?.professionals]);

  useEffect(() => {
    // `?professional=<id>` (the owner hub's guide) picks that professional when it is an active one of the shop; otherwise the first active one. A
    // selection that is no longer an active professional falls back the same way.
    if (professionals.length > 0 && !professionals.some((item: OwnerProfessional) => item.id === selectedProfessionalId)) setSelectedProfessionalId(professionals.find((item: OwnerProfessional) => item.id === wanted)?.id ?? professionals[0].id);
  }, [professionals, selectedProfessionalId, wanted]);

  const selectedProfessional = professionals.find((professional: OwnerProfessional) => professional.id === selectedProfessionalId);
  const selectedPeriods = (data.data?.periods ?? []).filter((period) => period.professionalId === selectedProfessionalId);
  const selectedOverrides = (data.data?.overrides ?? []).filter((override) => override.professionalId === selectedProfessionalId);
  const lunch = lunches.data?.find((item) => item.professionalId === selectedProfessionalId) ?? null;
  const showOverrideTimes = overrideKind === "opening" || !isAllDayBlock;
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["owner-schedule"] });
  const fail = (error: unknown, fallback: string) => setFeedback({ message: errorMessage(error, t, fallback), variant: "error" });
  const notify = (message: string) => setFeedback({ message, variant: "success" });

  const addPeriod = useMutation({
    mutationFn: () => {
      const input = parseWorkingPeriodInput({ professionalId: selectedProfessionalId ?? "", endTime, shopId: shopId ?? "", startTime, weekday });
      assertNoOverlappingWorkingPeriod(input, selectedPeriods);

      return createWorkingPeriod(supabase, input);
    },
    onError: (error) => fail(error, t("owner.schedule.addPeriodError")),
    onSuccess: () => { notify(t("owner.schedule.saved")); void refresh(); },
  });

  const copyShopHours = useMutation({
    mutationFn: () => copyShopHoursToProfessional(supabase, shopId ?? "", selectedProfessionalId ?? ""),
    onError: (error) => fail(error, t("owner.schedule.addPeriodError")),
    onSuccess: () => { notify(t("owner.schedule.saved")); void refresh(); },
  });

  const addOverride = useMutation({
    mutationFn: () =>
      createScheduleOverride(supabase, {
        professionalId: selectedProfessionalId ?? "",
        endTime: showOverrideTimes ? overrideEndTime : null,
        kind: overrideKind,
        localDate,
        shopId: shopId ?? "",
        startTime: showOverrideTimes ? overrideStartTime : null,
      }),
    onError: (error) => fail(error, t("owner.schedule.addOverrideError")),
    onSuccess: () => { notify(t("owner.schedule.saved")); void refresh(); },
  });

  const remove = useMutation({
    mutationFn: (job: () => Promise<void>) => job(),
    onError: (error) => fail(error, t("owner.schedule.removeError")),
    onSuccess: () => { notify(t("owner.schedule.removed")); void refresh(); },
  });

  const busy = addPeriod.isPending || addOverride.isPending || remove.isPending || copyShopHours.isPending;
  const loading = shop.isLoading || data.isLoading;
  const loadError = shop.error ?? data.error;
  const selectable = (label: string, selected: boolean) => (selected ? t("common.selectedOption", { option: label }) : label);
  const back = useBack();

  return (
    <Screen className="flex-1 bg-canvas" edges={["top", "left", "right"]}>
      <KeyboardAwareScrollView bottomOffset={24} className="flex-1" keyboardShouldPersistTaps="handled">
        <View className="items-center p-5">
          <View className="w-full max-w-[420px] gap-4">
            <ScreenHeader backLabel={t("common.back")} onBack={back} right={<InfoHint accessibilityLabel={t("common.moreInfo")} body={t("owner.schedule.note")} header testID="schedule-hint" title={t("owner.schedule.title")} />} title={t("owner.schedule.title")} />

            {loading ? <SkeletonBlock height={96} width={320} /> : null}
            {loadError ? <Text className="text-sm font-sans text-danger-500">{errorMessage(loadError, t, t("owner.schedule.loadError"))}</Text> : null}
            {shop.data === null ? <EmptyState title={t("common.noShop")} /> : null}

            <View className="flex-row flex-wrap gap-2">
              {professionals.map((professional: OwnerProfessional) => (
                <Button key={professional.id} label={selectable(professional.name, professional.id === selectedProfessionalId)} onPress={() => setSelectedProfessionalId(professional.id)} size="sm" testID={`schedule-professional-${professional.id}`} variant={professional.id === selectedProfessionalId ? "dark" : "outline"} />
              ))}
            </View>
            {data.data && !selectedProfessional ? <Text className="text-sm font-sans text-neutral-600">{t("owner.schedule.noProfessional")}</Text> : null}

            {selectedProfessional ? (
              <>
                <Text className="text-sm font-sans text-neutral-600">{t("owner.schedule.selectedProfessional", { name: selectedProfessional.name })}</Text>

                <Card variant="outlined" testID="schedule-summary">
                  <View className="gap-2">
                    {WEEKDAY_KEYS.map((key, index) => {
                      const day = selectedPeriods.filter((period) => period.weekday === index + 1);

                      return (
                        <View className="flex-row items-center justify-between gap-3" key={key} testID={`schedule-summary-${index + 1}`}>
                          <Text className="text-base font-sans-medium text-ink">{t(`owner.schedule.weekdays.${key}`)}</Text>
                          <Text className="flex-1 text-right text-base font-sans text-neutral-700" style={{ fontVariant: ["tabular-nums"] }}>
                            {day.length === 0 ? t("owner.schedule.closedDay") : day.map((period) => `${period.startTime}–${period.endTime}`).join(", ")}
                          </Text>
                        </View>
                      );
                    })}
                    {lunch ? <Text className="pt-1 text-sm font-sans text-neutral-600" testID="schedule-lunch">{t("professional.availability.lunchTitle")}: {lunch.start}–{lunch.end}</Text> : null}
                  </View>
                </Card>
                {selectedPeriods.length === 0 ? (
                  <Button disabled={busy} label={t("owner.schedule.copyShopHours")} onPress={() => copyShopHours.mutate()} testID="schedule-copy-shop-hours" variant="outline" />
                ) : null}
                <Text accessibilityRole="header" className="text-xl font-display-semibold text-ink">{t("owner.schedule.periodsTitle", { name: selectedProfessional.name })}</Text>
                <Card>
                  <View className="gap-3">
                    <Text className="text-sm font-sans-medium text-ink">{t("owner.schedule.weekdayLabel")}</Text>
                    <View className="flex-row flex-wrap gap-2">
                      {WEEKDAY_KEYS.map((key, index) => (
                        <Button key={key} label={t(`owner.schedule.weekdays.${key}`)} onPress={() => setWeekday(index + 1)} size="sm" testID={`weekday-${index + 1}`} variant={weekday === index + 1 ? "dark" : "outline"} />
                      ))}
                    </View>
                    <TimeInput label={t("common.startTime")} onChangeValue={setStartTime} testID="period-start" value={startTime} />
                    <TimeInput label={t("common.endTime")} onChangeValue={setEndTime} testID="period-end" value={endTime} />
                    <Button disabled={busy} label={t("owner.schedule.addPeriod")} onPress={() => addPeriod.mutate()} testID="period-add" />
                  </View>
                </Card>
                {selectedPeriods.map((period) => (
                  <Card key={period.id} testID={`period-${period.id}`} variant="outlined">
                    <View className="flex-row items-center justify-between gap-2">
                      <Text className="flex-1 text-base font-sans-medium text-ink" style={{ fontVariant: ["tabular-nums"] }}>
                        {t("owner.schedule.periodLine", { end: period.endTime, start: period.startTime, weekday: t(`owner.schedule.weekdays.${WEEKDAY_KEYS[period.weekday - 1]}`) })}
                      </Text>
                      <Button disabled={busy} label={t("common.remove")} onPress={() => remove.mutate(() => deleteWorkingPeriod(supabase, period.id))} size="sm" testID={`period-remove-${period.id}`} variant="danger" />
                    </View>
                  </Card>
                ))}

                <Text accessibilityRole="header" className="text-xl font-display-semibold text-ink">{t("owner.schedule.overridesTitle")}</Text>
                <Card>
                  <View className="gap-3">
                    <DateInput label={t("common.localDate")} onChangeValue={setLocalDate} testID="override-date" value={localDate} />
                    <View className="flex-row flex-wrap gap-2">
                      <Button label={selectable(t("owner.schedule.blockTime"), overrideKind === "block")} onPress={() => setOverrideKind("block")} size="sm" testID="override-kind-block" variant={overrideKind === "block" ? "dark" : "outline"} />
                      <Button label={selectable(t("owner.schedule.extraOpening"), overrideKind === "opening")} onPress={() => setOverrideKind("opening")} size="sm" testID="override-kind-opening" variant={overrideKind === "opening" ? "dark" : "outline"} />
                    </View>
                    {overrideKind === "block" ? (
                      <View className="flex-row flex-wrap gap-2">
                        <Button label={selectable(t("owner.schedule.allDayOption"), isAllDayBlock)} onPress={() => setIsAllDayBlock(true)} size="sm" testID="override-allday" variant={isAllDayBlock ? "dark" : "outline"} />
                        <Button label={selectable(t("owner.schedule.timedBlock"), !isAllDayBlock)} onPress={() => setIsAllDayBlock(false)} size="sm" testID="override-timed" variant={!isAllDayBlock ? "dark" : "outline"} />
                      </View>
                    ) : null}
                    {showOverrideTimes ? (
                      <>
                        <TimeInput label={t("common.startTime")} onChangeValue={setOverrideStartTime} testID="override-start" value={overrideStartTime} />
                        <TimeInput label={t("common.endTime")} onChangeValue={setOverrideEndTime} testID="override-end" value={overrideEndTime} />
                      </>
                    ) : null}
                    <Button disabled={busy} label={t("owner.schedule.addOverride")} onPress={() => addOverride.mutate()} testID="override-add" />
                  </View>
                </Card>
                {selectedOverrides.map((override) => (
                  <Card key={override.id} testID={`override-${override.id}`} variant="outlined">
                    <View className="flex-row items-center justify-between gap-2">
                      <Text className="flex-1 text-base font-sans-medium text-ink" style={{ fontVariant: ["tabular-nums"] }}>
                        {t("owner.schedule.overrideLine", {
                          date: formatDateNumeric(override.localDate, language),
                          kind: override.kind === "opening" ? t("owner.schedule.kindOpening") : t("owner.schedule.kindBlock"),
                          time: override.startTime ? `${override.startTime}–${override.endTime}` : t("common.allDay"),
                        })}
                      </Text>
                      <Button disabled={busy} label={t("common.remove")} onPress={() => remove.mutate(() => deleteScheduleOverride(supabase, override.id))} size="sm" testID={`override-remove-${override.id}`} variant="danger" />
                    </View>
                  </Card>
                ))}
              </>
            ) : null}
            <Toast message={feedback?.message ?? ""} onDismiss={() => setFeedback(null)} variant={feedback?.variant ?? "info"} visible={feedback !== null} />
          </View>
        </View>
      </KeyboardAwareScrollView>
    </Screen>
  );
}
