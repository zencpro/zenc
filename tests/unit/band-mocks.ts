export function createBandRouterMock(
  overrides?: Partial<{
    params: Record<string, string>;
    pathname: string;
    router: Partial<
      Record<"back" | "canGoBack" | "dismissAll" | "dismissTo" | "navigate" | "push" | "replace" | "setParams", jest.Mock>
    >;
    segments: string[];
  }>,
): Record<string, unknown> {
  const router = {
    back: jest.fn(),
    canGoBack: jest.fn(() => false),
    dismissAll: jest.fn(),
    dismissTo: jest.fn(),
    navigate: jest.fn(),
    push: jest.fn(),
    replace: jest.fn(),
    setParams: jest.fn(),
    ...overrides?.router,
  };
  const params = overrides?.params ?? {};
  const pathname = overrides?.pathname ?? "/";
  const segments = overrides?.segments ?? [];

  return {
    Redirect: () => null,
    useFocusEffect: (callback: () => void | (() => void)) => {
      const { useEffect } = jest.requireActual("react") as typeof import("react");
      useEffect(() => callback(), [callback]);
    },
    useGlobalSearchParams: () => params,
    useLocalSearchParams: () => params,
    usePathname: () => pathname,
    useRouter: () => router,
    useSegments: () => segments,
  };
}

export const defaultShopMock = {
  useCurrentShop: () => ({ shop: { id: "shop-1" }, status: "ready" }),
  useOptionalCurrentShop: () => ({ shop: { id: "shop-1" }, status: "ready" }),
};
export const defaultUnreadMock = { useUnreadCount: () => ({ data: 0 }) };
export const createSessionMock = (overrides?: Record<string, unknown>) => ({
  profile: { role: "owner", userId: "u1" },
  session: { user: { id: "u1" } },
  supabase: { rpc: jest.fn().mockResolvedValue({ data: 0, error: null }) },
  ...overrides,
});
