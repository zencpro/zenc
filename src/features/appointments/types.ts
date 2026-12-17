export type AppointmentSource = "customer" | "owner" | "recurrence" | "professional";

export type BookingInput = {
  // Price on request, booked by the business: the agreed price (required there) and, optionally, another duration.
  agreedPriceCents?: number | null;
  durationMinutes?: number | null;
  professionalServiceId: string;
  customerId: string;
  notes?: string | null;
  // The staff confirmed an occupied / off-hours / closed / blocked time (BOOKING_NEEDS_CONFIRMATION): book it anyway.
  override?: boolean;
  source: AppointmentSource;
  startsAt: string;
};

export type AppointmentRow = {
  customer_package_item_id?: string | null;
  professional_buffer_minutes_snapshot: number;
  professional_id: string;
  professional_service_id: string;
  created_at: string;
  customer_id: string;
  ends_at: string;
  id: string;
  notes: string | null;
  occupied_until: string;
  service_duration_minutes_snapshot: number;
  service_id: string;
  service_name_snapshot: string;
  price_on_request?: boolean;
  service_price_cents_snapshot: number | null;
  shop_id: string;
  source: AppointmentSource;
  starts_at: string;
  status: "scheduled" | "confirmed" | "completed" | "cancelled" | "no_show";
  updated_at: string;
};

export type Appointment = {
  // Set for an appointment that belongs to a sold package.
  customerPackageItemId: string | null;
  professionalBufferMinutesSnapshot: number;
  professionalId: string;
  professionalServiceId: string;
  createdAt: string;
  customerId: string;
  endsAt: string;
  id: string;
  notes: string | null;
  occupiedUntil: string;
  serviceDurationMinutesSnapshot: number;
  serviceId: string;
  serviceNameSnapshot: string;
  // A price on request has no price until the business agrees it with the customer.
  priceOnRequest: boolean;
  servicePriceCentsSnapshot: number | null;
  shopId: string;
  source: AppointmentSource;
  startsAt: string;
  status: AppointmentRow["status"];
  updatedAt: string;
};
