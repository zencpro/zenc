import type { ServiceCategory } from "./categories";

export type CategoryGroup<T> = { items: T[]; key: string; title: string | null };

export function groupByCategory<T>(
  items: T[],
  serviceIdOf: (item: T) => string,
  categories: ServiceCategory[],
  otherTitle: string,
): CategoryGroup<T>[] {
  const groups: CategoryGroup<T>[] = categories
    .map((category) => ({
      items: items.filter((item) => category.serviceIds.includes(serviceIdOf(item))),
      key: category.id,
      title: category.name,
    }))
    .filter((group) => group.items.length > 0);
  // Nothing categorised here (or no categories): the list as it was, with no header.
  if (groups.length === 0) return [{ items, key: "all", title: null }];
  const grouped = new Set(groups.flatMap((group) => group.items));
  const rest = items.filter((item) => !grouped.has(item));

  return rest.length > 0 ? [...groups, { items: rest, key: "other", title: otherTitle }] : groups;
}
