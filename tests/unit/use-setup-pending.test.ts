import { renderHook } from "@testing-library/react-native";

import { useSetupPending } from "../../src/features/setup/use-setup-pending";

const mockSession = jest.fn();
const mockShop = jest.fn();
const mockWorkPlace = jest.fn();

jest.mock("../../src/providers/AppProviders", () => ({ useSupabaseSession: () => mockSession() }));
jest.mock("../../src/features/shops/CurrentShopProvider", () => ({
  useCurrentShop: () => mockShop(),
  useOptionalCurrentShop: () => mockShop(),
}));
jest.mock("../../src/features/shops/my-shop", () => ({ useMyWorkPlace: () => mockWorkPlace() }));

const run = async (role: string | null, shop: { ready: boolean } | null, currentSlug: string | null = "alfa", mySlug: string | null = "alfa") => {
  mockSession.mockReturnValue({ profile: role ? { role } : null });
  mockShop.mockReturnValue({ shop, slug: currentSlug });
  mockWorkPlace.mockReturnValue({ data: mySlug ? { slug: mySlug } : null });

  return (await renderHook(() => useSetupPending())).result.current;
};

describe("useSetupPending", () => {
  it("is true only for an owner at their own shop when it is not ready", async () => {
    expect(await run("owner", { ready: false }, "alfa", "alfa")).toBe(true);
    expect(await run("owner", { ready: true }, "alfa", "alfa")).toBe(false);
    expect(await run("owner", null, "alfa", "alfa")).toBe(false);
    expect(await run("owner", { ready: false }, "beta", "alfa")).toBe(false);
    expect(await run("owner", { ready: false }, null, "alfa")).toBe(false);
    expect(await run("owner", { ready: false }, "alfa", null)).toBe(false);
  });

  it("is false for customers, professionals and signed-out visitors", async () => {
    expect(await run("customer", { ready: false })).toBe(false);
    expect(await run("professional", { ready: false })).toBe(false);
    expect(await run(null, { ready: false })).toBe(false);
  });
});
