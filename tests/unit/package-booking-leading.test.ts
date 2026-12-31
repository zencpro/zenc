import { fireEvent, render } from "@testing-library/react-native";
import React from "react";

import i18n from "../../src/i18n";
import { PackageBookingSteps } from "../../src/features/packages/BookingSteps";

jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }) }));
jest.mock("react-native-keyboard-controller", () => ({ KeyboardAwareScrollView: jest.requireActual("react-native").ScrollView }));
jest.mock("expo-router", () => ({
  useFocusEffect: (callback: () => (() => void) | undefined) => jest.requireActual("react").useEffect(callback, [callback]),
  useGlobalSearchParams: () => ({}),
  usePathname: () => "/package-sell",
  useRouter: () => ({ push: jest.fn(), replace: jest.fn() }),
}));
jest.mock("../../src/providers/AppProviders", () => ({
  useSupabaseSession: () => ({ profile: { role: "owner", userId: "u1" }, session: { user: { id: "u1" } }, supabase: { rpc: jest.fn().mockResolvedValue({ data: 0, error: null }) } }),
}));
jest.mock("../../src/features/notifications/use-unread", () => ({ useUnreadCount: () => ({ data: 0 }) }));

const choices = [{ professionalId: "b1", professionalName: "Ana", professionalServiceId: "ps1", serviceId: "sA", serviceName: "Corte" }];
const steps = (extra: Record<string, unknown> = {}) =>
  React.createElement(PackageBookingSteps, { choices, confirmLabel: "Vender", errorFallback: "x", onConfirm: jest.fn(), onExit: jest.fn(), testIDPrefix: "pk", ...extra });

describe("the booking steps of a package sale, after the steps before them", () => {
  beforeAll(async () => i18n.changeLanguage("pt"));

  it("carry on the count instead of restarting at 1", async () => {
    const view = await render(steps({ leading: ["customer", "package"], onLeadingSelect: jest.fn() }));

    expect(view.getByTestId("step-label")).toHaveTextContent("Passo 3 de 7 · Serviço");
    expect(view.getAllByTestId(/^step-(customer|package|service|professional|date|time|review)$/)).toHaveLength(7);
  });

  it("alone (a package booked later, a request) keep their own five", async () => {
    const view = await render(steps());

    expect(view.getByTestId("step-label")).toHaveTextContent("Passo 1 de 5 · Serviço");
  });

  it("lead back to an earlier step of the sale from the bar", async () => {
    const onLeadingSelect = jest.fn();
    const view = await render(steps({ leading: ["customer", "package"], onLeadingSelect }));

    await fireEvent.press(view.getByTestId("step-package"));

    expect(onLeadingSelect).toHaveBeenCalledWith("package");
  });
});
