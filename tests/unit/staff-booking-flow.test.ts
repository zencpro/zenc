import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import React from "react";
import { GestureHandlerRootView } from "react-native-gesture-handler";

import { AGENDA_INVALIDATION_KEYS } from "../../src/features/appointments/agenda-query-keys";
import { bookOwnerAppointment } from "../../src/features/appointments/owner-api";
import { bookAsProfessional, professionalFindOrCreateCustomer } from "../../src/features/appointments/professional-booking";
import { StaffBookingFlow } from "../../src/features/appointments/staff-book/StaffBookingFlow";
import { staffBookSteps, visibleFlow } from "../../src/features/appointments/staff-book/flow";
import { MAX_BOOKING_NOTES_LENGTH, STAFF_BOOK_TEST_IDS } from "../../src/features/appointments/staff-book/types";
import type { StaffBookingAdapter, StaffBookingOption } from "../../src/features/appointments/staff-book/types";
import { useOwnerBookingAdapter } from "../../src/features/appointments/staff-book/use-owner-booking-adapter";
import { useProfessionalBookingAdapter } from "../../src/features/appointments/staff-book/use-professional-booking-adapter";
import type { BookingPresets } from "../../src/features/booking-type/presets";
import { getMyClient } from "../../src/features/clients/api";
import { findCustomersByName, listOwnerCustomers, ownerFindOrCreateCustomer } from "../../src/features/customers/api";
import { getMyProfessionalProfile, listMyProfessionalServices, listOwnerProfessionals } from "../../src/features/professionals/api";
import { listOwnerProfessionalServices, listOwnerServices } from "../../src/features/services/api";
import { listServiceCategories } from "../../src/features/services/categories";
import { useOwnerShopId } from "../../src/features/shops/use-owner-shop-id";
import i18n from "../../src/i18n";
import { BookingConfirmationError, DomainError } from "../../src/lib/errors/domain-errors";
import { hardwareBack } from "./hardware-back";

const back = hardwareBack();
const mockNavigate = jest.fn();
const mockPush = jest.fn();
const mockBack = jest.fn();
const mockOnDone = jest.fn();
const mockShopRefetch = jest.fn();

jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }) }));
jest.mock("react-native-keyboard-controller", () => ({ KeyboardAwareScrollView: jest.requireActual("react-native").ScrollView }));
jest.mock("expo-router", () => ({
  useFocusEffect: (callback: () => (() => void) | void) => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    require("react").useEffect(callback, [callback]);
  },
  useGlobalSearchParams: () => ({}),
  usePathname: () => "/appointment-form",
  useRouter: () => ({ back: mockBack, navigate: (...args: unknown[]) => mockNavigate(...args), push: (...args: unknown[]) => mockPush(...args) }),
}));
jest.mock("../../src/lib/navigation/use-back", () => ({ useBack: () => mockBack }));
jest.mock("../../src/providers/AppProviders", () => ({
  useSupabaseSession: () => ({ profile: { role: "owner", userId: "u1" }, session: { user: { id: "u1" } }, supabase: {} }),
}));
jest.mock("../../src/features/notifications/use-unread", () => ({ useUnreadCount: () => ({ data: 0 }) }));
jest.mock("../../src/features/shops/use-owner-shop-id", () => ({ useOwnerShopId: jest.fn() }));
jest.mock("../../src/features/customers/staff-api", () => ({
  lookupContact: async () => ({ status: "none" }),
  previewRecord: async () => ({ accountName: null, limited: false }),
  searchShopCustomers: async () => [{ email: null, fullName: "Ana Souza", hasAccount: true, id: "c1", phone: null }],
}));
jest.mock("../../src/features/customers/api", () => ({
  findCustomersByName: jest.fn().mockResolvedValue([]),
  listOwnerCustomers: jest.fn(),
  ownerFindOrCreateCustomer: jest.fn(),
}));
jest.mock("../../src/features/professionals/api", () => ({
  getMyProfessionalProfile: jest.fn(),
  listMyProfessionalServices: jest.fn(),
  listOwnerProfessionals: jest.fn(),
}));
jest.mock("../../src/features/services/api", () => ({
  listOwnerProfessionalServices: jest.fn(),
  listOwnerServices: jest.fn(),
}));
jest.mock("../../src/features/services/categories", () => ({ listServiceCategories: jest.fn().mockResolvedValue([]) }));
jest.mock("../../src/features/clients/api", () => ({ getMyClient: jest.fn() }));
jest.mock("../../src/features/appointments/owner-api", () => ({ bookOwnerAppointment: jest.fn() }));
jest.mock("../../src/features/appointments/professional-booking", () => ({
  bookAsProfessional: jest.fn(),
  professionalFindOrCreateCustomer: jest.fn(),
}));
jest.mock("../../src/features/availability/steps", () => {
  const react = jest.requireActual("react");
  const { Pressable, View } = jest.requireActual("react-native");

  return {
    DateStep: ({ onChange, onContinue, staff }: { onChange: (date: string) => void; onContinue: () => void; staff?: boolean }) =>
      react.createElement(
        View,
        { testID: staff ? "stub-date-staff" : "stub-date" },
        react.createElement(Pressable, { onPress: () => onChange("2099-12-11"), testID: "stub-date-pick" }),
        react.createElement(Pressable, { onPress: onContinue, testID: "stub-date-continue" }),
      ),
    TimeStep: ({ onContinue, onSelect, staff, startsAt }: { onContinue: () => void; onSelect: (value: string, override?: boolean) => void; staff?: boolean; startsAt: string | null }) =>
      react.createElement(
        View,
        { accessibilityLabel: startsAt ?? "", testID: staff ? "stub-time-staff" : "stub-time" },
        react.createElement(Pressable, { onPress: () => { onSelect("2099-12-10T13:00:00Z", false); onContinue(); }, testID: "stub-time-free" }),
        react.createElement(Pressable, { onPress: () => onSelect("2099-12-10T14:00:00Z", false), testID: "stub-time-select" }),
        react.createElement(Pressable, { onPress: () => { onSelect("2099-12-10T13:30:00Z", true); onContinue(); }, testID: "stub-time-confirmed" }),
      ),
  };
});

const EMPTY_PRESETS: BookingPresets = { customerId: null, localDate: null, localTime: null, startsAt: null, until: null };

type Fiber = { memoizedProps?: Record<string, unknown>; return?: Fiber | null };

// Calls what the flow gave to the Button, twice in one frame: the Button has a lock of its own, which would hide a missing guard in the flow.
async function pressTwiceSameFrame(instance: unknown) {
  let fiber = (instance as { unstable_fiber?: Fiber | null }).unstable_fiber;
  while (fiber && !(typeof fiber.memoizedProps?.label === "string" && typeof fiber.memoizedProps.onPress === "function")) fiber = fiber.return;
  const press = fiber?.memoizedProps?.onPress as (() => void) | undefined;
  if (!press) throw new Error("No Button found");
  await act(async () => {
    press();
    press();
  });
}

function OwnerHost({ presets = EMPTY_PRESETS }: { presets?: BookingPresets }) {
  const adapter = useOwnerBookingAdapter(presets.customerId);

  return React.createElement(StaffBookingFlow, { adapter, onDone: mockOnDone, presets });
}

function ProHost({ fromNewClient = false, presets = EMPTY_PRESETS }: { fromNewClient?: boolean; presets?: BookingPresets }) {
  const adapter = useProfessionalBookingAdapter(presets.customerId, fromNewClient);

  return React.createElement(StaffBookingFlow, { adapter, onDone: mockOnDone, presets });
}

function makeClient() {
  return new QueryClient({ defaultOptions: { mutations: { gcTime: 0 }, queries: { gcTime: 0, retry: false } } });
}

async function renderHost(node: React.ReactElement, client = makeClient()) {
  const view = await render(React.createElement(GestureHandlerRootView, null, React.createElement(QueryClientProvider, { client }, node)));

  return { client, ...view };
}

