import { act, renderHook } from "@testing-library/react-native";

import { useBookingWindow } from "../../src/features/shops/use-booking-window";

const supabaseWith = (total: number) => ({ rpc: jest.fn().mockResolvedValue({ data: [{ cutoff: "2026-12-06", total }], error: null }) });

describe("useBookingWindow", () => {
  it("raising or keeping the window saves straight away, without asking the server", async () => {
    const supabase = supabaseWith(5);
    const { result } = await renderHook(() => useBookingWindow(supabase as never, "s1", 30));

    expect(await act(() => result.current.check())).toBe("ok");
    await act(async () => result.current.setValue(90));
    expect(await act(() => result.current.check())).toBe("ok");
    expect(supabase.rpc).not.toHaveBeenCalled();
  });

  it("lowering with nothing beyond the new window saves straight away", async () => {
    const supabase = supabaseWith(0);
    const { result } = await renderHook(() => useBookingWindow(supabase as never, "s1", 30));

    await act(async () => result.current.setValue(7));
    expect(await act(() => result.current.check())).toBe("ok");
    expect(supabase.rpc).toHaveBeenCalledWith("count_appointments_beyond_window", { p_shop_id: "s1", p_window_days: 7 });
    expect(result.current.warning).toBeNull();
  });

  it("lowering with appointments beyond it asks first, with the count, the cut-off day and the new days", async () => {
    const supabase = supabaseWith(3);
    const { result } = await renderHook(() => useBookingWindow(supabase as never, "s1", 30));

    await act(async () => result.current.setValue(7));
    expect(await act(() => result.current.check())).toBe("warn");
    expect(result.current.warning).toEqual({ count: 3, cutoff: "2026-12-06", days: 7 });
    await act(async () => result.current.dismiss());
    expect(result.current.warning).toBeNull();
    expect(result.current.value).toBe(7);
  });

  it("reset goes back to the saved value (what 'Voltar' does)", async () => {
    const { result } = await renderHook(() => useBookingWindow(supabaseWith(2) as never, "s1", 30));

    await act(async () => result.current.setValue(7));
    await act(async () => result.current.reset());
    expect(result.current.value).toBe(30);
    expect(result.current.warning).toBeNull();
  });

  it("an invalid number blocks saving", async () => {
    const { result } = await renderHook(() => useBookingWindow(supabaseWith(0) as never, "s1", 30));

    await act(async () => result.current.setValue(null));
    expect(await act(() => result.current.check())).toBe("invalid");
  });

  it("a failing count blocks saving and reports the error", async () => {
    const supabase = { rpc: jest.fn().mockResolvedValue({ data: null, error: { code: "42501" } }) };
    const { result } = await renderHook(() => useBookingWindow(supabase as never, "s1", 30));

    await act(async () => result.current.setValue(7));
    await expect(act(() => result.current.check())).rejects.toBeDefined();
  });

  it("follows the saved value when the shop reloads", async () => {
    const { rerender, result } = await renderHook(({ saved }: { saved: number }) => useBookingWindow(supabaseWith(0) as never, "s1", saved), { initialProps: { saved: 30 } });

    await rerender({ saved: 7 });
    expect(result.current.value).toBe(7);
  });
});
