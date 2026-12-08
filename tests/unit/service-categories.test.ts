import {
  createServiceCategory,
  deleteServiceCategory,
  listServiceCategories,
  renameServiceCategory,
  reorderServiceCategories,
  setServiceCategories,
} from "../../src/features/services/categories";
import { categoryNames, groupByCategory } from "../../src/features/services/group-by-category";

const cat = (id: string, serviceIds: string[]) => ({ id, name: id.toUpperCase(), position: 0, serviceIds });
const group = (items: string[], categories = [cat("a", ["s2"]), cat("b", ["s3", "s1"]), cat("empty", [])]) =>
  groupByCategory(items, (id) => id, categories, "Outros").map((g) => [g.title, g.items]);

describe("groupByCategory", () => {
  it("follows the categories' order, keeps the list's order inside, and puts the rest last", () => {
    expect(group(["s1", "s2", "s3", "s4"])).toEqual([["A", ["s2"]], ["B", ["s1", "s3"]], ["Outros", ["s4"]]]);
  });

  it("has no Outros when everything is categorised", () => {
    expect(group(["s1", "s2"])).toEqual([["A", ["s2"]], ["B", ["s1"]]]);
  });

  it("has no header when the shop has no categories", () => {
    expect(group(["s1", "s2"], [])).toEqual([[null, ["s1", "s2"]]]);
  });

  it("has no header when nothing in this list is categorised", () => {
    expect(group(["s9"])).toEqual([[null, ["s9"]]]);
  });
});

describe("a service in several categories", () => {
  const categories = [cat("a", ["both", "s2"]), cat("b", ["both", "s3"])];
  const items = ["s2", "both", "s3", "s4"];

  it("booking lists show it in every section", () => {
    expect(group(items, categories)).toEqual([["A", ["s2", "both"]], ["B", ["both", "s3"]], ["Outros", ["s4"]]]);
  });

  it("management lists show it once, in its first category", () => {
    expect(groupByCategory(items, (id) => id, categories, "Outros", { once: true }).map((g) => [g.title, g.items])).toEqual([["A", ["s2", "both"]], ["B", ["s3"]], ["Outros", ["s4"]]]);
  });

  it("management lists drop a section that only had services already shown", () => {
    expect(groupByCategory(["both"], (id) => id, categories, "Outros", { once: true }).map((g) => g.title)).toEqual(["A"]);
  });

  it("names a service's categories in the owner's order, for its tags", () => {
    expect(categoryNames(categories, "both")).toEqual(["A", "B"]);
    expect(categoryNames(categories, "s4")).toEqual([]);
  });
});

// Every step returns the same chain, and the chain itself settles with the result.
function fakeClient(result: { data: unknown; error: unknown }) {
  const calls: Array<[string, ...unknown[]]> = [];
  const chain: Record<string, unknown> = {
    then: (resolve: (value: unknown) => unknown) => Promise.resolve(result).then(resolve),
  };
  for (const name of ["delete", "eq", "insert", "order", "select", "single", "update"]) {
    chain[name] = (...args: unknown[]) => (calls.push([name, ...args]), chain);
  }
  const from = jest.fn(() => chain);
  const rpc = jest.fn(async () => result);

  return { calls, client: { from, rpc } as never, from, rpc };
}

const found = (data: unknown) => ({ data, error: null });
const taken = { code: "23505", message: "duplicate" };
const failed = { data: null, error: taken };

describe("service categories client", () => {
  it("lists the shop's categories in order, each with its services' ids", async () => {
    const { calls, client, from } = fakeClient(found([{ id: "c1", name: "Barba", position: 1, service_category_links: [{ service_id: "s1" }, { service_id: "s2" }] }, { id: "c2", name: "Cabelo", position: 2, service_category_links: null }]));

    await expect(listServiceCategories(client, "shop")).resolves.toEqual([
      { id: "c1", name: "Barba", position: 1, serviceIds: ["s1", "s2"] },
      { id: "c2", name: "Cabelo", position: 2, serviceIds: [] },
    ]);
    expect(from).toHaveBeenCalledWith("service_categories");
    expect(calls).toEqual([["select", "id, name, position, service_category_links(service_id)"], ["eq", "shop_id", "shop"], ["order", "position"], ["order", "name"]]);
  });

  it("creates with the trimmed name and returns the new id", async () => {
    const { calls, client } = fakeClient(found({ id: "c9" }));

    await expect(createServiceCategory(client, { name: "  Barba ", position: 3, shopId: "shop" })).resolves.toBe("c9");
    expect(calls[0]).toEqual(["insert", { name: "Barba", position: 3, shop_id: "shop" }]);
  });

  it("renames and deletes one category", async () => {
    const renamed = fakeClient(found(null));
    await renameServiceCategory(renamed.client, "c1", " Barbas ");
    expect(renamed.calls).toEqual([["update", { name: "Barbas" }], ["eq", "id", "c1"]]);

    const removed = fakeClient(found(null));
    await deleteServiceCategory(removed.client, "c1");
    expect(removed.calls).toEqual([["delete"], ["eq", "id", "c1"]]);
  });

  it("sets a service's whole list of categories through the database function", async () => {
    const { client, rpc } = fakeClient(found(null));

    await setServiceCategories(client, "s1", ["c2", "c1"]);

    expect(rpc).toHaveBeenCalledWith("set_service_categories", { category_ids: ["c2", "c1"], target_service_id: "s1" });
  });

  it("reorders through the database function", async () => {
    const { client, rpc } = fakeClient(found(null));

    await reorderServiceCategories(client, "shop", ["c2", "c1"]);

    expect(rpc).toHaveBeenCalledWith("reorder_service_categories", { ordered_ids: ["c2", "c1"], target_shop_id: "shop" });
  });

  it("throws the database error as it is, so the screen can read its code", async () => {
    await expect(listServiceCategories(fakeClient(failed).client, "shop")).rejects.toBe(taken);
    await expect(createServiceCategory(fakeClient(failed).client, { name: "Barba", position: 1, shopId: "shop" })).rejects.toBe(taken);
    await expect(renameServiceCategory(fakeClient(failed).client, "c1", "Barba")).rejects.toBe(taken);
    await expect(deleteServiceCategory(fakeClient(failed).client, "c1")).rejects.toBe(taken);
    await expect(reorderServiceCategories(fakeClient(failed).client, "shop", [])).rejects.toBe(taken);
    await expect(setServiceCategories(fakeClient(failed).client, "s1", [])).rejects.toBe(taken);
  });
});