const ownerCustomers = [
  { active: true, anonymizedAt: null, archivedAt: null, email: null, fullName: "Ana Souza", id: "c1", phone: null, shopId: "shop-1", userId: null },
  { active: false, anonymizedAt: null, archivedAt: "2026-09-01T00:00:00Z", email: null, fullName: "Archived", id: "c-arch", phone: null, shopId: "shop-1", userId: null },
  { active: false, anonymizedAt: "2026-10-01T00:00:00Z", archivedAt: "2026-10-01T00:00:00Z", email: null, fullName: "Removed", id: "c-rem", phone: null, shopId: "shop-1", userId: null },
];
const ownerPros = [
  { active: true, id: "p1", name: "Bruno" },
  { active: true, id: "p2", name: "Caio" },
  { active: false, id: "p-off", name: "Off" },
];
const ownerServices = [
  { active: true, durationMinutes: 30, id: "s1", name: "Corte", priceCents: 4000, priceOnRequest: false },
  { active: true, durationMinutes: 60, id: "s2", name: "Tranças", priceCents: null, priceOnRequest: true },
];
const ownerLinks = [
  { active: true, durationOverrideMinutes: null, id: "ps1", priceOverrideCents: null, professionalId: "p1", serviceId: "s1" },
  { active: true, durationOverrideMinutes: 45, id: "ps2", priceOverrideCents: 5500, professionalId: "p2", serviceId: "s1" },
  { active: true, durationOverrideMinutes: null, id: "ps3", priceOverrideCents: null, professionalId: "p1", serviceId: "s2" },
];
const proServices = [
  { active: true, durationMinutes: 30, priceCents: 4000, professionalServiceId: "ps1", serviceId: "s1", serviceName: "Corte" },
  { active: true, durationMinutes: 60, priceCents: null, professionalServiceId: "ps2", serviceId: "s2", serviceName: "Tranças" },
];

async function walkOwnerToReview(view: Omit<Awaited<ReturnType<typeof renderHost>>, "client">, serviceOption = "option-s1", psOption = "option-ps1") {
  await waitFor(() => expect(view.getByTestId("option-c1")).toBeTruthy());
  await fireEvent.press(view.getByTestId("option-c1"));
  await waitFor(() => expect(view.getByTestId(serviceOption)).toBeTruthy());
  await fireEvent.press(view.getByTestId(serviceOption));
  await waitFor(() => expect(view.getByTestId(psOption)).toBeTruthy());
  await fireEvent.press(view.getByTestId(psOption));
  await fireEvent.press(view.getByTestId("stub-date-continue"));
  await fireEvent.press(view.getByTestId("stub-time-free"));
  await waitFor(() => expect(view.getByTestId("owner-form-create")).toBeTruthy());
}

async function walkProToReview(view: Omit<Awaited<ReturnType<typeof renderHost>>, "client">, psOption = "option-ps1") {
  await waitFor(() => expect(view.getByTestId("option-c1")).toBeTruthy());
  await fireEvent.press(view.getByTestId("option-c1"));
  await waitFor(() => expect(view.getByTestId(psOption)).toBeTruthy());
  await fireEvent.press(view.getByTestId(psOption));
  await fireEvent.press(view.getByTestId("stub-date-continue"));
  await fireEvent.press(view.getByTestId("stub-time-free"));
  await waitFor(() => expect(view.getByTestId("professional-book-confirm")).toBeTruthy());
}

describe("staffBookSteps", () => {
  it.each([
    [true, false, false, ["customer", "service", "professional", "date", "time", "review"]],
    [true, true, false, ["service", "professional", "date", "time", "review"]],
    [true, false, true, ["customer", "service", "professional", "review"]],
    [true, true, true, ["service", "professional", "review"]],
    [false, false, false, ["customer", "service", "date", "time", "review"]],
    [false, true, false, ["service", "date", "time", "review"]],
    [false, false, true, ["customer", "service", "review"]],
    [false, true, true, ["service", "review"]],
  ] as const)(
    "hasProfessional=%s customerKnown=%s slotPreset=%s -> %j",
    (hasProfessional, customerKnown, slotPreset, expected) => {
      const steps = staffBookSteps({ customerKnown, hasProfessional, slotPreset });

      expect(steps).toEqual(expected);
      expect(steps).not.toContain("confirm");
    },
  );
});

describe("visibleFlow", () => {
  it("keeps steps unchanged when there are no categories", () => {
    const steps = staffBookSteps({ customerKnown: false, hasProfessional: true, slotPreset: false });

    expect(visibleFlow(steps, false)).toEqual(["customer", "service", "professional", "date", "time", "review"]);
    expect(visibleFlow(steps, false)).not.toContain("confirm");
  });

  it("inserts category immediately before service when categories exist", () => {
    const ownerSteps = staffBookSteps({ customerKnown: false, hasProfessional: true, slotPreset: false });
    const proSteps = staffBookSteps({ customerKnown: true, hasProfessional: false, slotPreset: true });

    expect(visibleFlow(ownerSteps, true)).toEqual(["customer", "category", "service", "professional", "date", "time", "review"]);
    expect(visibleFlow(proSteps, true)).toEqual(["category", "service", "review"]);
    expect(visibleFlow(ownerSteps, true)).not.toContain("confirm");
  });
});

describe("staff-book constants", () => {
  it("shares the 500-character notes limit and defines both testID sets", () => {
    expect(MAX_BOOKING_NOTES_LENGTH).toBe(500);
    expect(STAFF_BOOK_TEST_IDS.owner.confirm).toBe("owner-form-create");
    expect(STAFF_BOOK_TEST_IDS.professional.confirm).toBe("professional-book-confirm");
  });
});

