import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, waitFor, within } from "@testing-library/react-native";
import React from "react";
import { Text, View } from "react-native";

const mockPush = jest.fn();
const mockSetParams = jest.fn();
const mockBack = jest.fn();
let mockFocusCallback: (() => void) | null = null;
let mockParams: Record<string, string | undefined> = {};
const mockRpc = jest.fn();
const mockSetCustomerActive = jest.fn();
const mockListCustomerPackages = jest.fn();
const mockToastShow = jest.fn();
const mockToastHide = jest.fn();

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }),
}));

jest.mock("expo-router", () => ({
  useFocusEffect: (effect: () => void) => {
    const react = jest.requireActual<typeof import("react")>("react");
    react.useEffect(() => {
      mockFocusCallback = effect;
      effect();
    }, [effect]);
  },
  useLocalSearchParams: () => mockParams,
  useRouter: () => ({ back: mockBack, push: mockPush, replace: jest.fn(), setParams: mockSetParams }),
}));

jest.mock("../../src/lib/navigation/use-back", () => ({ useBack: () => mockBack }));
jest.mock("../../src/providers/AppProviders", () => ({
  useSupabaseSession: () => ({
    profile: { role: "owner", userId: "u1" },
    supabase: { rpc: (...args: unknown[]) => mockRpc(...args) },
  }),
}));
jest.mock("../../src/features/shops/my-shop", () => ({
  useMyWorkPlace: () => ({ data: { shopId: "shop-1" }, error: null, isLoading: false }),
}));
jest.mock("../../src/features/customers/use-link-marks", () => ({
  useLinkMarks: () => ({
    appointment: () => null,
    appointmentWarning: () => null,
    record: () => null,
    recordWarning: () => null,
  }),
}));
jest.mock("../../src/features/customers/api", () => ({
  setCustomerActive: (...args: unknown[]) => mockSetCustomerActive(...args),
}));
jest.mock("../../src/features/packages/api", () => ({
  listCustomerPackages: (...args: unknown[]) => mockListCustomerPackages(...args),
}));
jest.mock("../../src/features/notifications/use-unread", () => jest.requireActual("./band-mocks").defaultUnreadMock);

import OwnerCustomerDetailScreen from "../../app/(owner)/customer-detail";
import ClientDetailScreen from "../../app/(professional)/clients/[id]";
import { ToastHostContext } from "../../src/components/domain/ToastHost";
import { CustomerRecordView } from "../../src/features/customers/CustomerRecordView";
import { ClientPackages } from "../../src/features/packages/ClientPackages";
import i18n from "../../src/i18n";
import { DomainError } from "../../src/lib/errors/domain-errors";

const baseStats = {
  cancelled: 1,
  favoriteService: "Corte",
  lastVisitAt: "2026-09-28T15:00:00Z",
  nextVisitAt: null,
  noShow: 0,
  visits: 5,
};

const baseCustomer = {
  active: true,
  anonymizedAt: null as string | null,
  email: "ana@example.com",
  fullName: "Ana Souza",
  hasAccount: true,
  id: "c1",
  phone: "11988887777",
};

const baseHistory = [
  {
    id: "a1",
    professionalName: "Joao",
    serviceName: "Corte",
    startsAt: "2026-09-28T15:00:00Z",
    status: "completed" as const,
  },
];

function ownerPayload(over: {
  customer?: Record<string, unknown>;
  history?: Array<Record<string, unknown>>;
  note?: string;
} = {}) {
  return {
    customer: {
      active: true,
      anonymized_at: null,
      archived_at: null,
      avatar_path: null,
      confirmed_at: null,
      email: "ana@example.com",
      full_name: "Ana Souza",
      has_account: false,
      id: "c1",
      phone: "11988887777",
      ...over.customer,
    },
    history: over.history ?? [
      {
        id: "a1",
        professional_name: "Joao",
        service_name: "Corte",
        starts_at: "2026-09-28T15:00:00Z",
        status: "completed",
      },
    ],
    stats: {
      cancelled: 1,
      favorite_service: "Corte",
      last_visit_at: "2026-09-28T15:00:00Z",
      next_visit_at: null,
      no_show: 0,
      visits: 5,
    },
    ...(over.note === undefined ? {} : { note: over.note }),
  };
}

const clients: QueryClient[] = [];

function makeClient() {
  const client = new QueryClient({
    defaultOptions: {
      mutations: { gcTime: 0 },
      queries: { gcTime: 0, retry: false },
    },
  });
  clients.push(client);
  return client;
}

