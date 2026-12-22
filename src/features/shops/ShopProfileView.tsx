import { useQuery } from "@tanstack/react-query";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useRef } from "react";
import type { ComponentRef } from "react";
import { useTranslation } from "react-i18next";
import { Image, Linking, Platform, Pressable, ScrollView, Text, View } from "react-native";

import { ProfessionalCard } from "../../components/domain/ProfessionalCard";
import { ScreenHeader } from "../../components/domain/ScreenHeader";
import { ScreenTopBar } from "../../components/domain/ScreenTopBar";
import { formatPriceBRL, ServiceCard } from "../../components/domain/ServiceCard";
import { ShopInfoCard } from "../../components/domain/ShopInfoCard";
import { SkeletonBlock } from "../../components/domain/SkeletonLoader";
import { Button } from "../../components/ui/Button";
import { RefreshableScrollView } from "../../components/ui/RefreshableScrollView";
import { Screen } from "../../components/ui/Screen";
import { isValidUuid } from "../booking/pending-booking";
import { telUrl, whatsappUrl } from "../clients/format";
import { SHOP_CATEGORIES } from "../directory/categories";
import { listPublicProfessionals } from "../professionals/api";
import { listPublicServices } from "../services/api";
import { listShopServiceOfferings, summarizeServicePrice } from "../services/service-offerings";
import { WORDMARK_TEXT } from "../../lib/design/brand";
import { useBack } from "../../lib/navigation/use-back";
import { useRefresh } from "../../lib/use-refresh";
import { useSupabaseSession } from "../../providers/AppProviders";
import { shopBaseDomain } from "./host";
import { hubUrl } from "./hub-url";
import { SelfBookingOffNotice } from "./SelfBookingOff";
import { shopPhotoUrl } from "./shop-photos";
import { useShopInfo } from "./use-shop-info";

