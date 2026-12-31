import { useIsMutating, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocalSearchParams } from "expo-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";

import { ConfirmDialog } from "../../src/components/domain/ConfirmDialog";
import { EmptyState } from "../../src/components/domain/EmptyState";
import { ErrorRetry } from "../../src/components/domain/ErrorRetry";
import { InfoHint } from "../../src/components/domain/InfoHint";
import { ScreenHeader } from "../../src/components/domain/ScreenHeader";
import { SkeletonBlock } from "../../src/components/domain/SkeletonLoader";
import { Toast } from "../../src/components/domain/Toast";
import { Button } from "../../src/components/ui/Button";
import { Card } from "../../src/components/ui/Card";
import { DateInput, TimeInput } from "../../src/components/ui/MaskedInputs";
import { Screen } from "../../src/components/ui/Screen";
import { listOwnerAgenda } from "../../src/features/appointments/agenda-query";
import { allPages } from "../../src/features/appointments/all-pages";
import { listOwnerProfessionals, listShopLunchBreaks } from "../../src/features/professionals/api";
import type { OwnerProfessional } from "../../src/features/professionals/types";
import { appointmentsInAbsence } from "../../src/features/schedule/absence-range";
import {
  createScheduleOverride,
  createWorkingPeriod,
  deleteScheduleOverride,
  deleteWorkingPeriod,
  listOwnerScheduleOverrides,
  listOwnerWorkingPeriods,
} from "../../src/features/schedule/api";
import { copyShopHoursToProfessional } from "../../src/features/schedule/copy-shop-hours";
import { LUNCH_SAVE_MUTATION_KEY, LunchBreakCard } from "../../src/features/schedule/LunchBreakCard";
import type { ScheduleOverrideInput, ScheduleOverrideKind } from "../../src/features/schedule/types";
import { assertNoOverlappingWorkingPeriod, parseScheduleOverrideInput, parseWorkingPeriodInput } from "../../src/features/schedule/validation";
import { useOwnerShopId } from "../../src/features/shops/use-owner-shop-id";
import { useLanguage } from "../../src/i18n/use-language";
import { errorMessage } from "../../src/i18n/errors";
import { formatInstantInShopTime } from "../../src/lib/dates/shop-time";
import { formatDateNumeric } from "../../src/lib/i18n/format";
import { useBack } from "../../src/lib/navigation/use-back";
import { useConfirmation } from "../../src/lib/use-confirmation";
import { useSupabaseSession } from "../../src/providers/AppProviders";

const WEEKDAY_KEYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"] as const;