afterEach(async () => {
  await cleanup();
  for (const client of clients.splice(0)) client.clear();
});

async function renderWithQuery(node: React.ReactElement, client = makeClient()) {
  const view = await render(React.createElement(QueryClientProvider, { client }, node));
  return { client, view };
}

beforeAll(async () => {
  await i18n.changeLanguage("en");
});

beforeEach(() => {
  jest.clearAllMocks();
  mockFocusCallback = null;
  mockParams = {};
  mockListCustomerPackages.mockResolvedValue([
    {
      customerId: "c1",
      customerName: "Ana Souza",
      expiresOn: null,
      id: "cp1",
      name: "Monthly Pack",
      noShowCount: 0,
      paidAt: "2026-09-01T10:00:00Z",
      remainingTotal: 2,
      status: "active",
    },
  ]);
});

describe("ClientPackages", () => {
  it("uses professional paths and shows sell button by default", async () => {
    const { view } = await renderWithQuery(React.createElement(ClientPackages, { customerId: "c1" }));

    await waitFor(() => expect(view.getByText("Monthly Pack")).toBeTruthy());
    await fireEvent.press(view.getByTestId("client-sell-package"));
    expect(mockPush).toHaveBeenCalledWith({ params: { customerId: "c1" }, pathname: "/professional-package-sell" });
  });

  it("uses custom paths and hides sell button when canSell is false", async () => {
    const { view } = await renderWithQuery(
      React.createElement(ClientPackages, {
        canSell: false,
        customerId: "c1",
        detailPath: "/package-detail",
        sellPath: "/package-sell",
      }),
    );

    await waitFor(() => expect(view.getByText("Monthly Pack")).toBeTruthy());
    expect(view.queryByTestId("client-sell-package")).toBeNull();
    await fireEvent.press(view.getByText("Monthly Pack"));
    expect(mockPush).toHaveBeenCalledWith({ params: { id: "cp1" }, pathname: "/package-detail" });
  });
});

