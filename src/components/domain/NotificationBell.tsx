import { useRouter } from "expo-router";
import { Bell } from "lucide-react-native";
import { useTranslation } from "react-i18next";
import { Pressable, Text, View } from "react-native";

import { notificationsPath } from "../../features/notifications/inbox-route";
import { useUnreadCount } from "../../features/notifications/use-unread";
import { useColors } from "../../lib/design/theme/ThemeProvider";
import { useSupabaseSession } from "../../providers/AppProviders";

export type NotificationBellProps = { tone?: "dark" | "light" };

export function NotificationBell({ tone = "light" }: NotificationBellProps) {
  const colors = useColors();
  const { t } = useTranslation();
  const router = useRouter();
  const { profile } = useSupabaseSession();
  const unread = useUnreadCount().data ?? 0;

  if (!profile) return null;

  return (
    <Pressable
      accessibilityLabel={t("notifications.bellLabel")}
      accessibilityRole="button"
      className="min-h-[44px] min-w-[44px] items-center justify-center"
      hitSlop={8}
      onPress={() => router.push(notificationsPath(profile?.role ?? "customer") as never)}
      testID="notification-bell"
    >
      <Bell color={tone === "dark" ? colors.white : colors.ink} size={26} />
      {unread > 0 ? (
        <View className={`absolute right-1 top-1 min-w-[18px] items-center rounded-full bg-danger-500 px-1 ${tone === "dark" ? "border border-[#171412]" : ""}`} testID="notification-badge">
          <Text className="text-xs font-sans-medium text-white">{unread > 99 ? "99+" : unread}</Text>
        </View>
      ) : null}
    </Pressable>
  );
}
