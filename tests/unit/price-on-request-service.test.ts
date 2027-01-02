import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react-native";
import React, { type ReactNode } from "react";

const mockCreate = jest.fn();
const mockFrom = jest.fn();

jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }) }));
jest.mock("react-native-keyboard-controller", () => ({ KeyboardAwareScrollView: jest.requireActual("react-native").ScrollView }));
jest.mock("expo-router", () => (jest.requireActual("./band-mocks") as typeof import("./band-mocks")).createBandRouterMock());
jest.mock("../../src/lib/navigation/use-back", () => ({ useBack: () => jest.fn() }));
jest.mock("../../src/features/setup/from-setup", () => ({ useFromSetup: () => ({ fromSetup: false, returnToSetup: jest.fn() }) }));
jest.mock("../../src/providers/AppProviders", () => ({ useSupabaseSession: () => (jest.requireActual("./band-mocks") as typeof import("./band-mocks")).createSessionMock({ supabase: { from: (...args: unknown[]) => mockFrom(...args) } }) }));
jest.mock("../../src/features/shops/CurrentShopProvider", () => (jest.requireActual("./band-mocks") as typeof import("./band-mocks")).defaultShopMock);
jest.mock("../../src/features/notifications/use-unread", () => (jest.requireActual("./band-mocks") as typeof import("./band-mocks")).defaultUnreadMock);
jest.mock("../../src/features/services/use-owner-catalog", () => ({
  useOwnerServiceCatalog: () => ({ catalog: { data: { professionalServices: [], professionals: [], services: [] }, error: null, isLoading: false }, shop: { isLoading: false }, shopId: "11111111-1111-4111-8111-111111111111" }),
}));
jest.mock("../../src/features/services/api", () => ({ ...jest.requireActual("../../src/features/services/api"), createService: (...args: unknown[]) => mockCreate(...args) }));

import OwnerServiceFormScreen from "../../app/(owner)/service-form";
import { BookingSummary } from "../../src/components/domain/BookingSummary";
import { ServiceCard } from "../../src/components/domain/ServiceCard";
import i18n from "../../src/i18n";
import { listPublicServices } from "../../src/features/services/api";
import { priceText } from "../../src/features/services/price-text";
import { useProfessionalServices } from "../../src/features/services/use-professional-services";
import { parseServiceInput } from "../../src/features/services/validation";

const realCreateService = jest.requireActual("../../src/features/services/api").createService;
const shopId = "11111111-1111-4111-8111-111111111111";
function wrap({ children }: { children: ReactNode }) {
  const [client] = React.useState(() => new QueryClient({ defaultOptions: { mutations: { gcTime: 0 }, queries: { gcTime: 0, retry: false } } }));

  return React.createElement(QueryClientProvider, { client }, children);
}

describe("validation", () => {
  it("accepts a price on request without a price, and drops any price that was typed", () => {
    expect(parseServiceInput({ durationMinutes: 60, name: "Tranças", priceCents: null, priceOnRequest: true, shopId })).toMatchObject({ priceCents: null, priceOnRequest: true });
    expect(parseServiceInput({ durationMinutes: 60, name: "Tranças", priceCents: 5000, priceOnRequest: true, shopId })).toMatchObject({ priceCents: null });
  });

  it("still needs a price otherwise", () => {
    expect(() => parseServiceInput({ durationMinutes: 30, name: "Corte", priceCents: null, priceOnRequest: false, shopId })).toThrow();
    expect(parseServiceInput({ durationMinutes: 30, name: "Corte", priceCents: 4000, priceOnRequest: false, shopId })).toMatchObject({ priceCents: 4000, priceOnRequest: false });
  });
});

