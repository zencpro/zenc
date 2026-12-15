import { ChevronLeft, ChevronRight } from "lucide-react-native";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, Text, View } from "react-native";
import type { LayoutChangeEvent } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, { runOnJS, useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";

import { useLanguage } from "../../i18n/use-language";
import type { Language } from "../../i18n/language";
import { rubberBand, settleIndex, SWIPE_CLAIM_PX, SWIPE_FAIL_Y_PX } from "../../lib/gestures/swipe";
import { addLocalDays } from "../../lib/dates/calendar-strip-days";
import { BOOKING_DAYS_AHEAD, buildMonthGrid, isDateBookable, monthRange } from "../../lib/dates/month-calendar";
import { useColors } from "../../lib/design/theme/ThemeProvider";
import { formatDateLabel } from "../../lib/i18n/format";
import { Toast } from "./Toast";

const SETTLE_MS = 220;

export type MonthCalendarProps = {
  maxDaysAhead?: number;
  // Reports the month in view (first at mount, then after every paging), so a parent can fetch what that month needs.
  onVisibleMonthChange?: (month: string) => void;
  onSelectDate: (date: string) => void;
  selectedDate: string;
  testID?: string;
  today: string;
  // Days inside the booking window the chosen professional cannot work: dimmed, not selectable, and tapping one explains why.
  unavailableDates?: readonly string[];
  // The staff may book any day: days the professional does not work (or has blocked) are marked, still selectable.
  markedDates?: readonly string[];
};

type MonthGridProps = Pick<MonthCalendarProps, "onSelectDate" | "selectedDate" | "today"> & {
  marked: ReadonlySet<string>;
  onUnavailable: () => void;
  unavailable: ReadonlySet<string>;
  // The month in view. The others are off screen: their days stay out of the tab order so the browser never
  // scrolls the clipped viewport to reach one.
  active: boolean;
  language: Language;
  maxDaysAhead: number;
  month: string;
};

function MonthGrid({ active, language, marked, maxDaysAhead, month, onSelectDate, onUnavailable, selectedDate, today, unavailable }: MonthGridProps) {
  const { t } = useTranslation();
  const grid = buildMonthGrid(month, language);

  return (
    <View className="gap-2">
      <View className="flex-row">
        {grid.weekdayLabels.map((label, index) => (
          <Text className="mx-0.5 flex-1 text-center text-xs font-sans-medium text-neutral-500" key={index}>
            {label}
          </Text>
        ))}
      </View>
      {grid.weeks.map((week, weekIndex) => (
        <View className="flex-row" key={weekIndex}>
          {week.map((date, dayIndex) => {
            if (!date) return <View className="m-0.5 aspect-square flex-1" key={dayIndex} />;

            const bookable = isDateBookable(date, today, maxDaysAhead);
            const selected = date === selectedDate;
            // Dimmed, not natively disabled: it must still receive the press to explain itself.
            const dimmed = bookable && unavailable.has(date);
            const isMarked = bookable && marked.has(date);

            return (
              <Pressable
                // The label says why a dimmed day is not selectable (react-native-web has no aria-disabled for a still-pressable button).
                accessibilityLabel={dimmed ? `${formatDateLabel(date, language)}, ${t("book.dateUnavailable")}` : isMarked ? `${formatDateLabel(date, language)}, ${t("staffOverride.closed")}` : formatDateLabel(date, language)}
                accessibilityRole="button"
                accessibilityState={{ disabled: !bookable || dimmed, selected }}
                className={`m-0.5 aspect-square flex-1 items-center justify-center rounded-2xl ${selected ? "bg-ink" : "bg-transparent"} ${dimmed ? "opacity-40" : ""}`}
                // `undefined`, not false: an explicit false would override accessibilityState.disabled of a dimmed day.
                disabled={bookable ? undefined : true}
                key={date}
                onPress={() => (dimmed ? onUnavailable() : onSelectDate(date))}
                tabIndex={active ? 0 : -1}
                testID={`month-calendar-day-${date}`}
              >
                <Text
                  className={`text-base font-sans-semibold ${selected ? "text-white" : bookable ? "text-ink" : "text-neutral-300"}`}
                  style={{ fontVariant: ["tabular-nums"] }}
                >
                  {Number(date.slice(8))}
                </Text>
                {isMarked ? <View className={`mt-0.5 h-1 w-1 rounded-full ${selected ? "bg-white" : "bg-neutral-400"}`} testID={`month-calendar-marked-${date}`} /> : null}
              </Pressable>
            );
          })}
        </View>
      ))}
    </View>
  );
}

export function MonthCalendar({ maxDaysAhead = BOOKING_DAYS_AHEAD, onSelectDate, onVisibleMonthChange, selectedDate, testID, today, unavailableDates = [], markedDates = [] }: MonthCalendarProps) {
  const colors = useColors();
  const { t } = useTranslation();
  const language = useLanguage();
  const firstMonth = today.slice(0, 7);
  const lastMonth = addLocalDays(today, maxDaysAhead).slice(0, 7);
  const months = monthRange(firstMonth, lastMonth);
  const pages = months.length;
  // Opens on the month of the selected date (a flow may start on a later day); it is clamped to the window below.
  const [pickedMonth, setPickedMonth] = useState(selectedDate.slice(0, 7) || firstMonth);
  const index = pickedMonth <= firstMonth ? 0 : pickedMonth >= lastMonth ? pages - 1 : months.indexOf(pickedMonth);
  const [unavailableMessage, setUnavailableMessage] = useState(false);
  const unavailable = new Set(unavailableDates);
  const marked = new Set(markedDates);
  const visibleMonth = months[index];

  useEffect(() => {
    onVisibleMonthChange?.(visibleMonth);
  }, [visibleMonth]);
  const canGoBack = index > 0;
  const canGoForward = index < pages - 1;
  const [width, setWidth] = useState(0);
  // The months sit side by side in a strip; `position` is its translateX (0 on the first month, -width on the second).
  // It lives on the UI thread so the strip follows the finger without waiting for JS.
  const position = useSharedValue(0);
  const origin = useSharedValue(0); // strip position minus the finger's travel when the pan took over

  // Re-seat the strip without animation when it is first measured, resized, or the window's first month moves on.
  useEffect(() => {
    position.value = 0 - index * width;
  }, [width, firstMonth]);

  const goTo = (target: number) => {
    position.value = withTiming(0 - target * width, { duration: SETTLE_MS });
    setPickedMonth(months[target]);
  };

  // A native gesture on purpose: inside the Android pager (react-native-pager-view) a JS responder is
  // cancelled after ~8 dp, because the pager announces a native gesture as soon as the touch passes the slop.
  // A mouse drag that starts on a day ends on it too (the strip follows the pointer), and the browser then sends a click for the pair of events.
  // Once the pan has taken over, that click is part of the swipe: it is ignored until the next gesture begins.
  const swiped = useRef(false);
  const markSwiped = (value: boolean) => {
    swiped.current = value;
  };

  const swipe = Gesture.Pan()
    .withTestId("month-swipe")
    .enabled(width > 0 && pages > 1)
    .activeOffsetX([-SWIPE_CLAIM_PX, SWIPE_CLAIM_PX])
    .failOffsetY([-SWIPE_FAIL_Y_PX, SWIPE_FAIL_Y_PX])
    .onBegin(() => {
      runOnJS(markSwiped)(false);
    })
    .onStart((event) => {
      runOnJS(markSwiped)(true);
      // The claim distance is already in translationX; measuring from it keeps the strip from jumping.
      origin.value = position.value - event.translationX;
    })
    .onUpdate((event) => {
      position.value = rubberBand(origin.value + event.translationX, width, pages);
    })
    .onEnd((event, success) => {
      const target = success ? settleIndex(index, position.value, event.velocityX, width, pages) : index;

      position.value = withTiming(0 - target * width, { duration: SETTLE_MS });
      if (target !== index) runOnJS(setPickedMonth)(months[target]);
    });

  const stripStyle = useAnimatedStyle(() => ({ transform: [{ translateX: position.value }] }));
  const gridProps = { language, maxDaysAhead, onSelectDate: (date: string) => !swiped.current && onSelectDate(date), onUnavailable: () => !swiped.current && setUnavailableMessage(true), selectedDate, today, unavailable, marked };

  return (
    // pan-y keeps vertical page scrolling on touch browsers; gesture-handler defaults to `touch-action: none` on web.
    <GestureDetector gesture={swipe} touchAction="pan-y">
      <View className="w-full max-w-[420px] select-none gap-2" testID={testID ?? "month-calendar"}>
        <View className="flex-row items-center justify-between">
          <Pressable
            accessibilityLabel={t("common.previousMonth")}
            accessibilityRole="button"
            accessibilityState={{ disabled: !canGoBack }}
            className={`h-10 w-10 items-center justify-center rounded-full ${canGoBack ? "" : "opacity-30"}`}
            disabled={!canGoBack}
            onPress={() => goTo(index - 1)}
            testID="month-calendar-prev"
          >
            <ChevronLeft color={colors.ink} size={20} />
          </Pressable>
          <Text accessibilityRole="header" className="text-base font-sans-semibold text-ink" testID="month-calendar-title">
            {buildMonthGrid(months[index], language).label}
          </Text>
          <Pressable
            accessibilityLabel={t("common.nextMonth")}
            accessibilityRole="button"
            accessibilityState={{ disabled: !canGoForward }}
            className={`h-10 w-10 items-center justify-center rounded-full ${canGoForward ? "" : "opacity-30"}`}
            disabled={!canGoForward}
            onPress={() => goTo(index + 1)}
            testID="month-calendar-next"
          >
            <ChevronRight color={colors.ink} size={20} />
          </Pressable>
        </View>
        <View className="overflow-hidden" onLayout={(event: LayoutChangeEvent) => setWidth(event.nativeEvent.layout.width)} testID="month-calendar-viewport">
          {width > 0 ? (
            <Animated.View style={[{ flexDirection: "row", width: width * pages }, stripStyle]} testID="month-pages">
              {months.map((month, pageIndex) => (
                <View
                  aria-hidden={pageIndex !== index}
                  key={month}
                  pointerEvents={pageIndex === index ? "auto" : "none"}
                  style={{ width }}
                  testID={`month-page-${month}`}
                >
                  {/* Only the visible month and its neighbours get a grid: a wide window would otherwise render hundreds of day cells. */}
                  {Math.abs(pageIndex - index) <= 1 ? <MonthGrid active={pageIndex === index} month={month} {...gridProps} /> : null}
                </View>
              ))}
            </Animated.View>
          ) : (
            <MonthGrid active month={months[index]} {...gridProps} />
          )}
        </View>
        <Toast message={t("book.dateUnavailable")} onDismiss={() => setUnavailableMessage(false)} testID="month-calendar-unavailable-message" variant="info" visible={unavailableMessage} />
      </View>
    </GestureDetector>
  );
}
