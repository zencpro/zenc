import { bookAppointment } from "../../src/features/appointments/api";
import { rescheduleAppointment } from "../../src/features/appointments/lifecycle";
import { setAppointmentPrice } from "../../src/features/appointments/price-on-request";
import { bookPackageItem, sellPackage } from "../../src/features/packages/api";
import { resolveRecurrenceConflict } from "../../src/features/recurrence/api";
import { createRecurrenceForCustomer } from "../../src/features/recurrence/requests-api";
import { checkStaffBooking, listStaffDaySlots } from "../../src/features/availability/staff-api";
import { BookingConfirmationError, toDomainError } from "../../src/lib/errors/domain-errors";

const row = { id: "a1", shop_id: "s", professional_id: "p", customer_id: "c", professional_service_id: "ps", service_id: "sv", starts_at: "2099-01-05T12:00:00Z", ends_at: "2099-01-05T12:30:00Z", occupied_until: "2099-01-05T12:30:00Z", status: "scheduled", source: "owner", notes: null, service_name_snapshot: "Cut", service_duration_minutes_snapshot: 30, service_price_cents_snapshot: 5000, professional_buffer_minutes_snapshot: 0, created_at: "x", updated_at: "x" };
const client = (data: unknown = [row]) => {
  const rpc = jest.fn().mockResolvedValue({ data, error: null });

  return { rpc, supabase: { rpc } as never };
};

describe("the staff override reaches every staff RPC, and only when it was confirmed", () => {
  it("book_appointment", async () => {
    const plain = client();
    await bookAppointment(plain.supabase, { customerId: "c", professionalServiceId: "ps", source: "owner", startsAt: "2099-01-05T12:00:00Z" });
    expect(plain.rpc.mock.calls[0][1]).not.toHaveProperty("target_override");

    const confirmed = client();
    await bookAppointment(confirmed.supabase, { customerId: "c", override: true, professionalServiceId: "ps", source: "owner", startsAt: "2099-01-05T12:00:00Z" });
    expect(confirmed.rpc.mock.calls[0][1]).toMatchObject({ target_override: true });
  });

  it("reschedule_appointment", async () => {
    const confirmed = client();
    await rescheduleAppointment(confirmed.supabase, "a1", "2099-01-05T12:00:00Z", true);
    expect(confirmed.rpc).toHaveBeenCalledWith("reschedule_appointment", { appointment_id: "a1", new_starts_at: "2099-01-05T12:00:00Z", target_override: true });

    const plain = client();
    await rescheduleAppointment(plain.supabase, "a1", "2099-01-05T12:00:00Z");
    expect(plain.rpc.mock.calls[0][1]).not.toHaveProperty("target_override");
  });

  it("set_appointment_price, sell_package, book_package_item, create_recurrence_for_customer, resolve_recurrence_conflict", async () => {
    const price = client();
    await setAppointmentPrice(price.supabase, { appointmentId: "a1", durationMinutes: 60, override: true, priceCents: 7000 });
    expect(price.rpc.mock.calls[0][1]).toMatchObject({ target_override: true });

    const sale = client([{ id: "cp", items: [], appointments: [] }]);
    await sellPackage(sale.supabase as never, { customerId: "c", override: true, packageId: "pk", professionalServiceId: "ps", startsAt: "2099-01-05T12:00:00Z" });
    expect(sale.rpc.mock.calls[0][1]).toMatchObject({ target_override: true });

    const item = client();
    await bookPackageItem(item.supabase as never, { customerPackageId: "cp", override: true, professionalServiceId: "ps", startsAt: "2099-01-05T12:00:00Z" });
    expect(item.rpc.mock.calls[0][1]).toMatchObject({ target_override: true });

    const plan = client();
    await createRecurrenceForCustomer(plan.supabase as never, { customerId: "c", override: true, professionalServiceId: "ps", startDate: "2099-01-05", startTime: "07:35", weeks: 1 });
    expect(plan.rpc.mock.calls[0][1]).toMatchObject({ target_override: true });

    const conflict = client(null);
    await resolveRecurrenceConflict(conflict.supabase as never, { id: "cf", override: true, startsAt: "2099-01-05T12:00:00Z" });
    expect(conflict.rpc.mock.calls[0][1]).toMatchObject({ target_override: true });

    const noOverride = client(null);
    await resolveRecurrenceConflict(noOverride.supabase as never, { id: "cf", startsAt: null });
    expect(noOverride.rpc.mock.calls[0][1]).not.toHaveProperty("target_override");
  });
});

