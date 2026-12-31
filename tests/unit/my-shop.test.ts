import * as myShop from "../../src/features/shops/my-shop";
import { getMyWorkPlace, toWorkPlaceState } from "../../src/features/shops/my-shop";

describe("my-shop exports", () => {
  it("does not export the removed getMyShop and useMyShop aliases", () => {
    expect("getMyShop" in myShop).toBe(false);
    expect("useMyShop" in myShop).toBe(false);
  });
});

describe("getMyWorkPlace", () => {
  it("maps the RPC row", async () => {
    const rpc = jest.fn().mockResolvedValue({ data: [{ professional_id: null, role: "partner", shop_id: "s1", shop_name: "Alfa", slug: "alfa" }], error: null });

    await expect(getMyWorkPlace({ rpc } as never)).resolves.toEqual({ professionalId: null, role: "partner", shopId: "s1", shopName: "Alfa", slug: "alfa" });
    expect(rpc).toHaveBeenCalledWith("get_my_work_place");
  });

  it("returns null when the account has no staff shop", async () => {
    await expect(getMyWorkPlace({ rpc: jest.fn().mockResolvedValue({ data: [], error: null }) } as never)).resolves.toBeNull();
  });

  it("throws the RPC error", async () => {
    await expect(getMyWorkPlace({ rpc: jest.fn().mockResolvedValue({ data: null, error: new Error("boom") }) } as never)).rejects.toThrow("boom");
  });
});

describe("toWorkPlaceState", () => {
  const place = { professionalId: null, role: "owner", shopId: "s1", shopName: "Alfa", slug: "alfa" } as const;

  it("a failed lookup is not the same as working nowhere", () => {
    expect(toWorkPlaceState(false, { isError: false })).toBe("none");
    expect(toWorkPlaceState(true, { isError: false })).toBe("loading");
    expect(toWorkPlaceState(true, { data: null, isError: false })).toBe("none");
    expect(toWorkPlaceState(true, { isError: true })).toBe("error");
    expect(toWorkPlaceState(true, { data: place, isError: true })).toBe("ready");
  });

  it("a lookup that failed once stays failed while it is asked again: nobody goes back to the spinner", () => {
    expect(toWorkPlaceState(true, { errorUpdateCount: 1, isError: false })).toBe("error");
    expect(toWorkPlaceState(true, { data: place, errorUpdateCount: 1, isError: false })).toBe("ready");
  });
});
