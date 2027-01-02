import { toWorkPlaceState } from "../../src/features/shops/my-shop";
import { resolveShopRoute } from "../../src/features/shops/shop-route";

describe("dual-role static export first render and workPlaceState", () => {
  it("renders the app on static export (no window, no session, no slug)", () => {
    const originalWindow = globalThis.window;
    // Simulate static HTML rendering where window is unavailable.
    Object.defineProperty(globalThis, "window", { configurable: true, value: undefined });
    try {
      const workPlaceState = toWorkPlaceState(false, { data: undefined, isError: false });
      const route = resolveShopRoute({
        canRedirect: typeof window !== "undefined",
        currentSlug: null,
        mySlug: null,
        role: null,
        signedIn: false,
        status: "no-slug",
        workPath: false,
        workPlaceError: false,
      });

      expect(workPlaceState).toBe("none");
      expect(route).toEqual({ kind: "app" });
    } finally {
      Object.defineProperty(globalThis, "window", { configurable: true, value: originalWindow });
    }
  });

  it("maps every workPlace query state without conflating error with none", () => {
    const place = { professionalId: "p1", role: "professional" as const, shopId: "s1", shopName: "Alfa", slug: "alfa" };

    expect(toWorkPlaceState(false, { data: place, isError: false })).toBe("none");
    expect(toWorkPlaceState(true, { data: undefined, isError: false })).toBe("loading");
    expect(toWorkPlaceState(true, { data: undefined, isError: true })).toBe("error");
    expect(toWorkPlaceState(true, { data: null, isError: false })).toBe("none");
    expect(toWorkPlaceState(true, { data: place, isError: false })).toBe("ready");
    expect(toWorkPlaceState(true, { data: place, isError: true })).toBe("ready");
  });
});
