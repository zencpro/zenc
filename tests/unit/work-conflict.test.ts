import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, renderHook, waitFor } from "@testing-library/react-native";
import React, { type ReactNode } from "react";

const mockRpc = jest.fn();
const mockBook = jest.fn();
const mockSlots = jest.fn();
const mockSendRecurrence = jest.fn();
let mockWorkPlace: { professionalId: string | null; role: "owner" | "partner" | "professional"; shopId: string; shopName: string; slug: string } | null = null;
let mockSessionState: Record<string, unknown> = {};
let mockParams: Record<string, string> = {};

jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }) }));
jest.mock("react-native-keyboard-controller", () => ({ KeyboardAwareScrollView: jest.requireActual("react-native").ScrollView }));
jest.mock("expo-router", () => ({
  Redirect: () => null,
  useFocusEffect: (callback: () => void | (() => void)) => jest.requireActual("react").useEffect(callback, [callback]),
  useGlobalSearchParams: () => mockParams,
  useLocalSearchParams: () => mockParams,
  usePathname: () => "/book/review",
  useRouter: () => ({ dismissAll: jest.fn(), navigate: jest.fn(), push: jest.fn(), replace: jest.fn() }),
}));
jest.mock("../../src/lib/navigation/use-back", () => ({ useBack: () => jest.fn() }));
jest.mock("../../src/providers/AppProviders", () => ({ useSupabaseSession: () => mockSessionState }));
jest.mock("../../src/features/shops/CurrentShopProvider", () => ({
  useCurrentShop: () => ({ shop: { id: "11111111-1111-4111-8111-111111111111", name: "Studio", slug: "studio" }, status: "ready" }),
  useOptionalCurrentShop: () => ({ shop: { id: "11111111-1111-4111-8111-111111111111", name: "Studio", slug: "studio" }, status: "ready" }),
}));
jest.mock("../../src/features/shops/my-shop", () => ({ useMyWorkPlace: () => ({ data: mockWorkPlace }) }));
jest.mock("../../src/features/shops/open-on-business", () => ({ useOpenOnBusiness: () => jest.fn() }));
jest.mock("../../src/features/shops/SelfBookingOff", () => ({
  SelfBookingOffNotice: () => null,
  useSelfBookingOff: () => false,
}));
jest.mock("../../src/features/professionals/api", () => ({
  listPublicProfessionals: jest.fn(async () => [{ active: true, archivedAt: null, avatarUrl: null, id: "22222222-2222-4222-8222-222222222222", name: "Ana", shopId: "11111111-1111-4111-8111-111111111111" }]),
}));
jest.mock("../../src/features/services/use-professional-services", () => ({
  useProfessionalServices: () => ({ data: [{ durationMinutes: 30, name: "Cut", priceCents: 4000, priceOnRequest: false, professionalServiceId: "33333333-3333-4333-8333-333333333333", serviceId: "44444444-4444-4444-8444-444444444444" }] }),
}));
jest.mock("../../src/features/appointments/api", () => ({ bookAppointment: (...args: unknown[]) => mockBook(...args) }));
jest.mock("../../src/features/account/use-book-as-customer", () => ({
  useBookAsCustomer: () => (action: (id: string) => Promise<unknown>) => action("cust-1"),
}));
jest.mock("../../src/features/availability/api", () => {
  const actual = jest.requireActual("../../src/features/availability/api");
  return { ...actual, getAvailableSlots: (...args: unknown[]) => mockSlots(...args) };
});
jest.mock("../../src/features/availability/steps", () => ({
  DateStep: ({ onContinue }: { onContinue: () => void }) => jest.requireActual("react").createElement(jest.requireActual("react-native").Pressable, { onPress: onContinue, testID: "stub-date" }),
  TimeStep: ({ onContinue, onSelect }: { onContinue: () => void; onSelect: (value: string) => void }) =>
    jest.requireActual("react").createElement(jest.requireActual("react-native").Pressable, { onPress: () => { onSelect("2099-08-17T12:00:00Z"); onContinue(); }, testID: "stub-time" }),
}));
jest.mock("../../src/features/recurrence/plans-api", () => ({
  listPlansForProfessional: jest.fn(async () => [{ name: "Monthly", normalCents: 4000, planId: "plan-1", priceCents: 3500, professionalServiceId: "ps-1", serviceName: "Cut", weeks: 4 }]),
}));
jest.mock("../../src/features/recurrence/requests-api", () => ({
  ...jest.requireActual("../../src/features/recurrence/requests-api"),
  listMyRecurrenceRequests: jest.fn(async () => []),
  requestRecurrence: (...args: unknown[]) => mockSendRecurrence(...args),
}));
jest.mock("../../src/features/recurrence/customer-flow/use-weekday-slots", () => ({
  useWeekdaySlots: () => ({
    dates: { 1: "2099-08-17", 2: "2099-08-18", 3: "2099-08-19", 4: "2099-08-20", 5: "2099-08-21", 6: "2099-08-22", 7: "2099-08-23" },
    disabledDays: [] as number[],
    queries: Array.from({ length: 7 }, () => ({
      data: [{ endsAt: "2099-08-17T12:30:00Z", localDate: "2099-08-17", localTime: "09:00", startsAt: "2099-08-17T12:00:00Z" }],
      isLoading: false,
      isSuccess: true,
    })),
  }),
}));
jest.mock("../../src/features/notifications/RecordsFoundNotice", () => ({ RecordsFoundNotice: () => null }));
jest.mock("../../src/features/notifications/use-unread", () => ({ useUnreadCount: () => ({ data: 0 }) }));
jest.mock("../../src/components/domain/StepIndicator", () => ({ StepIndicator: () => null }));

