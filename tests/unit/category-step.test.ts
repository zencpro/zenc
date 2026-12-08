import { categoryCards, servicesIn } from "../../src/features/services/category-step";

const cat = (id: string, serviceIds: string[]) => ({ id, name: id.toUpperCase(), position: 0, serviceIds });
const categories = [cat("b", ["zeta", "alfa"]), cat("a", ["alfa"]), cat("empty", []), cat("elsewhere", ["not-offered"])];
const items = ["zeta", "meio", "alfa"];
const id = (item: string) => item;
const cards = (list: string[], cats = categories) => categoryCards(list, id, cats).map((card) => [card.id, card.name, card.count]);
const inside = (categoryId: string | null, list = items, cats = categories) => servicesIn(list, id, id, cats, categoryId);

describe("the cards of the Category step", () => {
  it("follow the owner's order with their counts, hide empty ones, then Outros, then Ver todos", () => {
    expect(cards(items)).toEqual([["b", "B", 2], ["a", "A", 1], ["other", null, 1], ["all", null, 3]]);
  });

  it("have no Outros when every service is in a category", () => {
    expect(cards(["zeta", "alfa"]).map(([card]) => card)).toEqual(["b", "a", "all"]);
  });

  it("do not exist when nothing in the list is in a category", () => {
    expect(cards(["meio"])).toEqual([]);
    expect(cards(items, [])).toEqual([]);
    expect(cards([])).toEqual([]);
  });
});

describe("the services of a choice", () => {
  it("are the category's, the uncategorised or every one once, alphabetical", () => {
    expect(inside("b")).toEqual(["alfa", "zeta"]);
    expect(inside("other")).toEqual(["meio"]);
    expect(inside("all")).toEqual(["alfa", "meio", "zeta"]);
  });

  it("are every one when the choice is missing or no longer has anything", () => {
    expect(inside(null)).toEqual(["alfa", "meio", "zeta"]);
    expect(inside("deleted")).toEqual(["alfa", "meio", "zeta"]);
  });

  it("keep their order when there is no Category step", () => {
    expect(inside(null, items, [])).toEqual(["zeta", "meio", "alfa"]);
  });
});