describe("services API", () => {
  it("saves and reads the flag", async () => {
    const row = { active: true, archived_at: null, description: null, duration_minutes: 60, id: "s1", is_standard: false, name: "Tranças", price_cents: null, price_on_request: true, shop_id: shopId };
    const maybeSingle = jest.fn().mockResolvedValue({ data: row, error: null });
    const insert = jest.fn().mockReturnValue({ select: () => ({ maybeSingle }) });
    const supabase = { from: () => ({ insert }) };

    expect(await realCreateService(supabase as never, { durationMinutes: 60, name: "Tranças", priceCents: null, priceOnRequest: true, shopId })).toMatchObject({ priceCents: null, priceOnRequest: true });
    expect(insert).toHaveBeenCalledWith(expect.objectContaining({ price_cents: null, price_on_request: true }));
  });

  it("lists services with the flag (false when the column is missing)", async () => {
    const rows = [{ active: true, archived_at: null, description: null, duration_minutes: 30, id: "a", is_standard: false, name: "A", price_cents: 4000, shop_id: shopId }];
    const supabase = { from: () => ({ select: () => ({ eq: () => ({ eq: () => ({ order: () => Promise.resolve({ data: rows, error: null }) }) }) }) }) };

    expect((await listPublicServices(supabase as never, shopId))[0]).toMatchObject({ priceCents: 4000, priceOnRequest: false });
  });
});

describe("price text", () => {
  beforeAll(async () => i18n.changeLanguage("pt"));

  it("says 'A combinar' for a price on request, a price otherwise", () => {
    expect(priceText(i18n.t, null)).toBe("A combinar");
    expect(priceText(i18n.t, 4000)).toBe("R$ 40,00");
    expect(priceText(i18n.t, 4000, true)).toBe("A combinar");
  });

  it("ServiceCard and BookingSummary show it instead of a price", async () => {
    await render(React.createElement(ServiceCard, { durationMinutes: 60, name: "Tranças", priceCents: null }));
    expect(screen.getByText("A combinar")).toBeTruthy();
    await render(React.createElement(BookingSummary, { dateLabel: "01/12", durationMinutes: 60, priceCents: null, professionalName: "Ana", serviceName: "Tranças" }));
    expect(screen.getByText("A combinar")).toBeTruthy();
  });
});

describe("useProfessionalServices", () => {
  it("gives a price-on-request service no price, whatever the professional's own price", async () => {
    const rows = [
      { duration_override_minutes: null, id: "ps1", price_override_cents: 9999, services: { duration_minutes: 60, name: "Tranças", price_cents: null, price_on_request: true } },
      { duration_override_minutes: null, id: "ps2", price_override_cents: null, services: { duration_minutes: 30, name: "Corte", price_cents: 4000, price_on_request: false } },
    ];

    mockFrom.mockReturnValue({ select: () => ({ eq: () => ({ eq: () => ({ order: () => Promise.resolve({ data: rows, error: null }) }) }) }) });
    const { result } = await renderHook(() => useProfessionalServices("b1"), { wrapper: wrap });

    await waitFor(() => expect(result.current.data).toBeDefined());
    expect(result.current.data?.map((s) => [s.name, s.priceCents, s.priceOnRequest])).toEqual([["Tranças", null, true], ["Corte", 4000, false]]);
  });
});

describe("the owner's service form", () => {
  beforeAll(async () => i18n.changeLanguage("pt"));
  beforeEach(() => mockCreate.mockReset().mockResolvedValue({}));

  it("has the 'Preço a combinar' switch: on hides the price, relabels the duration and explains", async () => {
    await render(React.createElement(wrap, null, React.createElement(OwnerServiceFormScreen)));

    expect(screen.getByTestId("service-price")).toBeTruthy();
    expect(screen.getByText("Duração em minutos")).toBeTruthy();
    await fireEvent(screen.getByTestId("service-price-on-request"), "valueChange", true);
    expect(screen.queryByTestId("service-price")).toBeNull();
    expect(screen.getByText("Duração estimada em minutos")).toBeTruthy();
    expect(screen.getByText("O cliente marca o horário e vocês combinam o valor pelo WhatsApp antes de confirmar.")).toBeTruthy();
  });

  it("saves it without a price", async () => {
    await render(React.createElement(wrap, null, React.createElement(OwnerServiceFormScreen)));

    await fireEvent.changeText(screen.getByTestId("service-name"), "Tranças");
    await fireEvent(screen.getByTestId("service-price-on-request"), "valueChange", true);
    await fireEvent.press(screen.getByTestId("service-save"));

    await waitFor(() => expect(mockCreate).toHaveBeenCalled());
    expect(mockCreate.mock.calls[0][1]).toMatchObject({ name: "Tranças", priceCents: null, priceOnRequest: true });
  });
});
