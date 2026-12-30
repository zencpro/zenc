import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, Text, View } from "react-native";

import { useLanguage } from "../../i18n/use-language";
import { addLocalDays } from "../../lib/dates/calendar-strip-days";
import { formatWeekdayShort } from "../../lib/i18n/format";
import { DateField } from "../ui/DateField";
import { CalendarStrip } from "./CalendarStrip";
import type { CalendarStripDay } from "./CalendarStrip";

export type AgendaDayPickerProps = {
  beyondWindowDates?: readonly string[];
  markedDates?: readonly string[];
  maxDate?: string;
  minDate?: string;
  onChange: (date: string) => void;
  selectedDate: string;
  testID?: string;
  today: string;
};

const EMPTY_DATES: readonly string[] = [];
const WINDOW_HALF = 45;
const EDGE_MARGIN = 7;
const MAX_GAP_DAYS = 750;

type StripBounds = {
  canGrowEnd: boolean;
  canGrowStart: boolean;
  end: string;
  start: string;
};

function computeStripBounds(anchor: string, minDate: string | undefined, effectiveMax: string | undefined): StripBounds {
  const rawStart = addLocalDays(anchor, -WINDOW_HALF);
  const rawEnd = addLocalDays(anchor, WINDOW_HALF);
  const start = minDate && rawStart < minDate ? minDate : rawStart;
  const end = effectiveMax && rawEnd > effectiveMax ? effectiveMax : rawEnd;

  return {
    canGrowEnd: !effectiveMax || end < effectiveMax,
    canGrowStart: !minDate || start > minDate,
    end,
    start,
  };
}

function shouldReanchor(selectedDate: string, bounds: StripBounds): boolean {
  if (selectedDate < bounds.start || selectedDate > bounds.end) return true;
  if (bounds.canGrowStart && selectedDate < addLocalDays(bounds.start, EDGE_MARGIN)) return true;
  if (bounds.canGrowEnd && selectedDate > addLocalDays(bounds.end, -EDGE_MARGIN)) return true;
  return false;
}

export function AgendaDayPicker({
  beyondWindowDates = EMPTY_DATES,
  markedDates = EMPTY_DATES,
  maxDate,
  minDate,
  onChange,
  selectedDate,
  testID,
  today,
}: AgendaDayPickerProps) {
  const { t } = useTranslation();
  const language = useLanguage();
  const [anchor, setAnchor] = useState(selectedDate);

  const markedSet = useMemo(() => new Set(markedDates), [markedDates]);
  const beyondSet = useMemo(
    () => new Set(maxDate ? beyondWindowDates.filter((date) => date > maxDate) : []),
    [beyondWindowDates, maxDate],
  );
  const sortedBeyond = useMemo(() => [...beyondSet].sort(), [beyondSet]);
  const lastBeyond = sortedBeyond.length > 0 ? sortedBeyond[sortedBeyond.length - 1] : undefined;
  const effectiveMax = maxDate ? (lastBeyond && lastBeyond > maxDate ? lastBeyond : maxDate) : undefined;

  const gapDates = useMemo(() => {
    if (!maxDate || !lastBeyond || lastBeyond <= maxDate) return [];
    const gaps: string[] = [];
    let cursor = addLocalDays(maxDate, 1);
    let count = 0;

    while (cursor < lastBeyond && count < MAX_GAP_DAYS) {
      if (!beyondSet.has(cursor)) gaps.push(cursor);
      cursor = addLocalDays(cursor, 1);
      count += 1;
    }

    return gaps;
  }, [beyondSet, lastBeyond, maxDate]);

  const currentBounds = useMemo(
    () => computeStripBounds(anchor, minDate, effectiveMax),
    [anchor, effectiveMax, minDate],
  );
  const activeAnchor = shouldReanchor(selectedDate, currentBounds) ? selectedDate : anchor;
  const activeBounds = useMemo(
    () => (activeAnchor === anchor ? currentBounds : computeStripBounds(activeAnchor, minDate, effectiveMax)),
    [activeAnchor, anchor, currentBounds, effectiveMax, minDate],
  );

  useEffect(() => {
    if (activeAnchor !== anchor) setAnchor(activeAnchor);
  }, [activeAnchor, anchor]);

  const days = useMemo<CalendarStripDay[]>(() => {
    if (activeBounds.start > activeBounds.end) return [];
    const list: CalendarStripDay[] = [];
    let cursor = activeBounds.start;

    while (cursor <= activeBounds.end) {
      list.push({
        date: cursor,
        dayNumber: cursor.slice(8, 10),
        hasAppointment: markedSet.has(cursor),
        weekdayLabel: formatWeekdayShort(cursor, language),
      });
      cursor = addLocalDays(cursor, 1);
    }

    return list;
  }, [activeBounds.end, activeBounds.start, language, markedSet]);

  const handleChange = (nextDate: string) => {
    if (!maxDate || nextDate <= maxDate || beyondSet.has(nextDate)) {
      onChange(nextDate);
      return;
    }

    if (nextDate > selectedDate) {
      const nextBooked = sortedBeyond.find((date) => date >= nextDate);
      if (nextBooked) onChange(nextBooked);
      return;
    }

    if (nextDate < selectedDate) {
      let previousBooked: string | undefined;
      for (const date of sortedBeyond) {
        if (date <= nextDate) previousBooked = date;
      }
      onChange(previousBooked ?? maxDate);
    }
  };

  const resolvedTestID = testID ?? "agenda-date";

  return (
    <View className="gap-3" testID="agenda-day-picker">
      <CalendarStrip
        autoCenter
        days={days}
        disabledDates={gapDates}
        dragScroll
        onSelectDate={handleChange}
        selectedDate={selectedDate}
        testID={`${resolvedTestID}-strip`}
      />
      <DateField
        disabledDates={gapDates}
        hideLabel
        label={t("agenda.datePickerLabel")}
        markedDates={markedDates}
        max={effectiveMax}
        min={minDate}
        onChange={handleChange}
        selectableDates={sortedBeyond}
        testID={resolvedTestID}
        value={selectedDate}
      />
      {selectedDate !== today ? (
        <Pressable
          accessibilityRole="button"
          className="min-h-[44px] items-center justify-center self-center px-3"
          onPress={() => onChange(today)}
          testID="agenda-today"
        >
          <Text className="text-sm font-sans-semibold text-primary-600">{t("agenda.backToToday")}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}
