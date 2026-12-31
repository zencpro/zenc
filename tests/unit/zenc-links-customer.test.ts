import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import React from "react";

const mockPush = jest.fn();
const mockRpc = jest.fn();
let mockRows: unknown[] = [];
const selects: string[] = [];

const builder = (table: string) => {
  const api: Record<string, unknown> = {};

  for (const method of ["eq", "in", "gte", "lt", "or", "order", "range", "limit", "is"]) api[method] = () => api;
  api.select = (columns: string) => { selects.push(columns); return api; };
  api.then = (resolve: (value: unknown) => void) => resolve({ data: table === "appointments" || table === "notifications" ? mockRows : [], error: null });

  return api;
};
const mockSupabase = { from: (table: string) => builder(table), rpc: (...args: unknown[]) => mockRpc(...args) };
const business = { address_cep: null, address_city: "Recife", address_city_ibge: null, address_complement: null, address_district: null, address_number: "10", address_state: "PE", address_street: "Cais", id: "shop1", name: "Loja", phone: "8133334444", self_booking_enabled: true, slug: "loja-1", timezone: "America/Sao_Paulo", whatsapp: "81999990000" };
const row = (extra: Record<string, unknown> = {}) => ({ created_at: "2099-01-01T00:00:00Z", customer_id: "c1", ends_at: "2099-01-05T13:30:00Z", id: "a1", locked_for_account: true, notes: null, occupied_until: "2099-01-05T13:30:00Z", professional_buffer_minutes_snapshot: 0, professional_id: "p", professional_service_id: "ps", professionals: { name: "Ana" }, refusable_by_account: true, service_duration_minutes_snapshot: 30, service_id: "s", service_name_snapshot: "Corte", service_price_cents_snapshot: 1000, shop_id: "shop1", shops: business, source: "owner", starts_at: "2099-01-05T13:00:00Z", status: "scheduled", updated_at: "2099-01-01T00:00:00Z", ...extra });

jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }) }));
jest.mock("expo-router", () => ({
  useFocusEffect: () => undefined,
  useGlobalSearchParams: () => ({}),
  useLocalSearchParams: () => ({ id: "pk1" }),
  usePathname: () => "/appointments",
  useRouter: () => ({ push: mockPush, replace: jest.fn(), setParams: jest.fn() }),
}));
jest.mock("../../src/lib/navigation/use-back", () => ({ useBack: () => jest.fn() }));
jest.mock("../../src/providers/AppProviders", () => ({ useSupabaseSession: () => ({ profile: { role: "customer", userId: "u1" }, session: { user: { id: "u1" } }, supabase: mockSupabase }) }));
jest.mock("../../src/features/shops/CurrentShopProvider", () => ({ useCurrentShop: () => ({ shop: { id: "shop1", name: "Loja", selfBooking: true, slug: "loja-1" }, slug: "loja-1" }) }));
jest.mock("../../src/features/shops/open-on-business", () => ({ useOpenOnBusiness: () => jest.fn() }));

import AgendaScreen from "../../app/(customer)/(tabs)/appointments";
import { CustomerPackageScreen } from "../../src/features/packages/customer/CustomerPackageScreen";
import { RecordsFoundNotice } from "../../src/features/notifications/RecordsFoundNotice";
import { inboxRoute } from "../../src/features/notifications/inbox-route";
import { listNotifications } from "../../src/features/notifications/inbox-api";
import i18n from "../../src/i18n";

const show = (screen: React.ComponentType) => render(React.createElement(QueryClientProvider, { client: new QueryClient({ defaultOptions: { mutations: { gcTime: 0 }, queries: { gcTime: 0, retry: false } } }) }, React.createElement(screen)));
const open = async () => {
  const view = await show(AgendaScreen);

  await fireEvent.press(await view.findByTestId("appointment-card-a1"));

  return view;
};

beforeAll(async () => i18n.changeLanguage("pt"));
beforeEach(() => {
  jest.clearAllMocks();
  selects.length = 0;
  mockRows = [row()];
  mockRpc.mockResolvedValue({ data: null, error: null });
});

