import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, waitFor } from "@testing-library/react-native";
import React from "react";

import OwnerProfessionalProfileScreen from "../../app/(owner)/professional-profile";
import { inviteProfessional, setProfessionalActive } from "../../src/features/professionals/api";
import { useOwnerProfessionals } from "../../src/features/professionals/owner/use-owner-professionals";
import i18n from "../../src/i18n";
import { DomainError } from "../../src/lib/errors/domain-errors";

jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }) }));
jest.mock("expo-router", () => (jest.requireActual("./band-mocks") as typeof import("./band-mocks")).createBandRouterMock({ params: { id: "p1" } }));
jest.mock("../../src/providers/AppProviders", () => ({ useSupabaseSession: () => (jest.requireActual("./band-mocks") as typeof import("./band-mocks")).createSessionMock({ supabase: {} }) }));
jest.mock("../../src/features/shops/CurrentShopProvider", () => (jest.requireActual("./band-mocks") as typeof import("./band-mocks")).defaultShopMock);
jest.mock("../../src/features/notifications/use-unread", () => (jest.requireActual("./band-mocks") as typeof import("./band-mocks")).defaultUnreadMock);
jest.mock("../../src/lib/navigation/use-back", () => ({ useBack: () => jest.fn() }));
jest.mock("../../src/features/setup/from-setup", () => ({ useFromSetup: () => ({ returnToSetup: jest.fn() }) }));
jest.mock("../../src/features/professionals/api", () => ({ inviteProfessional: jest.fn(), setProfessionalActive: jest.fn(), updateProfessional: jest.fn() }));
jest.mock("../../src/features/professionals/owner/use-owner-professionals", () => ({ useOwnerProfessionals: jest.fn() }));
jest.mock("../../src/features/professionals/owner/ProfessionalServicesEditor", () => ({ ProfessionalServicesEditor: () => null }));
jest.mock("../../src/features/professionals/owner/CompensationEditor", () => ({ CompensationEditor: () => null }));

const professional = { active: true, avatarUrl: null, id: "p1", name: "Caio", shopId: "s1" };

function renderWith(userId: string | null, signedIn: boolean) {
  jest.mocked(useOwnerProfessionals).mockReturnValue({
    professionals: { data: { list: [{ ...professional, userId }], signedIn: { p1: signedIn } }, error: null, isLoading: false },
  } as never);
  const client = new QueryClient({ defaultOptions: { mutations: { gcTime: 0 }, queries: { gcTime: 0, retry: false } } });

  return render(React.createElement(QueryClientProvider, { client }, React.createElement(OwnerProfessionalProfileScreen)));
}

describe("owner professional profile, resending the invite", () => {
  beforeAll(async () => i18n.changeLanguage("pt"));
  beforeEach(() => jest.mocked(inviteProfessional).mockReset());

  it("offers 'Reenviar convite' while the invite is waiting for the first sign-in", async () => {
    const view = await renderWith("u1", false);

    expect(view.getByTestId("professional-invite-resend")).toHaveTextContent("Reenviar convite");
    expect(view.queryByTestId("professional-invite-send")).toBeNull();
  });

  it("does not offer it once the professional has signed in", async () => {
    expect((await renderWith("u1", true)).queryByTestId("professional-invite-resend")).toBeNull();
  });

  it("does not offer it when nobody was invited: the e-mail form shows instead", async () => {
    const view = await renderWith(null, false);

    expect(view.queryByTestId("professional-invite-resend")).toBeNull();
    expect(view.getByTestId("professional-invite-send")).toBeTruthy();
  });

  it("calls the function for this professional without an e-mail and says where the invite went", async () => {
    jest.mocked(inviteProfessional).mockResolvedValue({ email: "caio@example.com", userId: "u1" });
    const view = await renderWith("u1", false);

    await fireEvent.press(view.getByTestId("professional-invite-resend"));

    await waitFor(() => expect(view.getByTestId("professional-invite-status")).toHaveTextContent("Convite enviado para caio@example.com."));
    expect(inviteProfessional).toHaveBeenCalledWith(expect.anything(), { professionalId: "p1" });
  });

  it("shows the error and keeps the button when the resend fails", async () => {
    jest.mocked(inviteProfessional).mockRejectedValue(new Error("boom"));
    const view = await renderWith("u1", false);

    await fireEvent.press(view.getByTestId("professional-invite-resend"));

    await waitFor(() => expect(view.getByTestId("professional-invite-status")).toHaveTextContent("Não foi possível enviar o convite."));
    expect(view.getByTestId("professional-invite-resend")).toBeTruthy();
  });

  it("tells the owner when too many e-mails went out (the project's hourly limit), in each language", async () => {
    jest.mocked(inviteProfessional).mockRejectedValue(new DomainError("PROFESSIONAL_INVITE_RATE_LIMITED", "Too many e-mails."));
    const view = await renderWith("u1", false);

    await fireEvent.press(view.getByTestId("professional-invite-resend"));

    await waitFor(() => expect(view.getByTestId("professional-invite-status")).toHaveTextContent("Muitos e-mails enviados agora. Tente de novo em alguns minutos."));
    expect(i18n.getFixedT("en")("errors.codes.PROFESSIONAL_INVITE_RATE_LIMITED")).toMatch(/Too many emails/);
    expect(i18n.getFixedT("es")("errors.codes.PROFESSIONAL_INVITE_RATE_LIMITED")).toMatch(/Demasiados correos/);
  });

  it("invalidates work-place and public catalog keys when deactivating or activating a professional", async () => {
    jest.mocked(setProfessionalActive).mockResolvedValue({} as never);
    jest.mocked(useOwnerProfessionals).mockReturnValue({
      professionals: { data: { list: [{ ...professional, active: false, userId: null }], signedIn: {} }, error: null, isLoading: false },
    } as never);
    const client = new QueryClient({ defaultOptions: { mutations: { gcTime: 0 }, queries: { gcTime: 0, retry: false } } });
    const invalidate = jest.spyOn(client, "invalidateQueries");
    const view = await render(React.createElement(QueryClientProvider, { client }, React.createElement(OwnerProfessionalProfileScreen)));

    await fireEvent.press(view.getByTestId("professional-toggle"));

    await waitFor(() => expect(setProfessionalActive).toHaveBeenCalledWith(expect.anything(), "p1", true));
    for (const key of ["owner-professionals", "my-work-place", "public-professionals", "public-service-offerings", "customer-booking-choices"]) {
      await waitFor(() => expect(invalidate).toHaveBeenCalledWith({ queryKey: [key] }));
    }
  });
});
