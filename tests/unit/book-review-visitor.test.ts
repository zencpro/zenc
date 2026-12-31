import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, waitFor } from "@testing-library/react-native";
import React from "react";

const mockPush = jest.fn();
const mockReplace = jest.fn();
const mockDismissAll = jest.fn();
const mockNavigate = jest.fn();
const mockBook = jest.fn();
const mockEnsure = jest.fn(async () => ({ id: "cust-1" }));
const mockSlots = jest.fn();
let mockParams: Record<string, string> = {};
let mockSessionState: Record<string, unknown> = {};

jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }) }));
jest.mock("expo-router", () => ({
  Redirect: ({ href }: { href: string }) => jest.requireActual("react").createElement(jest.requireActual("react-native").Text, { testID: "redirect" }, href),
  useFocusEffect: (callback: () => void | (() => void)) => jest.requireActual("react").useEffect(callback, [callback]),
  useGlobalSearchParams: () => mockParams,
  useLocalSearchParams: () => mockParams,
  usePathname: () => "/book/review",
  useRouter: () => ({ dismissAll: mockDismissAll, navigate: mockNavigate, push: mockPush, replace: mockReplace }),
}));
jest.mock("../../src/lib/navigation/use-back", () => ({ useBack: () => jest.fn() }));
jest.mock("../../src/providers/AppProviders", () => ({ useSupabaseSession: () => mockSessionState }));
jest.mock("../../src/features/shops/CurrentShopProvider", () => ({ useCurrentShop: () => ({ shop: { id: "11111111-1111-4111-8111-111111111111", name: "Studio", slug: "studio" }, status: "ready" }) }));
jest.mock("../../src/features/professionals/api", () => ({ listPublicProfessionals: jest.fn(async () => [{ id: "22222222-2222-4222-8222-222222222222", name: "Ana" }]) }));
jest.mock("../../src/features/services/use-professional-services", () => ({ useProfessionalServices: () => ({ data: [{ durationMinutes: 30, name: "Cut", priceCents: 4000, priceOnRequest: false, professionalServiceId: "33333333-3333-4333-8333-333333333333", serviceId: "44444444-4444-4444-8444-444444444444" }] }) }));
jest.mock("../../src/features/appointments/api", () => ({ bookAppointment: (...args: unknown[]) => mockBook(...args) }));
jest.mock("../../src/features/account/use-book-as-customer", () => ({ useBookAsCustomer: () => (action: (id: string) => Promise<unknown>) => mockEnsure().then((c) => action(c.id)) }));
jest.mock("../../src/features/availability/api", () => {
  const actual = jest.requireActual("../../src/features/availability/api");
  return { ...actual, getAvailableSlots: (...args: unknown[]) => mockSlots(...args) };
});
jest.mock("../../src/features/notifications/RecordsFoundNotice", () => ({
  RecordsFoundNotice: () => jest.requireActual("react").createElement(jest.requireActual("react-native").Text, { testID: "records-found-notice" }, "found"),
}));
jest.mock("../../src/components/domain/StepIndicator", () => ({ StepIndicator: () => null }));
jest.mock("../../src/features/notifications/use-unread", () => ({ useUnreadCount: () => ({ data: 0 }) }));

import BookReviewScreen from "../../app/(customer)/(tabs)/book/review";
import { clearPendingBooking, readPendingBooking, savePendingBooking } from "../../src/features/booking/pending-booking";
import { DomainError } from "../../src/lib/errors/domain-errors";
import i18n from "../../src/i18n";

const valid = {
  shopId: "11111111-1111-4111-8111-111111111111",
  professionalId: "22222222-2222-4222-8222-222222222222",
  professionalServiceId: "33333333-3333-4333-8333-333333333333",
  localDate: "2099-08-17",
  startsAt: "2099-08-17T12:00:00Z",
};
const slot = { endsAt: "2099-08-17T12:30:00Z", localDate: "2099-08-17", localTime: "09:00", startsAt: "2099-08-17T12:00:00Z" };
const show = () => render(React.createElement(QueryClientProvider, { client: new QueryClient({ defaultOptions: { queries: { gcTime: 0, retry: false } } }) }, React.createElement(BookReviewScreen)));