export default function OwnerScheduleScreen() {
  const { t } = useTranslation();
  const language = useLanguage();
  const queryClient = useQueryClient();
  const { session, supabase } = useSupabaseSession();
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
  const [conflict, setConflict] = useState<{ count: number; key: string } | null>(null);
  const resetWarning = () => setConflict(null);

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
  // set_my_lunch_break always writes auth.uid()'s own row, so only show the editor for self.
  const isSelf = Boolean(session?.user.id) && selectedProfessional?.userId === session?.user.id;
  const showOverrideTimes = overrideKind === "opening" || !isAllDayBlock;
  const overrideInput: ScheduleOverrideInput = {
    endTime: showOverrideTimes ? overrideEndTime : null,
    kind: overrideKind,
    localDate,
    professionalId: selectedProfessionalId ?? "",
    shopId: shopId ?? "",
    startTime: showOverrideTimes ? overrideStartTime : null,
  };
  const overrideKey = JSON.stringify([
    overrideInput.professionalId,
    overrideInput.localDate,
    overrideInput.kind,
    overrideKind === "block" && isAllDayBlock,
    overrideInput.startTime,
    overrideInput.endTime,
  ]);
  const overrideKeyRef = useRef(overrideKey);
  overrideKeyRef.current = overrideKey;
  const activeConflict = conflict?.key === overrideKey ? conflict.count : 0;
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
    mutationFn: async (variables: { confirmed: boolean; input: ScheduleOverrideInput; key: string }) => {
      const parsed = parseScheduleOverrideInput(variables.input);

      if (parsed.kind === "block" && !variables.confirmed) {
        const agenda = await allPages((offset) => listOwnerAgenda(supabase, { limit: 100, offset, rangeEnd: parsed.localDate, rangeStart: parsed.localDate, shopId: parsed.shopId }));
        const own = agenda.filter((item) => item.professionalId === parsed.professionalId);
        const affected = appointmentsInAbsence(own, [parsed.localDate], parsed.startTime, parsed.endTime);

        if (affected.length > 0) return { affected: affected.length };
      }
      await createScheduleOverride(supabase, parsed);

      return { affected: 0 };
    },
    onError: (error) => fail(error, t("owner.schedule.addOverrideError")),
    onSuccess: ({ affected }, variables) => {
      if (affected > 0) {
        if (variables.key === overrideKeyRef.current) setConflict({ count: affected, key: variables.key });

        return;
      }
      if (variables.key === overrideKeyRef.current) setConflict(null);
      notify(t("owner.schedule.saved"));
      void refresh();
    },
  });

  const remove = useMutation({
    mutationFn: (job: () => Promise<void>) => job(),
    onError: (error) => fail(error, t("owner.schedule.removeError")),
    onSuccess: () => { notify(t("owner.schedule.removed")); void refresh(); },
  });
  const removeConfirm = useConfirmation<{ body: string; job: () => Promise<void>; title: string }>(remove.isPending);

  const savingLunch = useIsMutating({ mutationKey: LUNCH_SAVE_MUTATION_KEY }) > 0;
  const busy = addPeriod.isPending || addOverride.isPending || remove.isPending || copyShopHours.isPending;
  const submitOverride = () => {
    if (busy) return;
    addOverride.mutate({ confirmed: activeConflict > 0, input: overrideInput, key: overrideKey });
  };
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
            {loadError ? (
              <ErrorRetry
                message={errorMessage(loadError, t, t("owner.schedule.loadError"))}
                onRetry={() => {
                  if (shop.error) void shop.refetch();
                  if (data.error) void data.refetch();
                }}
                testID="owner-schedule-retry"
              />
            ) : null}
            {!isSelf && lunches.error ? <ErrorRetry message={errorMessage(lunches.error, t, t("owner.schedule.loadError"))} onRetry={() => void lunches.refetch()} testID="owner-schedule-lunch-retry" /> : null}
            {!shop.error && shop.data === null ? <EmptyState title={t("common.noShop")} /> : null}

            <View className="flex-row flex-wrap gap-2">
              {professionals.map((professional: OwnerProfessional) => (
                <Button disabled={addOverride.isPending || savingLunch} key={professional.id} label={selectable(professional.name, professional.id === selectedProfessionalId)} onPress={() => { setSelectedProfessionalId(professional.id); resetWarning(); }} size="sm" testID={`schedule-professional-${professional.id}`} variant={professional.id === selectedProfessionalId ? "dark" : "outline"} />
              ))}
            </View>
            {!loadError && data.data && !selectedProfessional ? <Text className="text-sm font-sans text-neutral-600">{t("owner.schedule.noProfessional")}</Text> : null}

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
                            {day.length === 0 ? t("schedule.closed") : day.map((period) => `${period.startTime}–${period.endTime}`).join(", ")}
                          </Text>
                        </View>
                      );
                    })}
                    {lunch && !isSelf ? <Text className="pt-1 text-sm font-sans text-neutral-600" testID="schedule-lunch">{t("schedule.lunchTitle")}: {lunch.start}–{lunch.end}</Text> : null}
                  </View>
                </Card>
                {selectedPeriods.length === 0 ? (
                  <Button disabled={busy} label={t("owner.schedule.copyShopHours")} onPress={() => copyShopHours.mutate()} testID="schedule-copy-shop-hours" variant="outline" />
                ) : null}
                {isSelf ? (
                  <LunchBreakCard
                    busy={busy || lunches.data === undefined || Boolean(lunches.error)}
                    lunch={lunch ? { end: lunch.end, start: lunch.start } : null}
                    notice={lunches.error ? <ErrorRetry message={errorMessage(lunches.error, t, t("owner.schedule.loadError"))} onRetry={() => void lunches.refetch()} testID="owner-schedule-lunch-retry" /> : null}
                    onFeedback={(message, variant) => setFeedback({ message, variant })}
                    testID="owner-schedule-lunch"
                  />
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
                      <Button
                        disabled={busy}
                        label={t("common.remove")}
                        onPress={() =>
                          removeConfirm.ask({
                            body: t("confirm.removePeriod.body", { end: period.endTime, start: period.startTime, weekday: t(`owner.schedule.weekdays.${WEEKDAY_KEYS[period.weekday - 1]}`) }),
                            job: () => deleteWorkingPeriod(supabase, period.id),
                            title: t("confirm.removePeriod.title"),
                          })
                        }
                        size="sm"
                        testID={`period-remove-${period.id}`}
                        variant="danger"
                      />
                    </View>
                  </Card>
                ))}

                <Text accessibilityRole="header" className="text-xl font-display-semibold text-ink">{t("owner.schedule.overridesTitle")}</Text>
                <Card>
                  <View className="gap-3">
                    <DateInput editable={!busy} label={t("common.localDate")} onChangeValue={(value) => { setLocalDate(value); resetWarning(); }} testID="override-date" value={localDate} />
                    <View className="flex-row flex-wrap gap-2">
                      <Button disabled={busy} label={selectable(t("owner.schedule.blockTime"), overrideKind === "block")} onPress={() => { setOverrideKind("block"); resetWarning(); }} size="sm" testID="override-kind-block" variant={overrideKind === "block" ? "dark" : "outline"} />
                      <Button disabled={busy} label={selectable(t("owner.schedule.extraOpening"), overrideKind === "opening")} onPress={() => { setOverrideKind("opening"); resetWarning(); }} size="sm" testID="override-kind-opening" variant={overrideKind === "opening" ? "dark" : "outline"} />
                    </View>
                    {overrideKind === "block" ? (
                      <View className="flex-row flex-wrap gap-2">
                        <Button disabled={busy} label={selectable(t("owner.schedule.allDayOption"), isAllDayBlock)} onPress={() => { setIsAllDayBlock(true); resetWarning(); }} size="sm" testID="override-allday" variant={isAllDayBlock ? "dark" : "outline"} />
                        <Button disabled={busy} label={selectable(t("owner.schedule.timedBlock"), !isAllDayBlock)} onPress={() => { setIsAllDayBlock(false); resetWarning(); }} size="sm" testID="override-timed" variant={!isAllDayBlock ? "dark" : "outline"} />
                      </View>
                    ) : null}
                    {showOverrideTimes ? (
                      <>
                        <TimeInput editable={!busy} label={t("common.startTime")} onChangeValue={(value) => { setOverrideStartTime(value); resetWarning(); }} testID="override-start" value={overrideStartTime} />
                        <TimeInput editable={!busy} label={t("common.endTime")} onChangeValue={(value) => { setOverrideEndTime(value); resetWarning(); }} testID="override-end" value={overrideEndTime} />
                      </>
                    ) : null}
                    {activeConflict > 0 ? <Text accessibilityLiveRegion="polite" className="text-sm font-sans text-danger-500" testID="owner-override-conflict">{t("professional.availability.absenceConflict", { count: activeConflict })}</Text> : null}
                    <Button
                      disabled={busy}
                      label={activeConflict > 0 ? t("professional.availability.absenceConfirm") : t("owner.schedule.addOverride")}
                      onPress={submitOverride}
                      testID={activeConflict > 0 ? "owner-override-confirm" : "override-add"}
                    />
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
                      <Button
                        disabled={busy}
                        label={t("common.remove")}
                        onPress={() =>
                          removeConfirm.ask({
                            body: t("confirm.removeOverride.body", {
                              date: formatDateNumeric(override.localDate, language),
                              kind: override.kind === "opening" ? t("owner.schedule.kindOpening") : t("owner.schedule.kindBlock"),
                              time: override.startTime ? `${override.startTime}–${override.endTime}` : t("common.allDay"),
                            }),
                            job: () => deleteScheduleOverride(supabase, override.id),
                            title: t("confirm.removeOverride.title"),
                          })
                        }
                        size="sm"
                        testID={`override-remove-${override.id}`}
                        variant="danger"
                      />
                    </View>
                  </Card>
                ))}
              </>
            ) : null}
            <Toast message={feedback?.message ?? ""} onDismiss={() => setFeedback(null)} variant={feedback?.variant ?? "info"} visible={feedback !== null} />
            <ConfirmDialog
              body={removeConfirm.target?.body ?? ""}
              busy={remove.isPending}
              cancelLabel={t("common.cancel")}
              confirmLabel={t("common.remove")}
              onCancel={removeConfirm.cancel}
              onConfirm={() => removeConfirm.confirm((target) => remove.mutate(target.job, { onSettled: removeConfirm.cancel }))}
              title={removeConfirm.target?.title ?? ""}
              visible={removeConfirm.target !== null}
            />
          </View>
        </View>
      </KeyboardAwareScrollView>
    </Screen>
  );
}
