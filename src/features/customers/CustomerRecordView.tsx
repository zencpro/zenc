import { type Href, useRouter } from "expo-router";
import { MessageCircle, Phone } from "lucide-react-native";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { ScrollView, Text, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";

import { Avatar } from "../../components/domain/Avatar";
import { ContactLink } from "../../components/domain/ContactLink";
import { EmptyState } from "../../components/domain/EmptyState";
import { ErrorRetry } from "../../components/domain/ErrorRetry";
import { ScreenHeader } from "../../components/domain/ScreenHeader";
import { SkeletonBlock } from "../../components/domain/SkeletonLoader";
import { StatTile } from "../../components/domain/StatTile";
import { StatusBadge } from "../../components/domain/StatusBadge";
import { WarningMark } from "../../components/domain/WarningMark";
import { Button } from "../../components/ui/Button";
import { Card } from "../../components/ui/Card";
import { Screen } from "../../components/ui/Screen";
import { errorMessage } from "../../i18n/errors";
import { useLanguage } from "../../i18n/use-language";
import { formatInstantInShopTime } from "../../lib/dates/shop-time";
import { formatDateLabel } from "../../lib/i18n/format";
import { useBack } from "../../lib/navigation/use-back";
import { useSupabaseSession } from "../../providers/AppProviders";
import { avatarUrl } from "../account/avatar";
import type { ClientDetail } from "../clients/api";
import { telUrl, whatsappUrl } from "../clients/format";
import { ClientPackages } from "../packages/ClientPackages";
import { useLinkMarks } from "./use-link-marks";

function Line({ children, label }: { children: ReactNode; label: string }) {
  return (
    <View className="flex-row items-center justify-between gap-3">
      <Text className="text-sm font-sans text-neutral-600">{label}</Text>
      <Text className="flex-1 text-right text-sm font-sans-medium text-ink">{children}</Text>
    </View>
  );
}

function isNotFoundError(error: unknown): boolean {
  return (error as { code?: unknown } | null)?.code === "CUSTOMER_UNAVAILABLE";
}

export type CustomerRecordViewProps = {
  bookHref?: Href;
  customer: (ClientDetail["customer"] & { active?: boolean; anonymizedAt?: string | null }) | null;
  error?: unknown;
  history: Array<ClientDetail["history"][number] & { professionalName?: string }>;
  isLoading: boolean;
  notFound?: boolean;
  noteSlot?: ReactNode;
  onRetry?: () => void;
  ownerActions?: ReactNode;
  packageLinks: { canSell: boolean; detailPath: string; sellPath: string };
  role: "owner" | "professional";
  stats: ClientDetail["stats"] | null;
};

export function CustomerRecordView({
  bookHref,
  customer,
  error,
  history,
  isLoading,
  notFound: notFoundProp = false,
  noteSlot,
  onRetry,
  ownerActions,
  packageLinks,
  role,
  stats,
}: CustomerRecordViewProps) {
  const { t } = useTranslation();
  const back = useBack();
  const router = useRouter();
  const language = useLanguage();
  const { supabase } = useSupabaseSession();
  const marks = useLinkMarks();

  const date = (iso: string) => formatDateLabel(formatInstantInShopTime(new Date(iso)).localDate, language);
  const notFound = notFoundProp || isNotFoundError(error);
  const hasError = Boolean(error) && !notFound;
  const anonymized = Boolean(customer?.anonymizedAt);
  const archived = customer?.active === false && !anonymized;
  const recordWarning = customer && !anonymized ? marks.recordWarning(customer.id) : null;
  const recordMark = customer && !anonymized ? marks.record(customer.id) : null;

  return (
    <Screen className="flex-1 bg-canvas" edges={["top", "left", "right"]}>
      <KeyboardAwareScrollView bottomOffset={24} className="flex-1" keyboardShouldPersistTaps="handled">
        <View className="items-center p-5">
          <View className="w-full max-w-[420px] gap-4">
            <ScreenHeader backLabel={t("common.back")} onBack={back} title={customer?.fullName ?? t("customers.title")} />
            {isLoading ? <SkeletonBlock height={120} width={320} /> : null}
            {notFound ? <EmptyState testID="client-not-found" title={t("customers.notFound")} /> : null}
            {hasError ? (
              onRetry ? (
                <ErrorRetry message={errorMessage(error, t, t("professional.clients.detailError"))} onRetry={onRetry} testID="client-retry" />
              ) : (
                <Text className="text-sm font-sans text-danger-500">{errorMessage(error, t, t("professional.clients.detailError"))}</Text>
              )
            ) : null}
            {customer && !notFound ? (
              <>
                <View className="items-center gap-3">
                  <Avatar name={customer.fullName} size={72} testID="customer-photo" uri={avatarUrl(supabase, customer.avatarPath)} />
                  {recordWarning ? <WarningMark action={recordWarning.hint} testID="link-warning" text={recordWarning.text} /> : null}
                  {recordMark ? <Text className="text-center text-sm font-sans text-neutral-700" testID="link-mark">{recordMark}</Text> : null}
                  {anonymized ? <Text className="text-xs font-sans text-neutral-500">{t("customers.removed")}</Text> : null}
                  {archived ? <Text className="text-xs font-sans text-neutral-500">{t("common.archived")}</Text> : null}
                  {!anonymized && !customer.hasAccount ? <Text className="text-xs font-sans text-neutral-500">{t("professional.clients.noAccount")}</Text> : null}
                </View>

                {anonymized ? null : (
                  <>
                    <View className="flex-row gap-3">
                      <ContactLink icon={MessageCircle} testID="client-whatsapp" url={whatsappUrl(customer.phone)}>{t("professional.clients.whatsapp")}</ContactLink>
                      <ContactLink icon={Phone} testID="client-call" url={telUrl(customer.phone)}>{t("professional.clients.call")}</ContactLink>
                    </View>
                    {customer.phone ? null : <Text className="text-xs font-sans text-neutral-500">{t("professional.clients.noPhone")}</Text>}
                  </>
                )}

                {bookHref && !archived && !anonymized ? (
                  <Button label={t("professional.clients.book")} onPress={() => router.push(bookHref)} testID="client-book" />
                ) : null}

                <ClientPackages
                  canSell={packageLinks.canSell && !archived && !anonymized}
                  customerId={customer.id}
                  detailPath={packageLinks.detailPath}
                  sellPath={packageLinks.sellPath}
                />

                {stats ? (
                  <>
                    <View className="flex-row flex-wrap gap-3">
                      <StatTile label={t("professional.clients.statVisits")} testID="client-stat-visits" value={String(stats.visits)} />
                      <StatTile label={t("professional.clients.statCancelled")} testID="client-stat-cancelled" value={String(stats.cancelled)} />
                      <StatTile label={t("professional.clients.statNoShow")} testID="client-stat-noshow" value={String(stats.noShow)} />
                      <StatTile label={t("professional.clients.statFavorite")} testID="client-stat-favorite" value={stats.favoriteService ?? t("professional.clients.none")} />
                    </View>

                    <Card variant="outlined">
                      <View className="gap-2">
                        <Line label={t("professional.clients.statLast")}>{stats.lastVisitAt ? date(stats.lastVisitAt) : t("professional.clients.none")}</Line>
                        <Line label={t("professional.clients.statNext")}>{stats.nextVisitAt ? date(stats.nextVisitAt) : t("professional.clients.none")}</Line>
                      </View>
                    </Card>
                  </>
                ) : null}

                <Card variant="outlined" testID="client-history">
                  <View className="gap-3">
                    <Text accessibilityRole="header" className="text-lg font-display-semibold text-ink">{t("professional.clients.history")}</Text>
                    {history.length === 0 ? <Text className="text-sm font-sans text-neutral-600">{t("professional.clients.historyEmpty")}</Text> : null}
                    <ScrollView nestedScrollEnabled style={{ maxHeight: 260 }} testID="client-history-scroll">
                      <View className="gap-3">
                        {history.map((item) => (
                          <View className="flex-row items-center justify-between gap-2" key={item.id}>
                            <View className="flex-1">
                              <Text className="text-sm font-sans-medium text-ink">{item.serviceName}</Text>
                              <Text className="text-xs font-sans text-neutral-500">{date(item.startsAt)}</Text>
                              {role === "owner" && item.professionalName ? (
                                <Text className="text-xs font-sans text-neutral-500" testID={`client-history-pro-${item.id}`}>{item.professionalName}</Text>
                              ) : null}
                            </View>
                            <StatusBadge status={item.status} />
                          </View>
                        ))}
                      </View>
                    </ScrollView>
                  </View>
                </Card>

                {role === "professional" ? noteSlot : ownerActions}
              </>
            ) : null}
          </View>
        </View>
      </KeyboardAwareScrollView>
    </Screen>
  );
}
