import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, waitFor } from "@testing-library/react-native";
import React from "react";

const mockPush = jest.fn();
const mockOpen = jest.fn();
const mockRpc = jest.fn();
const calls: Array<[string, unknown[]]> = [];
let mockRows: unknown[] = [];

const business = (n: number, extra: Record<string, unknown> = {}) => ({ address_cep: null, address_city: "Recife", address_city_ibge: null, address_complement: null, address_district: null, address_number: null, address_state: null, address_street: `Rua ${n}`, id: `shop${n}`, name: `Loja ${n}`, phone: n === 2 ? "8133334444" : null, self_booking_enabled: true, slug: `loja-${n}`, timezone: "America/Sao_Paulo", whatsapp: null, ...extra });
const nearDay = (daysAhead: number) => new Date(Date.now() + daysAhead * 86_400_000).toISOString().slice(0, 10);
const row = (n: number, extra: Record<string, unknown> = {}) => {
  const day = nearDay(n + 1);
  return { created_at: `${day}T00:00:00Z`, customer_id: "c1", ends_at: `${day}T13:30:00Z`, id: `a${n}`, notes: null, occupied_until: `${day}T13:30:00Z`, professional_buffer_minutes_snapshot: 0, professional_id: `p${n}`, professional_service_id: `ps${n}`, professionals: { name: `Pro ${n}` }, service_duration_minutes_snapshot: 30, service_id: "s", service_name_snapshot: `Corte ${n}`, service_price_cents_snapshot: 1000, shop_id: `shop${n}`, shops: business(n), source: "customer", starts_at: `${day}T13:00:00Z`, status: "scheduled", updated_at: `${day}T00:00:00Z`, ...extra };
};

// A query builder that records every filter and answers with the rows.
const builder = () => {
  const api: Record<string, unknown> = {};

  for (const method of ["select", "eq", "in", "gte", "lt", "or", "order", "range", "limit"]) api[method] = (...args: unknown[]) => { calls.push([method, args]); return api; };
  api.then = (resolve: (value: unknown) => void) => resolve({ data: mockRows, error: null });

  return api;
};
const mockSupabase = { from: () => builder(), rpc: (...args: unknown[]) => mockRpc(...args) };

jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }) }));
jest.mock("expo-router", () => ({ useFocusEffect: () => undefined, useGlobalSearchParams: () => ({}), useLocalSearchParams: () => ({}), usePathname: () => "/appointments", useRouter: () => ({ push: mockPush, replace: jest.fn(), setParams: jest.fn() }) }));
jest.mock("../../src/providers/AppProviders", () => ({ useSupabaseSession: () => ({ profile: { role: "customer", userId: "u1" }, session: { user: { id: "u1" } }, supabase: mockSupabase }) }));
jest.mock("../../src/features/shops/CurrentShopProvider", () => ({ useCurrentShop: () => ({ shop: { id: "shop1", name: "Loja 1", selfBooking: true, slug: "loja-1" }, slug: "loja-1" }), useOptionalCurrentShop: () => null }));
jest.mock("../../src/features/shops/use-shop-info", () => ({ useShopInfo: () => ({ hours: [], shop: { id: "shop1", name: "Loja 1", slug: "loja-1" } }) }));
jest.mock("../../src/features/shops/open-on-business", () => ({ useOpenOnBusiness: () => (slug: string, path: string) => mockOpen(slug, path) }));

import AgendaScreen from "../../app/(customer)/(tabs)/appointments";
import { listMyAppointments } from "../../src/features/appointments/lifecycle";
import { itemActionUrl } from "../../src/features/shops/item-address";
import i18n from "../../src/i18n";
import { formatInstantInShopTime } from "../../src/lib/dates/shop-time";

const show = () => render(React.createElement(QueryClientProvider, { client: new QueryClient({ defaultOptions: { mutations: { gcTime: 0 }, queries: { gcTime: 0, retry: false } } }) }, React.createElement(AgendaScreen)));