describe("an item the business booked on a join nothing confirmed", () => {
  it("asks the server what is locked and refusable", async () => {
    await open();

    expect(selects[0]).toContain("locked_for_account");
    expect(selects[0]).toContain("refusable_by_account");
  });

  it("offers no change that would fail, says why and how to reach the business", async () => {
    const view = await open();

    expect(view.queryByTestId("appointment-reschedule-a1")).toBeNull();
    expect(view.queryByTestId("appointment-cancel-a1")).toBeNull();
    expect(view.getByText("Marcado pelo estabelecimento. Para mudar, fale com ele.")).toBeTruthy();
    expect(view.getByTestId("shop-whatsapp")).toBeTruthy();
    expect(view.queryByTestId("shop-call")).toBeNull();
    expect(view.getByTestId("appointment-calendar-a1")).toBeTruthy();
  });

  it.each([
    ["the phone without WhatsApp", { whatsapp: null }, "shop-call"],
    ["the address with neither", { phone: null, whatsapp: null }, "business-address"],
  ])("falls back to %s", async (_, contacts, testId) => {
    mockRows = [row({ shops: { ...business, ...contacts } })];

    expect((await open()).getByTestId(testId)).toBeTruthy();
  });

  it("keeps the buttons on what is not locked", async () => {
    mockRows = [row({ locked_for_account: false, refusable_by_account: false })];
    const view = await open();

    expect(view.getByTestId("appointment-cancel-a1")).toBeTruthy();
    expect(view.queryByTestId("refuse-a1")).toBeNull();
  });

  it("refuses the item only after the pop-up says what happens", async () => {
    const view = await open();

    await fireEvent.press(view.getByTestId("refuse-a1"));
    expect(mockRpc).not.toHaveBeenCalledWith("refuse_item", expect.anything());
    expect(view.getByText("Este horário sai da sua conta. Se você nunca agendou por conta própria nesse estabelecimento, sai tudo o que ele registrou para você. Ele não recebe aviso; o registro continua com ele, marcado como não reconhecido.")).toBeTruthy();
    await fireEvent.press(view.getByTestId("confirm-dialog-confirm"));
    await waitFor(() => expect(mockRpc).toHaveBeenCalledWith("refuse_item", { p_appointment_id: "a1" }));
  });
});

describe("a sold package on such a join", () => {
  const detail = { activated_at: null, appointments: [], customer_id: "c1", customer_name: "Eu", expires_on: null, id: "pk1", items: [{ booked: 0, completed: 0, item_id: "i1", quantity: 3, remaining: 3, service_id: "s", service_name: "Corte" }], locked: true, name: "Combo", package_id: "p", paid_at: null, price_cents: 100, refusable: true, shop_contact: business, shop_id: "shop1", shop_name: "Loja", shop_slug: "loja-1", status: "active" };

  it("cannot be booked from, shows the contact and can be refused", async () => {
    mockRpc.mockImplementation((name: string) => Promise.resolve({ data: name === "get_customer_package" ? detail : null, error: null }));
    const view = await show(CustomerPackageScreen);

    await waitFor(() => expect(view.getByText("Combo")).toBeTruthy());
    expect(view.queryByTestId("package-book-item-s")).toBeNull();
    expect(view.getByTestId("shop-whatsapp")).toBeTruthy();
    await fireEvent.press(view.getByTestId("refuse-pk1"));
    await fireEvent.press(view.getByTestId("confirm-dialog-confirm"));
    await waitFor(() => expect(mockRpc).toHaveBeenCalledWith("refuse_item", { p_package_id: "pk1" }));
  });
});

describe("records found at sign-in", () => {
  it("is said once, leads to the Agenda and marks the notice read", async () => {
    mockRows = [{ appointment_id: null, created_at: "2099-01-01T00:00:00Z", id: "n1", kind: "records_found", params: {}, read_at: null, shops: null }];
    const view = await show(RecordsFoundNotice);

    await waitFor(() => expect(view.getByText("Encontramos agendamentos para você")).toBeTruthy());
    await act(async () => { await fireEvent.press(view.getByTestId("confirm-dialog-confirm")); });
    expect(mockPush).toHaveBeenCalledWith("/appointments");
    await waitFor(() => expect(mockRpc).toHaveBeenCalledWith("mark_notifications_read", { p_audience: "personal", p_shop_id: null, target_ids: ["n1"] }));
  });

  it("says nothing once read", async () => {
    mockRows = [{ appointment_id: null, created_at: "2099-01-01T00:00:00Z", id: "n1", kind: "records_found", params: {}, read_at: "2099-01-01T00:00:00Z", shops: null }];
    const view = await show(RecordsFoundNotice);

    await act(async () => undefined);
    expect(view.queryByTestId("confirm-dialog")).toBeNull();
  });

  it("keeps the account that booked next to the record's name in the staff inbox", async () => {
    mockRows = [{ appointment_id: "a1", created_at: "2099-01-01T00:00:00Z", id: "n2", kind: "appointment_booked", params: { booked_by_account: "Marina A.", customer_name: "Maria" }, read_at: null, shops: null }];

    expect((await listNotifications(mockSupabase as never, "shop1", 50, "work"))[0].params).toMatchObject({ bookedByAccount: "Marina A.", customerName: "Maria" });
    expect(i18n.t("links.nameWithAccount", { account: "Marina A.", name: "Maria" })).toBe("Maria (agendado pela conta Marina A.)");
  });

  it("has its inbox texts and routes", () => {
    expect(inboxRoute("records_found", "customer")).toBe("/appointments");
    expect(i18n.t("notifications.appointment_booked_for_you.title", { business: "Loja" })).toBe("Loja agendou um horário para você");
    expect(i18n.t("notifications.records_found.title")).toBe("Encontramos agendamentos para você");
  });
});
