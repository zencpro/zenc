import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { Trash2 } from "lucide-react-native";
import { useCallback, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { BackHandler, Platform, Pressable, Text, View } from "react-native";

import { BandScreen } from "../../components/domain/BandScreen";
import { ConfirmDialog } from "../../components/domain/ConfirmDialog";
import { EmptyState } from "../../components/domain/EmptyState";
import { ErrorRetry } from "../../components/domain/ErrorRetry";
import { NotificationActionSheet } from "../../components/domain/NotificationActionSheet";
import { ScreenHeader } from "../../components/domain/ScreenHeader";
import { SkeletonBlock } from "../../components/domain/SkeletonLoader";
import { Toast } from "../../components/domain/Toast";
import { Button } from "../../components/ui/Button";
import { Card } from "../../components/ui/Card";
import { RefreshableScrollView } from "../../components/ui/RefreshableScrollView";
import { errorMessage } from "../../i18n/errors";
import { useLanguage } from "../../i18n/use-language";
import { useColors } from "../../lib/design/theme/ThemeProvider";
import { formatInstantInShopTime } from "../../lib/dates/shop-time";
import { formatDateNumeric } from "../../lib/i18n/format";
import { formatPriceBRL } from "../../components/domain/ServiceCard";
import { formatDayMonth } from "../payouts/format";
import { NOTIFICATION_PATHS, safeInternalHref } from "../../lib/navigation/return-origin";
import { stepHistory } from "../../lib/navigation/step-history";
import { useBack } from "../../lib/navigation/use-back";
import { keepFreshFlowOnce } from "../../lib/navigation/use-fresh-on-focus";
import { useConfirmation } from "../../lib/use-confirmation";
import { useRefreshAll } from "../../lib/use-refresh";
import { useSupabaseSession } from "../../providers/AppProviders";
import { useCurrentShop } from "../shops/CurrentShopProvider";
import { deleteNotifications, listNotifications, markRead } from "./inbox-api";
import type { InboxItem, NotificationAudience } from "./inbox-api";
import { recurrenceLabel } from "../recurrence/pricing";
import { inboxRoute } from "./inbox-route";
import { inboxText } from "./inbox-text";

type NotificationsScreenProps = {
  audience?: NotificationAudience;
  role?: "customer" | "owner" | "professional";
};

export default function NotificationsScreen({ audience = "personal", role = "customer" }: NotificationsScreenProps) {
  const colors = useColors();
  const { t } = useTranslation();
  const language = useLanguage();
  const pull = useRefreshAll();
  const router = useRouter();
  const params = useLocalSearchParams<{ from?: string | string[] }>();
  const queryClient = useQueryClient();
  const { profile, supabase } = useSupabaseSession();
  const back = useBack();
  const origin = safeInternalHref(typeof params.from === "string" ? params.from : undefined, NOTIFICATION_PATHS);
  const goBack = () => {
    if (!origin) {
      back();

      return;
    }
    if (role === "customer") {
      if (router.canGoBack()) {
        stepHistory.expectRouterBack();
        router.back();
      } else router.dismissTo(origin as never);

      return;
    }
    keepFreshFlowOnce(origin);
    router.navigate(origin as never);
  };
  const latestBack = useRef({ goBack, hasOrigin: Boolean(origin) });
  latestBack.current = { goBack, hasOrigin: Boolean(origin) };
  useFocusEffect(
    useCallback(() => {
      if (Platform.OS !== "android") return undefined;
      const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
        if (!latestBack.current.hasOrigin) return false;
        latestBack.current.goBack();

        return true;
      });

      return () => subscription.remove();
    }, []),
  );
  // Personal notifications span every business; work notifications belong to the current one (plus unscoped rows).
  const { shop: currentShop, status: shopStatus } = useCurrentShop();
  const current = currentShop?.id ?? "";
  const isWork = audience === "work";
  const shopId = isWork ? current : null;
  const noShop = isWork && !current && shopStatus !== "loading";
  const items = useQuery({
    enabled: !isWork || Boolean(current),
    queryFn: () => listNotifications(supabase, shopId, 50, audience),
    queryKey: ["notifications", profile?.userId, audience, shopId],
  });
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ["notifications"] });
    void queryClient.invalidateQueries({ queryKey: ["notifications-unread"] });
  };
  // Specific ids need no shop; "all" scopes work to the current business and personal to everything.
  const read = useMutation({ mutationFn: (ids?: string[]) => markRead(supabase, ids, ids ? undefined : shopId ?? undefined, audience), onSuccess: refresh });
  const [target, setTarget] = useState<InboxItem | null>(null);
  const [deleteFailed, setDeleteFailed] = useState(false);
  const remove = useMutation({
    mutationFn: (ids?: string[]) => deleteNotifications(supabase, ids, ids ? undefined : shopId ?? undefined, audience),
    onError: () => setDeleteFailed(true),
    onSettled: () => setTarget(null),
    onSuccess: refresh,
  });
  const clearing = useConfirmation<true>(remove.isPending);
  const unread = (items.data ?? []).filter((item) => !item.readAt);

  const open = (item: InboxItem) => {
    if (!item.readAt) read.mutate([item.id]);
    router.push(inboxRoute(item.kind, role, { appointmentId: item.appointmentId, startsAt: item.params.startsAt }) as never);
  };

  const when = (startsAt: string, timeZone?: string) => {
    if (!startsAt) return "";
    const local = formatInstantInShopTime(new Date(startsAt), timeZone);

    return `${formatDateNumeric(local.localDate, language)} ${local.localTime}`;
  };

  return (
    <BandScreen bell={false} bottomInset={role === "customer"} left="back" onBack={goBack} signIn={false}>
      <RefreshableScrollView className="flex-1" onRefresh={pull.onRefresh} refreshing={pull.refreshing}>
        <View className="items-center p-5">
          <View className="w-full max-w-[420px] gap-4">
            <ScreenHeader
              right={items.data && items.data.length > 0 ? (
                <Pressable accessibilityLabel={t("notifications.clearAll")} accessibilityRole="button" className="h-11 w-11 items-center justify-center" hitSlop={8} onPress={() => clearing.ask(true)} testID="notifications-clear">
                  <Trash2 color={colors.ink} size={24} />
                </Pressable>
              ) : null}
              title={t("notifications.title")}
            />
            {unread.length > 0 ? (
              <Button disabled={read.isPending} label={t("notifications.markAllRead")} onPress={() => read.mutate(undefined)} size="sm" testID="notifications-read-all" variant="outline" />
            ) : null}
            {noShop ? <EmptyState testID="notifications-no-shop" title={t("common.noShop")} /> : null}
            {items.isLoading ? <SkeletonBlock height={72} width={320} /> : null}
            {items.error ? <ErrorRetry message={errorMessage(items.error, t, t("notifications.loadError"))} onRetry={() => void items.refetch()} testID="notifications-retry" /> : null}
            {!items.error && items.data && items.data.length === 0 ? <EmptyState title={t("notifications.empty")} /> : null}
            {(items.data ?? []).map((item) => {
              const text = inboxText(item.kind, item.params.priceOnRequest);

              return (
                <Pressable accessibilityRole="button" delayLongPress={450} key={item.id} onLongPress={() => setTarget(item)} onPress={() => open(item)} testID={`notification-${item.id}`}>
                  <Card variant="outlined">
                    <View className="flex-row gap-3">
                      <View className={`w-[3px] rounded-full ${item.readAt ? "bg-transparent" : "bg-primary-500"}`} testID={item.readAt ? undefined : `notification-unread-${item.id}`} />
                      <View className="flex-1 gap-1">
                        <Text className={`text-base text-ink ${item.readAt ? "font-sans-medium" : "font-sans-semibold"}`}>{t(text.titleKey, { business: item.businessName ?? t("appointments.fallbackShop") })}</Text>
                        {role === "customer" && item.businessName && item.kind !== "appointment_booked_for_you" ? <Text className="text-xs font-sans-semibold text-neutral-700">{item.businessName}</Text> : null}
                        <Text className="text-sm font-sans text-neutral-600">
                          {t(text.bodyKey, {
                            amount: item.params.amountCents === null ? "" : formatPriceBRL(item.params.amountCents),
                            professionalName: item.params.professionalName,
                            customerName: item.params.bookedByAccount ? t("links.nameWithAccount", { account: item.params.bookedByAccount, name: item.params.customerName }) : item.params.customerName,
                            date: item.kind === "payout_paid" ? formatDayMonth(item.params.paidOn) : when(item.params.startsAt, item.businessTimezone),
                            name: item.params.name ?? "",
                            names: item.params.professionalNames,
                            label: recurrenceLabel(t, item.params.intervalWeeks ?? 1),
                            serviceName: item.params.serviceName,
                            packageName: item.params.packageName,
                          })}
                        </Text>
                      </View>
                    </View>
                  </Card>
                </Pressable>
              );
            })}
            <ConfirmDialog
              body={t("notifications.clearAllBody")}
              busy={remove.isPending}
              cancelLabel={t("common.cancel")}
              confirmLabel={t("notifications.clearAllConfirm")}
              onCancel={clearing.cancel}
              onConfirm={() => clearing.confirm(() => remove.mutate(undefined))}
              title={t("notifications.clearAll")}
              visible={clearing.target !== null}
            />
            <NotificationActionSheet busy={remove.isPending} deleteLabel={t("notifications.deleteOne")} onClose={() => setTarget(null)} onDelete={() => target && remove.mutate([target.id])} visible={target !== null} />
            <Toast message={t("notifications.deleteError")} onDismiss={() => setDeleteFailed(false)} variant="error" visible={deleteFailed} />
          </View>
        </View>
      </RefreshableScrollView>
    </BandScreen>
  );
}