import BookReviewScreen from "../../app/(customer)/(tabs)/book/review";
import CustomerRecurrenceScreen from "../../app/(customer)/me/recurrence";
import { WorkConflictNotice } from "../../src/components/domain/WorkConflictNotice";
import { getMyWorkConflict, useWorkConflict } from "../../src/features/account/use-work-conflict";
import { RescheduleFlow } from "../../src/features/appointments/RescheduleFlow";
import { PackageBookingSteps } from "../../src/features/packages/BookingSteps";
import { PackageBookScreen } from "../../src/features/packages/PackageBookScreen";
import { PackageRequestScreen } from "../../src/features/packages/customer/PackageRequestScreen";
import i18n from "../../src/i18n";

const makeWrapper = () => {
  const client = new QueryClient({ defaultOptions: { queries: { gcTime: 0, retry: false } } });
  return ({ children }: { children: ReactNode }) => React.createElement(QueryClientProvider, { client }, children);
};

const validReview = {
  localDate: "2099-08-17",
  professionalId: "22222222-2222-4222-8222-222222222222",
  professionalServiceId: "33333333-3333-4333-8333-333333333333",
  shopId: "11111111-1111-4111-8111-111111111111",
  startsAt: "2099-08-17T12:00:00Z",
};
const conflictEndsAt = "2099-08-17T12:45:00Z";
const conflictEndLocal = new Intl.DateTimeFormat(undefined, { hour: "2-digit", hourCycle: "h23", minute: "2-digit" }).format(new Date(conflictEndsAt));

