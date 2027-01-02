import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, waitFor } from "@testing-library/react-native";
import React from "react";

const mockReplace = jest.fn();
const mockPush = jest.fn();
const mockBack = jest.fn();

jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }) }));
jest.mock("react-native-keyboard-controller", () => ({ KeyboardAwareScrollView: jest.requireActual("react-native").ScrollView }));
jest.mock("expo-router", () => ({
  useFocusEffect: (callback: () => void) => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    require("react").useEffect(() => { callback(); }, [callback]);
  },
  useGlobalSearchParams: () => ({}),
  useLocalSearchParams: () => ({ id: "cp1" }),
  usePathname: () => "/professionals",
  useRouter: () => ({ back: mockBack, navigate: jest.fn(), push: mockPush, replace: mockReplace, setParams: jest.fn() }),
}));
jest.mock("../../src/lib/navigation/use-back", () => ({ useBack: () => mockBack }));
jest.mock("../../src/providers/AppProviders", () => ({
  useSupabaseSession: () => ({ profile: { role: "owner", userId: "u1" }, session: { user: { id: "u1" } }, supabase: { rpc: jest.fn().mockResolvedValue({ data: 0, error: null }) } }),
}));
jest.mock("../../src/features/notifications/use-unread", () => ({ useUnreadCount: () => ({ data: 0 }) }));
jest.mock("../../src/features/team/PartnersSection", () => ({ PartnersSection: () => null }));
jest.mock("../../src/features/team/PendingInvites", () => ({ PendingInvites: () => null }));
jest.mock("../../src/features/team/use-fresh-team", () => ({ useFreshTeam: () => undefined }));
jest.mock("../../src/features/professionals/api", () => ({ setProfessionalActive: jest.fn() }));
jest.mock("../../src/features/professionals/owner/use-owner-professionals", () => ({
  useOwnerProfessionals: () => ({
    professionals: {
      data: {
        list: [{ active: false, archivedAt: "2026-01-01", avatarUrl: null, compensation: { commissionPercent: 40, type: "commission" }, id: "pro1", name: "Ana", shopId: "s1", userId: null }],
        signedIn: {},
      },
      error: null,
      isLoading: false,
    },
    shop: { data: "s1", error: null, isLoading: false },
    shopId: "s1",
  }),
}));
jest.mock("../../src/features/packages/api", () => ({
  bookPackageItem: jest.fn(),
  endPackage: jest.fn(),
  getCustomerPackage: jest.fn(),
  setPackagePaid: jest.fn(),
}));
jest.mock("../../src/features/packages/BookingSteps", () => ({
  PackageBookingSteps: ({ onConfirm }: { onConfirm: (booking: unknown) => Promise<void> }) =>
    jest.requireActual("react").createElement(jest.requireActual("react-native").Pressable, {
      onPress: () => void onConfirm({ notes: "", override: false, professionalServiceId: "ps1", startsAt: "2099-08-17T12:00:00Z" }),
      testID: "stub-confirm",
    }),
}));

import OwnerProfessionalsScreen from "../../app/(owner)/professionals";
import { PackageBookScreen } from "../../src/features/packages/PackageBookScreen";
import { PackageDetailScreen } from "../../src/features/packages/PackageDetailScreen";
import { bookPackageItem, getCustomerPackage } from "../../src/features/packages/api";
import { setProfessionalActive } from "../../src/features/professionals/api";
import i18n from "../../src/i18n";

const makeClient = () => new QueryClient({ defaultOptions: { mutations: { gcTime: 0 }, queries: { gcTime: 0, retry: false } } });

const packageDetail = {
  activatedAt: null,
  appointments: [],
  customerId: "c1",
  customerName: "Ana",
  expiresOn: null,
  id: "cp1",
  items: [{ booked: 0, completed: 0, itemId: "i1", quantity: 2, remaining: 2, serviceId: "sA", serviceName: "Corte" }],
  name: "Noiva",
  noShowCount: 0,
  packageId: "p1",
  paidAt: null,
  priceCents: 100,
  remainingTotal: 2,
  status: "active",
  totalUnits: 2,
  validityDays: null,
};

const WORK_PLACE_KEYS = ["owner-professionals", "my-work-place", "public-professionals", "public-service-offerings", "customer-booking-choices"];

describe("dual-role review fixes", () => {
  beforeAll(async () => i18n.changeLanguage("pt"));
  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(getCustomerPackage).mockResolvedValue(packageDetail as never);
    jest.mocked(bookPackageItem).mockResolvedValue(undefined as never);
    jest.mocked(setProfessionalActive).mockResolvedValue({} as never);
  });

  it("professionals.tsx invalidates work-place and public catalog keys when reactivating", async () => {
    const client = makeClient();
    const invalidate = jest.spyOn(client, "invalidateQueries");
    const view = await render(React.createElement(QueryClientProvider, { client }, React.createElement(OwnerProfessionalsScreen)));

    await fireEvent.press(view.getByTestId("professionals-show-inactive"));
    await fireEvent.press(view.getByTestId("professional-toggle-pro1"));

    await waitFor(() => expect(setProfessionalActive).toHaveBeenCalledWith(expect.anything(), "pro1", true));
    for (const key of WORK_PLACE_KEYS) {
      await waitFor(() => expect(invalidate).toHaveBeenCalledWith({ queryKey: [key] }));
    }
  });

  it("PackageDetailScreen queries under the staff key without p_as_customer", async () => {
    const client = makeClient();
    await render(
      React.createElement(QueryClientProvider, { client }, React.createElement(PackageDetailScreen, { bookPath: "/package-book", role: "owner" })),
    );

    await waitFor(() => expect(getCustomerPackage).toHaveBeenCalledWith(expect.anything(), "cp1"));
    expect(client.getQueryData(["package-detail", "staff", "cp1"])).toBeDefined();
  });

  it("PackageBookScreen sends asCustomer and invalidates the side key when booking as a customer", async () => {
    const client = makeClient();
    const invalidate = jest.spyOn(client, "invalidateQueries");
    const choices = [{ professionalId: "b1", professionalName: "Ana", professionalServiceId: "ps1", serviceId: "sA", serviceName: "Corte" }];

    const view = await render(
      React.createElement(
        QueryClientProvider,
        { client },
        React.createElement(PackageBookScreen, { choices, choicesError: null, choicesLoading: false, detailPath: "/me/package", hideCustomer: true }),
      ),
    );

    await fireEvent.press(await view.findByTestId("stub-confirm"));

    await waitFor(() => expect(bookPackageItem).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ asCustomer: true, customerPackageId: "cp1" })));
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["package-detail", "customer", "cp1"] });
  });
});
