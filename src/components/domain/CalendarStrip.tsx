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

const PILL_WIDTH = 56;
const PILL_GAP = 8;
const PILL_STRIDE = PILL_WIDTH + PILL_GAP;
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
  clientX?: number;
  nativeEvent?: { clientX?: number; pageX?: number; pointerType?: string };
  pointerType?: string;
};

function pointerClientX(event: PointerLikeEvent): number | null {
  const value = event.nativeEvent?.clientX ?? event.clientX ?? event.nativeEvent?.pageX;
  return typeof value === "number" ? value : null;
}

function isTouchPointer(event: PointerLikeEvent): boolean {
  return (event.nativeEvent?.pointerType ?? event.pointerType) === "touch";
}

export function CalendarStrip({
  autoCenter = false,
  days,
  disabledDates = [],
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

  const disabledSet = useMemo(() => new Set(disabledDates), [disabledDates]);
  const rangeKey = days.length > 0 ? `${days[0].date}..${days[days.length - 1].date}` : "";
  const selectedIndex = useMemo(() => days.findIndex((day) => day.date === selectedDate), [days, selectedDate]);

  useEffect(() => {
    if (!autoCenter || selectedIndex < 0 || viewportWidth <= 0 || contentWidth <= 0) return;

    const isFirst = !hasCenteredRef.current;
    const rangeChanged = lastRangeKeyRef.current !== rangeKey;
    const selectedChanged = lastSelectedRef.current !== selectedDate;
    const viewportChanged = lastViewportWidthRef.current !== viewportWidth;
    const contentChanged = lastContentWidthRef.current !== contentWidth;

    if (!isFirst && !rangeChanged && !selectedChanged && !viewportChanged && !contentChanged) return;

    const animated = !isFirst && !rangeChanged && selectedChanged;
    const maxOffset = Math.max(0, contentWidth - viewportWidth);
    const rawOffset = selectedIndex * PILL_STRIDE + PILL_WIDTH / 2 - viewportWidth / 2;
    const x = Math.max(0, Math.min(rawOffset, maxOffset));

    scrollRef.current?.scrollTo({ animated, x });
    scrollXRef.current = x;
    hasCenteredRef.current = true;
    lastRangeKeyRef.current = rangeKey;
    lastSelectedRef.current = selectedDate;
    lastViewportWidthRef.current = viewportWidth;
    lastContentWidthRef.current = contentWidth;
  }, [autoCenter, contentWidth, rangeKey, selectedDate, selectedIndex, viewportWidth]);

  const webDragEnabled = dragScroll && Platform.OS === "web";

  const handlePointerDown = (event: PointerLikeEvent) => {
    if (!webDragEnabled || isTouchPointer(event)) return;
    const clientX = pointerClientX(event);
    if (clientX === null) return;
    suppressPressRef.current = false;
    const node = scrollableNode(scrollRef.current);
    const startScrollLeft = typeof node?.scrollLeft === "number" ? node.scrollLeft : scrollXRef.current;
    dragRef.current = { active: true, moved: false, startScrollLeft, startX: clientX };
  };

  const handlePointerMove = (event: PointerLikeEvent) => {
    if (!webDragEnabled || !dragRef.current.active) return;
    const clientX = pointerClientX(event);
    if (clientX === null) return;
    const dx = clientX - dragRef.current.startX;
    if (Math.abs(dx) > DRAG_THRESHOLD) {
      dragRef.current.moved = true;
    }
    if (!dragRef.current.moved) return;
    const nextX = Math.max(0, dragRef.current.startScrollLeft - dx);
    const node = scrollableNode(scrollRef.current);
    if (node && typeof node.scrollLeft === "number") {
      node.scrollLeft = nextX;
    } else {
      scrollRef.current?.scrollTo({ animated: false, x: nextX });
    }
    scrollXRef.current = nextX;
  };

  const finishDrag = () => {
    if (!dragRef.current.active) return;
    if (dragRef.current.moved) {
      suppressPressRef.current = true;
    }
    dragRef.current.active = false;
    dragRef.current.moved = false;
  };

  const dragProps = webDragEnabled
    ? ({
        onPointerCancel: finishDrag,
        onPointerDown: handlePointerDown,
        onPointerLeave: finishDrag,
        onPointerMove: handlePointerMove,
        onPointerUp: finishDrag,
      } as Record<string, unknown>)
    : {};

  return (
    <ScrollView
      className="flex-none"
      horizontal
      onContentSizeChange={(width) => setContentWidth(width)}
      onLayout={(event) => setViewportWidth(event.nativeEvent.layout.width)}
      onScroll={(event) => {
        scrollXRef.current = event.nativeEvent.contentOffset.x;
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
              {!disabled && day.hasAppointment ? (
                <View
                  className="h-1.5 w-1.5 rounded-full bg-primary-400"
                  testID={`calendar-strip-day-${day.date}-dot`}
                />
              ) : null}
            </Pressable>
          );
        })}
      </View>
    </ScrollView>
  );
}