describe("cross-business work conflict warning", () => {
  beforeAll(async () => i18n.changeLanguage("en"));
  beforeEach(() => {
    jest.clearAllMocks();
    mockRpc.mockResolvedValue({ data: [{ ends_at: conflictEndsAt, has_conflict: true, starts_at: "2099-08-17T12:15:00Z" }], error: null });
    mockSlots.mockResolvedValue([{ endsAt: "2099-08-17T12:30:00Z", localDate: "2099-08-17", localTime: "09:00", startsAt: "2099-08-17T12:00:00Z" }]);
    mockWorkPlace = { professionalId: "pro-me", role: "professional", shopId: "other-shop", shopName: "Other", slug: "other" };
    mockSessionState = { profile: { role: "professional", userId: "u1" }, session: { user: { id: "u1" } }, supabase: { rpc: mockRpc } };
    mockParams = { ...validReview };
  });

  it("getMyWorkConflict calls my_work_conflict and maps the first row", async () => {
    const result = await getMyWorkConflict({ rpc: mockRpc } as never, "2099-08-17T12:00:00Z", "2099-08-17T12:30:00Z");

    expect(mockRpc).toHaveBeenCalledWith("my_work_conflict", {
      p_ends_at: "2099-08-17T12:30:00Z",
      p_starts_at: "2099-08-17T12:00:00Z",
    });
    expect(result).toEqual({ endsAt: conflictEndsAt, hasConflict: true, startsAt: "2099-08-17T12:15:00Z" });
  });

  it("does not call the RPC when professionalId is null", async () => {
    mockWorkPlace = { professionalId: null, role: "owner", shopId: "other-shop", shopName: "Other", slug: "other" };
    const { result } = await renderHook(() => useWorkConflict("2099-08-17T12:00:00Z", 30), { wrapper: makeWrapper() });

    expect(result.current.fetchStatus).toBe("idle");
    expect(mockRpc).not.toHaveBeenCalled();
  });

  it("calls my_work_conflict with [startsAt, startsAt + durationMinutes] when serving", async () => {
    const { result } = await renderHook(() => useWorkConflict("2099-08-17T12:00:00Z", 45), { wrapper: makeWrapper() });

    await waitFor(() => expect(result.current.data?.hasConflict).toBe(true));
    expect(mockRpc).toHaveBeenCalledWith("my_work_conflict", {
      p_ends_at: "2099-08-17T12:45:00.000Z",
      p_starts_at: "2099-08-17T12:00:00Z",
    });
  });

  it("WorkConflictNotice displays title and end time in the device timezone", async () => {
    const RealDateTimeFormat = Intl.DateTimeFormat;
    const spy = jest.spyOn(Intl, "DateTimeFormat").mockImplementation((locale, options) =>
      new RealDateTimeFormat(locale, options?.timeZone ? options : { ...options, timeZone: "Asia/Tokyo" }),
    );
    try {
      const view = await render(React.createElement(WorkConflictNotice, { endsAt: conflictEndsAt }));

      expect(view.getByText(i18n.t("book.workConflict.title"))).toBeTruthy();
      expect(view.getByText(i18n.t("book.workConflict.body", { end: "21:45" }))).toBeTruthy();
    } finally {
      spy.mockRestore();
    }
  });

  it("shows warning on /book/review and keeps Confirm enabled", async () => {
    const view = await render(React.createElement(BookReviewScreen), { wrapper: makeWrapper() });

    await waitFor(() => expect(view.getByTestId("work-conflict-notice")).toBeTruthy());
    expect(view.getByText(i18n.t("book.workConflict.body", { end: conflictEndLocal }))).toBeTruthy();
    const confirm = view.getByRole("button", { name: i18n.t("book.confirm") });
    expect(confirm.props.accessibilityState?.disabled).toBeFalsy();
  });

  it("shows warning slot on RescheduleFlow review step and keeps Confirm enabled", async () => {
    const view = await render(
      React.createElement(RescheduleFlow, {
        current: null,
        currentCard: null,
        onExit: jest.fn(),
        onMoved: jest.fn(),
        professionalId: "p1",
        professionalServiceId: "ps1",
        submit: jest.fn(),
        summaryRows: [],
        testPrefix: "reschedule",
        warning: React.createElement(WorkConflictNotice, { endsAt: conflictEndsAt }),
      }),
      { wrapper: makeWrapper() },
    );

    await fireEvent.press(view.getByTestId("stub-date"));
    await fireEvent.press(view.getByTestId("stub-time"));

    expect(view.getByTestId("work-conflict-notice")).toBeTruthy();
    expect(view.getByTestId("reschedule-confirm").props.accessibilityState?.disabled).toBeFalsy();
  });

  it("shows reviewWarning on PackageBookingSteps only when not staff and keeps Confirm enabled", async () => {
    const choices = [{ professionalId: "b1", professionalName: "Ana", professionalServiceId: "ps1", serviceId: "sA", serviceName: "Cut" }];
    const props = {
      choices,
      confirmLabel: "Confirm",
      errorFallback: "Error",
      onConfirm: jest.fn(),
      onExit: jest.fn(),
      reviewWarning: React.createElement(WorkConflictNotice, { endsAt: conflictEndsAt }),
      testIDPrefix: "pk",
    };

    const customerView = await render(React.createElement(PackageBookingSteps, props), { wrapper: makeWrapper() });
    await fireEvent.press(customerView.getByText("Cut"));
    await fireEvent.press(customerView.getByText("Ana"));
    await fireEvent.press(customerView.getByTestId("stub-date"));
    await fireEvent.press(customerView.getByTestId("stub-time"));
    expect(customerView.getByTestId("work-conflict-notice")).toBeTruthy();
    expect(customerView.getByTestId("pk-confirm").props.accessibilityState?.disabled).toBeFalsy();
    await customerView.unmount();

    const staffView = await render(React.createElement(PackageBookingSteps, { ...props, staff: true }), { wrapper: makeWrapper() });
    await fireEvent.press(staffView.getByText("Cut"));
    await fireEvent.press(staffView.getByText("Ana"));
    await fireEvent.press(staffView.getByTestId("stub-date"));
    await fireEvent.press(staffView.getByTestId("stub-time"));
    expect(staffView.queryByTestId("work-conflict-notice")).toBeNull();
  });

  it("shows warning on /me/recurrence review step for the first occurrence and keeps Send enabled", async () => {
    const view = await render(React.createElement(CustomerRecurrenceScreen), { wrapper: makeWrapper() });

    await fireEvent.press(await view.findByTestId("recurrence-request"));
    await fireEvent.press(await view.findByTestId("offer-plan-1"));
    await fireEvent.press(await view.findByTestId("offer-professional-22222222-2222-4222-8222-222222222222"));
    await fireEvent.press(await view.findByTestId("weekday-1"));
    await fireEvent.press(await view.findByText("09:00"));
    await fireEvent.press(view.getByTestId("recurrence-time-continue"));

    await waitFor(() => expect(view.getByTestId("work-conflict-notice")).toBeTruthy());
    expect(view.getByTestId("recurrence-send").props.accessibilityState?.disabled).toBeFalsy();
  });

  it("shows non-blocking conflict warning on PackageRequestScreen review step", async () => {
    mockParams = { packageId: "p1" };
    mockRpc.mockImplementation(async (name: string) => {
      if (name === "my_work_conflict") {
        return { data: [{ ends_at: conflictEndsAt, has_conflict: true, starts_at: "2099-08-17T12:15:00Z" }], error: null };
      }
      if (name === "list_active_packages") {
        return { data: [{ active: true, description: null, id: "p1", items: [{ price_cents: 5000, quantity: 1, service_id: "sA", service_name: "Cut" }], name: "Bundle", normal_cents: 5000, price_cents: 4500, validity_days: 60 }], error: null };
      }
      return { data: [], error: null };
    });
    const eq = jest.fn().mockReturnValue({
      eq: jest.fn().mockResolvedValue({
        data: [{ active: true, duration_override_minutes: 45, id: "ps1", professional_id: "b1", professionals: { active: true, archived_at: null, name: "Ana" }, service_id: "sA", services: { active: true, duration_minutes: 30, name: "Cut" } }],
        error: null,
      }),
    });
    mockSessionState = { ...mockSessionState, supabase: { from: () => ({ select: () => ({ eq }) }), rpc: mockRpc } };

    const view = await render(React.createElement(PackageRequestScreen), { wrapper: makeWrapper() });
    await fireEvent.press(await view.findByText("Cut"));
    await fireEvent.press(await view.findByText("Ana"));
    await fireEvent.press(await view.findByTestId("stub-date"));
    await fireEvent.press(await view.findByTestId("stub-time"));

    await waitFor(() => expect(view.getByTestId("work-conflict-notice")).toBeTruthy());
    expect(mockRpc).toHaveBeenCalledWith("my_work_conflict", {
      p_ends_at: "2099-08-17T12:45:00.000Z",
      p_starts_at: "2099-08-17T12:00:00Z",
    });
    expect(view.getByTestId("package-request-confirm").props.accessibilityState?.disabled).toBeFalsy();
  });

  it("shows non-blocking conflict warning on PackageBookScreen only when hideCustomer is true", async () => {
    mockParams = { id: "cp1" };
    mockRpc.mockImplementation(async (name: string) => {
      if (name === "my_work_conflict") {
        return { data: [{ ends_at: conflictEndsAt, has_conflict: true, starts_at: "2099-08-17T12:15:00Z" }], error: null };
      }
      return {
        data: {
          activated_at: "2026-12-01T10:00:00Z",
          appointments: [],
          customer_id: "c1",
          customer_name: "Ana Souza",
          expires_on: "2099-09-01",
          id: "cp1",
          items: [{ booked: 0, completed: 0, item_id: "i1", quantity: 1, remaining: 1, service_id: "sA", service_name: "Cut" }],
          name: "Bundle",
          no_show_count: 0,
          package_id: "p1",
          paid_at: null,
          price_cents: 4500,
          remaining_total: 1,
          status: "active",
          total_units: 1,
          validity_days: 60,
        },
        error: null,
      };
    });
    const choices = [{ durationMinutes: 45, professionalId: "b1", professionalName: "Ana", professionalServiceId: "ps1", serviceId: "sA", serviceName: "Cut" }];

    const customerClient = new QueryClient({ defaultOptions: { queries: { gcTime: 0, retry: false } } });
    const customerView = await render(
      React.createElement(PackageBookScreen, { choices, choicesError: null, choicesLoading: false, detailPath: "/me/package", hideCustomer: true }),
      { wrapper: ({ children }: { children: ReactNode }) => React.createElement(QueryClientProvider, { client: customerClient }, children) },
    );
    await fireEvent.press(await customerView.findByText("Cut"));
    expect(mockRpc).toHaveBeenCalledWith("get_customer_package", { p_as_customer: true, target_id: "cp1" });
    expect(customerClient.getQueryData(["package-detail", "customer", "cp1"])).toBeDefined();
    await fireEvent.press(await customerView.findByText("Ana"));
    await fireEvent.press(await customerView.findByTestId("stub-date"));
    await fireEvent.press(await customerView.findByTestId("stub-time"));
    await waitFor(() => expect(customerView.getByTestId("work-conflict-notice")).toBeTruthy());
    expect(customerView.getByTestId("package-book-confirm").props.accessibilityState?.disabled).toBeFalsy();
    await customerView.unmount();

    mockRpc.mockClear();
    const staffClient = new QueryClient({ defaultOptions: { queries: { gcTime: 0, retry: false } } });
    const staffView = await render(
      React.createElement(PackageBookScreen, { choices, choicesError: null, choicesLoading: false, detailPath: "/package-detail" }),
      { wrapper: ({ children }: { children: ReactNode }) => React.createElement(QueryClientProvider, { client: staffClient }, children) },
    );
    await fireEvent.press(await staffView.findByText("Cut"));
    expect(mockRpc).toHaveBeenCalledWith("get_customer_package", { target_id: "cp1" });
    expect(staffClient.getQueryData(["package-detail", "staff", "cp1"])).toBeDefined();
    await fireEvent.press(await staffView.findByText("Ana"));
    await fireEvent.press(await staffView.findByTestId("stub-date"));
    await fireEvent.press(await staffView.findByTestId("stub-time"));
    expect(staffView.queryByTestId("work-conflict-notice")).toBeNull();
    expect(mockRpc).not.toHaveBeenCalledWith("my_work_conflict", expect.anything());
  });
});
