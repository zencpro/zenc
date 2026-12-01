import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import React from "react";

import ProfessionalBookScreen from "../../app/(professional)/professional-book";
import { bookAsProfessional } from "../../src/features/appointments/professional-booking";
import { getMyProfessionalProfile, listMyProfessionalServices } from "../../src/features/professionals/api";
import i18n from "../../src/i18n";
import { DomainError } from "../../src/lib/errors/domain-errors";

const mockFocus: Array<() => void> = [];
const mockNavigate = jest.fn();
const mockBack = jest.fn();
let mockParams: Record<string, string> = {};

jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }) }));
jest.mock("react-native-keyboard-controller", () => ({ KeyboardAwareScrollView: jest.requireActual("react-native").ScrollView }));
jest.mock("expo-router", () => ({
  useFocusEffect: (callback: () => void) => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    require("react").useEffect(() => { mockFocus.push(callback); callback(); }, [callback]);
  },
  useLocalSearchParams: () => mockParams,
  useRouter: () => ({ navigate: (...args: unknown[]) => mockNavigate(...args) }),
}));
jest.mock("../../src/lib/navigation/use-back", () => ({ useBack: () => mockBack }));
jest.mock("../../src/providers/AppProviders", () => ({ useSupabaseSession: () => ({ profile: { userId: "u1" }, supabase: {} }) }));
jest.mock("../../src/features/professionals/api", () => ({ getMyProfessionalProfile: jest.fn(), listMyProfessionalServices: jest.fn() }));
jest.mock("../../src/features/appointments/professional-booking", () => ({ bookAsProfessional: jest.fn(), searchMyCustomers: jest.fn().mockResolvedValue([{ email: null, fullName: "Ana Souza", hasAccount: false, id: "c1", phone: null }]) }));
jest.mock("../../src/features/clients/api", () => ({ getMyClient: jest.fn().mockResolvedValue({ customer: { email: null, fullName: "Bia Client", hasAccount: false, id: "c9", phone: null }, stats: { favoriteService: null } }) }));
// The calendar and the times are covered elsewhere: stubs that continue, and pick a fixed time.
jest.mock("../../src/features/availability/steps", () => ({
  DateStep: ({ onContinue }: { onContinue: () => void }) => jest.requireActual("react").createElement(jest.requireActual("react-native").Pressable, { onPress: onContinue, testID: "stub-date" }),
  TimeStep: ({ onContinue, onSelect }: { onContinue: () => void; onSelect: (value: string) => void }) =>
    jest.requireActual("react").createElement(jest.requireActual("react-native").Pressable, { onPress: () => { onSelect("2099-12-10T13:00:00Z"); onContinue(); }, testID: "stub-time" }),
}));

const cut = { active: true, durationMinutes: 30, priceCents: 4000, professionalServiceId: "ps1", serviceId: "s1", serviceName: "Corte" };
const quote = { active: true, durationMinutes: 60, priceCents: null, professionalServiceId: "ps2", serviceId: "s2", serviceName: "Tranças" };

async function renderFlow() {
  const client = new QueryClient({ defaultOptions: { mutations: { gcTime: 0 }, queries: { gcTime: 0, retry: false } } });

  return render(React.createElement(QueryClientProvider, { client }, React.createElement(ProfessionalBookScreen)));
}

