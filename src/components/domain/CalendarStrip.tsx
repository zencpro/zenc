import { useEffect, useMemo, useRef, useState } from "react";
import type { ComponentRef } from "react";
import { Platform, Pressable, ScrollView, Text, View } from "react-native";

export type CalendarStripDay = {
  date: string;
  weekdayLabel: string;
  dayNumber: string;
  hasAppointment?: boolean;
};

export type CalendarStripProps = {
  autoCenter?: boolean;
  days: CalendarStripDay[];
  disabledDates?: readonly string[];
  dragScroll?: boolean;
  selectedDate: string;
  onSelectDate: (date: string) => void;
  testID?: string;
};

const EMPTY_DATES: readonly string[] = [];
// `w-14` and `gap-2` are 56 and 8 px on the web but 49 and 7 on a phone (its rem is 14): only the proportion is fixed, so the size is measured.
const WEB_STRIDE = 64;
const GAP_SHARE = 1 / 8;
const DRAG_THRESHOLD = 6;

type ScrollHandle = ComponentRef<typeof ScrollView>;

function scrollableNode(handle: ScrollHandle | null): { scrollLeft?: number } | null {
  if (!handle || !("getScrollableNode" in handle)) return null;
  const fn = (handle as { getScrollableNode?: () => unknown }).getScrollableNode;
  if (typeof fn !== "function") return null;
  const node = fn.call(handle);
  return node && typeof node === "object" ? (node as { scrollLeft?: number }) : null;
}

type PointerLikeEvent = {
  button?: number;
  clientX?: number;
  nativeEvent?: { button?: number; clientX?: number; pageX?: number; pointerType?: string };
  pointerType?: string;
};

function pointerClientX(event: PointerLikeEvent): number | null {
  const value = event.nativeEvent?.clientX ?? event.clientX ?? event.nativeEvent?.pageX;
  return typeof value === "number" ? value : null;
}

function pointerButton(event: PointerLikeEvent): number {
  const button = event.nativeEvent?.button ?? event.button;
  return typeof button === "number" ? button : 0;
}

function isTouchPointer(event: PointerLikeEvent): boolean {
  return (event.nativeEvent?.pointerType ?? event.pointerType) === "touch";
}

function clampScrollX(x: number, contentWidth: number, viewportWidth: number): number {
  if (viewportWidth <= 0 || contentWidth <= 0) return Math.max(0, x);
  return Math.max(0, Math.min(x, Math.max(0, contentWidth - viewportWidth)));
}

function webWindow(): Window | null {
  return typeof window !== "undefined" && typeof window.addEventListener === "function" ? window : null;
}

