import { ChevronLeft, Search, X } from "lucide-react-native";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Platform, Pressable, Text, TextInput, View } from "react-native";

import { useColors } from "../../lib/design/theme/ThemeProvider";

export type SearchInputProps = {
  backTestID?: string;
  boxTestID?: string;
  clearTestID?: string;
  label: string;
  onBack?: () => void;
  onChangeText: (text: string) => void;
  placeholder?: string;
  showLabel?: boolean;
  testID?: string;
  value: string;
};

// Rounded search pill matching the hub: magnifier (or back arrow), focus border on the box, and an X that stays inside on narrow phones.
export function SearchInput({
  backTestID,
  boxTestID,
  clearTestID,
  label,
  onBack,
  onChangeText,
  placeholder,
  showLabel = false,
  testID,
  value,
}: SearchInputProps) {
  const colors = useColors();
  const { t } = useTranslation();
  const [focused, setFocused] = useState(false);

  return (
    <View className="gap-1">
      {showLabel ? <Text className="text-sm font-sans-medium text-neutral-700">{label}</Text> : null}
      <View
        className={`flex-row items-center gap-2 rounded-full border-[1.5px] bg-surface px-4 ${focused ? "border-primary-400" : "border-neutral-200"}`}
        testID={boxTestID ?? (testID ? `${testID}-box` : undefined)}
      >
        {onBack ? (
          <Pressable
            accessibilityLabel={t("common.back")}
            accessibilityRole="button"
            hitSlop={8}
            onPress={onBack}
            testID={backTestID ?? (testID ? `${testID}-back` : undefined)}
          >
            <ChevronLeft color={colors.ink} size={20} />
          </Pressable>
        ) : (
          <Search color={colors.neutral[500]} size={18} />
        )}
        <TextInput
          accessibilityLabel={label}
          autoCapitalize="none"
          autoCorrect={false}
          className="min-h-[44px] min-w-0 flex-1 text-base font-sans text-ink"
          onBlur={() => setFocused(false)}
          onChangeText={onChangeText}
          onFocus={() => setFocused(true)}
          placeholder={placeholder}
          placeholderTextColor={colors.neutral[500]}
          returnKeyType="search"
          // The rounded box shows the focus: the browser's own rectangle would cut it.
          style={Platform.OS === "web" ? ({ outlineStyle: "none" } as never) : undefined}
          testID={testID}
          value={value}
        />
        {value !== "" ? (
          <Pressable
            accessibilityLabel={t("common.clear")}
            accessibilityRole="button"
            hitSlop={8}
            onPress={() => onChangeText("")}
            testID={clearTestID ?? (testID ? `${testID}-clear` : undefined)}
          >
            <X color={colors.neutral[500]} size={18} />
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}
