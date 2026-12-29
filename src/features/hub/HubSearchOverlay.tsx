import { ChevronRight, Store, Tag } from "lucide-react-native";
import { useTranslation } from "react-i18next";
import { Pressable, Text, View } from "react-native";

import { formatPriceBRL } from "../../components/domain/ServiceCard";
import { useColors } from "../../lib/design/theme/ThemeProvider";
import type { ShopCategoryKey } from "../directory/categories";
import { HubShopCard } from "./HubShopCard";
import type { SearchResult, Suggestion } from "./search";
import type { HubService, HubShop } from "./types";

type Props = {
  categories: ShopCategoryKey[];
  fallbackShops?: HubShop[];
  onSelectCategory: (key: ShopCategoryKey) => void;
  onSelectService: (service: Suggestion) => void;
  onSelectShop: (shop: HubShop, serviceId?: string) => void;
  onSelectTerm: (term: string) => void;
  result: SearchResult;
};

function formatMatchedService(
  service: HubService | undefined,
  labels: { priceFrom: (price: string) => string; priceOnRequest: string },
): string | undefined {
  if (!service) return undefined;
  if (service.priceOnRequest || service.priceCents === null) return `${service.name} · ${labels.priceOnRequest}`;
  const price = formatPriceBRL(service.priceCents);

  return service.from ? `${service.name} · ${labels.priceFrom(price)}` : `${service.name} · ${price}`;
}

export function HubSearchOverlay({ categories, fallbackShops, onSelectCategory, onSelectService, onSelectShop, onSelectTerm, result }: Props) {
  const { t } = useTranslation();
  const colors = useColors();

  if (result.shops.length === 0) {
    return (
      <View className="gap-4 px-5 py-6" testID="hub-search-empty">
        <Text className="text-base font-sans-semibold text-ink">{t("hub.noResultTitle")}</Text>
        {result.closest ? (
          <Pressable
            accessibilityRole="button"
            className="self-start rounded-full border border-neutral-300 bg-surface px-4 py-2"
            onPress={() => onSelectTerm(result.closest!)}
            testID="hub-search-closest"
          >
            <Text className="text-sm font-sans-medium text-primary-700">{t("hub.noResultSuggestion", { term: result.closest })}</Text>
          </Pressable>
        ) : null}
        <View className="flex-row flex-wrap gap-2">
          {categories.map((key) => (
            <Pressable
              accessibilityRole="button"
              className="rounded-full border border-neutral-200 bg-surface px-4 py-2"
              key={key}
              onPress={() => onSelectCategory(key)}
              testID={`hub-empty-chip-${key}`}
            >
              <Text className="text-sm font-sans-medium text-ink">{t(`directory.categories.${key}`)}</Text>
            </Pressable>
          ))}
        </View>
        {fallbackShops && fallbackShops.length > 0 ? (
          <View className="gap-2">
            <Text className="text-sm font-sans-medium text-neutral-600">{t("hub.shops")}</Text>
            {fallbackShops.slice(0, 6).map((shop) => (
              <HubShopCard
                horizontal
                key={shop.id}
                onPress={() => onSelectShop(shop)}
                shop={shop}
              />
            ))}
          </View>
        ) : null}
      </View>
    );
  }

  return (
    <View className="gap-5 px-5 py-4" testID="hub-search-results">
      {result.corrected ? (
        <Text className="text-sm font-sans text-neutral-600" testID="hub-search-corrected">
          {t("hub.corrected", { term: result.corrected })}
        </Text>
      ) : null}

      {result.services.length > 0 ? (
        <View className="gap-1">
          <Text className="text-sm font-sans-medium text-neutral-600">{t("hub.services")}</Text>
          <View className="overflow-hidden rounded-[20px] border border-neutral-200 bg-surface">
            {result.services.slice(0, 5).map((item, idx) => (
              <Pressable
                accessibilityRole="button"
                className={`flex-row items-center gap-3 px-4 py-3 ${idx > 0 ? "border-t border-neutral-200" : ""}`}
                key={item.key}
                onPress={() => onSelectService(item)}
                testID={`hub-suggest-service-${item.key}`}
              >
                <View className="h-10 w-10 items-center justify-center rounded-xl bg-neutral-100">
                  <Tag color={colors.neutral[600]} size={18} />
                </View>
                <View className="flex-1">
                  <Text className="text-base font-sans-semibold text-ink">{item.label}</Text>
                  <Text className="text-xs font-sans text-neutral-500">{t("hub.shopCount", { count: item.shopCount })}</Text>
                </View>
                <ChevronRight color={colors.neutral[400]} size={18} />
              </Pressable>
            ))}
          </View>
        </View>
      ) : null}

      {result.categories.length > 0 ? (
        <View className="gap-1">
          <Text className="text-sm font-sans-medium text-neutral-600">{t("hub.categories")}</Text>
          <View className="overflow-hidden rounded-[20px] border border-neutral-200 bg-surface">
            {result.categories.slice(0, 4).map((item, idx) => (
              <Pressable
                accessibilityRole="button"
                className={`flex-row items-center gap-3 px-4 py-3 ${idx > 0 ? "border-t border-neutral-200" : ""}`}
                key={item.key}
                onPress={() => onSelectCategory(item.key as ShopCategoryKey)}
                testID={`hub-suggest-category-${item.key}`}
              >
                <View className="h-10 w-10 items-center justify-center rounded-xl bg-neutral-100">
                  <Store color={colors.neutral[600]} size={18} />
                </View>
                <View className="flex-1">
                  <Text className="text-base font-sans-semibold text-ink">{item.label}</Text>
                  <Text className="text-xs font-sans text-neutral-500">{t("hub.shopCount", { count: item.shopCount })}</Text>
                </View>
                <ChevronRight color={colors.neutral[400]} size={18} />
              </Pressable>
            ))}
          </View>
        </View>
      ) : null}

      <View className="gap-2">
        <Text className="text-sm font-sans-medium text-neutral-600">{t("hub.shops")}</Text>
        {result.shops.map((match) => (
          <HubShopCard
            horizontal
            key={match.shop.id}
            matchLine={formatMatchedService(match.matchedService, {
              priceFrom: (price) => t("visitor.priceFrom", { price }),
              priceOnRequest: t("common.priceOnRequest"),
            })}
            onPress={() => onSelectShop(match.shop, match.matchedService?.id)}
            shop={match.shop}
            testID={`hub-result-shop-${match.shop.slug}`}
          />
        ))}
      </View>
    </View>
  );
}
