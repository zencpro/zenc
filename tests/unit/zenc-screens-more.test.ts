import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import React from "react";

const mockPush = jest.fn();
const mockOpen = jest.fn();
const mockRpc = jest.fn();
const mockPushRegistration = jest.fn();
const calls: Array<[string, unknown[]]> = [];
let mockProfile: Record<string, unknown> = {};
let mockParams: Record<string, string> = {};
let mockRows: unknown[] = [];

const builder = () => {
  const api: Record<string, unknown> = {};

  for (const method of ["select", "eq", "in", "gte", "lt", "or", "order", "range", "limit"]) api[method] = (...args: unknown[]) => { calls.push([method, args]); return api; };
  api.then = (resolve: (value: unknown) => void) => resolve({ data: mockRows, error: null });

  return api;
};
const mockSupabase = { from: () => builder(), rpc: (...args: unknown[]) => mockRpc(...args) };
const mockShop = { id: "shop1", name: "Loja 1", phone: null, ready: true, selfBooking: true, slug: "loja-1", whatsapp: null };

jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }) }));
jest.mock("react-native-keyboard-controller", () => ({ KeyboardAwareScrollView: jest.requireActual("react-native").ScrollView }));
jest.mock("expo-router", () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const Stack = () => require("react").createElement(require("react-native").View, { testID: "stack" });

  Stack.Screen = () => null;

  return { Stack, useFocusEffect: () => undefined, useGlobalSearchParams: () => mockParams, useLocalSearchParams: () => mockParams, usePathname: () => "/me/packages", useRouter: () => ({ dismissAll: jest.fn(), navigate: jest.fn(), push: mockPush, replace: jest.fn() }), useSegments: () => [] };
});
jest.mock("../../src/lib/navigation/use-back", () => ({ useBack: () => jest.fn(), useHardwareBack: () => undefined }));
jest.mock("../../src/lib/navigation/use-step-back", () => ({ useStepBack: () => undefined }));
jest.mock("../../src/providers/AppProviders", () => ({ useSupabaseSession: () => ({ profile: mockProfile, session: { user: { email: "m@x.com", id: "u1" } }, supabase: mockSupabase }) }));
jest.mock("../../src/features/shops/CurrentShopProvider", () => ({ useCurrentShop: () => ({ shop: mockShop, slug: "loja-1", status: "ready" }), useOptionalCurrentShop: () => ({ shop: mockShop, status: "ready" }) }));
jest.mock("../../src/features/shops/open-on-business", () => ({ useOpenOnBusiness: () => (slug: string, path: string) => mockOpen(slug, path) }));
jest.mock("../../src/features/notifications/use-push-registration", () => ({ usePushRegistration: (on: boolean) => mockPushRegistration(on) }));
jest.mock("../../src/features/account/use-my-profile", () => ({ useMyProfile: () => ({ data: mockProfile }) }));

import CustomerLayout from "../../app/(customer)/_layout";
import RecurrenceScreen from "../../app/(customer)/me/recurrence";
import CustomerPackagesScreen from "../../app/(customer)/me/packages";
import { getCustomerPackage } from "../../src/features/packages/api";
import { PackageDetail } from "../../src/features/packages/PackageDetail";
import { listNotifications } from "../../src/features/notifications/inbox-api";
import { PhoneTakenNotice } from "../../src/features/account/PhoneTakenNotice";
import { useBookAsCustomer } from "../../src/features/account/use-book-as-customer";
import { useUnreadCount } from "../../src/features/notifications/use-unread";
import i18n from "../../src/i18n";

const client = () => new QueryClient({ defaultOptions: { mutations: { gcTime: 0 }, queries: { gcTime: 0, retry: false } } });
const show = (screen: React.ComponentType, queryClient = client()) => render(React.createElement(QueryClientProvider, { client: queryClient }, React.createElement(screen)));
const sold = (n: number) => ({ activated_at: null, customer_id: `c${n}`, customer_name: "Eu", expires_on: null, id: `pk${n}`, items: [], name: `Pacote ${n}`, no_show_count: 0, package_id: `p${n}`, paid_at: null, price_cents: 100, remaining_total: 1, shop_id: `shop${n}`, shop_name: `Loja ${n}`, shop_slug: `loja-${n}`, status: "active", total_units: 2 });
const plan = (n: number) => ({ cancel_requested_at: null, id: `r${n}`, interval_weeks: 1, local_start_date: "2099-01-05", local_start_time: "10:00:00", plan_name: `Plano ${n}`, professional_name: "Pro", recurrence_cents: 100, series_active: true, series_ended_at: null, series_id: `se${n}`, service_name: "Corte", shop_id: `shop${n}`, shop_name: `Loja ${n}`, shop_slug: `loja-${n}`, status: "accepted" });

beforeAll(async () => i18n.changeLanguage("pt"));
beforeEach(() => {
  jest.clearAllMocks();
  calls.length = 0;
  mockRows = [];
  mockParams = {};
  mockProfile = { fullName: "Marina", role: "customer", userId: "u1" };
  mockRpc.mockImplementation((name: string) => Promise.resolve({ data: name === "list_customer_packages" ? [sold(1), sold(2)] : name === "list_my_recurrence_requests" ? [plan(2)] : name === "claim_my_records" ? 0 : [], error: null }));
});

