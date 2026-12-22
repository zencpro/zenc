import { HUB_STALE_TIME_MS, listHubShops, listMyRecentShops } from "../../src/features/hub/api";

describe("hub api (RPC only, never selects from shops)", () => {
  it("caches for 5 minutes", () => {
    expect(HUB_STALE_TIME_MS).toBe(300_000);
  });

  it("maps list_hub_shops jsonb payload into HubShop[] without touching .from()", async () => {
    const rpc = jest.fn(async () => ({
      data: [
        {
          categories: ["salon", "makeup"],
          city: "Recife",
          district: "Boa Viagem",
          id: "shop-1",
          name: "Espaço Marina",
          services: [
            { from: true, id: "svc-1", name: "Progressiva", price_cents: 15000, price_on_request: false },
            { from: false, id: "svc-2", name: "Dia da Noiva", price_cents: null, price_on_request: true },
          ],
          slug: "espaco-marina",
          state: "PE",
          thumb_path: "shop-1/cover-thumb-1.jpg",
        },
      ],
      error: null,
    }));
    const from = jest.fn();

    const shops = await listHubShops({ rpc } as never);

    expect(rpc).toHaveBeenCalledWith("list_hub_shops");
    expect(from).not.toHaveBeenCalled();
    expect(shops).toEqual([
      {
        categories: ["salon", "makeup"],
        city: "Recife",
        district: "Boa Viagem",
        id: "shop-1",
        name: "Espaço Marina",
        services: [
          { from: true, id: "svc-1", name: "Progressiva", priceCents: 15000, priceOnRequest: false },
          { from: false, id: "svc-2", name: "Dia da Noiva", priceCents: null, priceOnRequest: true },
        ],
        slug: "espaco-marina",
        state: "PE",
        thumbPath: "shop-1/cover-thumb-1.jpg",
      },
    ]);
  });

  it("throws when list_hub_shops returns an error", async () => {
    const rpc = jest.fn(async () => ({ data: null, error: { code: "50000", message: "boom" } }));

    await expect(listHubShops({ rpc } as never)).rejects.toBeTruthy();
  });

  it("calls list_my_recent_shops and returns uuid strings", async () => {
    const rpc = jest.fn(async () => ({ data: ["shop-2", "shop-1"], error: null }));

    await expect(listMyRecentShops({ rpc } as never)).resolves.toEqual(["shop-2", "shop-1"]);
    expect(rpc).toHaveBeenCalledWith("list_my_recent_shops");
  });
});
