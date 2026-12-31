import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, waitFor } from "@testing-library/react-native";
import React from "react";

import OwnerRecurrenceConflictsScreen from "../../app/(owner)/recurrence-conflicts";
import OwnerPrivacyScreen from "../../app/(owner)/owner-profile/privacy";
import OwnerScheduleScreen from "../../app/(owner)/schedule";
import i18n from "../../src/i18n";

const mockBack = jest.fn();

jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }) }));
jest.mock("react-native-keyboard-controller", () => ({ KeyboardAwareScrollView: jest.requireActual("react-native").ScrollView }));
jest.mock("expo-router", () => (jest.requireActual("./band-mocks") as typeof import("./band-mocks")).createBandRouterMock());
jest.mock("../../src/lib/navigation/use-back", () => ({ useBack: () => mockBack }));
jest.mock("../../src/providers/AppProviders", () => ({ useSupabaseSession: () => (jest.requireActual("./band-mocks") as typeof import("./band-mocks")).createSessionMock({ supabase: {} }) }));
jest.mock("../../src/features/shops/CurrentShopProvider", () => (jest.requireActual("./band-mocks") as typeof import("./band-mocks")).defaultShopMock);
jest.mock("../../src/features/notifications/use-unread", () => (jest.requireActual("./band-mocks") as typeof import("./band-mocks")).defaultUnreadMock);
jest.mock("../../src/features/shops/use-owner-shop-id", () => ({ useOwnerShopId: () => ({ data: "shop1", error: null, isLoading: false }) }));
jest.mock("../../src/features/professionals/api", () => ({ listOwnerProfessionals: jest.fn().mockResolvedValue([]), listShopLunchBreaks: jest.fn().mockResolvedValue([]) }));
jest.mock("../../src/features/schedule/api", () => ({
  createScheduleOverride: jest.fn(), createWorkingPeriod: jest.fn(), deleteScheduleOverride: jest.fn(), deleteWorkingPeriod: jest.fn(),
  listOwnerScheduleOverrides: jest.fn().mockResolvedValue([]), listOwnerWorkingPeriods: jest.fn().mockResolvedValue([]),
}));
jest.mock("../../src/features/recurrence/api", () => ({ buildWhatsAppRecurrenceConflictUrl: jest.fn(), listOwnerRecurrenceConflicts: jest.fn().mockResolvedValue([]), resolveRecurrenceConflict: jest.fn() }));

const wrap = (screen: React.ComponentType) => React.createElement(QueryClientProvider, { client: new QueryClient({ defaultOptions: { mutations: { gcTime: 0 }, queries: { gcTime: 0, retry: false } } }) }, React.createElement(screen));

const cases = [
  { body: /Os períodos de trabalho se repetem toda semana\. As exceções valem para uma data local do estabelecimento\./, hint: "schedule-hint", name: "Horários", old: /disponibilidade é a Tarefa 5/, screen: OwnerScheduleScreen, title: "owner.schedule.title" },
  { body: /Conflitos abertos são datas que o estabelecimento não conseguiu manter\. Fale com o cliente e remarque essa data ou dispense\./, hint: "conflicts-hint", name: "Conflitos de recorrência", old: /Conflitos abertos são datas que a loja/, screen: OwnerRecurrenceConflictsScreen, title: "owner.conflicts.title" },
  { body: /A conta do dono não pode ser excluída pelo app: fale com o suporte para encerrá-la\. Os dados de clientes que você vê aqui servem só para administrar o estabelecimento\./, hint: "owner-privacy-hint", name: "Privacidade", old: /A conta do dono do estabelecimento não pode ser excluída pelo app\. Fale/, screen: OwnerPrivacyScreen, title: "profile.privacy.title" },
];

describe.each(cases)("$name: the note is behind an ⓘ", ({ body, hint, old, screen, title }) => {
  beforeAll(async () => i18n.changeLanguage("pt"));
  beforeEach(() => jest.clearAllMocks());

  it("the page no longer carries the note; the ⓘ is next to the title", async () => {
    const view = await render(wrap(screen));

    await waitFor(() => expect(view.getByTestId(`${hint}-info`)).toBeTruthy());
    expect(view.getByTestId(`${hint}-info`).props.accessibilityLabel).toBe("Mais informações");
    expect(view.queryByText(body)).toBeNull();
    expect(view.queryByText(old)).toBeNull();
    expect(view.queryByTestId(`${hint}-popup`)).toBeNull();
  });

  it("opens the full text in the pop-up and closes with the X and with a tap outside", async () => {
    const view = await render(wrap(screen));

    await waitFor(() => expect(view.getByTestId(`${hint}-info`)).toBeTruthy());
    await fireEvent.press(view.getByTestId(`${hint}-info`));
    expect(view.getByTestId(`${hint}-popup`)).toHaveTextContent(body);
    expect(view.getByTestId(`${hint}-popup`)).toHaveTextContent(new RegExp((i18n.t as (key: string) => string)(title)));
    await fireEvent.press(view.getByTestId(`${hint}-popup-close`));
    expect(view.queryByTestId(`${hint}-popup`)).toBeNull();
    await fireEvent.press(view.getByTestId(`${hint}-info`));
    await fireEvent.press(view.getByTestId(`${hint}-popup-backdrop`));
    expect(view.queryByTestId(`${hint}-popup`)).toBeNull();
  });
});

describe("owner band on schedule and recurrence-conflicts", () => {
  beforeAll(async () => i18n.changeLanguage("pt"));
  beforeEach(() => jest.clearAllMocks());

  it("renders the band with back arrow on Horários", async () => {
    const view = await render(wrap(OwnerScheduleScreen));

    await waitFor(() => expect(view.getByTestId("schedule-hint-info")).toBeTruthy());
    expect(view.getByTestId("shop-hub-band")).toBeTruthy();
    await fireEvent.press(view.getByTestId("back"));
    expect(mockBack).toHaveBeenCalledTimes(1);
  });

  it("renders the band with custom backLabel on Conflitos de recorrência", async () => {
    const view = await render(wrap(OwnerRecurrenceConflictsScreen));

    await waitFor(() => expect(view.getByTestId("conflicts-hint-info")).toBeTruthy());
    expect(view.getByTestId("shop-hub-band")).toBeTruthy();
    expect(view.getByTestId("back").props.accessibilityLabel).toBe(i18n.t("owner.conflicts.back"));
    await fireEvent.press(view.getByTestId("back"));
    expect(mockBack).toHaveBeenCalledTimes(1);
  });
});
