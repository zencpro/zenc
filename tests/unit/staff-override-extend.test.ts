import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react-native";
import React from "react";

jest.mock("../../src/providers/AppProviders", () => ({ useSupabaseSession: () => ({ supabase: {} }) }));
jest.mock("../../src/features/appointments/price-on-request", () => ({ setAppointmentPrice: jest.fn() }));

import { setAppointmentPrice } from "../../src/features/appointments/price-on-request";
import { usePriceAgreement } from "../../src/features/appointments/use-price-agreement";
import { BookingConfirmationError } from "../../src/lib/errors/domain-errors";

const t = ((key: string) => key) as never;
const wrapper = ({ children }: { children: React.ReactNode }) => React.createElement(QueryClientProvider, { client: new QueryClient({ defaultOptions: { mutations: { retry: false } } }) }, children);
const appointment = { durationMinutes: 30, id: "a1", priceCents: null, serviceName: "Quote" };

describe("a longer appointment that touches the next one", () => {
  beforeEach(() => jest.clearAllMocks());

  it("asks before extending, and extends once confirmed", async () => {
    jest.mocked(setAppointmentPrice).mockRejectedValueOnce(new BookingConfirmationError(["occupied"])).mockResolvedValue({} as never);
    const { result } = await renderHook(() => usePriceAgreement(t, [["owner-agenda"]]), { wrapper });

    await act(async () => result.current.open(appointment, false));
    await act(async () => result.current.submit({ durationMinutes: 60, priceCents: 7000 }));
    await waitFor(() => expect(result.current.confirmation).toEqual(["occupied"]));
    expect(setAppointmentPrice).toHaveBeenCalledWith({}, expect.not.objectContaining({ override: true }));
    expect(result.current.error).toBeNull();

    await act(async () => result.current.confirmOverride());
    await waitFor(() => expect(setAppointmentPrice).toHaveBeenLastCalledWith({}, expect.objectContaining({ durationMinutes: 60, override: true, priceCents: 7000 })));
    expect(result.current.confirmation).toBeNull();
  });

  it("dismissing the question changes nothing", async () => {
    jest.mocked(setAppointmentPrice).mockRejectedValue(new BookingConfirmationError(["occupied"]));
    const { result } = await renderHook(() => usePriceAgreement(t, [["owner-agenda"]]), { wrapper });

    await act(async () => result.current.open(appointment, false));
    await act(async () => result.current.submit({ durationMinutes: 60, priceCents: 7000 }));
    await waitFor(() => expect(result.current.confirmation).not.toBeNull());
    await act(async () => result.current.dismissConfirmation());
    expect(result.current.confirmation).toBeNull();
    expect(setAppointmentPrice).toHaveBeenCalledTimes(1);
  });
});
