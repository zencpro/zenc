import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";

import { ErrorRetry } from "../../components/domain/ErrorRetry";
import { EmptyState } from "../../components/domain/EmptyState";
import { SkeletonBlock } from "../../components/domain/SkeletonLoader";
import { TimeSlotPicker } from "../../components/domain/TimeSlotPicker";
import type { TimeSlot } from "../../components/domain/TimeSlotPicker";
import { Button } from "../../components/ui/Button";
import { Toggle } from "../../components/ui/Toggle";
import { useLanguage } from "../../i18n/use-language";
import { formatInstantInShopTime, localDateTimeToInstant } from "../../lib/dates/shop-time";
import { formatDateNumeric } from "../../lib/i18n/format";
import { useSupabaseSession } from "../../providers/AppProviders";
import { AvailabilityCalendar } from "./AvailabilityCalendar";
import { OtherTimeField } from "./OtherTimeField";
import { OverrideDialog } from "./OverrideDialog";
import { checkStaffBooking, listStaffDaySlots } from "./staff-api";
import type { StaffDaySlot } from "./staff-api";
import { useAvailabilitySelection } from "./use-availability-selection";
import { getAvailableSlotsQueryOptions } from "./query";
import type { AvailableSlot } from "./types";

// The two steps every date-and-time scheduling flow shares (reschedule, move, conflict, owner booking):
// pick the day on the month calendar, then one of that day's free times.

export function DateStep({ children, localDate, onChange, onContinue, professionalId, staff = false, testID, today }: { children?: ReactNode; localDate: string; onChange: (date: string) => void; onContinue: () => void; professionalId?: string; staff?: boolean; testID: string; today: string }) {
  const { t } = useTranslation();
  const selection = useAvailabilitySelection(professionalId, localDate, onChange, staff);

  return (
    <>
      {children}
      <AvailabilityCalendar selection={selection} today={today} />
      <View className="w-full max-w-[420px]">
        <Button disabled={!selection.canContinue} label={t("book.continue")} onPress={onContinue} size="lg" testID={testID} />
      </View>
    </>
  );
}

type TimeStepProps = {
  professionalId: string;
  professionalServiceId: string;
  localDate: string;
  onContinue: () => void;
  // `override` is true when the staff confirmed a time that is not free: the flow keeps the confirmed instant and sends it with the booking.
  onSelect: (startsAt: string | null, override?: boolean) => void;
  startsAt: string | null;
  testID: string;
  // Staff only (owner, partners, a professional on their own agenda): occupied times are listed too and "Outro horário" takes any 5-minute start;
  // anything that is not free asks for a confirmation first.
  staff?: boolean;
  // The appointment being moved or extended does not block itself.
  excludeAppointmentId?: string;
};

type Pending = { message?: string; reasons: string[]; startsAt: string };

