import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { ChevronLeft, Search, X } from "lucide-react-native";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { FlatList, Linking, Platform, Pressable, ScrollView, Text, TextInput, useWindowDimensions, View } from "react-native";

import { Avatar } from "../../components/domain/Avatar";
import { EmptyState } from "../../components/domain/EmptyState";
import { ErrorRetry } from "../../components/domain/ErrorRetry";
import { SkeletonBlock } from "../../components/domain/SkeletonLoader";
import { Wordmark } from "../../components/domain/Wordmark";
import { Screen } from "../../components/ui/Screen";
import { useColors } from "../../lib/design/theme/ThemeProvider";
import { useSupabaseSession } from "../../providers/AppProviders";
import { PhoneTakenNotice } from "../account/PhoneTakenNotice";
import { useMyProfile } from "../account/use-my-profile";
import { SHOP_CATEGORIES } from "../directory/categories";
import type { ShopCategoryKey } from "../directory/categories";
import { RecordsFoundNotice } from "../notifications/RecordsFoundNotice";
import { shopBaseDomain } from "../shops/host";
import { itemActionUrl } from "../shops/item-address";
import { HUB_STALE_TIME_MS, listHubShops, listMyRecentShops } from "./api";
import { HubFooter } from "./HubFooter";
import { HubRecentCard } from "./HubRecentCard";
import { HubSearchOverlay } from "./HubSearchOverlay";
import { HubShopCard } from "./HubShopCard";
import { buildSearchIndex, hasActiveSearchQuery, searchShops } from "./search";
import { buildHubCategories, orderRecentShops, saoPauloDateKey, shuffleShopsForDay } from "./shuffle";
import type { HubShop } from "./types";

const DESKTOP_BREAKPOINT = 900;

type HubListItem =
  | { key: "header"; kind: "header" }
  | { key: "search"; kind: "search" }
  | { key: "chips"; kind: "chips" }
  | { key: "status"; kind: "status" }
  | { key: "results"; kind: "results" }
  | { key: string; kind: "row"; shops: HubShop[] };

