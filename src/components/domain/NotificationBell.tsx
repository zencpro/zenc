import { useGlobalSearchParams, usePathname, useRouter } from "expo-router";
import { Bell } from "lucide-react-native";
import { useTranslation } from "react-i18next";
import { Pressable, Text, View } from "react-native";

import { notificationsPath, routeAudience } from "../../features/notifications/inbox-route";
import { useUnreadCount } from "../../features/notifications/use-unread";
import { DEFAULT_COLORS } from "../../lib/design/colors";
import { useColors } from "../../lib/design/theme/ThemeProvider";
import { currentHref, NOTIFICATION_PATHS, safeInternalHref } from "../../lib/navigation/return-origin";
import { useSupabaseSession } from "../../providers/AppProviders";

export type NotificationBellProps = { maxFontSizeMultiplier?: number; tone?: "dark" | "light" };

export function NotificationBell({ maxFontSizeMultiplier, tone = "light" }: NotificationBellProps) {
  const colors = useColors();
  const { t } = useTranslation();
  const router = useRouter();
  const pathname = usePathname();
  const params = useGlobalSearchParams();
  const { profile } = useSupabaseSession();
  const unread = useUnreadCount().data ?? 0;

  if (!profile) return null;

  const openNotifications = () => {
    const audience = routeAudience(pathname);
    const target = audience === "work" ? notificationsPath(profile.role === "professional" ? "professional" : "owner") : "/notifications";
    const origin = safeInternalHref(currentHref(pathname, params), NOTIFICATION_PATHS);
    const href = origin ? `${target}?from=${encodeURIComponent(origin)}` : target;

    router.push(href as never);
  };

  return (
    <Pressable
      accessibilityLabel={t("notifications.bellLabel")}
      accessibilityRole="button"
      className="min-h-[44px] min-w-[44px] items-center justify-center"
      hitSlop={8}
      onPress={openNotifications}
      testID="notification-bell"
    >
      <Bell color={tone === "dark" ? colors.white : colors.ink} size={26} />
      {unread > 0 ? (
        <View
          className={`absolute right-1 top-1 min-w-[18px] items-center rounded-full bg-danger-500 px-1 ${tone === "dark" ? "border" : ""}`}
          style={tone === "dark" ? { borderColor: DEFAULT_COLORS.ink } : undefined}
          testID="notification-badge"
        >
          <Text className="text-xs font-sans-medium text-white" maxFontSizeMultiplier={maxFontSizeMultiplier}>{unread > 99 ? "99+" : unread}</Text>
        </View>
      ) : null}
    </Pressable>
  );
}