export function TimeStep({ excludeAppointmentId, professionalId, professionalServiceId, localDate, onContinue, onSelect, staff = false, startsAt, testID }: TimeStepProps) {
  const { t } = useTranslation();
  const language = useLanguage();
  const { supabase } = useSupabaseSession();
  const [pending, setPending] = useState<Pending | null>(null);
  // null: not decided by the staff yet. A day with no times at all (closed or blocked) opens the field by itself, because the grid is empty.
  const [otherChoice, setOtherChoice] = useState<boolean | null>(null);
  const [checking, setChecking] = useState(false);
  // Off every time the step opens: the staff sees the customer grid until they ask for the times that are not free.
  const [showBusy, setShowBusy] = useState(false);
  const enabled = Boolean(professionalId && professionalServiceId);
  const availability = useQuery({
    ...getAvailableSlotsQueryOptions(supabase, { professionalId, professionalServiceId, localDate }),
    enabled,
  });
  const isToday = localDate === formatInstantInShopTime(new Date()).localDate;
  // The staff list adds the occupied times (and leaves out the appointment being moved); when it cannot be read, the free times above still work.
  const staffSlots = useQuery({
    // Also read for today when the customer grid is empty: it tells "the times have passed" from a closed day.
    enabled: enabled && staff && (showBusy || (isToday && availability.isSuccess && availability.data.length === 0)),
    queryFn: () => listStaffDaySlots(supabase, { excludeAppointmentId, localDate, professionalId, professionalServiceId }),
    queryKey: ["staff-day-slots", professionalId, professionalServiceId, localDate, excludeAppointmentId ?? null],
    retry: false,
  });
  // Today, the staff's candidate times all behind us: nothing can be booked there (the server refuses past starts), so no busy toggle and nothing opens by itself.
  const todayPassed = staff && isToday && staffSlots.isSuccess && staffSlots.data.length > 0 && staffSlots.data.every((slot) => new Date(slot.startsAt) <= new Date());
  // Today it waits for the staff list: until then the empty grid may only mean the times have passed.
  const otherOpen = otherChoice ?? (staff && availability.isSuccess && availability.data.length === 0 && !todayPassed && !(isToday && staffSlots.isLoading));
  const useStaffRows = staff && showBusy && staffSlots.isSuccess;
  const rows: StaffDaySlot[] = useStaffRows
    ? staffSlots.data.filter((slot) => new Date(slot.startsAt) > new Date())
    : (availability.data ?? []).map((slot: AvailableSlot) => ({ ...slot, occupantCount: 0, occupantFirstName: null, occupied: false, touchesAt: null }));
  const isLoading = staff && showBusy ? staffSlots.isLoading || (staffSlots.isError && availability.isLoading) : availability.isLoading;
  const loadError = staff && showBusy ? (staffSlots.isError ? availability.error : null) : availability.error;
  const slots: TimeSlot[] = rows.map((slot) => ({
    ...(slot.occupied ? { badge: slot.occupantCount > 1 ? t("staffOverride.manyBadge", { count: slot.occupantCount }) : t("staffOverride.busyBadge", { name: slot.occupantFirstName ?? "" }) } : {}),
    status: slot.startsAt === startsAt ? "selected" : slot.occupied ? "busy" : "free",
    time: slot.localTime.slice(0, 5),
  }));
  const customTime = staff && startsAt && !rows.some((slot) => slot.startsAt === startsAt) ? formatInstantInShopTime(new Date(startsAt)).localTime : null;

  const choose = (value: string, override: boolean) => {
    onSelect(value, override);
  };
  const press = (time: string) => {
    const slot = rows.find((candidate) => candidate.localTime.slice(0, 5) === time);

    if (!slot) return choose("", false);
    if (slot.occupied) setPending({ reasons: ["occupied"], startsAt: slot.startsAt });
    else if (slot.touchesAt) setPending({ message: t("staffOverride.touchesConfirm", { end: formatInstantInShopTime(new Date(slot.endsAt)).localTime, next: formatInstantInShopTime(new Date(slot.touchesAt)).localTime }), reasons: ["occupied"], startsAt: slot.startsAt });
    else choose(slot.startsAt, false);
  };
  const useOtherTime = async (localTime: string) => {
    const instant = localDateTimeToInstant(localDate, localTime).toISOString();

    setChecking(true);
    try {
      const reasons = await checkStaffBooking(supabase, { excludeAppointmentId, professionalId, professionalServiceId, startsAt: instant });

      if (reasons.length === 0) choose(instant, false);
      else setPending({ reasons, startsAt: instant });
    } finally {
      setChecking(false);
    }
  };

  return (
    <View className="w-full max-w-[420px] gap-3">
      <Text className="text-sm font-sans text-neutral-600">{formatDateNumeric(localDate, language)}</Text>
      {isLoading ? <SkeletonBlock height={56} width={320} /> : null}
      {loadError ? <ErrorRetry message={t("reschedule.loadError")} testID="times-retry" /> : null}
      {!isLoading && !loadError && slots.length === 0 ? (todayPassed ? <EmptyState subtitle={t("staffOverride.todayPassedHint")} title={t("staffOverride.todayPassed")} /> : <EmptyState title={t("reschedule.noTimes")} />) : null}
      {staff && slots.some((slot) => slot.status === "busy") ? (
        <View className="flex-row items-center gap-2" testID="staff-busy-legend">
          <View className="h-3 w-3 rounded border border-accent bg-accent/10" />
          <Text className="text-xs font-sans text-neutral-600">{t("staffOverride.busyLegend")}</Text>
        </View>
      ) : null}
      {slots.length > 0 ? <TimeSlotPicker onSelectSlot={press} slots={slots} /> : null}
      {customTime ? <Text className="text-base font-sans-medium text-ink" testID="staff-custom-time">{customTime}</Text> : null}
      {staff ? (
        <>
          {todayPassed ? null : (
            <View className="flex-row items-center justify-between gap-3">
              <Text className="flex-1 text-sm font-sans text-neutral-700">{t("staffOverride.showBusy")}</Text>
              <Toggle accessibilityLabel={t("staffOverride.showBusy")} onValueChange={setShowBusy} testID="show-busy-toggle" value={showBusy} />
            </View>
          )}
          <Button label={t("staffOverride.otherTime")} onPress={() => setOtherChoice(!otherOpen)} testID="other-time-open" variant="outline" />
          {otherOpen ? <OtherTimeField busy={checking} onUse={useOtherTime} /> : null}
        </>
      ) : null}
      <Button disabled={!startsAt} label={t("book.continue")} onPress={onContinue} size="lg" testID={testID} />
      <OverrideDialog
        onCancel={() => setPending(null)}
        onConfirm={() => {
          // Confirming is the decision: select with the override and go on. Every parent's onContinue only pushes the next step, and the review step reads the state set here on its next render.
          if (pending) {
            choose(pending.startsAt, true);
            onContinue();
          }
          setPending(null);
        }}
        message={pending?.message}
        reasons={pending?.reasons ?? []}
        visible={pending !== null}
      />
    </View>
  );
}