export function HubScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const colors = useColors();
  const { width } = useWindowDimensions();
  const isDesktop = width >= DESKTOP_BREAKPOINT;
  const numColumns = isDesktop ? 3 : 1;
  const { profile, session, supabase } = useSupabaseSession();
  const isCustomer = Boolean(session) && profile?.role === "customer";
  const myProfile = useMyProfile();
  const [selectedCategory, setSelectedCategory] = useState<ShopCategoryKey | "all">("all");
  const [query, setQuery] = useState("");
  const [searchFocused, setSearchFocused] = useState(false);
  const [dateKey] = useState(() => saoPauloDateKey());

  const shopsQuery = useQuery({
    queryFn: () => listHubShops(supabase),
    queryKey: ["hub-shops"],
    staleTime: HUB_STALE_TIME_MS,
  });
  const recentQuery = useQuery({
    enabled: isCustomer,
    queryFn: () => listMyRecentShops(supabase),
    queryKey: ["hub-recent-shops", profile?.userId],
    staleTime: HUB_STALE_TIME_MS,
  });

  const dayOrderedShops = useMemo(
    () => shuffleShopsForDay(shopsQuery.data ?? [], dateKey),
    [dateKey, shopsQuery.data],
  );
  const categories = useMemo(() => buildHubCategories(dayOrderedShops), [dayOrderedShops]);
  const recentShops = useMemo(
    () => orderRecentShops(dayOrderedShops, recentQuery.data ?? []),
    [dayOrderedShops, recentQuery.data],
  );
  const filteredShops = useMemo(
    () => (selectedCategory === "all" ? dayOrderedShops : dayOrderedShops.filter((shop) => shop.categories.includes(selectedCategory))),
    [dayOrderedShops, selectedCategory],
  );

  const searchCategories = useMemo(
    () => SHOP_CATEGORIES.map((cat) => ({ key: cat.key, label: t(`directory.categories.${cat.key}`), terms: cat.terms })),
    [t],
  );
  const searchIndex = useMemo(
    () => buildSearchIndex(dayOrderedShops, searchCategories),
    [dayOrderedShops, searchCategories],
  );
  const searching = hasActiveSearchQuery(query);
  const searchResult = useMemo(
    () => (searching ? searchShops(searchIndex, query) : { categories: [], services: [], shops: [] }),
    [query, searchIndex, searching],
  );

  const shopRows = useMemo(() => {
    const chunks: HubShop[][] = [];
    for (let i = 0; i < filteredShops.length; i += numColumns) {
      chunks.push(filteredShops.slice(i, i + numColumns));
    }
    return chunks;
  }, [filteredShops, numColumns]);

  const listData = useMemo<HubListItem[]>(() => {
    const items: HubListItem[] = [
      { key: "header", kind: "header" },
      { key: "search", kind: "search" },
    ];
    if (searching) {
      items.push({ key: "results", kind: "results" });
      return items;
    }
    items.push({ key: "chips", kind: "chips" });
    if (shopsQuery.isLoading || shopsQuery.isError || shopRows.length === 0) {
      items.push({ key: "status", kind: "status" });
    } else {
      for (const row of shopRows) {
        items.push({ key: row.map((s) => s.id).join("-"), kind: "row", shops: row });
      }
    }
    return items;
  }, [searching, shopRows, shopsQuery.isError, shopsQuery.isLoading]);

  const openShop = (shop: HubShop, serviceId?: string) => {
    // /business shows the services signed in or out; "/" redirects and would drop the service.
    const path = serviceId ? `/business?service=${encodeURIComponent(serviceId)}` : "/";
    const url =
      Platform.OS === "web" && typeof window !== "undefined"
        ? itemActionUrl(shop.slug, path, window.location, shopBaseDomain())
        : `https://${shop.slug}.${shopBaseDomain()}${path}`;

    if (Platform.OS === "web" && typeof window !== "undefined") window.location.assign(url);
    else void Linking.openURL(url);
  };

  const searchBar = (
    <View
      className="border-b border-neutral-200 bg-canvas px-5 py-3"
      style={Platform.OS === "web" ? ({ position: "sticky", top: 0, zIndex: 10 } as never) : undefined}
      testID="hub-search-bar"
    >
      <View
        className={`mx-auto w-full max-w-[1120px] flex-row items-center gap-2 rounded-full border-[1.5px] bg-surface px-4 ${searchFocused ? "border-primary-400" : "border-neutral-200"}`}
        testID="hub-search-box"
      >
        {searching ? (
          <Pressable accessibilityLabel={t("common.back")} accessibilityRole="button" hitSlop={8} onPress={() => setQuery("")} testID="hub-search-back">
            <ChevronLeft color={colors.ink} size={20} />
          </Pressable>
        ) : (
          <Search color={colors.neutral[500]} size={18} />
        )}
        <TextInput
          accessibilityLabel={t("hub.searchPlaceholder")}
          autoCapitalize="none"
          autoCorrect={false}
          className="min-h-[44px] min-w-0 flex-1 text-base font-sans text-ink"
          onBlur={() => setSearchFocused(false)}
          onChangeText={setQuery}
          onFocus={() => setSearchFocused(true)}
          placeholder={t("hub.searchPlaceholder")}
          placeholderTextColor={colors.neutral[500]}
          returnKeyType="search"
          // The rounded box shows the focus: the browser's own rectangle would cut it.
          style={Platform.OS === "web" ? ({ outlineStyle: "none" } as never) : undefined}
          testID="hub-search-input"
          value={query}
        />
        {query.length > 0 ? (
          <Pressable accessibilityLabel={t("common.clear")} accessibilityRole="button" hitSlop={8} onPress={() => setQuery("")} testID="hub-search-clear">
            <X color={colors.neutral[500]} size={18} />
          </Pressable>
        ) : null}
      </View>
    </View>
  );

  const blackHeader = (
    <View className="bg-ink px-5 pb-5 pt-4" testID="hub-header">
      <View className="mx-auto w-full max-w-[1120px] gap-4">
        <View className="flex-row items-center justify-between">
          <Wordmark scheme="dark" size={32} />
          {session ? (
            <Pressable
              accessibilityLabel={t("tabs.profile")}
              accessibilityRole="button"
              onPress={() => router.push("/me" as never)}
              testID="hub-avatar"
            >
              <Avatar name={myProfile.data?.nickname || myProfile.data?.fullName || ""} size={40} uri={myProfile.data?.avatarUrl} />
            </Pressable>
          ) : (
            <Pressable
              accessibilityLabel={t("visitor.signIn")}
              accessibilityRole="button"
              className="h-button-height-sm min-w-[44px] items-center justify-center rounded-full border border-white/40 px-6"
              onPress={() => router.push("/login")}
              testID="hub-sign-in"
            >
              <Text className="font-sans-semibold text-base text-white">{t("visitor.signIn")}</Text>
            </Pressable>
          )}
        </View>
        <Text accessibilityRole="header" className="text-3xl font-display-bold text-white">{t("hub.headline")}</Text>
      </View>
    </View>
  );

  const chipsAndRecents = (
    <View className="mx-auto w-full max-w-[1120px] gap-5 px-5 pb-3 pt-2">
      {isCustomer ? (
        <>
          <PhoneTakenNotice />
          <RecordsFoundNotice target="/me" />
        </>
      ) : null}

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
        <Pressable
          accessibilityRole="button"
          className={`min-h-[40px] justify-center rounded-full border px-4 ${selectedCategory === "all" ? "border-ink bg-ink" : "border-neutral-200 bg-surface"}`}
          onPress={() => setSelectedCategory("all")}
          testID="hub-chip-all"
        >
          <Text className={`text-sm font-sans-medium ${selectedCategory === "all" ? "text-white" : "text-ink"}`}>{t("hub.all")}</Text>
        </Pressable>
        {categories.map((key) => {
          const active = selectedCategory === key;
          return (
            <Pressable
              accessibilityRole="button"
              className={`min-h-[40px] justify-center rounded-full border px-4 ${active ? "border-ink bg-ink" : "border-neutral-200 bg-surface"}`}
              key={key}
              onPress={() => setSelectedCategory(key)}
              testID={`hub-chip-${key}`}
            >
              <Text className={`text-sm font-sans-medium ${active ? "text-white" : "text-ink"}`}>{t(`directory.categories.${key}`)}</Text>
            </Pressable>
          );
        })}
      </ScrollView>

      {isCustomer && recentShops.length > 0 ? (
        <View className="gap-2" testID="hub-recents">
          <Text accessibilityRole="header" className="text-lg font-display-semibold text-ink">{t("hub.recents")}</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 12 }}>
            {recentShops.map((shop) => (
              <HubRecentCard key={shop.id} onPress={() => openShop(shop)} shop={shop} />
            ))}
          </ScrollView>
        </View>
      ) : null}

      <Text accessibilityRole="header" className="text-lg font-display-semibold text-ink">{t("hub.shops")}</Text>
    </View>
  );

  return (
    <Screen className="flex-1 bg-canvas" edges={["top", "left", "right"]}>
      <FlatList
        contentContainerStyle={searching ? undefined : { gap: 16 }}
        data={listData}
        initialNumToRender={isDesktop ? 6 : 7}
        key={numColumns}
        keyboardShouldPersistTaps="handled"
        keyExtractor={(item) => item.key}
        ListFooterComponent={searching ? undefined : <HubFooter />}
        removeClippedSubviews={Platform.OS !== "web"}
        renderItem={({ item }) => {
          // Keep index 0 mounted as an empty view while searching so the sticky search bar stays at index 1 without remounting the TextInput.
          if (item.kind === "header") return searching ? <View /> : blackHeader;
          if (item.kind === "search") return searchBar;
          if (item.kind === "results") {
            return (
              <View className="mx-auto w-full max-w-[720px]">
                <HubSearchOverlay
                  categories={categories}
                  fallbackShops={dayOrderedShops}
                  onSelectCategory={(key) => {
                    setSelectedCategory(key);
                    setQuery("");
                  }}
                  onSelectService={(service) => setQuery(service.label)}
                  onSelectShop={openShop}
                  onSelectTerm={setQuery}
                  result={searchResult}
                />
              </View>
            );
          }
          if (item.kind === "chips") return chipsAndRecents;
          if (item.kind === "status") {
            if (shopsQuery.isLoading) {
              return (
                <View className="mx-auto w-full max-w-[1120px] gap-4 px-5">
                  <SkeletonBlock height={200} width={320} />
                  <SkeletonBlock height={200} width={320} />
                </View>
              );
            }
            if (shopsQuery.isError) {
              return (
                <View className="px-5">
                  <ErrorRetry message={t("hub.loadError")} onRetry={() => void shopsQuery.refetch()} testID="hub-retry" />
                </View>
              );
            }
            return (
              <View className="px-5">
                <EmptyState title={t("hub.empty")} />
              </View>
            );
          }

          return (
            <View className="mx-auto w-full max-w-[1120px] flex-row gap-4 px-5">
              {item.shops.map((shop) => (
                <HubShopCard key={shop.id} onPress={() => openShop(shop)} shop={shop} />
              ))}
              {isDesktop && item.shops.length < 3
                ? Array.from({ length: 3 - item.shops.length }, (_, pad) => <View className="flex-1" key={`pad-${pad}`} />)
                : null}
            </View>
          );
        }}
        stickyHeaderIndices={[1]}
        testID="hub-screen"
        windowSize={5}
      />
    </Screen>
  );
}