describe("CustomerRecordView", () => {
  it("renders owner mode with professional name and owner actions, never note slot", async () => {
    const { view } = await renderWithQuery(
      React.createElement(CustomerRecordView, {
        bookHref: { params: { customerId: "c1" }, pathname: "/appointment-form" } as never,
        customer: baseCustomer,
        history: baseHistory,
        isLoading: false,
        noteSlot: React.createElement(Text, { testID: "should-not-render-note" }, "Secret note"),
        ownerActions: React.createElement(View, { testID: "owner-actions" }),
        packageLinks: { canSell: true, detailPath: "/package-detail", sellPath: "/package-sell" },
        role: "owner",
        stats: baseStats,
      }),
    );

    expect(view.getByTestId("client-history-pro-a1")).toHaveTextContent("Joao");
    expect(view.getByTestId("owner-actions")).toBeTruthy();
    expect(view.queryByTestId("should-not-render-note")).toBeNull();
    expect(view.getByTestId("client-book")).toBeTruthy();
    expect(view.getByTestId("client-sell-package")).toBeTruthy();
  });

  it("renders professional mode with note slot, no professional name and no owner actions", async () => {
    const { view } = await renderWithQuery(
      React.createElement(CustomerRecordView, {
        bookHref: { params: { customerId: "c1" }, pathname: "/professional-book" } as never,
        customer: baseCustomer,
        history: baseHistory,
        isLoading: false,
        noteSlot: React.createElement(Text, { testID: "client-note-slot" }, "Private note"),
        ownerActions: React.createElement(View, { testID: "should-not-render-owner" }),
        packageLinks: { canSell: true, detailPath: "/professional-package-detail", sellPath: "/professional-package-sell" },
        role: "professional",
        stats: baseStats,
      }),
    );

    expect(view.getByTestId("client-note-slot")).toBeTruthy();
    expect(view.queryByTestId("client-history-pro-a1")).toBeNull();
    expect(view.queryByTestId("should-not-render-owner")).toBeNull();
  });

  it("hides book and sell package for archived customers", async () => {
    const { view } = await renderWithQuery(
      React.createElement(CustomerRecordView, {
        customer: { ...baseCustomer, active: false, anonymizedAt: null },
        history: baseHistory,
        isLoading: false,
        packageLinks: { canSell: false, detailPath: "/package-detail", sellPath: "/package-sell" },
        role: "owner",
        stats: baseStats,
      }),
    );

    expect(view.getByText("(archived)")).toBeTruthy();
    expect(view.queryByTestId("client-book")).toBeNull();
    expect(view.queryByTestId("client-sell-package")).toBeNull();
    expect(view.getByTestId("client-whatsapp")).toBeTruthy();
  });

  it("renders anonymized customers read-only without contact, book or sell", async () => {
    const { view } = await renderWithQuery(
      React.createElement(CustomerRecordView, {
        bookHref: { params: { customerId: "c1" }, pathname: "/appointment-form" } as never,
        customer: { ...baseCustomer, active: false, anonymizedAt: "2026-10-01T00:00:00Z", email: null, fullName: "Cliente removido", phone: null },
        history: baseHistory,
        isLoading: false,
        packageLinks: { canSell: true, detailPath: "/package-detail", sellPath: "/package-sell" },
        role: "owner",
        stats: baseStats,
      }),
    );

    expect(view.getByText("(removed)")).toBeTruthy();
    expect(view.queryByTestId("client-whatsapp")).toBeNull();
    expect(view.queryByTestId("client-call")).toBeNull();
    expect(view.queryByTestId("client-book")).toBeNull();
    expect(view.queryByTestId("client-sell-package")).toBeNull();
    expect(view.getByTestId("client-stat-visits")).toHaveTextContent(/5/);
    expect(view.getByTestId("client-history")).toBeTruthy();
    expect(view.getByTestId("client-packages")).toBeTruthy();
  });

  it("shows empty not-found state on CUSTOMER_UNAVAILABLE and notFound flag", async () => {
    const first = await renderWithQuery(
      React.createElement(CustomerRecordView, {
        customer: null,
        error: new DomainError("CUSTOMER_UNAVAILABLE", "Unavailable"),
        history: [],
        isLoading: false,
        packageLinks: { canSell: false, detailPath: "/package-detail", sellPath: "/package-sell" },
        role: "professional",
        stats: null,
      }),
    );

    expect(first.view.getByTestId("client-not-found")).toBeTruthy();
    expect(first.view.queryByTestId("client-retry")).toBeNull();

    const second = await renderWithQuery(
      React.createElement(CustomerRecordView, {
        customer: null,
        history: [],
        isLoading: false,
        notFound: true,
        packageLinks: { canSell: false, detailPath: "/package-detail", sellPath: "/package-sell" },
        role: "owner",
        stats: null,
      }),
    );

    expect(second.view.getByTestId("client-not-found")).toBeTruthy();
    expect(second.view.queryByTestId("client-retry")).toBeNull();
  });

  it("shows ErrorRetry on network error and invokes onRetry", async () => {
    const onRetry = jest.fn();
    const { view } = await renderWithQuery(
      React.createElement(CustomerRecordView, {
        customer: null,
        error: new Error("Network down"),
        history: [],
        isLoading: false,
        onRetry,
        packageLinks: { canSell: false, detailPath: "/package-detail", sellPath: "/package-sell" },
        role: "owner",
        stats: null,
      }),
    );

    expect(view.getByTestId("client-retry")).toBeTruthy();
    expect(view.queryByTestId("client-not-found")).toBeNull();
    await fireEvent.press(view.getByText("Try again"));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("renders the dark band with a single back button", async () => {
    const { view } = await renderWithQuery(
      React.createElement(CustomerRecordView, {
        customer: baseCustomer,
        history: baseHistory,
        isLoading: false,
        packageLinks: { canSell: false, detailPath: "/package-detail", sellPath: "/package-sell" },
        role: "professional",
        stats: baseStats,
      }),
    );

    const band = view.getByTestId("shop-hub-band");
    expect(view.getAllByTestId("back")).toHaveLength(1);
    await fireEvent.press(within(band).getByTestId("back"));
    expect(mockBack).toHaveBeenCalledTimes(1);
  });
});

describe("OwnerCustomerDetailScreen", () => {
  it("loads owner customer, shows pro name and actions, never shows a note", async () => {
    mockParams = { id: "c1" };
    mockRpc.mockResolvedValue({ data: ownerPayload({ note: "Should stay hidden" }), error: null });

    const { view } = await renderWithQuery(React.createElement(OwnerCustomerDetailScreen));

    await waitFor(() => expect(view.getByRole("header", { name: "Ana Souza" })).toBeTruthy());
    expect(mockRpc).toHaveBeenCalledWith("get_owner_customer", { target_customer_id: "c1" });
    expect(view.getByTestId("client-history-pro-a1")).toHaveTextContent("Joao");
    expect(view.queryByText("Should stay hidden")).toBeNull();
    expect(view.queryByTestId("client-note")).toBeNull();

    await fireEvent.press(view.getByTestId("customer-edit"));
    expect(mockPush).toHaveBeenCalledWith({ params: { from: "detail", id: "c1" }, pathname: "/customer-form" });

    await fireEvent.press(view.getByTestId("client-book"));
    expect(mockPush).toHaveBeenCalledWith({ params: { customerId: "c1" }, pathname: "/appointment-form" });
  });

  it("waits for slow refetch after deactivation before closing dialog, showing toast, and updating UI, and invalidates all customer lists", async () => {
    let calls = 0;
    let resolveRefetch: ((value: unknown) => void) | null = null;
    mockParams = { id: "c1" };
    mockRpc.mockImplementation((name: string) => {
      if (name !== "get_owner_customer") return Promise.resolve({ data: [], error: null });
      calls += 1;
      if (calls === 1) return Promise.resolve({ data: ownerPayload({ customer: { active: true } }), error: null });
      return new Promise((resolve) => {
        resolveRefetch = resolve;
      });
    });
    mockSetCustomerActive.mockResolvedValue({ active: false, id: "c1" });

    const client = makeClient();
    const invalidateSpy = jest.spyOn(client, "invalidateQueries");
    const { view } = await renderWithQuery(React.createElement(OwnerCustomerDetailScreen), client);

    await waitFor(() => expect(view.getByTestId("customer-toggle")).toBeTruthy());
    await fireEvent.press(view.getByTestId("customer-toggle"));
    expect(view.getByTestId("confirm-dialog")).toBeTruthy();
    expect(view.getByText("Deactivate customer?")).toBeTruthy();

    await fireEvent.press(view.getByTestId("confirm-dialog-cancel"));
    expect(mockSetCustomerActive).not.toHaveBeenCalled();

    await fireEvent.press(view.getByTestId("customer-toggle"));
    await fireEvent.press(view.getByTestId("confirm-dialog-confirm"));

    await waitFor(() => expect(resolveRefetch).not.toBeNull());
    expect(mockSetCustomerActive).toHaveBeenCalledWith(expect.anything(), "c1", false);
    // While the refetch is still pending, toggle stays disabled, dialog stays open, toast is not shown yet, and Book is still there.
    await waitFor(() => expect(view.getByTestId("customer-toggle").props.accessibilityState?.disabled).toBe(true));
    expect(view.getByTestId("confirm-dialog")).toBeTruthy();
    expect(view.queryByText("Customer deactivated.")).toBeNull();
    expect(view.getByTestId("client-book")).toBeTruthy();

    for (const key of [
      "my-clients",
      "owner-appointment-form",
      "owner-customers",
      "owner-customers-for-sale",
      "owner-manual-customers",
      "professional-customers",
      "staff-customers",
    ]) {
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: [key] });
    }
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["owner-customer", "c1"] });

    resolveRefetch!({ data: ownerPayload({ customer: { active: false, archived_at: "2026-10-01T00:00:00Z" } }), error: null });

    await waitFor(() => expect(view.queryByTestId("confirm-dialog")).toBeNull());
    expect(view.getByText("Customer deactivated.")).toBeTruthy();
    expect(view.getByTestId("customer-toggle")).toHaveTextContent("Activate");
    await waitFor(() => expect(view.getByTestId("customer-toggle").props.accessibilityState?.disabled).toBe(false));
    expect(view.queryByTestId("client-book")).toBeNull();
  });

  it("allows reactivating an archived customer and hides edit when confirmed", async () => {
    mockParams = { id: "c1" };
    mockRpc.mockResolvedValue({
      data: ownerPayload({ customer: { active: false, archived_at: "2026-10-01T00:00:00Z", confirmed_at: "2026-09-01T00:00:00Z" } }),
      error: null,
    });
    mockSetCustomerActive.mockResolvedValue({ active: true, id: "c1" });

    const { view } = await renderWithQuery(React.createElement(OwnerCustomerDetailScreen));

    await waitFor(() => expect(view.getByTestId("customer-toggle")).toBeTruthy());
    expect(view.queryByTestId("client-book")).toBeNull();
    expect(view.queryByTestId("client-sell-package")).toBeNull();
    expect(view.queryByTestId("customer-edit")).toBeNull();

    await fireEvent.press(view.getByTestId("customer-toggle"));
    expect(view.getByText("Reactivate customer?")).toBeTruthy();
    await fireEvent.press(view.getByTestId("confirm-dialog-confirm"));

    await waitFor(() => expect(mockSetCustomerActive).toHaveBeenCalledWith(expect.anything(), "c1", true));
  });

  it("keeps an anonymized owner customer completely read-only", async () => {
    mockParams = { id: "c1" };
    mockRpc.mockResolvedValue({
      data: ownerPayload({
        customer: { active: false, anonymized_at: "2026-10-01T00:00:00Z", email: null, full_name: "Cliente removido", phone: null },
      }),
      error: null,
    });

    const { view } = await renderWithQuery(React.createElement(OwnerCustomerDetailScreen));

    await waitFor(() => expect(view.getByText("Cliente removido")).toBeTruthy());
    expect(view.queryByTestId("client-whatsapp")).toBeNull();
    expect(view.queryByTestId("client-call")).toBeNull();
    expect(view.queryByTestId("client-book")).toBeNull();
    expect(view.queryByTestId("client-sell-package")).toBeNull();
    expect(view.queryByTestId("customer-edit")).toBeNull();
    expect(view.queryByTestId("customer-toggle")).toBeNull();
  });

  it("closes an open confirm dialog when switching from c1 to c2", async () => {
    mockParams = { id: "c1" };
    mockRpc.mockImplementation((_name: string, args: { target_customer_id: string }) => {
      if (args.target_customer_id === "c1") {
        return Promise.resolve({ data: ownerPayload({ customer: { full_name: "First Person", id: "c1" } }), error: null });
      }
      return Promise.resolve({ data: ownerPayload({ customer: { full_name: "Second Person", id: "c2" } }), error: null });
    });

    const client = makeClient();
    const { view } = await renderWithQuery(React.createElement(OwnerCustomerDetailScreen), client);

    await waitFor(() => expect(view.getByTestId("customer-toggle")).toBeTruthy());
    await fireEvent.press(view.getByTestId("customer-toggle"));
    expect(view.getByTestId("confirm-dialog")).toBeTruthy();

    mockParams = { id: "c2" };
    await view.rerender(React.createElement(QueryClientProvider, { client }, React.createElement(OwnerCustomerDetailScreen)));

    expect(view.queryByTestId("confirm-dialog")).toBeNull();
    await waitFor(() => expect(view.getByRole("header", { name: "Second Person" })).toBeTruthy());
  });

  it("shows not-found empty state on P0007 from the owner RPC with no retry", async () => {
    mockParams = { id: "c1" };
    mockRpc.mockResolvedValue({ data: null, error: { code: "P0007" } });

    const { view } = await renderWithQuery(React.createElement(OwnerCustomerDetailScreen));

    await waitFor(() => expect(view.getByTestId("client-not-found")).toBeTruthy());
    expect(view.queryByTestId("client-retry")).toBeNull();
  });

  it("shows saved toast without extra fetch and shows exactly two toasts when returning twice with saved=1", async () => {
    jest.useFakeTimers();
    try {
      mockParams = { id: "c1", saved: "1" };
      mockRpc.mockResolvedValue({ data: ownerPayload(), error: null });

      const client = makeClient();
      const invalidateSpy = jest.spyOn(client, "invalidateQueries");
      const host = { hide: mockToastHide, show: mockToastShow };
      const wrap = () =>
        React.createElement(
          ToastHostContext.Provider,
          { value: host },
          React.createElement(QueryClientProvider, { client }, React.createElement(OwnerCustomerDetailScreen)),
        );

      const view = await render(wrap());
      await act(async () => {
        await Promise.resolve();
      });

      expect(mockToastShow).toHaveBeenCalledTimes(1);
      expect(mockToastShow).toHaveBeenLastCalledWith(expect.objectContaining({ message: "Customer saved.", variant: "success" }));
      expect(invalidateSpy).not.toHaveBeenCalledWith({ queryKey: ["owner-customer", "c1"] });
      expect(mockRpc).toHaveBeenCalledTimes(1);
      expect(mockSetParams).toHaveBeenCalledWith({ saved: undefined });

      mockParams = { id: "c1", saved: undefined };
      await view.rerender(wrap());
      await act(async () => {
        jest.advanceTimersByTime(3000);
        await Promise.resolve();
      });
      expect(mockSetParams).toHaveBeenCalledTimes(1);

      // Simulate returning a second time from edit: focus refreshes the record, saved=1 shows toast #2.
      mockParams = { id: "c1", saved: "1" };
      await view.rerender(wrap());
      await act(async () => {
        mockFocusCallback?.();
        await Promise.resolve();
      });

      expect(mockToastShow).toHaveBeenCalledTimes(2);
      expect(mockToastShow).toHaveBeenLastCalledWith(expect.objectContaining({ message: "Customer saved.", variant: "success" }));
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["owner-customer", "c1"] });
      expect(mockSetParams).toHaveBeenCalledTimes(2);
    } finally {
      jest.useRealTimers();
    }
  });
});