describe("BOOKING_NEEDS_CONFIRMATION", () => {
  it("carries the reasons the server sent", () => {
    const error = toDomainError({ code: "P0065", details: "occupied,outside_hours", message: "BOOKING_NEEDS_CONFIRMATION" });

    expect(error).toBeInstanceOf(BookingConfirmationError);
    expect(error.code).toBe("BOOKING_NEEDS_CONFIRMATION");
    expect((error as BookingConfirmationError).reasons).toEqual(["occupied", "outside_hours"]);
  });

  it("survives the lifecycle wrapper", async () => {
    const rpc = jest.fn().mockResolvedValue({ data: null, error: { code: "P0065", details: "occupied", message: "BOOKING_NEEDS_CONFIRMATION" } });

    await expect(rescheduleAppointment({ rpc } as never, "a1", "2099-01-05T12:00:00Z")).rejects.toMatchObject({ code: "BOOKING_NEEDS_CONFIRMATION", reasons: ["occupied"] });
  });
});

describe("the staff reads", () => {
  it("listStaffDaySlots maps free and occupied rows", async () => {
    const { rpc, supabase } = client([
      { ends_at: "2099-01-05T12:30:00Z", local_date: "2099-01-05", local_time: "09:00:00", occupant_count: 0, occupant_first_name: null, occupied: false, starts_at: "2099-01-05T12:00:00Z", touches_at: "2099-01-05T12:30:00Z" },
      { ends_at: "2099-01-05T13:00:00Z", local_date: "2099-01-05", local_time: "09:30:00", occupant_count: 2, occupant_first_name: "Ana", occupied: true, starts_at: "2099-01-05T12:30:00Z", touches_at: null },
    ]);

    const slots = await listStaffDaySlots(supabase, { localDate: "2099-01-05", professionalId: "p", professionalServiceId: "ps" });

    expect(rpc).toHaveBeenCalledWith("list_staff_day_slots", { p_duration_minutes: null, target_date: "2099-01-05", target_professional_id: "p", target_professional_service_id: "ps" });
    expect(slots).toEqual([
      { endsAt: "2099-01-05T12:30:00Z", localDate: "2099-01-05", localTime: "09:00", occupantCount: 0, occupantFirstName: null, occupied: false, startsAt: "2099-01-05T12:00:00Z", touchesAt: "2099-01-05T12:30:00Z" },
      { endsAt: "2099-01-05T13:00:00Z", localDate: "2099-01-05", localTime: "09:30", occupantCount: 2, occupantFirstName: "Ana", occupied: true, startsAt: "2099-01-05T12:30:00Z", touchesAt: null },
    ]);
  });

  it("checkStaffBooking returns the reasons", async () => {
    const { rpc, supabase } = client(["occupied", "outside_hours"]);

    await expect(checkStaffBooking(supabase, { professionalId: "p", professionalServiceId: "ps", startsAt: "2099-01-05T10:35:00Z" })).resolves.toEqual(["occupied", "outside_hours"]);
    expect(rpc).toHaveBeenCalledWith("check_staff_booking", { p_duration_minutes: null, target_professional_id: "p", target_professional_service_id: "ps", target_starts_at: "2099-01-05T10:35:00Z" });
  });
});
