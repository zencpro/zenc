import { renderHook } from "@testing-library/react-native";

const mockDismissTo = jest.fn();
const mockNavigate = jest.fn();
const mockReplace = jest.fn();
const mockBack = jest.fn();
let mockSegments: string[] = [];
let mockParams: Record<string, string> = {};
let mockCanGoBack = true;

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

import { useBack } from "../../src/lib/navigation/use-back";

describe("useBack", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockSegments = [];
    mockParams = {};
    mockCanGoBack = true;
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
});
