import { Text, View } from "react-native";

import type { ServiceCategory } from "./categories";
import { categoryNames } from "./group-by-category";

export function CategoryTags({ categories, serviceId }: { categories: ServiceCategory[]; serviceId: string }) {
  const names = categoryNames(categories, serviceId);
  if (names.length === 0) return null;

  return (
    <View className="flex-row flex-wrap gap-1" testID={`category-tags-${serviceId}`}>
      {names.map((name) => (
        <View className="rounded-full border border-neutral-300 px-2 py-0.5" key={name}>
          <Text className="text-xs font-sans-medium text-neutral-700">{name}</Text>
        </View>
      ))}
    </View>
  );
}
