import { countAppointmentsBeyondWindow, getShopBySlug, updateShopContact } from "../../src/features/shops/api";
import { en } from "../../src/i18n/locales/en";
import { es } from "../../src/i18n/locales/es";
import { pt } from "../../src/i18n/locales/pt";
import { toDomainError } from "../../src/lib/errors/domain-errors";

const shopRow = { id: "s1", name: "Zenc", slug: "zenc", phone: null, whatsapp: null, setup_completed_at: "2026-11-01T00:00:00Z" };
const fromRows = (rows: unknown[]) => ({ from: () => ({ select: () => ({ eq: () => ({ limit: () => Promise.resolve({ data: rows, error: null }) }) }) }) });

describe("shop booking window", () => {
  it("reads the window with the shop (30 when the column is missing)", async () => {
    expect((await getShopBySlug(fromRows([{ ...shopRow, booking_window_days: 90 }]) as never, "zenc"))?.bookingWindowDays).toBe(90);
    expect((await getShopBySlug(fromRows([shopRow]) as never, "zenc"))?.bookingWindowDays).toBe(30);
  });

  it("saves the window with the contact data when given", async () => {
    const eq = jest.fn().mockResolvedValue({ error: null });
    const update = jest.fn().mockReturnValue({ eq });
    const supabase = { from: () => ({ update }) };
    const address = { cep: "", city: "", cityIbge: "", complement: "", district: "", number: "", state: "", street: "" };

    await updateShopContact(supabase as never, "s1", { address, bookingWindowDays: 7, phone: "", whatsapp: "" });
    expect(update).toHaveBeenCalledWith(expect.objectContaining({ booking_window_days: 7 }));
    await updateShopContact(supabase as never, "s1", { address, phone: "", whatsapp: "" });
    expect(update.mock.calls[1][0]).not.toHaveProperty("booking_window_days");
  });

  it("counts the appointments beyond a lower window", async () => {
    const rpc = jest.fn().mockResolvedValue({ data: [{ cutoff: "2026-12-06", total: 3 }], error: null });

    expect(await countAppointmentsBeyondWindow({ rpc } as never, "s1", 7)).toEqual({ count: 3, cutoff: "2026-12-06" });
    expect(rpc).toHaveBeenCalledWith("count_appointments_beyond_window", { p_shop_id: "s1", p_window_days: 7 });
  });

  it("maps the failures", async () => {
    const rpc = jest.fn().mockResolvedValue({ data: null, error: { code: "42501" } });

    await expect(countAppointmentsBeyondWindow({ rpc } as never, "s1", 7)).rejects.toBeDefined();
  });

  it("P0053 maps to BOOKING_WINDOW_CLOSED, with copy in pt, en and es", () => {
    expect(toDomainError({ code: "P0053" }).code).toBe("BOOKING_WINDOW_CLOSED");
    for (const resource of [pt, en, es]) expect((resource.errors.codes as Record<string, string>).BOOKING_WINDOW_CLOSED).toEqual(expect.any(String));
  });
});