describe("ClientDetailScreen (professional)", () => {
  it("uses CustomerRecordView with private note and no owner actions", async () => {
    mockParams = { id: "c1" };
    mockRpc.mockImplementation((name: string) => {
      if (name === "get_my_customer") {
        return Promise.resolve({
          data: {
            customer: { email: null, full_name: "Ana Souza", has_account: false, id: "c1", phone: "11988887777" },
            history: [{ id: "a1", service_name: "Corte", starts_at: "2026-09-28T15:00:00Z", status: "completed" }],
            note: "Likes scissors",
            stats: { cancelled: 0, favorite_service: "Corte", last_visit_at: null, next_visit_at: null, no_show: 0, visits: 2 },
          },
          error: null,
        });
      }
      if (name === "set_my_customer_note") return Promise.resolve({ data: null, error: null });
      return Promise.resolve({ data: [], error: null });
    });

    const { view } = await renderWithQuery(React.createElement(ClientDetailScreen));

    await waitFor(() => expect(view.getByTestId("client-note")).toBeTruthy());
    expect(view.queryByTestId("customer-edit")).toBeNull();
    expect(view.queryByTestId("customer-toggle")).toBeNull();
    expect(view.queryByTestId("client-history-pro-a1")).toBeNull();

    await fireEvent.changeText(view.getByTestId("client-note"), "Updated note");
    await fireEvent.press(view.getByTestId("client-note-save"));

    await waitFor(() => expect(mockRpc).toHaveBeenCalledWith("set_my_customer_note", { new_note: "Updated note", target_customer_id: "c1" }));
    await waitFor(() => expect(view.getByText("Note saved.")).toBeTruthy());
  });

  it("resets drafted note text when switching from c1 to c2", async () => {
    mockParams = { id: "c1" };
    mockRpc.mockImplementation((name: string, args: { target_customer_id: string }) => {
      if (name !== "get_my_customer") return Promise.resolve({ data: [], error: null });
      const note = args.target_customer_id === "c1" ? "Note for c1" : "Note for c2";
      const fullName = args.target_customer_id === "c1" ? "First Client" : "Second Client";
      return Promise.resolve({
        data: {
          customer: { email: null, full_name: fullName, has_account: false, id: args.target_customer_id, phone: "11988887777" },
          history: [],
          note,
          stats: { cancelled: 0, favorite_service: null, last_visit_at: null, next_visit_at: null, no_show: 0, visits: 0 },
        },
        error: null,
      });
    });

    const client = makeClient();
    const { view } = await renderWithQuery(React.createElement(ClientDetailScreen), client);

    await waitFor(() => expect(view.getByTestId("client-note").props.value).toBe("Note for c1"));
    await fireEvent.changeText(view.getByTestId("client-note"), "Draft typed on c1");
    expect(view.getByTestId("client-note").props.value).toBe("Draft typed on c1");

    mockParams = { id: "c2" };
    await view.rerender(React.createElement(QueryClientProvider, { client }, React.createElement(ClientDetailScreen)));

    await waitFor(() => expect(view.getByTestId("client-note").props.value).toBe("Note for c2"));
  });

  it("shows not found empty state on P0007 and retry on network error", async () => {
    mockParams = { id: "c1" };
    mockRpc.mockResolvedValue({ data: null, error: { code: "P0007" } });

    const notFound = await renderWithQuery(React.createElement(ClientDetailScreen));
    await waitFor(() => expect(notFound.view.getByTestId("client-not-found")).toBeTruthy());
    expect(notFound.view.queryByTestId("client-retry")).toBeNull();

    mockRpc.mockRejectedValue(new Error("Offline"));
    const retry = await renderWithQuery(React.createElement(ClientDetailScreen));
    await waitFor(() => expect(retry.view.getByTestId("client-retry")).toBeTruthy());
    expect(retry.view.queryByTestId("client-not-found")).toBeNull();
  });
});
