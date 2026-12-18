import { getShopBySlug, updateShopBooking, updateShopProfile } from "../../src/features/shops/api";
import { EMPTY_ADDRESS } from "../../src/features/shops/address";

const reader = (row: Record<string, unknown>) => {
  const select = jest.fn(() => ({ eq: () => ({ limit: () => Promise.resolve({ data: [row], error: null }) }) }));

  return { select, supabase: { from: () => ({ select }) } };
};
const writer = () => {
  const eq = jest.fn().mockResolvedValue({ error: null });
  const update = jest.fn(() => ({ eq }));

  return { supabase: { from: () => ({ update }) }, update };
};

describe("shop profile API", () => {
  it("reads the profile with the shop", async () => {
    const { select, supabase } = reader({ categories: ["nails"], cover_path: "s1/cover-1.jpg", cover_thumb_path: "s1/cover-thumb-1.jpg", description: "Hi", hub_visible: false, id: "s1", logo_path: null, name: "A", setup_completed_at: null });

    await expect(getShopBySlug(supabase as never, "a")).resolves.toMatchObject({ categories: ["nails"], coverPath: "s1/cover-1.jpg", coverThumbPath: "s1/cover-thumb-1.jpg", description: "Hi", hubVisible: false, logoPath: null, ready: false });
    for (const column of ["description", "categories", "cover_path", "cover_thumb_path", "logo_path", "hub_visible"]) expect((select.mock.calls as unknown as string[][])[0][0]).toContain(column);
  });

  it("a row without the new columns reads as an empty, visible profile", async () => {
    const { supabase } = reader({ id: "s1", name: "A" });

    await expect(getShopBySlug(supabase as never, "a")).resolves.toMatchObject({ categories: [], coverPath: null, description: null, hubVisible: true, logoPath: null });
  });

  it("saves the profile: name, description, categories, the switch, address and contacts, nothing about booking", async () => {
    const { supabase, update } = writer();

    await updateShopProfile(supabase as never, "s1", { address: { ...EMPTY_ADDRESS, cep: "01310-100", street: "Rua A" }, categories: ["barber"], description: "  ", hubVisible: true, name: " Nome ", phone: "", whatsapp: "11999990000" });

    const sent = (update.mock.calls as unknown as Array<[Record<string, unknown>]>)[0][0];

    expect(sent).toMatchObject({ address_cep: "01310100", address_street: "Rua A", categories: ["barber"], description: null, hub_visible: true, name: "Nome", phone: null, whatsapp: "11999990000" });
    expect(sent).not.toHaveProperty("booking_window_days");
    expect(sent).not.toHaveProperty("self_booking_enabled");
    expect(sent).not.toHaveProperty("slug");
  });

  it("saves the booking settings alone", async () => {
    const { supabase, update } = writer();

    await updateShopBooking(supabase as never, "s1", { bookingWindowDays: 60, selfBooking: false });

    expect(update).toHaveBeenCalledWith({ booking_window_days: 60, self_booking_enabled: false });
  });
});