export function ShopProfileView({ mode }: { mode: "visitor" | "business" }) {
  const { t } = useTranslation();
  const router = useRouter();
  const params = useLocalSearchParams<{ service?: string | string[] }>();
  const back = useBack();
  const { supabase } = useSupabaseSession();
  const { hours, shop } = useShopInfo();
  const shopId = shop?.id ?? "";
  const rawService = Array.isArray(params.service) ? params.service[0] : params.service;
  const highlightServiceId = isValidUuid(rawService) ? rawService : undefined;
  const scrollRef = useRef<ComponentRef<typeof ScrollView> | null>(null);
  const contentY = useRef(0);
  const servicesSectionY = useRef<number | null>(null);
  const serviceRowY = useRef<Record<string, number>>({});
  const scrolledToId = useRef<string | null>(null);

  const tryScrollToService = () => {
    if (!highlightServiceId || scrolledToId.current === highlightServiceId) return;
    const sectionY = servicesSectionY.current;
    const rowY = serviceRowY.current[highlightServiceId];
    if (sectionY === null || rowY === undefined || !scrollRef.current) return;
    scrolledToId.current = highlightServiceId;
    scrollRef.current.scrollTo({ animated: true, y: Math.max(0, contentY.current + sectionY + rowY - 16) });
  };

  useEffect(() => {
    if (highlightServiceId) tryScrollToService();
  });

  const openHub = () => {
    if (Platform.OS === "web" && typeof window !== "undefined") {
      window.location.assign(hubUrl(shopBaseDomain(), window.location));
    } else {
      router.replace("/");
    }
  };

  const services = useQuery({
    enabled: Boolean(shopId),
    queryFn: () => listPublicServices(supabase, shopId),
    queryKey: ["public-services", shopId],
  });
  const offerings = useQuery({
    enabled: Boolean(shopId),
    queryFn: () => listShopServiceOfferings(supabase, shopId),
    queryKey: ["public-service-offerings", shopId],
  });
  const professionals = useQuery({
    enabled: Boolean(shopId),
    queryFn: () => listPublicProfessionals(supabase, shopId),
    queryKey: ["public-professionals", shopId],
  });
  const refresh = useRefresh([services.refetch, offerings.refetch, professionals.refetch]);

  if (!shop) {
    return (
      <Screen className="flex-1 bg-canvas" edges={["top", "left", "right"]}>
        <View className="flex-1 items-center p-5">
          <SkeletonBlock height={180} width={320} />
        </View>
      </Screen>
    );
  }

  const coverUrl = shopPhotoUrl(supabase, shop.coverPath);
  const categoryLabels = SHOP_CATEGORIES.filter((cat) => shop.categories.includes(cat.key))
    .map((cat) => t(`directory.categories.${cat.key}`))
    .join(" · ");
  const canBook = shop.selfBooking !== false;
  const wa = shop.whatsapp ? whatsappUrl(shop.whatsapp) : null;
  const tel = shop.phone ? telUrl(shop.phone) : null;
  const offeringsList = offerings.data ?? [];

  return (
    <Screen className="flex-1 bg-canvas" edges={["top", "left", "right"]}>
      <RefreshableScrollView className="flex-1" onRefresh={refresh.onRefresh} ref={scrollRef} refreshing={refresh.refreshing}>
        <View className="items-center gap-4 p-5">
          {mode === "business" ? (
            <View className="w-full max-w-[420px]">
              <ScreenHeader backLabel={t("common.back")} onBack={back} title={shop.name} />
            </View>
          ) : (
            <ScreenTopBar
              left={
                <Pressable
                  accessibilityLabel={t("common.appName")}
                  accessibilityRole="link"
                  className="min-h-[44px] justify-center pr-2"
                  hitSlop={8}
                  onPress={openHub}
                  testID="back-to-hub"
                >
                  <Text className="text-lg font-display-bold text-ink" style={{ letterSpacing: 1 }}>
                    {WORDMARK_TEXT}
                  </Text>
                </Pressable>
              }
              right={
                <Button
                  label={t("visitor.signIn")}
                  onPress={() => router.push("/login")}
                  size="sm"
                  testID="visitor-sign-in"
                  variant="outline"
                />
              }
              title={shop.name}
            />
          )}

          <View className="w-full max-w-[420px] gap-4" onLayout={(event) => { contentY.current = event.nativeEvent.layout.y; tryScrollToService(); }}>
            {coverUrl ? (
              <View className="aspect-video w-full overflow-hidden rounded-[20px] bg-neutral-100">
                <Image resizeMode="cover" source={{ uri: coverUrl }} style={{ height: "100%", width: "100%" }} testID="shop-profile-cover" />
              </View>
            ) : null}

            {categoryLabels ? (
              <Text className="text-sm font-sans-medium text-neutral-700" testID="shop-profile-categories">{categoryLabels}</Text>
            ) : null}

            {shop.description ? (
              <Text className="text-base font-sans text-neutral-700" testID="shop-profile-description">{shop.description}</Text>
            ) : null}

            {canBook ? (
              <Button label={t("home.bookCta")} onPress={() => router.push("/book")} size="lg" testID="visitor-book-cta" />
            ) : wa ? (
              <Button label={t("visitor.bookOnWhatsapp")} onPress={() => void Linking.openURL(wa)} size="lg" testID="visitor-whatsapp-cta" />
            ) : tel ? (
              <Button label={t("shop.call")} onPress={() => void Linking.openURL(tel)} size="lg" testID="visitor-call-cta" variant="outline" />
            ) : (
              <SelfBookingOffNotice />
            )}

            <ShopInfoCard hideContact={!canBook && Boolean(wa)} hours={hours} shop={shop} title={t("visitor.addressAndHours")} />

            {(services.data?.length ?? 0) > 0 ? (
              <View className="gap-2" onLayout={(event) => { servicesSectionY.current = event.nativeEvent.layout.y; tryScrollToService(); }}>
                <Text accessibilityRole="header" className="text-xl font-display-semibold text-ink">{t("visitor.services")}</Text>
                {(services.data ?? []).map((service) => {
                  const summary = summarizeServicePrice(
                    service,
                    offeringsList.filter((item) => item.serviceId === service.id),
                  );
                  const priceLabel =
                    summary.kind === "from"
                      ? t("visitor.priceFrom", { price: formatPriceBRL(summary.priceCents) })
                      : undefined;

                  return (
                    <View
                      key={service.id}
                      onLayout={(event) => {
                        serviceRowY.current[service.id] = event.nativeEvent.layout.y;
                        if (service.id === highlightServiceId) tryScrollToService();
                      }}
                    >
                      <ServiceCard
                        durationMinutes={service.durationMinutes}
                        name={service.name}
                        onPress={
                          canBook
                            ? () => router.push(`/book/professional?shopId=${encodeURIComponent(shop.id)}&serviceId=${encodeURIComponent(service.id)}` as never)
                            : undefined
                        }
                        priceCents={summary.priceCents}
                        priceLabel={priceLabel}
                        selected={Boolean(highlightServiceId && service.id === highlightServiceId)}
                        testID={`visitor-service-${service.id}`}
                      />
                    </View>
                  );
                })}
              </View>
            ) : null}

            {(professionals.data?.length ?? 0) > 0 ? (
              <View className="gap-2">
                <Text accessibilityRole="header" className="text-xl font-display-semibold text-ink">{t("visitor.team")}</Text>
                {(professionals.data ?? []).map((professional) => (
                  <ProfessionalCard
                    avatarUrl={professional.avatarUrl}
                    key={professional.id}
                    name={professional.name}
                    onPress={
                      canBook
                        ? () => router.push(`/book/category?shopId=${encodeURIComponent(shop.id)}&professionalId=${encodeURIComponent(professional.id)}` as never)
                        : undefined
                    }
                    testID={`visitor-professional-${professional.id}`}
                  />
                ))}
              </View>
            ) : null}
          </View>
        </View>
      </RefreshableScrollView>
    </Screen>
  );
}