describe("packages and plans across businesses", () => {
  it("lists the packages of every business, each named", async () => {
    const view = await show(CustomerPackagesScreen);

    await waitFor(() => expect(view.getByText("Loja 2")).toBeTruthy());
    expect(view.getByText("Loja 1")).toBeTruthy();
    expect(mockRpc).toHaveBeenCalledWith("list_customer_packages", { p_customer_id: null, p_shop_id: null, p_status: null });
  });

  it("another business's plan is shown with its name, cancels here and changes on its own address", async () => {
    const view = await show(RecurrenceScreen);

    await waitFor(() => expect(view.getByText("Loja 2")).toBeTruthy());
    expect(mockRpc).toHaveBeenCalledWith("list_my_recurrence_requests", { p_shop_id: null });
    expect(view.getByTestId("plan-cancel-request")).toBeTruthy();
    // The plan of another business does not stand for this one's: a new plan can be asked here.
    expect(view.getByTestId("recurrence-request")).toBeTruthy();
    expect(view.queryByTestId("plan-change")).toBeNull();
    await fireEvent.press(view.getByTestId("plan-change-at-r2"));
    expect(mockOpen).toHaveBeenCalledWith("loja-2", "/me/recurrence");
  });
});

describe("notifications across businesses", () => {
  it("a customer's inbox has no business filter and names each one; a staff's stays on theirs", async () => {
    mockRows = [{ appointment_id: null, created_at: "2099-01-01T00:00:00Z", id: "n1", kind: "appointment_confirmed", params: {}, read_at: null, shops: { name: "Loja 2", timezone: "America/Manaus" } }];

    const mine = await listNotifications(mockSupabase as never, null);

    expect(calls.some(([method]) => method === "or")).toBe(false);
    expect(calls).toContainEqual(["eq", ["audience", "personal"]]);
    expect(mine[0].businessName).toBe("Loja 2");
    expect(mine[0].businessTimezone).toBe("America/Manaus");
    calls.length = 0;
    await listNotifications(mockSupabase as never, "shop1", 50, "work");
    expect(calls).toContainEqual(["eq", ["audience", "work"]]);
    expect(calls).toContainEqual(["or", ["shop_id.eq.shop1,shop_id.is.null"]]);
  });

  it("the bell counts every business for a customer", async () => {
    function Probe() {
      useUnreadCount();

      return null;
    }
    await show(Probe);

    await waitFor(() => expect(mockRpc).toHaveBeenCalledWith("count_unread_notifications", { p_audience: "personal", p_shop_id: null }));
  });
});

describe("a package of another business", () => {
  it("shows its appointments at that business's local time", async () => {
    const detail = { ...sold(2), appointments: [{ id: "a1", price_cents: 1, professional_id: "p", professional_name: "Bia", service_id: "s", service_name: "Unha", starts_at: "2099-01-05T13:00:00Z", status: "scheduled" }], shop_timezone: "America/Manaus" };

    mockRpc.mockResolvedValue({ data: detail, error: null });
    const value = await getCustomerPackage(mockSupabase as never, "pk2");
    const view = await render(React.createElement(PackageDetail, { detail: value, role: "customer" }));

    expect(view.getByText(/09:00/)).toBeTruthy();
  });
});

describe("no record until something needs one", () => {
  it("opening the customer area creates none, and push registration does not wait for one", async () => {
    const view = await show(CustomerLayout);

    expect(await view.findByTestId("stack")).toBeTruthy();
    expect(mockRpc.mock.calls.map(([name]) => name)).not.toContain("ensure_my_customer");
    expect(mockPushRegistration).toHaveBeenLastCalledWith(true);
  });

  it("booking creates the record right before", async () => {
    mockRpc.mockImplementation((name: string) => Promise.resolve({ data: name === "ensure_my_customer" ? { active: true, archived_at: null, email: null, full_name: "Marina", id: "c-new", phone: null, shop_id: "shop1", user_id: "u1" } : [], error: null }));
    const done = jest.fn();
    function Probe() {
      const book = useBookAsCustomer();

      React.useEffect(() => { void book(async (customerId) => done(customerId)); }, []);

      return null;
    }
    await show(Probe);

    await waitFor(() => expect(done).toHaveBeenCalledWith("c-new"));
    expect(mockRpc).toHaveBeenCalledWith("ensure_my_customer", { p_shop_id: "shop1" });
  });

  it("when the sign-in claim brings records, the lists on screen are read again", async () => {
    mockRpc.mockImplementation((name: string) => Promise.resolve({ data: name === "claim_my_records" ? 2 : [], error: null }));
    const queryClient = client();
    const invalidate = jest.spyOn(queryClient, "invalidateQueries");

    await show(CustomerLayout, queryClient);
    await waitFor(() => expect(invalidate).toHaveBeenCalled());
    const keys = invalidate.mock.calls.map(([filters]) => (filters as { queryKey: string[] }).queryKey[0]);

    expect(keys).toEqual(expect.arrayContaining(["my-appointments", "my-packages", "my-recurrence-requests", "my-customers", "notifications", "notifications-unread"]));
  });
});

describe("a signup phone that was taken", () => {
  it("is told on the first screen, with the way to the account", async () => {
    mockProfile = { ...mockProfile, phone: null, phoneTaken: true };
    const view = await show(PhoneTakenNotice);

    await act(async () => undefined);
    await fireEvent.press(view.getByTestId("phone-taken-account"));
    expect(mockPush).toHaveBeenCalledWith("/me/account");
  });

  it("says nothing otherwise", async () => {
    const view = await show(PhoneTakenNotice);

    expect(view.queryByTestId("phone-taken-notice")).toBeNull();
  });
});
