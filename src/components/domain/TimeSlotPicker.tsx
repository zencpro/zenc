import { useCallback, useEffect, useState } from "react";
import { Pressable, Text, View } from "react-native";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";

import { Motion } from "../../lib/design/motion";

// "busy" is a time the staff may still book on top of (after a confirmation): tappable, drawn apart, with a badge saying who is there.
export type TimeSlotStatus = "free" | "selected" | "occupied" | "busy";
export type TimeSlot = { badge?: string; time: string; status: TimeSlotStatus };

export type TimeSlotPickerProps = {
  slots: TimeSlot[];
  onSelectSlot: (time: string) => void;
  testID?: string;
};

function Slot({ slot, onSelectSlot, width }: { slot: TimeSlot; onSelectSlot: (time: string) => void; width: number }) {
  const scale = useSharedValue(slot.status === "selected" ? 1.03 : 1);
  const animatedStyle = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
  const occupied = slot.status === "occupied";
  const busy = slot.status === "busy";
  const selected = slot.status === "selected";

  // Keyed on `selected` (not just set on press) so a slot that becomes
  // selected/deselected purely through a prop change — e.g. the parent
  // clears the previous selection after `onSelectSlot` fires — animates
  // too, instead of only the slot the user just tapped.
  useEffect(() => {
    scale.value = withTiming(selected ? 1.03 : 1, { duration: Motion.duration.fast });
  }, [scale, selected]);

  const handlePress = useCallback(() => {
    if (occupied) {
      return;
    }

    onSelectSlot(slot.time);
  }, [occupied, onSelectSlot, slot.time]);

  const className = occupied
    ? "bg-neutral-100"
    : busy
      ? "border border-dashed border-neutral-400 bg-neutral-50"
      : selected
      ? "border-[1.5px] border-primary-400 bg-primary-50"
      : "border border-neutral-200 bg-surface";
  const textClassName = occupied
    ? "text-neutral-300"
    : busy
      ? "text-neutral-700 font-sans-medium"
      : selected
      ? "text-primary-600 font-sans-bold"
      : "text-neutral-800 font-sans-medium";

  // The scale lives on an outer Animated.View: Reanimated's animated components drop
  // NativeWind className styles on web, so the classed Pressable/Text are plain RN.
  return (
    <Animated.View style={animatedStyle} testID={`time-slot-${slot.time}-scale`}>
      <Pressable
        accessibilityLabel={slot.time}
        accessibilityRole="button"
        accessibilityState={{ disabled: occupied, selected }}
        className={`${busy ? "min-h-slot-height py-1" : "h-slot-height"} items-center justify-center rounded-xl ${className}`}
        disabled={occupied}
        onPress={handlePress}
        style={{ width }}
        testID={`time-slot-${slot.time}`}
      >
        <Text className={`text-base ${textClassName}`} style={{ fontVariant: ["tabular-nums"] }}>
          {slot.time}
        </Text>
        {slot.badge ? <Text className="text-xs font-sans text-neutral-600" numberOfLines={1} testID={`time-slot-badge-${slot.time}`}>{slot.badge}</Text> : null}
      </Pressable>
    </Animated.View>
  );
}

const COLUMNS = 4;
const GAP = 8;
// What a slot measured 76px wide in the old fixed grid (4 x 76 + 3 x 8 = 328): used until the grid has been measured.
const DEFAULT_SLOT_WIDTH = 76;

export function TimeSlotPicker({ slots, onSelectSlot, testID }: TimeSlotPickerProps) {
  const [gridWidth, setGridWidth] = useState(0);
  // Always 4 columns: a slot is a quarter of the grid minus the gaps, whatever width the screen leaves (a scrollbar, a 360px phone).
  const slotWidth = gridWidth > 0 ? (gridWidth - GAP * (COLUMNS - 1)) / COLUMNS : DEFAULT_SLOT_WIDTH;

  return (
    // The grid is at most 328px wide and centred; rows stay left-aligned.
    <View className="items-center" testID={testID}>
      <View className="w-full max-w-[328px] flex-row flex-wrap gap-2" onLayout={(event) => setGridWidth(event.nativeEvent.layout.width)} testID={testID ? `${testID}-grid` : undefined}>
        {slots.map((slot) => (
          <Slot key={slot.time} onSelectSlot={onSelectSlot} slot={slot} width={slotWidth} />
        ))}
      </View>
    </View>
  );
}
