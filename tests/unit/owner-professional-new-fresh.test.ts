import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import React from "react";

import OwnerProfessionalNewScreen from "../../app/(owner)/professional-new";
import { createProfessional, inviteProfessional } from "../../src/features/professionals/api";
import i18n from "../../src/i18n";

const mockFocus: Array<() => void> = [];

jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }) }));
jest.mock("expo-router", () => ({
  useFocusEffect: (callback: () => void) => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    require("react").useEffect(() => { mockFocus.push(callback); callback(); }, [callback]);
  },
  useGlobalSearchParams: () => ({}),
  useLocalSearchParams: () => ({}),
  usePathname: () => "/",
  useRouter: () => ({ back: jest.fn(), navigate: jest.fn(), push: jest.fn(), replace: jest.fn() }),
}));
jest.mock("../../src/lib/navigation/use-back", () => ({ useBack: () => jest.fn() }));
jest.mock("../../src/features/setup/from-setup", () => ({ useFromSetup: () => ({ fromSetup: false, returnToSetup: jest.fn() }) }));
jest.mock("../../src/features/shops/use-owner-shop-id", () => ({ useOwnerShopId: () => ({ data: "s1" }) }));
jest.mock("../../src/providers/AppProviders", () => ({ useSupabaseSession: () => (jest.requireActual("./band-mocks") as typeof import("./band-mocks")).createSessionMock({ supabase: {} }) }));
jest.mock("../../src/features/shops/CurrentShopProvider", () => (jest.requireActual("./band-mocks") as typeof import("./band-mocks")).defaultShopMock);
jest.mock("../../src/features/notifications/use-unread", () => (jest.requireActual("./band-mocks") as typeof import("./band-mocks")).defaultUnreadMock);
jest.mock("../../src/features/professionals/api", () => ({ createProfessional: jest.fn(), inviteProfessional: jest.fn() }));

function renderScreen() {
  const client = new QueryClient({ defaultOptions: { mutations: { gcTime: 0 }, queries: { gcTime: 0, retry: false } } });

  return render(React.createElement(QueryClientProvider, { client }, React.createElement(OwnerProfessionalNewScreen)));
}

describe("the new professional screen starts fresh on every visit", () => {
  beforeAll(async () => i18n.changeLanguage("pt"));
  beforeEach(() => {
    jest.clearAllMocks();
    mockFocus.length = 0;
  });

  it("forgets the typed fields, the failed-invite status and the retry/finish buttons when focused again", async () => {
    jest.mocked(createProfessional).mockResolvedValue({ id: "p1" } as never);
    jest.mocked(inviteProfessional).mockRejectedValue(new Error("boom"));
    const view = await renderScreen();

    await fireEvent.changeText(view.getByTestId("professional-name-input"), "Caio");
    await fireEvent.changeText(view.getByTestId("professional-invite-email"), "caio@example.com");
    await fireEvent.press(view.getByTestId("professional-save"));

    await waitFor(() => expect(view.getByTestId("professional-new-status")).toBeTruthy());
    expect(view.getByTestId("professional-save")).toHaveTextContent("Enviar convite de novo");
    expect(view.getByTestId("professional-new-finish")).toHaveTextContent("Concluir");

    await act(async () => { mockFocus.forEach((callback) => callback()); });

    await waitFor(() => expect(view.queryByTestId("professional-new-status")).toBeNull());
    expect(view.getByTestId("professional-name-input").props.value).toBe("");
    expect(view.getByTestId("professional-invite-email").props.value).toBe("");
    expect(view.getByTestId("professional-save")).toHaveTextContent("Adicionar profissional");
    expect(view.queryByTestId("professional-new-finish")).toBeNull();
  });

  it("within one visit a failed invite is retried without creating the professional twice", async () => {
    jest.mocked(createProfessional).mockResolvedValue({ id: "p1" } as never);
    jest.mocked(inviteProfessional).mockRejectedValueOnce(new Error("boom")).mockResolvedValue({ userId: "u1" });
    const view = await renderScreen();

    await fireEvent.changeText(view.getByTestId("professional-name-input"), "Caio");
    await fireEvent.changeText(view.getByTestId("professional-invite-email"), "caio@example.com");
    await fireEvent.press(view.getByTestId("professional-save"));
    await waitFor(() => expect(view.getByTestId("professional-save")).toHaveTextContent("Enviar convite de novo"));
    await fireEvent.press(view.getByTestId("professional-save"));

    await waitFor(() => expect(inviteProfessional).toHaveBeenCalledTimes(2));
    expect(createProfessional).toHaveBeenCalledTimes(1);
  });

  it("invalidates work-place and public catalog keys when a professional is created", async () => {
    jest.mocked(createProfessional).mockResolvedValue({ id: "p1" } as never);
    const client = new QueryClient({ defaultOptions: { mutations: { gcTime: 0 }, queries: { gcTime: 0, retry: false } } });
    const invalidate = jest.spyOn(client, "invalidateQueries");
    const view = await render(React.createElement(QueryClientProvider, { client }, React.createElement(OwnerProfessionalNewScreen)));

    await fireEvent.changeText(view.getByTestId("professional-name-input"), "Caio");
    await fireEvent.press(view.getByTestId("professional-save"));

    for (const key of ["owner-professionals", "my-work-place", "public-professionals", "public-service-offerings", "customer-booking-choices"]) {
      await waitFor(() => expect(invalidate).toHaveBeenCalledWith({ queryKey: [key] }));
    }
  });
});
