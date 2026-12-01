import { bookAppointment, toAppointment } from "../../src/features/appointments/api";
import { listMyProfessionalAgenda } from "../../src/features/appointments/professional-agenda";
import { listOwnerAgenda } from "../../src/features/appointments/agenda-query";
import { bookAsProfessional } from "../../src/features/appointments/professional-booking";
import { awaitingPrice, priceOnRequestWhatsappUrl, setAppointmentPrice } from "../../src/features/appointments/price-on-request";
import i18n from "../../src/i18n";
import { en } from "../../src/i18n/locales/en";
import { es } from "../../src/i18n/locales/es";
import { pt } from "../../src/i18n/locales/pt";
import { toDomainError } from "../../src/lib/errors/domain-errors";

const row = {
  created_at: "2026-12-01T10:00:00Z", customer_id: "c1", ends_at: "2026-12-03T14:00:00Z", id: "a1", notes: null, occupied_until: "2026-12-03T14:00:00Z", price_on_request: true, professional_buffer_minutes_snapshot: 0,
  professional_id: "b1", professional_service_id: "ps1", service_duration_minutes_snapshot: 60, service_id: "s1", service_name_snapshot: "Tranças", service_price_cents_snapshot: null, shop_id: "shop1", source: "customer",
  starts_at: "2026-12-03T13:00:00Z", status: "scheduled", updated_at: "2026-12-01T10:00:00Z",
};

describe("appointments with a price on request", () => {
  it("maps the flag and a missing price", () => {
    expect(toAppointment(row as never)).toMatchObject({ priceOnRequest: true, servicePriceCentsSnapshot: null });
    expect(toAppointment({ ...row, price_on_request: undefined, service_price_cents_snapshot: 4000 } as never)).toMatchObject({ priceOnRequest: false, servicePriceCentsSnapshot: 4000 });
  });

  it("awaitingPrice is a price-on-request appointment without its price yet", () => {
    expect(awaitingPrice({ priceOnRequest: true, servicePriceCentsSnapshot: null })).toBe(true);
    expect(awaitingPrice({ priceOnRequest: true, servicePriceCentsSnapshot: 8000 })).toBe(false);
    expect(awaitingPrice({ priceOnRequest: false, servicePriceCentsSnapshot: 4000 })).toBe(false);
  });

  it("both agendas carry the flag", async () => {
    const owner = await listOwnerAgenda({ rpc: jest.fn().mockResolvedValue({ data: [{ ...row, customer_name: "Ana", professional_name: "Bia" }], error: null }) } as never, { limit: 10, offset: 0, rangeEnd: "2026-12-04", rangeStart: "2026-12-03", shopId: "shop1" });
    const pro = await listMyProfessionalAgenda({ rpc: jest.fn().mockResolvedValue({ data: [{ ...row, customer_name: "Ana", professional_name: "Bia" }], error: null }) } as never, { limit: 10, offset: 0, rangeEnd: "2026-12-04", rangeStart: "2026-12-03" });

    expect(owner[0]).toMatchObject({ priceOnRequest: true, servicePriceCentsSnapshot: null });
    expect(pro[0]).toMatchObject({ priceOnRequest: true, servicePriceCentsSnapshot: null });
  });
});

describe("booking with an agreed price", () => {
  it("the owner's call sends the price and duration only when given", async () => {
    const rpc = jest.fn().mockResolvedValue({ data: [row], error: null });

    await bookAppointment({ rpc } as never, { customerId: "c1", notes: null, professionalServiceId: "ps1", source: "owner", startsAt: "x" });
    expect(rpc).toHaveBeenLastCalledWith("book_appointment", { customer_id: "c1", notes: null, professional_service_id: "ps1", source: "owner", starts_at: "x" });
    await bookAppointment({ rpc } as never, { agreedPriceCents: 7000, customerId: "c1", durationMinutes: 90, notes: null, professionalServiceId: "ps1", source: "owner", startsAt: "x" });
    expect(rpc).toHaveBeenLastCalledWith("book_appointment", expect.objectContaining({ target_duration_minutes: 90, target_price_cents: 7000 }));
  });

  it("the professional's calls (existing and new customer) send them too", async () => {
    const rpc = jest.fn().mockResolvedValue({ data: [row], error: null });

    await bookAsProfessional({ rpc } as never, { agreedPriceCents: 7000, customer: { id: "c1" }, durationMinutes: 90, professionalServiceId: "ps1", startsAt: "x" });
    expect(rpc).toHaveBeenLastCalledWith("book_appointment", expect.objectContaining({ target_duration_minutes: 90, target_price_cents: 7000 }));
    await bookAsProfessional({ rpc } as never, { agreedPriceCents: 7000, customer: { name: "Ana" }, durationMinutes: 90, professionalServiceId: "ps1", startsAt: "x" });
    expect(rpc).toHaveBeenLastCalledWith("professional_book_new_customer", expect.objectContaining({ target_duration_minutes: 90, target_price_cents: 7000 }));
  });
});

describe("setAppointmentPrice", () => {
  it("calls the function and maps the row", async () => {
    const rpc = jest.fn().mockResolvedValue({ data: [{ ...row, service_price_cents_snapshot: 8000, status: "confirmed" }], error: null });

    expect(await setAppointmentPrice({ rpc } as never, { appointmentId: "a1", confirm: true, durationMinutes: 90, priceCents: 8000 })).toMatchObject({ servicePriceCentsSnapshot: 8000, status: "confirmed" });
    expect(rpc).toHaveBeenCalledWith("set_appointment_price", { target_appointment_id: "a1", target_confirm: true, target_duration_minutes: 90, target_price_cents: 8000 });
    await setAppointmentPrice({ rpc } as never, { appointmentId: "a1", priceCents: 9000 });
    expect(rpc).toHaveBeenLastCalledWith("set_appointment_price", { target_appointment_id: "a1", target_confirm: false, target_duration_minutes: null, target_price_cents: 9000 });
  });

  it.each([["P0054", "APPOINTMENT_PRICE_REQUIRED"], ["P0055", "APPOINTMENT_DURATION_UNAVAILABLE"], ["P0056", "SERVICE_PRICE_LOCKED"]])("%s maps to %s, with copy in pt, en and es", async (sqlstate, code) => {
    expect(toDomainError({ code: sqlstate }).code).toBe(code);
    for (const resource of [pt, en, es]) expect((resource.errors.codes as Record<string, string>)[code]).toEqual(expect.any(String));
    await expect(setAppointmentPrice({ rpc: jest.fn().mockResolvedValue({ data: null, error: { code: sqlstate } }) } as never, { appointmentId: "a1", priceCents: 1 })).rejects.toMatchObject({ code });
  });
});

describe("the WhatsApp message", () => {
  beforeAll(async () => i18n.changeLanguage("pt"));

  it("is pre-filled with name, business, service, day and time, and URL-encoded", () => {
    const url = priceOnRequestWhatsappUrl(i18n.t, { business: "Studio Zenc", customerName: "Ana", date: "03/12/2026", phone: "(11) 98888-7777", service: "Tranças", time: "10:00" });

    expect(url).toContain("https://wa.me/5511988887777?text=");
    expect(decodeURIComponent(url ?? "")).toContain("Olá, Ana! Aqui é do Studio Zenc, sobre seu agendamento de Tranças em 03/12/2026 às 10:00. Vamos continuar com sua avaliação? Seu horário fica guardado, aguardando confirmação.");
  });

  it("is null without a phone", () => {
    expect(priceOnRequestWhatsappUrl(i18n.t, { business: "B", customerName: "A", date: "d", phone: null, service: "s", time: "t" })).toBeNull();
  });
});