describe("BookReviewScreen visitor & slot-lost behaviour", () => {
  beforeAll(async () => i18n.changeLanguage("en"));
  beforeEach(() => {
    clearPendingBooking();
    mockPush.mockReset();
    mockReplace.mockReset();
    mockBook.mockReset();
    mockSlots.mockReset().mockResolvedValue([slot]);
    mockParams = { ...valid };
    mockSessionState = { profile: null, session: null, supabase: {} };
  });

  it("redirects invalid params to /", async () => {
    mockParams = { ...valid, professionalId: "https://evil.test" };
    const view = await show();

    expect(view.getByTestId("redirect")).toHaveTextContent("/");
  });

  it("signed out: renders band with back and no Entrar, shows 'Sign in to confirm', saves pending booking with notes, and opens /login", async () => {
    const view = await show();

    expect(view.getByTestId("shop-hub-band")).toBeTruthy();
    expect(view.getByTestId("back")).toBeTruthy();
    expect(view.queryByTestId("visitor-sign-in")).toBeNull();
    await waitFor(() => expect(mockSlots).toHaveBeenCalled());
    await fireEvent.changeText(view.getByTestId("booking-notes-input"), "Fade on sides");
    await fireEvent.press(view.getByText("Sign in to confirm"));

    expect(mockPush).toHaveBeenCalledWith("/login");
    expect(readPendingBooking()?.notes).toBe("Fade on sides");
    expect(mockBook).not.toHaveBeenCalled();
    expect(view.queryByTestId("records-found-notice")).toBeNull();
  });

  it.each(["customer", "owner", "professional"] as const)(
    "signed in as %s: restores notes from storage, clears storage on open, mounts RecordsFoundNotice, and submits booking",
    async (role) => {
      savePendingBooking({ ...valid, notes: "Keep short" });
      mockBook.mockResolvedValue({ id: "appt-1" });
      mockSessionState = { profile: { role, userId: "u1" }, session: { user: { id: "u1" } }, supabase: {} };
      const view = await show();

      await waitFor(() => expect(mockSlots).toHaveBeenCalled());
      expect(view.getByTestId("booking-notes-input").props.value).toBe("Keep short");
      expect(readPendingBooking()).toBeNull();
      expect(view.getByTestId("records-found-notice")).toBeTruthy();

      await fireEvent.press(view.getByText("Confirm booking"));
      await waitFor(() => expect(mockBook).toHaveBeenCalled());
    },
  );

  it("never brings the notes written for another business", async () => {
    savePendingBooking({ ...valid, notes: "For the other place", shopId: "99999999-9999-4999-8999-999999999999" });
    const view = await show();

    await waitFor(() => expect(mockSlots).toHaveBeenCalled());
    expect(view.getByTestId("booking-notes-input").props.value).toBe("");
  });

  it("redirects via router.replace to the time step with slotLost=1 when the slot disappeared", async () => {
    mockSlots.mockResolvedValue([]);
    await show();

    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith(
      `/book/time?shopId=${valid.shopId}&professionalId=${valid.professionalId}&professionalServiceId=${valid.professionalServiceId}&localDate=${valid.localDate}&slotLost=1`,
    ));
  });

  it("redirects via router.replace when booking fails with SLOT_UNAVAILABLE", async () => {
    mockSessionState = { profile: { role: "customer", userId: "u1" }, session: { user: { id: "u1" } }, supabase: {} };
    mockBook.mockRejectedValue(new DomainError("SLOT_UNAVAILABLE", "taken"));
    const view = await show();

    await waitFor(() => expect(mockSlots).toHaveBeenCalled());
    await fireEvent.press(view.getByText("Confirm booking"));

    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith(
      `/book/time?shopId=${valid.shopId}&professionalId=${valid.professionalId}&professionalServiceId=${valid.professionalServiceId}&localDate=${valid.localDate}&slotLost=1`,
    ));
  });

  it("does not send the customer away after a successful booking, when the slots refresh without the time they just took", async () => {
    mockSessionState = { profile: { role: "customer", userId: "u1" }, session: { user: { id: "u1" } }, supabase: {} };
    mockBook.mockResolvedValue({ id: "appt-1" });
    const view = await show();

    await waitFor(() => expect(mockSlots).toHaveBeenCalledTimes(1));
    // After booking, the list is fetched again and the time is now the customer's own: it is gone from the free slots.
    mockSlots.mockResolvedValue([]);
    await fireEvent.press(view.getByText("Confirm booking"));

    await waitFor(() => expect(mockNavigate).toHaveBeenCalled());
    await waitFor(() => expect(mockSlots.mock.calls.length).toBeGreaterThan(1));
    expect(mockReplace).not.toHaveBeenCalledWith(expect.stringContaining("slotLost=1"));
  });
});
