import type { ServiceCategory } from "./categories";

// `name` is null for the two cards the app names itself: "other" (no category) and "all".
export type CategoryCard = { count: number; id: string; name: string | null };

// The cards of booking's Category step, for the services in this list. None means there is no step: nothing here is categorised.
export function categoryCards<T>(items: T[], serviceIdOf: (item: T) => string, categories: ServiceCategory[]): CategoryCard[] {
  const cards: CategoryCard[] = categories
    .map((category) => ({ count: items.filter((item) => category.serviceIds.includes(serviceIdOf(item))).length, id: category.id, name: category.name }))
    .filter((card) => card.count > 0);
  if (cards.length === 0) return [];
  const rest = items.filter((item) => !categories.some((category) => category.serviceIds.includes(serviceIdOf(item)))).length;

  return [...cards, ...(rest > 0 ? [{ count: rest, id: "other", name: null }] : []), { count: items.length, id: "all", name: null }];
}

// The flat list behind a card. Without a Category step the list is left as it was; a choice with nothing left (deleted meanwhile)
// shows everything rather than an empty screen.
export function servicesIn<T>(
  items: T[],
  serviceIdOf: (item: T) => string,
  nameOf: (item: T) => string,
  categories: ServiceCategory[],
  categoryId: string | null,
): T[] {
  if (categoryCards(items, serviceIdOf, categories).length === 0) return items;
  const linked = (item: T) => categories.filter((category) => category.serviceIds.includes(serviceIdOf(item)));
  const chosen = items.filter((item) => (categoryId === "other" ? linked(item).length === 0 : linked(item).some((category) => category.id === categoryId)));

  return [...(chosen.length > 0 ? chosen : items)].sort((a, b) => nameOf(a).localeCompare(nameOf(b)));
}
