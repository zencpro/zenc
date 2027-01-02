import { renderHook } from "@testing-library/react-native";

const mockDismissTo = jest.fn();
const mockNavigate = jest.fn();
const mockReplace = jest.fn();
const mockBack = jest.fn();
let mockSegments: string[] = [];
let mockParams: Record<string, string> = {};
let mockCanGoBack = true;
let mockRole: string | null = "customer";
let mockShopSlug: string | null = "alfa";
let mockMySlug: string | null = null;

jest.mock("expo-router", () => ({
  useGlobalSearchParams: () => mockParams,
  useRouter: () => ({
    back: mockBack,
    canGoBack: () => mockCanGoBack,
    dismissTo: mockDismissTo,
    navigate: mockNavigate,
    replace: mockReplace,
  }),
  useSegments: () => mockSegments,
}));
jest.mock("../../src/providers/AppProviders", () => ({
  useSupabaseSession: () => ({ profile: mockRole ? { role: mockRole } : null }),
}));
jest.mock("../../src/features/shops/CurrentShopProvider", () => ({
  useOptionalCurrentShop: () => ({ slug: mockShopSlug, status: mockShopSlug ? "ready" : "no-slug" }),
}));
jest.mock("../../src/features/shops/my-shop", () => ({
  useMyWorkPlace: () => ({ data: mockMySlug ? { slug: mockMySlug } : null }),
}));

import { useBack } from "../../src/lib/navigation/use-back";

describe("useBack", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockSegments = [];
    mockParams = {};
    mockCanGoBack = true;
    mockRole = "customer";
    mockShopSlug = "alfa";
    mockMySlug = null;
  });

  it("uses dismissTo for (auth) screens so only one login stays in history", async () => {
    mockSegments = ["(auth)", "signup"];
    const { result } = await renderHook(() => useBack());

    result.current();

    expect(mockDismissTo).toHaveBeenCalledWith("/login");
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it("uses dismissTo for forgot-password inside (auth)", async () => {
    mockSegments = ["(auth)", "forgot-password"];
    const { result } = await renderHook(() => useBack());

    result.current();

    expect(mockDismissTo).toHaveBeenCalledWith("/login");
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it("keeps history back for /reset-password when history exists", async () => {
    mockSegments = ["reset-password"];
    mockCanGoBack = true;
    const { result } = await renderHook(() => useBack());

    result.current();

    expect(mockBack).toHaveBeenCalledTimes(1);
    expect(mockDismissTo).not.toHaveBeenCalled();
  });

  it("sends owner on own /business back to /settings (D2)", async () => {
    mockRole = "owner";
    mockMySlug = "alfa";
    mockShopSlug = "alfa";
    mockSegments = ["(customer)", "business"];
    const { result } = await renderHook(() => useBack());

    result.current();

    expect(mockNavigate).toHaveBeenCalledWith("/settings");
    expect(mockDismissTo).not.toHaveBeenCalled();
  });

  it("sends professional on own /business back to /my-profile (D2)", async () => {
    mockRole = "professional";
    mockMySlug = "alfa";
    mockShopSlug = "alfa";
    mockSegments = ["(customer)", "business"];
    const { result } = await renderHook(() => useBack());

    result.current();

    expect(mockNavigate).toHaveBeenCalledWith("/my-profile");
    expect(mockDismissTo).not.toHaveBeenCalled();
  });

  it.each([
    ["owner", "/settings"],
    ["professional", "/my-profile"],
  ])("sends %s on own customer tab back to %s, where the shortcuts live", async (role, expected) => {
    mockRole = role;
    mockMySlug = "alfa";
    mockShopSlug = "alfa";
    mockSegments = ["(customer)", "(tabs)", "home"];
    const { result } = await renderHook(() => useBack());

    result.current();

    expect(mockNavigate).toHaveBeenCalledWith(expected);
    expect(mockDismissTo).not.toHaveBeenCalled();
  });

  it("leaves the first step of a booking by switching to the home tab: nothing in the booking's stack can be popped to it", async () => {
    mockRole = "customer";
    mockSegments = ["(customer)", "(tabs)", "book", "professional"];
    const { result } = await renderHook(() => useBack());

    result.current();

    expect(mockNavigate).toHaveBeenCalledWith("/home");
    expect(mockDismissTo).not.toHaveBeenCalled();
  });

  it("still pops from one step of a booking to the one before", async () => {
    mockRole = "customer";
    mockSegments = ["(customer)", "(tabs)", "book", "category"];
    const { result } = await renderHook(() => useBack());

    result.current();

    expect(mockDismissTo).toHaveBeenCalledWith(expect.stringMatching(/^\/book\/professional/));
  });

  it("keeps /business returning to /home on another business", async () => {
    mockRole = "owner";
    mockMySlug = "alfa";
    mockShopSlug = "beta";
    mockSegments = ["(customer)", "business"];
    const { result } = await renderHook(() => useBack());

    result.current();

    expect(mockDismissTo).toHaveBeenCalledWith("/home");
  });
});
