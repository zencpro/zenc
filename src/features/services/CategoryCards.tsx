import { useTranslation } from "react-i18next";
import { Pressable, Text } from "react-native";

import type { CategoryCard } from "./category-step";

export function CategoryCards({ cards, onChoose }: { cards: CategoryCard[]; onChoose: (id: string) => void }) {
  const { t } = useTranslation();

  return (
    <>
      {cards.map((card) => (
        <Pressable
          accessibilityRole="button"
          className="w-full rounded-[20px] border border-neutral-200 bg-surface p-4"
          key={card.id}
          onPress={() => onChoose(card.id)}
          testID={`category-card-${card.id}`}
        >
          <Text className="text-base font-sans-semibold text-ink">
            {card.id === "all" ? t("categories.all") : (card.name ?? t("categories.other"))}
            {card.id === "all" ? null : <Text className="text-sm font-sans text-neutral-600">{` · ${t("categories.count", { count: card.count })}`}</Text>}
          </Text>
        </Pressable>
      ))}
    </>
  );
}