beforeAll(async () => i18n.changeLanguage("pt"));
beforeEach(() => {
  jest.clearAllMocks();
  calls.length = 0;
  mockRows = [row(1), row(2)];
  mockRpc.mockImplementation((name: string) =>
    Promise.resolve({ data: name === "count_unread_notifications" ? 0 : [row(2, { status: "cancelled" })], error: null }),
  );
});

describe("where an action of another business goes", () => {
  const at = (hostname: string, port = "") => ({ hostname, port, protocol: "https:" });

  it.each([
    ["on the base domain, that business's address", at("loja-1.zencpro.app"), "zencpro.app", "https://loja-2.zencpro.app/reschedule?appointmentId=a"],
    ["on the hub's domain too", at("zencpro.app"), "zencpro.app", "https://loja-2.zencpro.app/reschedule?appointmentId=a"],
    ["on a hosted dev address, the same origin with ?shop=", at("app.pages.dev"), "zencpro.app", "https://app.pages.dev/reschedule?appointmentId=a&shop=loja-2"],
    ["on a localhost subdomain, the other subdomain", at("loja-1.localhost", "8081"), "localhost", "https://loja-2.localhost:8081/reschedule?appointmentId=a"],
  ])("%s", (_, location, base, expected) => {
    expect(itemActionUrl("loja-2", "/reschedule?appointmentId=a", location, base)).toBe(expected);
  });

  it("adds ?shop= to a path without a query", () => {
    expect(itemActionUrl("loja-2", "/book/professional", at("127.0.0.1", "4173"), "zencpro.app")).toBe("https://127.0.0.1:4173/book/professional?shop=loja-2");
  });

  it("labels a time in the business's own zone", () => {
    expect(formatInstantInShopTime(new Date("2099-01-01T13:00:00Z"), "America/Manaus").localTime).toBe("09:00");
    expect(formatInstantInShopTime(new Date("2099-01-01T13:00:00Z")).localTime).toBe("10:00");
  });
});

describe("the customer's appointments across businesses", () => {
  it("asks for no business and brings each one's data in the same query", async () => {
    const list = await listMyAppointments(mockSupabase as never, null);

    expect(calls.some(([method, args]) => method === "eq" && args[0] === "shop_id")).toBe(false);
    expect(String(calls.find(([method]) => method === "select")?.[1][0])).toContain("shops(");
    expect(list.map((item) => [item.business?.name, item.business?.slug, item.professionalName])).toEqual([["Loja 1", "loja-1", "Pro 1"], ["Loja 2", "loja-2", "Pro 2"]]);
  });

  it("shows the business name on every item", async () => {
    const view = await show();

    await waitFor(() => expect(view.getByText("Loja 2")).toBeTruthy());
    expect(view.getByText("Loja 1")).toBeTruthy();
    expect(view.getByText(/Pro 2/)).toBeTruthy();
  });

  it("reschedules another business's item on its own address, this one's here", async () => {
    const view = await show();

    await fireEvent.press(await view.findByTestId("appointment-card-a2"));
    await fireEvent.press(view.getByTestId("appointment-reschedule-a2"));
    expect(mockOpen).toHaveBeenCalledWith("loja-2", "/reschedule?appointmentId=a2&professionalId=p2&professionalServiceId=ps2");
  });

  it("cancels another business's item right here", async () => {
    const view = await show();

    await fireEvent.press(await view.findByTestId("appointment-card-a2"));
    await fireEvent.press(view.getByTestId("appointment-cancel-a2"));
    await fireEvent.press(view.getByTestId("confirm-dialog-confirm"));
    await waitFor(() => expect(mockRpc).toHaveBeenCalledWith("cancel_appointment", { appointment_id: "a2", p_as_customer: true }));
    expect(mockOpen).not.toHaveBeenCalled();
  });

  it("offers no rescheduling where that business books itself, and its own contact", async () => {
    mockRows = [row(1), row(2, { shops: business(2, { self_booking_enabled: false }) })];
    const view = await show();

    await fireEvent.press(await view.findByTestId("appointment-card-a2"));
    expect(view.queryByTestId("appointment-reschedule-a2")).toBeNull();
    expect(view.getByTestId("self-booking-off")).toBeTruthy();
    expect(view.getByTestId("shop-call")).toBeTruthy();
  });
});