export function CalendarStrip({
  autoCenter = false,
  days,
  disabledDates = EMPTY_DATES,
  dragScroll = false,
  selectedDate,
  onSelectDate,
  testID,
}: CalendarStripProps) {
  const scrollRef = useRef<ScrollHandle | null>(null);
  const [viewportWidth, setViewportWidth] = useState(0);
  const [contentWidth, setContentWidth] = useState(0);
  const hasCenteredRef = useRef(false);
  const lastRangeKeyRef = useRef<string | null>(null);
  const lastSelectedRef = useRef<string | null>(null);
  const lastViewportWidthRef = useRef(0);
  const lastContentWidthRef = useRef(0);
  const scrollXRef = useRef(0);
  const dragRef = useRef({ active: false, moved: false, startScrollLeft: 0, startX: 0 });
  const suppressPressRef = useRef(false);
  const resetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const windowCleanupRef = useRef<(() => void) | null>(null);

  const disabledSet = useMemo(() => new Set(disabledDates), [disabledDates]);
  const rangeKey = days.length > 0 ? `${days[0].date}..${days[days.length - 1].date}` : "";
  // One day and its gap, from the last list that was measured; it holds for the next list too, before that one is laid out.
  const strideRef = useRef(WEB_STRIDE);
  const expectedContentWidth = days.length > 0 ? (days.length - GAP_SHARE) * strideRef.current : 0;
  const selectedIndex = useMemo(() => days.findIndex((day) => day.date === selectedDate), [days, selectedDate]);
  const rangeChangedNow = lastRangeKeyRef.current !== null && lastRangeKeyRef.current !== rangeKey;
  const activeContentWidth = rangeChangedNow ? expectedContentWidth : contentWidth || expectedContentWidth;

  const dragBoundsRef = useRef({ contentWidth: activeContentWidth, viewportWidth });
  dragBoundsRef.current = { contentWidth: activeContentWidth, viewportWidth };

  const clearResetTimer = () => {
    if (resetTimerRef.current !== null) {
      clearTimeout(resetTimerRef.current);
      resetTimerRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      windowCleanupRef.current?.();
      windowCleanupRef.current = null;
      if (resetTimerRef.current !== null) {
        clearTimeout(resetTimerRef.current);
        resetTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (!autoCenter || selectedIndex < 0 || viewportWidth <= 0 || contentWidth <= 0) return;

    const isFirst = !hasCenteredRef.current;
    const rangeChanged = lastRangeKeyRef.current !== rangeKey;
    const selectedChanged = lastSelectedRef.current !== selectedDate;
    const viewportChanged = lastViewportWidthRef.current !== viewportWidth;
    const effectiveContentWidth = rangeChanged && !isFirst ? expectedContentWidth : contentWidth;
    const contentChanged = lastContentWidthRef.current !== effectiveContentWidth;

    if (!isFirst && !rangeChanged && !selectedChanged && !viewportChanged && !contentChanged) return;

    const animated = !isFirst && !rangeChanged && selectedChanged;
    const rawOffset = (selectedIndex + (1 - GAP_SHARE) / 2) * strideRef.current - viewportWidth / 2;
    const x = clampScrollX(rawOffset, effectiveContentWidth, viewportWidth);

    scrollRef.current?.scrollTo({ animated, x });
    scrollXRef.current = x;
    hasCenteredRef.current = true;
    lastRangeKeyRef.current = rangeKey;
    lastSelectedRef.current = selectedDate;
    lastViewportWidthRef.current = viewportWidth;
    lastContentWidthRef.current = effectiveContentWidth;
  }, [autoCenter, contentWidth, expectedContentWidth, rangeKey, selectedDate, selectedIndex, viewportWidth]);

  const webDragEnabled = dragScroll && Platform.OS === "web";

  const handlePointerDown = (event: PointerLikeEvent) => {
    if (!webDragEnabled || isTouchPointer(event) || pointerButton(event) !== 0) return;
    const clientX = pointerClientX(event);
    if (clientX === null) return;
    windowCleanupRef.current?.();
    windowCleanupRef.current = null;
    clearResetTimer();
    suppressPressRef.current = false;

    const node = scrollableNode(scrollRef.current);
    const startScrollLeft =
      typeof node?.scrollLeft === "number"
        ? clampScrollX(node.scrollLeft, dragBoundsRef.current.contentWidth, dragBoundsRef.current.viewportWidth)
        : scrollXRef.current;
    dragRef.current = { active: true, moved: false, startScrollLeft, startX: clientX };

    const win = webWindow();
    if (!win) return;

    const handleMove = (moveEvent: Event) => {
      if (!dragRef.current.active) return;
      const moveX = pointerClientX(moveEvent as PointerLikeEvent);
      if (moveX === null) return;
      const dx = moveX - dragRef.current.startX;
      if (Math.abs(dx) > DRAG_THRESHOLD) {
        dragRef.current.moved = true;
      }
      if (!dragRef.current.moved) return;
      const nextX = clampScrollX(
        dragRef.current.startScrollLeft - dx,
        dragBoundsRef.current.contentWidth,
        dragBoundsRef.current.viewportWidth,
      );
      const targetNode = scrollableNode(scrollRef.current);
      if (targetNode && typeof targetNode.scrollLeft === "number") {
        targetNode.scrollLeft = nextX;
      } else {
        scrollRef.current?.scrollTo({ animated: false, x: nextX });
      }
      scrollXRef.current = nextX;
    };

    const detach = () => {
      win.removeEventListener("pointermove", handleMove);
      win.removeEventListener("pointerup", handleEnd);
      win.removeEventListener("pointercancel", handleEnd);
      windowCleanupRef.current = null;
    };

    const handleEnd = () => {
      detach();
      if (!dragRef.current.active) return;
      if (dragRef.current.moved) {
        suppressPressRef.current = true;
        clearResetTimer();
        resetTimerRef.current = setTimeout(() => {
          resetTimerRef.current = null;
          suppressPressRef.current = false;
        }, 0);
      }
      dragRef.current.active = false;
      dragRef.current.moved = false;
    };

    win.addEventListener("pointermove", handleMove);
    win.addEventListener("pointerup", handleEnd);
    win.addEventListener("pointercancel", handleEnd);
    windowCleanupRef.current = detach;
  };

  const dragProps = webDragEnabled
    ? ({ onPointerDown: handlePointerDown } as Record<string, unknown>)
    : {};

  return (
    <ScrollView
      className="flex-none"
      horizontal
      onContentSizeChange={(width) => {
        if (width > 0 && days.length > 0) strideRef.current = width / (days.length - GAP_SHARE);
        setContentWidth(width);
      }}
      onLayout={(event) => setViewportWidth(event.nativeEvent.layout.width)}
      onScroll={(event) => {
        scrollXRef.current = clampScrollX(event.nativeEvent.contentOffset.x, activeContentWidth, viewportWidth);
      }}
      ref={scrollRef}
      scrollEventThrottle={16}
      showsHorizontalScrollIndicator={false}
      testID={testID}
      {...dragProps}
    >
      <View
        className={`flex-row gap-2${webDragEnabled ? " select-none" : ""}`}
        testID={testID ? `${testID}-row` : undefined}
      >
        {days.map((day) => {
          const disabled = disabledSet.has(day.date);
          const selected = day.date === selectedDate;

          return (
            <Pressable
              accessibilityLabel={`${day.weekdayLabel} ${day.dayNumber}`}
              accessibilityRole="button"
              accessibilityState={disabled ? { disabled: true, selected } : { selected }}
              className={`h-16 w-14 items-center justify-center gap-1 rounded-2xl ${selected ? "bg-ink" : "bg-transparent"}${disabled ? " opacity-40" : ""}`}
              disabled={disabled}
              key={day.date}
              onPress={() => {
                if (suppressPressRef.current) {
                  suppressPressRef.current = false;
                  clearResetTimer();
                  return;
                }
                if (!disabled) onSelectDate(day.date);
              }}
              testID={`calendar-strip-day-${day.date}`}
            >
              <Text className={`text-xs font-sans-medium ${selected ? "text-white" : "text-neutral-600"}`}>
                {day.weekdayLabel}
              </Text>
              <Text
                className={`text-base font-sans-semibold ${selected ? "text-white" : "text-neutral-600"}`}
                style={{ fontVariant: ["tabular-nums"] }}
              >
                {day.dayNumber}
              </Text>
              {/* A day without appointments keeps the dot's room, so every number sits on the same line. */}
              {!disabled && day.hasAppointment ? (
                <View
                  className="h-1.5 w-1.5 rounded-full bg-primary-400"
                  testID={`calendar-strip-day-${day.date}-dot`}
                />
              ) : (
                <View className="h-1.5 w-1.5" />
              )}
            </Pressable>
          );
        })}
      </View>
    </ScrollView>
  );
}