describe("StaffBookingFlow with real adapters", () => {
  beforeAll(async () => i18n.changeLanguage("pt"));
  beforeEach(() => {
    jest.clearAllMocks();
    back.install();
    jest.mocked(useOwnerShopId).mockReturnValue({ data: "shop-1", error: null, isLoading: false, refetch: mockShopRefetch } as never);
    jest.mocked(listOwnerCustomers).mockResolvedValue(ownerCustomers as never);
    jest.mocked(listOwnerProfessionals).mockResolvedValue(ownerPros as never);
    jest.mocked(listOwnerServices).mockResolvedValue(ownerServices as never);
    jest.mocked(listOwnerProfessionalServices).mockResolvedValue(ownerLinks as never);
    jest.mocked(listServiceCategories).mockResolvedValue([]);
    jest.mocked(findCustomersByName).mockResolvedValue([]);
    jest.mocked(ownerFindOrCreateCustomer).mockResolvedValue({ fullName: "Nova Pessoa", id: "c-new" });
    jest.mocked(bookOwnerAppointment).mockResolvedValue({} as never);
    jest.mocked(getMyProfessionalProfile).mockResolvedValue({ id: "pro1", name: "Bruno", shopId: "shop-1" } as never);
    jest.mocked(listMyProfessionalServices).mockResolvedValue(proServices as never);
    jest.mocked(getMyClient).mockResolvedValue({ customer: { email: null, fullName: "Bia Cliente", hasAccount: false, id: "c9", phone: null }, history: [], note: null, stats: { cancelled: 0, favoriteService: null, lastVisitAt: null, nextVisitAt: null, noShow: 0, visits: 0 } });
    jest.mocked(professionalFindOrCreateCustomer).mockResolvedValue({ fullName: "Walk In", id: "c-new" });
    jest.mocked(bookAsProfessional).mockResolvedValue({} as never);
  });

  describe("double-tap guard", () => {
    it("owner: calls bookOwnerAppointment once for two same-frame presses and stays locked after success", async () => {
      let finish: (value: never) => void = () => undefined;
      jest.mocked(bookOwnerAppointment).mockImplementation(() => new Promise((resolve) => { finish = resolve as never; }));
      const view = await renderHost(React.createElement(OwnerHost));

      await walkOwnerToReview(view);
      await pressTwiceSameFrame(view.getByTestId("owner-form-create"));
      expect(bookOwnerAppointment).toHaveBeenCalledTimes(1);

      await act(async () => { finish({} as never); });
      await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(1));
      await fireEvent.press(view.getByTestId("owner-form-create"));
      expect(bookOwnerAppointment).toHaveBeenCalledTimes(1);
    });

    it("professional: calls bookAsProfessional once for two same-frame presses and stays locked after success", async () => {
      let finish: (value: never) => void = () => undefined;
      jest.mocked(bookAsProfessional).mockImplementation(() => new Promise((resolve) => { finish = resolve as never; }));
      const view = await renderHost(React.createElement(ProHost));

      await walkProToReview(view);
      await pressTwiceSameFrame(view.getByTestId("professional-book-confirm"));
      expect(bookAsProfessional).toHaveBeenCalledTimes(1);

      await act(async () => { finish({} as never); });
      await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(1));
      await fireEvent.press(view.getByTestId("professional-book-confirm"));
      expect(bookAsProfessional).toHaveBeenCalledTimes(1);
    });
  });

  describe("notes", () => {
    it("professional passes trimmed notes to bookAsProfessional", async () => {
      const view = await renderHost(React.createElement(ProHost));

      await walkProToReview(view);
      await fireEvent.changeText(view.getByTestId("professional-book-notes"), "  Sem perfume  ");
      await fireEvent.press(view.getByTestId("professional-book-confirm"));

      await waitFor(() => expect(bookAsProfessional).toHaveBeenCalledWith({}, expect.objectContaining({ notes: "Sem perfume" })));
    });

    it("rejects notes over 500 trimmed characters before calling book", async () => {
      const view = await renderHost(React.createElement(ProHost));

      await walkProToReview(view);
      await fireEvent.changeText(view.getByTestId("professional-book-notes"), "a".repeat(MAX_BOOKING_NOTES_LENGTH + 1));

      expect(view.getByText(i18n.t("book.notesTooLong"))).toBeTruthy();
      expect(view.getByTestId("professional-book-confirm").props.accessibilityState?.disabled).toBe(true);
      await fireEvent.press(view.getByTestId("professional-book-confirm"));
      expect(bookAsProfessional).not.toHaveBeenCalled();

      await fireEvent.changeText(view.getByTestId("professional-book-notes"), `  ${"a".repeat(MAX_BOOKING_NOTES_LENGTH)}  `);
      expect(view.queryByText(i18n.t("book.notesTooLong"))).toBeNull();
      expect(view.getByTestId("professional-book-confirm").props.accessibilityState?.disabled).toBe(false);
    });

    it("owner passes trimmed notes and enforces 500-char limit", async () => {
      const view = await renderHost(React.createElement(OwnerHost));

      await walkOwnerToReview(view);
      await fireEvent.changeText(view.getByTestId("owner-form-notes"), "a".repeat(501));
      expect(view.getByText(i18n.t("book.notesTooLong"))).toBeTruthy();
      expect(view.getByTestId("owner-form-create").props.accessibilityState?.disabled).toBe(true);

      await fireEvent.changeText(view.getByTestId("owner-form-notes"), "  Prefere silêncio ");
      await fireEvent.press(view.getByTestId("owner-form-create"));
      await waitFor(() => expect(bookOwnerAppointment).toHaveBeenCalledWith({}, expect.objectContaining({ notes: "Prefere silêncio" })));
    });
  });

  describe("service, professional, and review metadata", () => {
    it("owner service step shows base metadata; professional step shows override only when it differs; review shows effective values and Profissional", async () => {
      const view = await renderHost(React.createElement(OwnerHost));

      await waitFor(() => expect(view.getByTestId("option-c1")).toBeTruthy());
      await fireEvent.press(view.getByTestId("option-c1"));
      await waitFor(() => expect(view.getByTestId("option-s1")).toBeTruthy());

      expect(view.getByTestId("option-s1")).toHaveTextContent("Corte · 30 min · R$ 40,00");
      expect(view.getByTestId("option-s2")).toHaveTextContent("Tranças · 60 min · A combinar");
      expect(view.getByTestId("step-label").props.children).toContain("Passo 2 de 6");

      await fireEvent.press(view.getByTestId("option-s1"));
      await waitFor(() => expect(view.getByTestId("option-ps1")).toBeTruthy());
      expect(view.getByTestId("option-ps1").props.children).toBeDefined();
      expect(view.getByTestId("option-ps1")).toHaveTextContent(/^Bruno$/);
      expect(view.getByTestId("option-ps2")).toHaveTextContent("Caio · 45 min · R$ 55,00");

      await fireEvent.press(view.getByTestId("option-ps2"));
      await fireEvent.press(view.getByTestId("stub-date-continue"));
      await fireEvent.press(view.getByTestId("stub-time-free"));

      const summary = await view.findByTestId("owner-summary");
      expect(summary).toHaveTextContent(/Ana Souza/);
      expect(summary).toHaveTextContent(/Profissional/);
      expect(summary).toHaveTextContent(/Caio/);
      expect(summary).toHaveTextContent(/45 min/);
      expect(summary).toHaveTextContent(/R\$\s?55,00/);
    });

    it("professional review shows Duration and Price and hides Profissional", async () => {
      const view = await renderHost(React.createElement(ProHost));

      await walkProToReview(view);
      const summary = view.getByTestId("professional-book-summary");
      expect(summary).toHaveTextContent(/Ana Souza/);
      expect(summary).toHaveTextContent(/Corte/);
      expect(summary).toHaveTextContent(/30 min/);
      expect(summary).toHaveTextContent(/R\$\s?40,00/);
      expect(summary).not.toHaveTextContent(/Profissional/);
    });
  });

  describe("empty states", () => {
    it("owner with 0 active professionals shows noProfessionals and links to /professionals", async () => {
      jest.mocked(listOwnerProfessionals).mockResolvedValueOnce([{ active: false, id: "p-off", name: "Off" }] as never);
      const view = await renderHost(React.createElement(OwnerHost));

      await waitFor(() => expect(view.getByText(i18n.t("staffBook.noProfessionals"))).toBeTruthy());
      await fireEvent.press(view.getByTestId("owner-assign-services"));
      expect(mockPush).toHaveBeenCalledWith("/professionals");
    });

    it("owner with active professionals and 0 services shows noServicesOwner and links to /professionals", async () => {
      jest.mocked(listOwnerProfessionalServices).mockResolvedValueOnce([]);
      const view = await renderHost(React.createElement(OwnerHost));

      await waitFor(() => expect(view.getByText(i18n.t("staffBook.noServicesOwner"))).toBeTruthy());
      await fireEvent.press(view.getByTestId("owner-assign-services"));
      expect(mockPush).toHaveBeenCalledWith("/professionals");
    });

    it("professional with 0 active services shows noServicesPro and hint", async () => {
      jest.mocked(listMyProfessionalServices).mockResolvedValueOnce([{ ...proServices[0], active: false }] as never);
      const view = await renderHost(React.createElement(ProHost));

      await waitFor(() => expect(view.getByText(i18n.t("staffBook.noServicesPro"))).toBeTruthy());
      expect(view.getByText(i18n.t("staffBook.askForServices"))).toBeTruthy();
      expect(view.queryByTestId("professional-book-search")).toBeNull();
    });
  });

  describe("preset customers and errors", () => {
    it("pro preset unavailable shows customers.notFound (never picker)", async () => {
      jest.mocked(getMyClient).mockRejectedValueOnce(new DomainError("CUSTOMER_UNAVAILABLE", "gone"));
      const view = await renderHost(React.createElement(ProHost, { presets: { ...EMPTY_PRESETS, customerId: "c-gone" } }));

      await waitFor(() => expect(view.getByTestId("professional-book-customer-not-found")).toBeTruthy());
      expect(view.getByText(i18n.t("customers.notFound"))).toBeTruthy();
      expect(view.queryByTestId("professional-book-customers")).toBeNull();
    });

    it("pro preset network error shows ErrorRetry (single card)", async () => {
      jest.mocked(getMyClient).mockRejectedValueOnce(new Error("offline"));
      const view = await renderHost(React.createElement(ProHost, { presets: { ...EMPTY_PRESETS, customerId: "c9" } }));

      await waitFor(() => expect(view.getByTestId("professional-book-retry")).toBeTruthy());
      expect(view.queryByTestId("professional-book-customers")).toBeNull();
    });

    it("pro from=new-client reads picked-customer-name from cache without calling getMyClient", async () => {
      const client = makeClient();
      client.setQueryData(["picked-customer-name", "c8"], "Joana Colega");
      const view = await renderHost(React.createElement(ProHost, { fromNewClient: true, presets: { ...EMPTY_PRESETS, customerId: "c8" } }), client);

      await waitFor(() => expect(view.getByTestId("option-ps1")).toBeTruthy());
      await fireEvent.press(view.getByTestId("option-ps1"));
      await fireEvent.press(view.getByTestId("stub-date-continue"));
      await fireEvent.press(view.getByTestId("stub-time-free"));

      await waitFor(() => expect(view.getByTestId("professional-book-summary")).toHaveTextContent(/Joana Colega/));
      expect(getMyClient).not.toHaveBeenCalled();
    });

    it("pro from=new-client after reload (empty cache) calls getMyClient and shows notFound", async () => {
      jest.mocked(getMyClient).mockRejectedValueOnce(new DomainError("CUSTOMER_UNAVAILABLE", "gone"));
      const view = await renderHost(React.createElement(ProHost, { fromNewClient: true, presets: { ...EMPTY_PRESETS, customerId: "c8" } }));

      await waitFor(() => expect(view.getByTestId("professional-book-customer-not-found")).toBeTruthy());
      expect(getMyClient).toHaveBeenCalledWith({}, "c8");
      await fireEvent.press(view.getByTestId("back"));
      expect(mockBack).toHaveBeenCalledTimes(1);
    });

    it("pro ignores stale picked-customer-name when fromNewClient is false", async () => {
      const client = makeClient();
      client.setQueryData(["picked-customer-name", "c9"], "Nome Antigo");
      const view = await renderHost(React.createElement(ProHost, { fromNewClient: false, presets: { ...EMPTY_PRESETS, customerId: "c9" } }), client);

      await waitFor(() => expect(getMyClient).toHaveBeenCalledWith({}, "c9"));
      await waitFor(() => expect(view.getByTestId("option-ps1")).toBeTruthy());
      await fireEvent.press(view.getByTestId("option-ps1"));
      await fireEvent.press(view.getByTestId("stub-date-continue"));
      await fireEvent.press(view.getByTestId("stub-time-free"));

      await waitFor(() => expect(view.getByTestId("professional-book-summary")).toHaveTextContent(/Bia Cliente/));
      expect(view.getByTestId("professional-book-summary")).not.toHaveTextContent(/Nome Antigo/);
    });

    it.each(["c-arch", "c-rem", "c-unknown"])("owner preset %s shows notFound (never picker)", async (customerId) => {
      const view = await renderHost(React.createElement(OwnerHost, { presets: { ...EMPTY_PRESETS, customerId } }));

      await waitFor(() => expect(view.getByTestId("appointment-customer-not-found")).toBeTruthy());
      expect(view.queryByTestId("owner-customer-list")).toBeNull();
    });

    it("owner keeps preset customer locked if a background refetch drops them", async () => {
      const { client, ...view } = await renderHost(React.createElement(OwnerHost, { presets: { ...EMPTY_PRESETS, customerId: "c1" } }));

      await waitFor(() => expect(view.getByTestId("option-s1")).toBeTruthy());
      jest.mocked(listOwnerCustomers).mockResolvedValue([]);
      await act(async () => { await client.invalidateQueries({ queryKey: ["owner-appointment-form", "shop-1"] }); });

      expect(view.getByTestId("option-s1")).toBeTruthy();
      expect(view.queryByTestId("appointment-customer-not-found")).toBeNull();
    });

    it("loadError blocks steps when choices are empty, and keeps steps mounted when choices exist", async () => {
      jest.mocked(listOwnerServices).mockRejectedValueOnce(new Error("boom"));
      const emptyView = await renderHost(React.createElement(OwnerHost));

      await waitFor(() => expect(emptyView.getByTestId("appointment-form-retry")).toBeTruthy());
      expect(emptyView.queryByTestId("owner-customer-search")).toBeNull();
      await emptyView.unmount();

      const { client, ...loadedView } = await renderHost(React.createElement(OwnerHost));
      await waitFor(() => expect(loadedView.getByTestId("option-c1")).toBeTruthy());
      await fireEvent.press(loadedView.getByTestId("option-c1"));
      await waitFor(() => expect(loadedView.getByTestId("option-s1")).toBeTruthy());

      jest.mocked(listOwnerServices).mockRejectedValueOnce(new Error("refresh-fail"));
      await act(async () => { await client.invalidateQueries({ queryKey: ["owner-appointment-form", "shop-1"] }); });

      await waitFor(() => expect(loadedView.getByTestId("appointment-form-retry")).toBeTruthy());
      expect(loadedView.getByTestId("option-s1")).toBeTruthy();
    });

    it("shows common.noShop when owner has no shop, and hides it when shop errored", async () => {
      jest.mocked(useOwnerShopId).mockReturnValueOnce({ data: null, error: null, isLoading: false, refetch: mockShopRefetch } as never);
      const noShopView = await renderHost(React.createElement(OwnerHost));

      await waitFor(() => expect(noShopView.getByText(i18n.t("common.noShop"))).toBeTruthy());
      expect(noShopView.queryByTestId("owner-customer-search")).toBeNull();
      await noShopView.unmount();

      jest.mocked(useOwnerShopId).mockReturnValueOnce({ data: null, error: new Error("fail"), isLoading: false, refetch: mockShopRefetch } as never);
      const errView = await renderHost(React.createElement(OwnerHost));

      await waitFor(() => expect(errView.getByTestId("appointment-form-retry")).toBeTruthy());
      expect(errView.queryByText(i18n.t("common.noShop"))).toBeNull();
    });
  });

  describe("invalidation, navigation, and refusal recovery", () => {
    it("owner invalidates agenda effects + owner-customers and navigates with booked=1 and date", async () => {
      const { client, ...view } = await renderHost(React.createElement(OwnerHost));
      const spy = jest.spyOn(client, "invalidateQueries");

      await walkOwnerToReview(view);
      await fireEvent.press(view.getByTestId("owner-form-create"));

      await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith({ params: { booked: "1", date: "2099-12-10" }, pathname: "/agenda" }));
      expect(mockOnDone).toHaveBeenCalledTimes(1);
      for (const key of AGENDA_INVALIDATION_KEYS) {
        expect(spy).toHaveBeenCalledWith({ queryKey: [...key] });
      }
      expect(spy).toHaveBeenCalledWith({ queryKey: ["owner-customers"] });
      expect(spy).toHaveBeenCalledWith({ queryKey: ["owner-customer", "c1"] });
    });

    it("professional invalidates agenda effects + professional-customers + my-clients and navigates with booked=1 and date", async () => {
      const { client, ...view } = await renderHost(React.createElement(ProHost));
      const spy = jest.spyOn(client, "invalidateQueries");

      await walkProToReview(view);
      await fireEvent.press(view.getByTestId("professional-book-confirm"));

      await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith({ params: { booked: "1", date: "2099-12-10" }, pathname: "/my-agenda" }));
      expect(mockOnDone).toHaveBeenCalledTimes(1);
      for (const key of AGENDA_INVALIDATION_KEYS) {
        expect(spy).toHaveBeenCalledWith({ queryKey: [...key] });
      }
      expect(spy).toHaveBeenCalledWith({ queryKey: ["professional-customers"] });
      expect(spy).toHaveBeenCalledWith({ queryKey: ["my-clients"] });
      expect(spy).toHaveBeenCalledWith({ queryKey: ["my-client", "c1"] });
    });

    it("owner-book-error shows on refusal and clears on next time or date pick", async () => {
      jest.mocked(bookOwnerAppointment).mockRejectedValueOnce(new DomainError("SLOT_UNAVAILABLE", "taken"));
      const view = await renderHost(React.createElement(OwnerHost));

      await walkOwnerToReview(view);
      await fireEvent.press(view.getByTestId("owner-form-create"));
      await waitFor(() => expect(view.getByTestId("owner-book-error")).toBeTruthy());
      expect(view.getByTestId("stub-time-staff")).toBeTruthy();

      await fireEvent.press(view.getByTestId("stub-time-select"));
      expect(view.queryByTestId("owner-book-error")).toBeNull();

      jest.mocked(bookOwnerAppointment).mockRejectedValueOnce(new DomainError("SLOT_UNAVAILABLE", "taken"));
      await fireEvent.press(view.getByTestId("stub-time-free"));
      await fireEvent.press(view.getByTestId("owner-form-create"));
      await waitFor(() => expect(view.getByTestId("owner-book-error")).toBeTruthy());

      await fireEvent.press(view.getByTestId("back"));
      expect(view.getByTestId("stub-date-staff")).toBeTruthy();
      await fireEvent.press(view.getByTestId("stub-date-pick"));
      expect(view.queryByTestId("owner-book-error")).toBeNull();
    });

    it("BookingConfirmationError opens OverrideDialog and confirming re-submits with override=true", async () => {
      jest.mocked(bookOwnerAppointment).mockRejectedValueOnce(new BookingConfirmationError(["occupied"])).mockResolvedValueOnce({} as never);
      const view = await renderHost(React.createElement(OwnerHost));

      await walkOwnerToReview(view);
      await fireEvent.press(view.getByTestId("owner-form-create"));
      await waitFor(() => expect(view.getByTestId("override-dialog")).toBeTruthy());

      await fireEvent.press(view.getByTestId("override-confirm"));
      await waitFor(() => expect(bookOwnerAppointment).toHaveBeenLastCalledWith({}, expect.objectContaining({ override: true })));
    });
  });

  describe("price on request, categories, new customer, and slot presets", () => {
    it("agreed duration differing from estimate drops override confirmation", async () => {
      const view = await renderHost(React.createElement(OwnerHost));

      await waitFor(() => expect(view.getByTestId("option-c1")).toBeTruthy());
      await fireEvent.press(view.getByTestId("option-c1"));
      await waitFor(() => expect(view.getByTestId("option-s2")).toBeTruthy());
      await fireEvent.press(view.getByTestId("option-s2"));
      await waitFor(() => expect(view.getByTestId("option-ps3")).toBeTruthy());
      await fireEvent.press(view.getByTestId("option-ps3"));
      await fireEvent.press(view.getByTestId("stub-date-continue"));
      await fireEvent.press(view.getByTestId("stub-time-confirmed"));

      await fireEvent.changeText(await view.findByTestId("owner-form-price"), "15000");
      await fireEvent.changeText(view.getByTestId("owner-form-duration"), "90");
      await fireEvent.press(view.getByTestId("owner-form-create"));

      await waitFor(() => expect(bookOwnerAppointment).toHaveBeenCalledWith({}, expect.objectContaining({ agreedPriceCents: 15000, durationMinutes: 90, override: false })));
    });

    it("slot preset filters services, supports 'Escolher outro horário' and 'Alterar data e hora'", async () => {
      const slot: BookingPresets = { customerId: null, localDate: "2099-12-10", localTime: "10:00:00", startsAt: "2099-12-10T13:00:00Z", until: "2099-12-10T13:10:00Z" };
      const view = await renderHost(React.createElement(ProHost, { presets: slot }));

      await waitFor(() => expect(view.getByTestId("option-c1")).toBeTruthy());
      await fireEvent.press(view.getByTestId("option-c1"));
      await waitFor(() => expect(view.getByText(i18n.t("staffBook.noFit"))).toBeTruthy());

      await fireEvent.press(view.getByTestId("professional-book-other-time"));
      await waitFor(() => expect(view.getByTestId("option-ps2")).toBeTruthy());
      await fireEvent.press(view.getByTestId("option-ps2"));
      expect(view.getByTestId("stub-date-staff")).toBeTruthy();
    });

    it("slot preset conflict returns to date step", async () => {
      const slot: BookingPresets = { customerId: null, localDate: "2099-12-10", localTime: "10:00:00", startsAt: "2099-12-10T13:00:00Z", until: "2099-12-10T13:45:00Z" };
      jest.mocked(bookAsProfessional).mockRejectedValueOnce(new DomainError("SLOT_UNAVAILABLE", "taken"));
      const view = await renderHost(React.createElement(ProHost, { presets: slot }));

      await waitFor(() => expect(view.getByTestId("option-c1")).toBeTruthy());
      await fireEvent.press(view.getByTestId("option-c1"));
      await waitFor(() => expect(view.getByTestId("option-ps1")).toBeTruthy());
      expect(view.queryByTestId("option-ps2")).toBeNull();
      await fireEvent.press(view.getByTestId("option-ps1"));
      await fireEvent.press(view.getByTestId("professional-book-confirm"));

      await waitFor(() => expect(view.getByTestId("professional-book-error")).toBeTruthy());
      expect(view.getByTestId("stub-date-staff")).toBeTruthy();
    });

    it("'Alterar data e hora' on review reopens date and time steps", async () => {
      const slot: BookingPresets = { customerId: null, localDate: "2099-12-10", localTime: "09:00:00", startsAt: "2099-12-10T12:00:00Z", until: "2099-12-10T12:45:00Z" };
      const view = await renderHost(React.createElement(ProHost, { presets: slot }));

      await waitFor(() => expect(view.getByTestId("option-c1")).toBeTruthy());
      await fireEvent.press(view.getByTestId("option-c1"));
      await waitFor(() => expect(view.getByTestId("option-ps1")).toBeTruthy());
      await fireEvent.press(view.getByTestId("option-ps1"));
      await fireEvent.press(view.getByTestId("professional-book-change-time"));
      expect(view.getByTestId("stub-date-staff")).toBeTruthy();
      await fireEvent.press(view.getByTestId("stub-date-continue"));
      await fireEvent.press(view.getByTestId("stub-time-free"));
      await fireEvent.press(view.getByTestId("professional-book-confirm"));

      await waitFor(() => expect(bookAsProfessional).toHaveBeenCalledWith({}, expect.objectContaining({ professionalServiceId: "ps1", startsAt: "2099-12-10T13:00:00Z" })));
    });

    it("handles categories, inline new customer, and Back navigation", async () => {
      jest.mocked(listServiceCategories).mockResolvedValue([
        { id: "cat1", name: "Cabelo", position: 1, serviceIds: ["s1"] },
        { id: "cat2", name: "Tranças", position: 2, serviceIds: ["s2"] },
      ]);
      const view = await renderHost(React.createElement(OwnerHost));

      await waitFor(() => expect(view.getByTestId("owner-new-customer")).toBeTruthy());
      await fireEvent.press(view.getByTestId("owner-new-customer"));
      await act(async () => { expect(back.press()).toBe(true); });
      expect(view.getByTestId("owner-customer-search")).toBeTruthy();

      await fireEvent.press(view.getByTestId("owner-new-customer"));
      await fireEvent.changeText(view.getByTestId("owner-new-customer-name"), "Nova Pessoa");
      await fireEvent.press(view.getByTestId("owner-new-customer-customer-continue"));

      await waitFor(() => expect(view.getByTestId("category-card-cat1")).toBeTruthy());
      expect(ownerFindOrCreateCustomer).toHaveBeenCalledWith({}, { email: "", name: "Nova Pessoa", phone: "", shopId: "shop-1" });

      await fireEvent.press(view.getByTestId("category-card-cat1"));
      expect(view.getByTestId("option-s1")).toBeTruthy();
      await act(async () => { expect(back.press()).toBe(true); });
      expect(view.getByTestId("category-card-cat1")).toBeTruthy();
    });

    it("A1: pro reopening the same category keeps the chosen service and time", async () => {
      jest.mocked(listServiceCategories).mockResolvedValue([
        { id: "cat1", name: "Cabelo", position: 1, serviceIds: ["s1"] },
        { id: "cat2", name: "Tranças", position: 2, serviceIds: ["s2"] },
      ]);
      const view = await renderHost(React.createElement(ProHost));

      await waitFor(() => expect(view.getByTestId("option-c1")).toBeTruthy());
      await fireEvent.press(view.getByTestId("option-c1"));
      await waitFor(() => expect(view.getByTestId("category-card-cat1")).toBeTruthy());
      await fireEvent.press(view.getByTestId("category-card-cat1"));
      await fireEvent.press(view.getByTestId("option-ps1"));
      await fireEvent.press(view.getByTestId("stub-date-continue"));
      await fireEvent.press(view.getByTestId("stub-time-select"));
      await waitFor(() => expect(view.getByTestId("stub-time-staff").props.accessibilityLabel).toBe("2099-12-10T14:00:00Z"));

      await fireEvent.press(view.getByTestId("back"));
      await fireEvent.press(view.getByTestId("back"));
      await fireEvent.press(view.getByTestId("back"));
      await waitFor(() => expect(view.getByTestId("category-card-cat1")).toBeTruthy());
      await fireEvent.press(view.getByTestId("category-card-cat1"));
      await waitFor(() => expect(view.getByTestId("option-ps1")).toBeTruthy());
      expect(view.getByTestId("option-ps1").props.accessibilityState?.checked).toBe(true);
    });

    it("A2: pro profile failure with active services blocks with ErrorRetry; empty active services shows noServicesPro", async () => {
      jest.mocked(getMyProfessionalProfile).mockRejectedValueOnce(new Error("profile-down"));
      const blocked = await renderHost(React.createElement(ProHost));

      await waitFor(() => expect(blocked.getByTestId("professional-book-retry")).toBeTruthy());
      expect(blocked.queryByTestId("professional-book-search")).toBeNull();
      expect(blocked.queryByText(i18n.t("staffBook.noServicesPro"))).toBeNull();
      await blocked.unmount();

      jest.mocked(getMyProfessionalProfile).mockRejectedValueOnce(new Error("profile-down"));
      jest.mocked(listMyProfessionalServices).mockResolvedValueOnce([{ ...proServices[0], active: false }] as never);
      const empty = await renderHost(React.createElement(ProHost));

      await waitFor(() => expect(empty.getByText(i18n.t("staffBook.noServicesPro"))).toBeTruthy());
    });

    it("A3: owner refusal at a tapped slot keeps the professional step in the trail", async () => {
      const slot: BookingPresets = { customerId: null, localDate: "2099-12-10", localTime: "10:00:00", startsAt: "2099-12-10T13:00:00Z", until: "2099-12-10T13:45:00Z" };
      jest.mocked(bookOwnerAppointment).mockRejectedValueOnce(new DomainError("SLOT_UNAVAILABLE", "taken"));
      const view = await renderHost(React.createElement(OwnerHost, { presets: slot }));

      await waitFor(() => expect(view.getByTestId("option-c1")).toBeTruthy());
      await fireEvent.press(view.getByTestId("option-c1"));
      await waitFor(() => expect(view.getByTestId("option-s1")).toBeTruthy());
      await fireEvent.press(view.getByTestId("option-s1"));
      await waitFor(() => expect(view.getByTestId("option-ps1")).toBeTruthy());
      await fireEvent.press(view.getByTestId("option-ps1"));
      await fireEvent.press(view.getByTestId("owner-form-create"));

      await waitFor(() => expect(view.getByTestId("owner-book-error")).toBeTruthy());
      expect(view.getByTestId("stub-date-staff")).toBeTruthy();
      expect(view.getByTestId("step-professional").props.accessibilityState?.disabled).toBe(false);
      await fireEvent.press(view.getByTestId("step-professional"));
      await waitFor(() => expect(view.getByTestId("owner-professional-list")).toBeTruthy());
    });

    it("A4: 'Alterar data e hora' cuts review out of the trail so step bar does not offer review without a time", async () => {
      const slot: BookingPresets = { customerId: null, localDate: "2099-12-10", localTime: "10:00:00", startsAt: "2099-12-10T13:00:00Z", until: "2099-12-10T13:45:00Z" };
      const view = await renderHost(React.createElement(ProHost, { presets: slot }));

      await waitFor(() => expect(view.getByTestId("option-c1")).toBeTruthy());
      await fireEvent.press(view.getByTestId("option-c1"));
      await waitFor(() => expect(view.getByTestId("option-ps1")).toBeTruthy());
      await fireEvent.press(view.getByTestId("option-ps1"));
      await fireEvent.press(view.getByTestId("professional-book-change-time"));
      expect(view.getByTestId("stub-date-staff")).toBeTruthy();
      expect(view.getByTestId("step-review").props.accessibilityState?.disabled).toBe(true);
      await fireEvent.press(view.getByTestId("back"));
      await waitFor(() => expect(view.getByTestId("professional-book-services")).toBeTruthy());
      expect(view.queryByTestId("professional-book-summary")).toBeNull();
    });
  });

  describe("review fixes (F1, F2, F6, F7, F8, F9)", () => {
    const baseOption: StaffBookingOption = {
      baseDurationMinutes: 30,
      basePriceCents: 4000,
      basePriceOnRequest: false,
      durationMinutes: 30,
      priceCents: 4000,
      priceOnRequest: false,
      professionalId: "p1",
      professionalName: "Bruno",
      professionalServiceId: "ps1",
      serviceId: "s1",
      serviceName: "Corte",
    };

    function makeAdapter(overrides: Partial<StaffBookingAdapter> = {}): StaffBookingAdapter {
      return {
        agendaPath: "/my-agenda",
        book: jest.fn().mockResolvedValue({}),
        categories: [],
        choices: [baseOption],
        createCustomer: jest.fn().mockResolvedValue({ id: "c-new", name: "Nova" }),
        emptyState: null,
        extraInvalidationKeys: [],
        findCustomersByName: jest.fn().mockResolvedValue([]),
        hasProfessionalStep: false,
        isLoading: false,
        loadError: null,
        loadingCategories: false,
        noShop: false,
        onRetry: jest.fn(),
        presetCustomer: { customer: null, error: null, isLoading: false, notFound: false },
        shopId: null,
        testPrefix: "professional",
        ...overrides,
      };
    }

    it("F1: owner refresh removing chosen service on review returns to service step, clears time, and shows serviceGone", async () => {
      const { client, ...view } = await renderHost(React.createElement(OwnerHost));

      await walkOwnerToReview(view);
      jest.mocked(listOwnerProfessionalServices).mockResolvedValue([ownerLinks[2]] as never);
      await act(async () => { await client.invalidateQueries({ queryKey: ["owner-appointment-form", "shop-1"] }); });

      await waitFor(() => expect(view.getByTestId("owner-service-list")).toBeTruthy());
      expect(view.getByTestId("owner-book-error")).toHaveTextContent("Este serviço não está mais disponível. Escolha outro.");
      expect(view.queryByTestId("option-s1")).toBeNull();

      await fireEvent.press(view.getByTestId("option-s2"));
      await fireEvent.press(view.getByTestId("option-ps3"));
      expect(view.getByTestId("stub-date-staff")).toBeTruthy();
      await fireEvent.press(view.getByTestId("stub-date-continue"));
      expect(view.getByTestId("stub-time-staff").props.accessibilityLabel).toBe("");
    });

    it("F1: pro refresh on tapped slot removing chosen service returns to service step and keeps tapped slot", async () => {
      const slot: BookingPresets = { customerId: null, localDate: "2099-12-10", localTime: "10:00:00", startsAt: "2099-12-10T13:00:00Z", until: "2099-12-10T13:45:00Z" };
      jest.mocked(listMyProfessionalServices).mockResolvedValue([
        proServices[0],
        { active: true, durationMinutes: 30, priceCents: 3500, professionalServiceId: "ps3", serviceId: "s3", serviceName: "Barba" },
      ] as never);
      const { client, ...view } = await renderHost(React.createElement(ProHost, { presets: slot }));

      await waitFor(() => expect(view.getByTestId("option-c1")).toBeTruthy());
      await fireEvent.press(view.getByTestId("option-c1"));
      await waitFor(() => expect(view.getByTestId("option-ps1")).toBeTruthy());
      await fireEvent.press(view.getByTestId("option-ps1"));
      expect(view.getByTestId("professional-book-summary")).toBeTruthy();

      jest.mocked(listMyProfessionalServices).mockResolvedValue([
        { ...proServices[0], durationMinutes: 60 },
        { active: true, durationMinutes: 30, priceCents: 3500, professionalServiceId: "ps3", serviceId: "s3", serviceName: "Barba" },
      ] as never);
      await act(async () => { await client.invalidateQueries({ queryKey: ["my-professional-services"] }); });

      await waitFor(() => expect(view.getByTestId("professional-book-services")).toBeTruthy());
      expect(view.getByTestId("professional-book-error")).toHaveTextContent("Este serviço não está mais disponível. Escolha outro.");

      await fireEvent.press(view.getByTestId("option-ps3"));
      expect(view.getByTestId("professional-book-summary")).toHaveTextContent(/10:00/);
    });

    it("F1: does not clear chosen service while loading, errored, saving, or after saved; disables Confirm when choice is null", async () => {
      let finish: (value: unknown) => void = () => undefined;
      const book = jest.fn().mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
      const base = makeAdapter({ book });
      const client = makeClient();
      const renderAdapter = (adapter: StaffBookingAdapter) =>
        React.createElement(GestureHandlerRootView, null, React.createElement(QueryClientProvider, { client }, React.createElement(StaffBookingFlow, { adapter, onDone: mockOnDone, presets: EMPTY_PRESETS })));

      const view = await render(renderAdapter(base));
      await walkProToReview(view);

      await view.rerender(renderAdapter(makeAdapter({ book, choices: [], isLoading: true })));
      expect(view.getByTestId("professional-book-summary")).toBeTruthy();
      expect(view.queryByTestId("professional-book-error")).toBeNull();
      expect(view.getByTestId("professional-book-confirm").props.accessibilityState?.disabled).toBe(true);
      await fireEvent.press(view.getByTestId("professional-book-confirm"));
      expect(book).not.toHaveBeenCalled();

      await view.rerender(renderAdapter(makeAdapter({ book, choices: [{ ...baseOption, professionalServiceId: "ps-other", serviceId: "s-other", serviceName: "Outro" }], loadError: new Error("offline") })));
      expect(view.getByTestId("professional-book-summary")).toBeTruthy();
      expect(view.queryByTestId("professional-book-error")).toBeNull();
      expect(view.getByTestId("professional-book-confirm").props.accessibilityState?.disabled).toBe(true);

      await view.rerender(renderAdapter(base));
      await fireEvent.press(view.getByTestId("professional-book-confirm"));
      expect(book).toHaveBeenCalledTimes(1);
      await view.rerender(renderAdapter(makeAdapter({ book, choices: [] })));
      expect(view.getByTestId("professional-book-summary")).toBeTruthy();
      expect(view.queryByTestId("professional-book-error")).toBeNull();

      // Settled on purpose: React Query checks a mutation that never ends for ever, and Jest would not exit.
      await act(async () => { finish({}); });
      await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(1));
      expect(view.queryByTestId("professional-book-error")).toBeNull();
    });

    it("F1: clears chosen service on date and time steps when choice disappears", async () => {
      const base = makeAdapter();
      const client = makeClient();
      const renderAdapter = (adapter: StaffBookingAdapter) =>
        React.createElement(GestureHandlerRootView, null, React.createElement(QueryClientProvider, { client }, React.createElement(StaffBookingFlow, { adapter, onDone: mockOnDone, presets: EMPTY_PRESETS })));

      const dateView = await render(renderAdapter(base));
      await waitFor(() => expect(dateView.getByTestId("option-c1")).toBeTruthy());
      await fireEvent.press(dateView.getByTestId("option-c1"));
      await fireEvent.press(dateView.getByTestId("option-ps1"));
      expect(dateView.getByTestId("stub-date-staff")).toBeTruthy();
      await dateView.rerender(renderAdapter(makeAdapter({ choices: [{ ...baseOption, professionalServiceId: "ps2", serviceId: "s2", serviceName: "Barba" }] })));
      await waitFor(() => expect(dateView.getByTestId("professional-book-services")).toBeTruthy());
      expect(dateView.getByTestId("professional-book-error")).toHaveTextContent("Este serviço não está mais disponível. Escolha outro.");
      await dateView.unmount();

      const timeView = await render(renderAdapter(base));
      await waitFor(() => expect(timeView.getByTestId("option-c1")).toBeTruthy());
      await fireEvent.press(timeView.getByTestId("option-c1"));
      await fireEvent.press(timeView.getByTestId("option-ps1"));
      await fireEvent.press(timeView.getByTestId("stub-date-continue"));
      expect(timeView.getByTestId("stub-time-staff")).toBeTruthy();
      await timeView.rerender(renderAdapter(makeAdapter({ choices: [{ ...baseOption, professionalServiceId: "ps2", serviceId: "s2", serviceName: "Barba" }] })));
      await waitFor(() => expect(timeView.getByTestId("professional-book-services")).toBeTruthy());
      expect(timeView.getByTestId("professional-book-error")).toHaveTextContent("Este serviço não está mais disponível. Escolha outro.");
    });

    it("F2: disarms useStepBack behind preset guard and empty state so Back leaves", async () => {
      const client = makeClient();
      const presets: BookingPresets = { ...EMPTY_PRESETS, customerId: "c9" };
      const renderAdapter = (adapter: StaffBookingAdapter) =>
        React.createElement(GestureHandlerRootView, null, React.createElement(QueryClientProvider, { client }, React.createElement(StaffBookingFlow, { adapter, onDone: mockOnDone, presets })));

      const guardView = await render(renderAdapter(makeAdapter({ presetCustomer: { customer: { fullName: "Bia", id: "c9" }, error: null, isLoading: false, notFound: false } })));
      await waitFor(() => expect(guardView.getByTestId("option-ps1")).toBeTruthy());
      await fireEvent.press(guardView.getByTestId("option-ps1"));
      expect(guardView.getByTestId("stub-date-staff")).toBeTruthy();
      await guardView.rerender(renderAdapter(makeAdapter({ presetCustomer: { customer: null, error: null, isLoading: false, notFound: true } })));
      await waitFor(() => expect(guardView.getByTestId("professional-book-customer-not-found")).toBeTruthy());
      await act(async () => { expect(back.press()).toBe(false); });
      await guardView.unmount();

      const emptyView = await render(renderAdapter(makeAdapter({ presetCustomer: { customer: { fullName: "Bia", id: "c9" }, error: null, isLoading: false, notFound: false } })));
      await waitFor(() => expect(emptyView.getByTestId("option-ps1")).toBeTruthy());
      await fireEvent.press(emptyView.getByTestId("option-ps1"));
      expect(emptyView.getByTestId("stub-date-staff")).toBeTruthy();
      await emptyView.rerender(renderAdapter(makeAdapter({ choices: [], emptyState: React.createElement(React.Fragment, null), presetCustomer: { customer: { fullName: "Bia", id: "c9" }, error: null, isLoading: false, notFound: false } })));
      await act(async () => { expect(back.press()).toBe(false); });
    });

    it("F6: picking a different customer clears notes and error; picking the same keeps notes", async () => {
      const twoCustomersAdapter = makeAdapter({
        createCustomer: jest.fn().mockResolvedValue({ id: "c2", name: "Beatriz" }),
      });
      const client = makeClient();
      const view = await render(React.createElement(GestureHandlerRootView, null, React.createElement(QueryClientProvider, { client }, React.createElement(StaffBookingFlow, { adapter: twoCustomersAdapter, onDone: mockOnDone, presets: EMPTY_PRESETS }))));

      await walkProToReview(view);
      await fireEvent.changeText(view.getByTestId("professional-book-notes"), "Nota da Ana");

      await fireEvent.press(view.getByTestId("step-customer"));
      await waitFor(() => expect(view.getByTestId("option-c1")).toBeTruthy());
      await fireEvent.press(view.getByTestId("option-c1"));
      await fireEvent.press(view.getByTestId("option-ps1"));
      await fireEvent.press(view.getByTestId("stub-date-continue"));
      await fireEvent.press(view.getByTestId("stub-time-free"));
      expect(view.getByTestId("professional-book-notes").props.value).toBe("Nota da Ana");

      jest.mocked(twoCustomersAdapter.book).mockRejectedValueOnce(new DomainError("SLOT_UNAVAILABLE", "taken"));
      await fireEvent.press(view.getByTestId("professional-book-confirm"));
      await waitFor(() => expect(view.getByTestId("professional-book-error")).toBeTruthy());

      await fireEvent.press(view.getByTestId("step-customer"));
      await fireEvent.press(view.getByTestId("professional-book-new-customer"));
      await fireEvent.changeText(view.getByTestId("professional-book-name"), "Beatriz");
      await fireEvent.press(view.getByTestId("professional-book-customer-continue"));

      await waitFor(() => expect(view.getByTestId("option-ps1")).toBeTruthy());
      expect(view.queryByTestId("professional-book-error")).toBeNull();
      await fireEvent.press(view.getByTestId("option-ps1"));
      await fireEvent.press(view.getByTestId("stub-date-continue"));
      await fireEvent.press(view.getByTestId("stub-time-free"));
      expect(view.getByTestId("professional-book-notes").props.value).toBe("");
    });

    it("F7: pressing the same option keeps agreed price and duration; a different option resets them", async () => {
      const proView = await renderHost(React.createElement(ProHost));
      await walkProToReview(proView, "option-ps2");
      await fireEvent.changeText(proView.getByTestId("professional-book-price"), "15000");
      await fireEvent.changeText(proView.getByTestId("professional-book-duration"), "90");

      await fireEvent.press(proView.getByTestId("step-service"));
      await fireEvent.press(proView.getByTestId("option-ps2"));
      await fireEvent.press(proView.getByTestId("stub-date-continue"));
      await fireEvent.press(proView.getByTestId("stub-time-free"));
      expect(proView.getByTestId("professional-book-price").props.value).toBe("R$ 150,00");
      expect(proView.getByTestId("professional-book-duration").props.value).toBe("90");

      await fireEvent.press(proView.getByTestId("step-service"));
      await fireEvent.press(proView.getByTestId("option-ps1"));
      await fireEvent.press(proView.getByTestId("step-service"));
      await fireEvent.press(proView.getByTestId("option-ps2"));
      await fireEvent.press(proView.getByTestId("stub-date-continue"));
      await fireEvent.press(proView.getByTestId("stub-time-free"));
      expect(proView.getByTestId("professional-book-price").props.value).toBe("");
      expect(proView.getByTestId("professional-book-duration").props.value).toBe("60");
      await proView.unmount();

      const ownerView = await renderHost(React.createElement(OwnerHost));
      await walkOwnerToReview(ownerView, "option-s2", "option-ps3");
      await fireEvent.changeText(ownerView.getByTestId("owner-form-price"), "15000");
      await fireEvent.changeText(ownerView.getByTestId("owner-form-duration"), "90");

      await fireEvent.press(ownerView.getByTestId("step-professional"));
      await fireEvent.press(ownerView.getByTestId("option-ps3"));
      await fireEvent.press(ownerView.getByTestId("stub-date-continue"));
      await fireEvent.press(ownerView.getByTestId("stub-time-free"));
      expect(ownerView.getByTestId("owner-form-price").props.value).toBe("R$ 150,00");
      expect(ownerView.getByTestId("owner-form-duration").props.value).toBe("90");

      await fireEvent.press(ownerView.getByTestId("step-service"));
      await fireEvent.press(ownerView.getByTestId("option-s2"));
      await fireEvent.press(ownerView.getByTestId("option-ps3"));
      await fireEvent.press(ownerView.getByTestId("stub-date-continue"));
      await fireEvent.press(ownerView.getByTestId("stub-time-free"));
      expect(ownerView.getByTestId("owner-form-price").props.value).toBe("R$ 150,00");
      expect(ownerView.getByTestId("owner-form-duration").props.value).toBe("90");

      await fireEvent.press(ownerView.getByTestId("step-service"));
      await fireEvent.press(ownerView.getByTestId("option-s1"));
      await fireEvent.press(ownerView.getByTestId("step-service"));
      await fireEvent.press(ownerView.getByTestId("option-s2"));
      await fireEvent.press(ownerView.getByTestId("option-ps3"));
      await fireEvent.press(ownerView.getByTestId("stub-date-continue"));
      await fireEvent.press(ownerView.getByTestId("stub-time-free"));
      expect(ownerView.getByTestId("owner-form-price").props.value).toBe("");
      expect(ownerView.getByTestId("owner-form-duration").props.value).toBe("60");
    });

    it("F8: waits for categories before showing noFit", async () => {
      const slot: BookingPresets = { customerId: null, localDate: "2099-12-10", localTime: "10:00:00", startsAt: "2099-12-10T13:00:00Z", until: "2099-12-10T13:10:00Z" };
      jest.mocked(listServiceCategories).mockReturnValueOnce(new Promise(() => undefined));
      const view = await renderHost(React.createElement(ProHost, { presets: slot }));

      await waitFor(() => expect(view.getByTestId("option-c1")).toBeTruthy());
      await fireEvent.press(view.getByTestId("option-c1"));
      expect(view.queryByText(i18n.t("staffBook.noFit"))).toBeNull();
    });

    it("F9: two reads failing at once show one error card only", async () => {
      jest.mocked(getMyProfessionalProfile).mockRejectedValueOnce(new Error("profile-down"));
      jest.mocked(listMyProfessionalServices).mockRejectedValueOnce(new Error("services-down"));
      const view = await renderHost(React.createElement(ProHost));

      await waitFor(() => expect(view.getAllByText(i18n.t("common.tryAgain"))).toHaveLength(1));
    });

    it("F9: owner professional row shows override when only duration or only price differs", async () => {
      jest.mocked(listOwnerProfessionals).mockResolvedValueOnce([
        { active: true, id: "p1", name: "Bruno" },
        { active: true, id: "p2", name: "Caio" },
        { active: true, id: "p3", name: "Davi" },
      ] as never);
      jest.mocked(listOwnerProfessionalServices).mockResolvedValueOnce([
        { active: true, durationOverrideMinutes: null, id: "ps1", priceOverrideCents: null, professionalId: "p1", serviceId: "s1" },
        { active: true, durationOverrideMinutes: 45, id: "ps2", priceOverrideCents: null, professionalId: "p2", serviceId: "s1" },
        { active: true, durationOverrideMinutes: null, id: "ps3", priceOverrideCents: 5500, professionalId: "p3", serviceId: "s1" },
      ] as never);
      const view = await renderHost(React.createElement(OwnerHost));

      await waitFor(() => expect(view.getByTestId("option-c1")).toBeTruthy());
      await fireEvent.press(view.getByTestId("option-c1"));
      await waitFor(() => expect(view.getByTestId("option-s1")).toBeTruthy());
      await fireEvent.press(view.getByTestId("option-s1"));
      await waitFor(() => expect(view.getByTestId("option-ps1")).toBeTruthy());

      expect(view.getByTestId("option-ps1")).toHaveTextContent(/^Bruno$/);
      expect(view.getByTestId("option-ps2")).toHaveTextContent("Caio · 45 min · R$ 40,00");
      expect(view.getByTestId("option-ps3")).toHaveTextContent("Davi · 30 min · R$ 55,00");
    });

    it("F9: price-on-request review shows 'A combinar'", async () => {
      const view = await renderHost(React.createElement(OwnerHost));

      await walkOwnerToReview(view, "option-s2", "option-ps3");
      expect(view.getByTestId("owner-summary")).toHaveTextContent(/A combinar/);
    });

    it("renders the band and back arrow on presetGuard, emptyState, and main branches", async () => {
      const baseAdapter = {
        agendaPath: "/agenda" as const,
        book: jest.fn(),
        categories: [],
        choices: [],
        createCustomer: jest.fn(),
        emptyState: null,
        extraInvalidationKeys: [],
        findCustomersByName: jest.fn().mockResolvedValue([]),
        hasProfessionalStep: false,
        isLoading: false,
        loadError: null,
        loadingCategories: false,
        noShop: false,
        onRetry: jest.fn(),
        presetCustomer: { customer: null, error: null, isLoading: true, notFound: false },
        shopId: "shop-1",
        testPrefix: "owner" as const,
      };
      const presetView = await renderHost(
        React.createElement(StaffBookingFlow, { adapter: baseAdapter, onDone: mockOnDone, presets: { ...EMPTY_PRESETS, customerId: "c1" } }),
      );
      expect(presetView.getByTestId("shop-hub-band")).toBeTruthy();
      expect(presetView.getByTestId("back")).toBeTruthy();

      const emptyView = await renderHost(
        React.createElement(StaffBookingFlow, { adapter: { ...baseAdapter, emptyState: React.createElement(React.Fragment) }, onDone: mockOnDone, presets: EMPTY_PRESETS }),
      );
      expect(emptyView.getByTestId("shop-hub-band")).toBeTruthy();
      expect(emptyView.getByTestId("back")).toBeTruthy();

      const mainView = await renderHost(
        React.createElement(StaffBookingFlow, { adapter: baseAdapter, onDone: mockOnDone, presets: EMPTY_PRESETS }),
      );
      expect(mainView.getByTestId("shop-hub-band")).toBeTruthy();
      expect(mainView.getByTestId("back")).toBeTruthy();
    });
  });
});