describe("the professional's stepped booking", () => {
  beforeAll(async () => i18n.changeLanguage("pt"));
  beforeEach(() => {
    jest.clearAllMocks();
    mockFocus.length = 0;
    mockParams = {};
    jest.mocked(getMyProfessionalProfile).mockResolvedValue({ id: "pro1", name: "Pro" } as never);
    jest.mocked(listMyProfessionalServices).mockResolvedValue([cut, quote] as never);
    jest.mocked(bookAsProfessional).mockResolvedValue({} as never);
  });

  it("books an existing customer: customer > service > date > time > review", async () => {
    const view = await renderFlow();

    await waitFor(() => expect(view.getByTestId("option-c1")).toBeTruthy());
    await fireEvent.press(view.getByTestId("option-c1"));
    await waitFor(() => expect(view.getByTestId("option-ps1")).toBeTruthy());
    expect(view.getByTestId("option-ps2")).toHaveTextContent("Tranças · 60 min · A combinar");
    await fireEvent.press(view.getByTestId("option-ps1"));
    await fireEvent.press(view.getByTestId("stub-date"));
    await fireEvent.press(view.getByTestId("stub-time"));
    expect(view.getByText("Ana Souza")).toBeTruthy();
    await fireEvent.press(view.getByTestId("professional-book-confirm"));

    await waitFor(() => expect(bookAsProfessional).toHaveBeenCalledTimes(1));
    expect(bookAsProfessional).toHaveBeenCalledWith({}, expect.objectContaining({ customer: { id: "c1" }, professionalServiceId: "ps1", startsAt: "2099-12-10T13:00:00Z" }));
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith({ params: { booked: "1", date: "2099-12-10" }, pathname: "/my-agenda" }));
  });

  it("books a new customer typed inline", async () => {
    const view = await renderFlow();

    await waitFor(() => expect(view.getByTestId("professional-book-name")).toBeTruthy());
    await fireEvent.changeText(view.getByTestId("professional-book-name"), "Walk In");
    await fireEvent.press(view.getByTestId("professional-book-customer-continue"));
    await waitFor(() => expect(view.getByTestId("option-ps1")).toBeTruthy());
    await fireEvent.press(view.getByTestId("option-ps1"));
    await fireEvent.press(view.getByTestId("stub-date"));
    await fireEvent.press(view.getByTestId("stub-time"));
    await fireEvent.press(view.getByTestId("professional-book-confirm"));

    await waitFor(() => expect(bookAsProfessional).toHaveBeenCalledWith({}, expect.objectContaining({ customer: { email: "", name: "Walk In", phone: "" } })));
  });

  it("asks for the agreed price of a price-on-request service before booking", async () => {
    const view = await renderFlow();

    await waitFor(() => expect(view.getByTestId("option-c1")).toBeTruthy());
    await fireEvent.press(view.getByTestId("option-c1"));
    await waitFor(() => expect(view.getByTestId("option-ps2")).toBeTruthy());
    await fireEvent.press(view.getByTestId("option-ps2"));
    await fireEvent.press(view.getByTestId("stub-date"));
    await fireEvent.press(view.getByTestId("stub-time"));

    expect(view.getByTestId("professional-book-confirm").props.accessibilityState?.disabled).toBe(true);
    await fireEvent.changeText(view.getByTestId("professional-book-price"), "15000");
    await fireEvent.press(view.getByTestId("professional-book-confirm"));

    await waitFor(() => expect(bookAsProfessional).toHaveBeenCalledWith({}, expect.objectContaining({ agreedPriceCents: 15000, durationMinutes: null, professionalServiceId: "ps2" })));
  });

  it("books once even when Agendar is tapped twice", async () => {
    let finish: (value: never) => void = () => undefined;
    jest.mocked(bookAsProfessional).mockImplementation(() => new Promise((resolve) => { finish = resolve as never; }));
    const view = await renderFlow();

    await waitFor(() => expect(view.getByTestId("option-c1")).toBeTruthy());
    await fireEvent.press(view.getByTestId("option-c1"));
    await waitFor(() => expect(view.getByTestId("option-ps1")).toBeTruthy());
    await fireEvent.press(view.getByTestId("option-ps1"));
    await fireEvent.press(view.getByTestId("stub-date"));
    await fireEvent.press(view.getByTestId("stub-time"));
    await fireEvent.press(view.getByTestId("professional-book-confirm"));
    await fireEvent.press(view.getByTestId("professional-book-confirm"));

    expect(bookAsProfessional).toHaveBeenCalledTimes(1);
    await act(async () => { finish({} as never); });
  });

  it("a refused booking says why at the top and returns to the times", async () => {
    jest.mocked(bookAsProfessional).mockRejectedValue(new DomainError("SLOT_UNAVAILABLE", "taken"));
    const view = await renderFlow();

    await waitFor(() => expect(view.getByTestId("option-c1")).toBeTruthy());
    await fireEvent.press(view.getByTestId("option-c1"));
    await waitFor(() => expect(view.getByTestId("option-ps1")).toBeTruthy());
    await fireEvent.press(view.getByTestId("option-ps1"));
    await fireEvent.press(view.getByTestId("stub-date"));
    await fireEvent.press(view.getByTestId("stub-time"));
    await fireEvent.press(view.getByTestId("professional-book-confirm"));

    await waitFor(() => expect(view.getByTestId("professional-book-error")).toBeTruthy());
    expect(view.getByTestId("stub-time")).toBeTruthy();
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it("starts over when the screen is focused again", async () => {
    const view = await renderFlow();

    await waitFor(() => expect(view.getByTestId("option-c1")).toBeTruthy());
    await fireEvent.press(view.getByTestId("option-c1"));
    await waitFor(() => expect(view.getByTestId("option-ps1")).toBeTruthy());
    await act(async () => { mockFocus.forEach((callback) => callback()); });

    await waitFor(() => expect(view.getByTestId("professional-book-name")).toBeTruthy());
    expect(view.queryByTestId("option-ps1")).toBeNull();
  });

  it("goes back one step, and leaves from the first one", async () => {
    const view = await renderFlow();

    await waitFor(() => expect(view.getByTestId("option-c1")).toBeTruthy());
    await fireEvent.press(view.getByTestId("option-c1"));
    await waitFor(() => expect(view.getByTestId("option-ps1")).toBeTruthy());
    await fireEvent.press(view.getByTestId("back"));
    await waitFor(() => expect(view.getByTestId("professional-book-name")).toBeTruthy());
    await fireEvent.press(view.getByTestId("back"));
    expect(mockBack).toHaveBeenCalled();
  });
});
