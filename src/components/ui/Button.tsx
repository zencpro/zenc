import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Pressable, Text } from "react-native";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";

import { Motion } from "../../lib/design/motion";
import { useColors } from "../../lib/design/theme/ThemeProvider";

export type ButtonVariant = "primary" | "dark" | "outline" | "ghost" | "danger";
export type ButtonSize = "sm" | "md" | "lg";

// Void presses release on the next tick unless the screen turned `disabled`: same-frame double taps are blocked, a deliberate second tap ("tap again to cancel") is not.
export const MIN_LOCK_MS = 0;

export type ButtonProps = {
  label: string;
  onPress: () => void | Promise<unknown>;
  variant?: ButtonVariant;
  size?: ButtonSize;
  disabled?: boolean;
  // The action runs: a wheel beside the label, and the button waits.
  loading?: boolean;
  lock?: boolean;
  testID?: string;
};

const VARIANT_CLASSNAME: Record<ButtonVariant, string> = {
  primary: "bg-accent",
  dark: "bg-ink",
  outline: "bg-transparent border border-neutral-200",
  ghost: "bg-transparent",
  danger: "bg-danger-500",
};

const VARIANT_TEXT_CLASSNAME: Record<ButtonVariant, string> = {
  primary: "text-on-accent",
  dark: "text-white",
  outline: "text-neutral-800",
  ghost: "text-primary-600",
  danger: "text-white",
};

const SIZE_CLASSNAME: Record<ButtonSize, string> = {
  sm: "h-button-height-sm",
  md: "h-button-height",
  lg: "h-button-height-lg",
};

export function Button({
  label,
  onPress,
  variant = "primary",
  size = "md",
  disabled: disabledProp = false,
  loading = false,
  lock = true,
  testID,
}: ButtonProps) {
  const disabled = disabledProp || loading;
  const colors = useColors();
  const scale = useSharedValue(1);
  const disabledRef = useRef(disabled);
  const lockRef = useRef(false);
  const seenDisabledRef = useRef(false);
  const minTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mountedRef = useRef(true);
  const [pending, setPending] = useState(false);

  disabledRef.current = disabled;

  const release = useCallback(() => {
    if (minTimerRef.current !== null) {
      clearTimeout(minTimerRef.current);
      minTimerRef.current = null;
    }
    lockRef.current = false;
    seenDisabledRef.current = false;
    if (mountedRef.current) setPending(false);
  }, []);

  useEffect(() => {
    if (!lockRef.current) return;
    if (disabled) {
      seenDisabledRef.current = true;
      return;
    }
    if (seenDisabledRef.current) {
      release();
    }
  }, [disabled, release]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (minTimerRef.current !== null) {
        clearTimeout(minTimerRef.current);
        minTimerRef.current = null;
      }
    };
  }, []);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  const handlePressIn = useCallback(() => {
    scale.value = withTiming(0.97, { duration: Motion.duration.fast });
  }, [scale]);

  const handlePressOut = useCallback(() => {
    scale.value = withTiming(1, { duration: Motion.duration.fast });
  }, [scale]);

  const handlePress = useCallback(() => {
    if (disabledRef.current || (lock && lockRef.current)) return;
    if (!lock) {
      onPress();
      return;
    }

    lockRef.current = true;
    seenDisabledRef.current = false;

    let result: void | Promise<unknown>;
    try {
      result = onPress();
    } catch (error) {
      release();
      throw error;
    }

    if (result !== null && typeof result === "object" && "then" in result && typeof result.then === "function") {
      // Only promise-returning presses dim the button while settling; void presses stay visually crisp during MIN_LOCK_MS.
      if (mountedRef.current) setPending(true);
      void Promise.resolve(result).then(release, release);
      return;
    }

    minTimerRef.current = setTimeout(() => {
      minTimerRef.current = null;
      if (!disabledRef.current && !seenDisabledRef.current) {
        release();
      }
    }, MIN_LOCK_MS);
  }, [lock, onPress, release]);

  const isDisabled = disabled || pending;

  // The scale lives on an outer Animated.View: Reanimated's animated components drop
  // NativeWind className styles on web, so the classed Pressable/Text are plain RN.
  return (
    <Animated.View style={animatedStyle}>
      <Pressable
        accessibilityLabel={label}
        accessibilityRole="button"
        accessibilityState={loading ? { busy: true, disabled: isDisabled } : { disabled: isDisabled }}
        className={`flex-row items-center justify-center gap-2 rounded-full px-6 min-w-[44px] ${SIZE_CLASSNAME[size]} ${VARIANT_CLASSNAME[variant]} ${isDisabled && !loading ? "opacity-50" : ""}`}
        disabled={isDisabled}
        onPress={handlePress}
        onPressIn={handlePressIn}
        onPressOut={handlePressOut}
        testID={testID}
      >
        {loading ? <ActivityIndicator color={variant === "dark" || variant === "danger" ? "#FFFFFF" : colors.ink} size="small" /> : null}
        <Text className={`font-sans-semibold text-base ${VARIANT_TEXT_CLASSNAME[variant]}`}>
          {label}
        </Text>
      </Pressable>
    </Animated.View>
  );
}
