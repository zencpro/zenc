import type { ServiceCategory } from "./categories";

export type CategoryGroup<T> = { items: T[]; key: string; title: string | null };

// A service can be in several categories. Booking lists show it in every one of them; management lists pass `once`, which keeps it
// only in the first (its tags name the others).
export function groupByCategory<T>(
  items: T[],
  serviceIdOf: (item: T) => string,
  categories: ServiceCategory[],
  otherTitle: string,
  { once = false }: { once?: boolean } = {},
): CategoryGroup<T>[] {
  const placed = new Set<T>();
  const groups: CategoryGroup<T>[] = categories
    .map((category) => {
      const inside = items.filter((item) => category.serviceIds.includes(serviceIdOf(item)) && !(once && placed.has(item)));
      inside.forEach((item) => placed.add(item));

      return { items: inside, key: category.id, title: category.name };
    })
    .filter((group) => group.items.length > 0);
  // Nothing categorised here (or no categories): the list as it was, with no header.
  if (groups.length === 0) return [{ items, key: "all", title: null }];
  const rest = items.filter((item) => !placed.has(item));

  return rest.length > 0 ? [...groups, { items: rest, key: "other", title: otherTitle }] : groups;
}

export const categoryNames = (categories: ServiceCategory[], serviceId: string) =>
  categories.filter((category) => category.serviceIds.includes(serviceId)).map((category) => category.name);
