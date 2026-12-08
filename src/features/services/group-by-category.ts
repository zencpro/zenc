import type { ServiceCategory } from "./categories";

export type CategoryGroup<T> = { items: T[]; key: string; title: string | null };

// The headings of the management lists (booking asks for the category first, see category-step). A service in several categories
// appears once, under the first; its tags name the others.
export function groupByCategory<T>(
  items: T[],
  serviceIdOf: (item: T) => string,
  categories: ServiceCategory[],
  otherTitle: string,
): CategoryGroup<T>[] {
  const placed = new Set<T>();
  const groups: CategoryGroup<T>[] = categories
    .map((category) => {
      const inside = items.filter((item) => category.serviceIds.includes(serviceIdOf(item)) && !placed.has(item));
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
