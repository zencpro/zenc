import { Check } from "lucide-react-native";
import type { ReactNode } from "react";
import { Pressable, Text, View } from "react-native";

import { useColors } from "../../lib/design/theme/ThemeProvider";

export type RadioOption = { key: string; label: string; selected: boolean; onPress: () => void; below?: ReactNode };

// `multiple`: several rows can be on at once (checkboxes instead of radios).
export type RadioBlockProps = { items: RadioOption[]; multiple?: boolean; testID?: string };

export function RadioBlock({ items, multiple = false, testID }: RadioBlockProps) {
  const colors = useColors();
  // No border around nothing: it shows as a loose line.
  return (
    <View accessibilityRole={multiple ? undefined : "radiogroup"} className={`overflow-hidden rounded-[20px] bg-surface ${items.length > 0 ? "border border-neutral-200" : ""}`} testID={testID}>
      {items.map((item, index) => (
        <Pressable
          accessibilityRole={multiple ? "checkbox" : "radio"}
          accessibilityState={{ checked: item.selected }}
          aria-checked={item.selected}
          className={`min-h-[56px] flex-row items-center gap-3 px-4 ${index > 0 ? "border-t border-neutral-200" : ""}`}
          key={item.key}
          onPress={item.onPress}
          testID={`option-${item.key}`}
        >
          <View className={`flex-1 gap-1 ${item.below ? "py-2" : ""}`}>
            <Text className={`text-base ${item.selected ? "font-sans-semibold text-ink" : "font-sans-medium text-neutral-700"}`}>{item.label}</Text>
            {item.below}
          </View>
          {item.selected ? <Check color={colors.primary[600]} size={22} /> : null}
        </Pressable>
      ))}
    </View>
  );
}
