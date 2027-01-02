import { readJustTimedOut } from "../supabase/read-timeout";

export type DomainErrorCode =
  | "SLOT_UNAVAILABLE"
  | "DAILY_BOOKING_LIMIT"
  | "BOOKING_FORBIDDEN"
  | "SERVICE_UNAVAILABLE"
  | "PROFESSIONAL_UNAVAILABLE"
  | "CUSTOMER_UNAVAILABLE"
  | "SCHEDULE_UNAVAILABLE"
  | "INVALID_BOOKING_START"
  | "APPOINTMENT_FORBIDDEN"
  | "APPOINTMENT_LIFECYCLE_LOCKED"
  | "APPOINTMENT_NOT_FOUND"
  | "APPOINTMENT_STATUS_INVALID"
  | "AGENDA_INVALID_RANGE"
  | "RECURRENCE_INVALID"
  | "RECURRENCE_REQUEST_FAILED"
  | "RECURRENCE_REQUEST_NOT_PENDING"
  | "RECURRENCE_PRICE_INVALID"
  | "RECURRENCE_PLAN_DUPLICATE"
  | "RECURRENCE_PLAN_NAME_REQUIRED"
  | "RECURRENCE_CONFLICT_RESOLVED"
  | "RECURRENCE_SERIES_NOT_ENDED"
  | "RECURRENCE_CANCEL_NOT_ALLOWED"
  | "RECURRENCE_CANCEL_NOT_REQUESTED"
  | "OWNER_AGENDA_REQUEST_FAILED"
  | "OWNER_STATUS_REQUEST_FAILED"
  | "APPOINTMENT_REQUEST_FAILED"
  | "BOOKING_REQUEST_FAILED"
  | "PROFILE_INVALID"
  | "PHONE_TAKEN"
  | "ACCOUNT_OWNED"
  | "LINK_UNCONFIRMED"
  | "PHONE_CHANGE_LIMIT"
  | "ACCOUNT_DELETION_BLOCKED"
  | "ACCOUNT_REQUEST_FAILED"
  | "SESSION_ENDED"
  | "PROFESSIONAL_NOT_LINKED"
  | "PROFESSIONAL_INVITE_CONFLICT"
  | "COMPENSATION_INVALID"
  | "EARNINGS_INVALID_RANGE"
  | "PROFESSIONAL_INVITE_FAILED"
  | "PROFESSIONAL_INVITE_RATE_LIMITED"
  | "PROFESSIONAL_REQUEST_FAILED"
  | "SHOP_HOURS_INVALID"
  | "CUSTOMER_NAME_REQUIRED"
  | "CUSTOMER_EMAIL_INVALID"
  | "SERVICE_STANDARD_LOCKED"
  | "CUSTOMER_NOTE_INVALID"
  | "RENT_PAYMENT_INVALID"
  | "PAYOUT_INVALID"
  | "PAYOUT_SCHEDULE_INVALID"
  | "REPORT_FORBIDDEN"
  | "SHOP_SLUG_INVALID"
  | "SHOP_OWNER_INVALID"
  | "LEGAL_CONSENT_INVALID"
  | "SHOP_NOT_READY"
  | "SHOP_SETUP_INCOMPLETE"
  | "PACKAGE_INVALID"
  | "PACKAGE_NOT_AVAILABLE"
  | "PACKAGE_ITEM_EXHAUSTED"
  | "PACKAGE_EXPIRED"
  | "PACKAGE_FORBIDDEN"
  | "PACKAGE_REQUEST_DUPLICATE"
  | "BOOKING_WINDOW_CLOSED"
  | "SELF_BOOKING_NOT_ALLOWED"
  | "SELF_BOOKING_OFF"
  | "TEAM_OTHER_BUSINESS"
  | "TEAM_ALREADY_MEMBER"
  | "TEAM_INVITE_INVALID"
  | "TEAM_INVITE_RATE_LIMITED"
  | "TEAM_LAST_PARTNER"
  | "APPOINTMENT_PRICE_REQUIRED"
  | "APPOINTMENT_DURATION_UNAVAILABLE"
  | "SERVICE_PRICE_LOCKED"
  | "BOOKING_NEEDS_CONFIRMATION"
  | "LOOKUP_REQUIRED"
  | "CUSTOMER_PHONE_IN_USE"
  | "PHONE_ZENC_ACCOUNT";

export class DomainError extends Error {
  constructor(
    public readonly code: DomainErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "DomainError";
  }
}

// The staff booking is not free (occupied, outside the hours, a closed day, a block): the person in charge may confirm it. `reasons` come from the
// server (DETAIL of P0065), in the order occupied, blocked, closed_day, outside_hours.
export class BookingConfirmationError extends DomainError {
  constructor(public readonly reasons: string[]) {
    super("BOOKING_NEEDS_CONFIRMATION", "This time needs your confirmation.");
    this.name = "BookingConfirmationError";
  }
}

export class PhoneOwnerError extends DomainError {
  constructor(
    code: "CUSTOMER_PHONE_IN_USE" | "PHONE_ZENC_ACCOUNT",
    public readonly ownerName: string | null,
    message: string,
  ) {
    super(code, message);
    this.name = "PhoneOwnerError";
  }
}

const PHONE_REFUSAL_CODES = new Set<string>(["CUSTOMER_PHONE_IN_USE", "PHONE_ZENC_ACCOUNT"]);

export function isPhoneRefusal(error: unknown): boolean {
  const code = (error as { code?: unknown } | null)?.code;

  return typeof code === "string" && PHONE_REFUSAL_CODES.has(code);
}

// One more try for a bad connection (React Query's default of three kept a screen without internet waiting; the screen offers to try again), none
// when the server left a read without an answer or already said no such customer.
export function retryQuery(failures: number, error: unknown): boolean {
  return failures < 1 && !readJustTimedOut() && !(error instanceof DomainError && error.code === "CUSTOMER_UNAVAILABLE");
}

export function toDomainError(error: { code?: string; details?: string | null; message?: string }): DomainError {
  switch (error.code) {
    case "P0065":
      return new BookingConfirmationError((error.details ?? "").split(",").map((reason) => reason.trim()).filter(Boolean));
    case "P0001":
    case "23P01":
      return new DomainError("SLOT_UNAVAILABLE", "That time is no longer available.");
    case "P0002":
      return new DomainError(
        "DAILY_BOOKING_LIMIT",
        "You already have an appointment on this local shop date.",
      );
    case "P0003":
    case "P0008":
    case "42501":
      return new DomainError("BOOKING_FORBIDDEN", "You cannot create this appointment.");
    case "P0004":
      return new DomainError("SERVICE_UNAVAILABLE", "That service is no longer available.");
    case "P0005":
      return new DomainError("PROFESSIONAL_UNAVAILABLE", "That professional is no longer available.");
    case "P0006":
      return new DomainError("SCHEDULE_UNAVAILABLE", "That time is outside the schedule.");
    case "P0007":
      return new DomainError("CUSTOMER_UNAVAILABLE", "That customer is no longer available.");
    case "P0009":
      return new DomainError("INVALID_BOOKING_START", "Choose a future available time.");
    case "P0010":
      return new DomainError(
        "APPOINTMENT_FORBIDDEN",
        "You cannot change this appointment.",
      );
    case "P0011":
      return new DomainError(
        "APPOINTMENT_LIFECYCLE_LOCKED",
        "Appointments can only be changed at least 90 minutes before they start.",
      );
    case "P0012":
      return new DomainError(
        "APPOINTMENT_NOT_FOUND",
        "That appointment is no longer available to change.",
      );
    case "P0013":
      return new DomainError(
        "APPOINTMENT_STATUS_INVALID",
        "That appointment cannot move to the requested status.",
      );
    case "P0014":
      return new DomainError("AGENDA_INVALID_RANGE", "Choose a valid agenda range.");
    case "P0015":
      return new DomainError("RECURRENCE_INVALID", "Choose a valid recurrence rule and 90-day window.");
    case "P0031":
      return new DomainError("RECURRENCE_REQUEST_NOT_PENDING", "This request was already answered.");
    case "P0032":
      return new DomainError("RECURRENCE_PRICE_INVALID", "Enter a valid recurrence price.");
    case "P0038":
      return new DomainError("RECURRENCE_CANCEL_NOT_REQUESTED", "No cancellation was requested.");
    case "P0037":
      return new DomainError("RECURRENCE_CANCEL_NOT_ALLOWED", "You cannot request the cancellation of this plan.");
    case "P0036":
      return new DomainError("RECURRENCE_SERIES_NOT_ENDED", "This plan is not ended.");
    case "P0035":
      return new DomainError("RECURRENCE_CONFLICT_RESOLVED", "This conflict was already resolved.");
    case "P0034":
      return new DomainError("RECURRENCE_PLAN_NAME_REQUIRED", "Give the plan a title.");
    case "P0033":
      return new DomainError("RECURRENCE_PLAN_DUPLICATE", "There is already an active plan for this service and periodicity.");
    case "P0017":
      return new DomainError("PROFILE_INVALID", "Enter your name and a valid phone number.");
    case "P0018":
      return new DomainError(
        "ACCOUNT_DELETION_BLOCKED",
        "Cancel your upcoming appointments (or contact the shop about your recurring schedule) before deleting your account.",
      );
    case "P0019":
      return new DomainError("PROFESSIONAL_NOT_LINKED", "This account is not linked to an active professional.");
    case "P0020":
      return new DomainError("PROFESSIONAL_INVITE_CONFLICT", "This professional already has an account or the email is in use.");
    case "P0021":
      return new DomainError("COMPENSATION_INVALID", "Enter a valid commission or chair rental.");
    case "P0022":
      return new DomainError("EARNINGS_INVALID_RANGE", "Choose a period of up to 92 days.");
    case "P0023":
      return new DomainError("SHOP_HOURS_INVALID", "Check the opening hours and breaks.");
    case "P0024":
      return new DomainError("CUSTOMER_NAME_REQUIRED", "Enter the customer's name.");
    case "P0025":
      return new DomainError("CUSTOMER_EMAIL_INVALID", "Enter a valid email or leave it blank.");
    case "P0026":
      return new DomainError("SERVICE_STANDARD_LOCKED", "This service is standard and cannot be turned off.");
    case "P0028":
      return new DomainError("CUSTOMER_NOTE_INVALID", "The note must have up to 500 characters.");
    case "P0030":
      return new DomainError("RENT_PAYMENT_INVALID", "Enter a valid payment for a chair-rental professional.");
    case "P0039":
      return new DomainError("PAYOUT_SCHEDULE_INVALID", "Check the payout schedule and days.");
    case "P0040":
      return new DomainError("PAYOUT_INVALID", "Enter a valid payout for a commission professional.");
    case "P0041":
      return new DomainError("SHOP_SLUG_INVALID", "That business link is taken or not allowed.");
    case "P0042":
      return new DomainError("SHOP_OWNER_INVALID", "This account cannot own a new business.");
    case "P0044":
      return new DomainError("SHOP_NOT_READY", "This business is not open for bookings yet.");
    case "P0045":
      return new DomainError("SHOP_SETUP_INCOMPLETE", "Finish the required steps before opening your agenda.");
    case "P0046":
      return new DomainError("LEGAL_CONSENT_INVALID", "We could not record your acceptance. Please try again.");
    case "P0047":
      return new DomainError("PACKAGE_INVALID", "Check the package name, price, validity and services.");
    case "P0048":
      return new DomainError("PACKAGE_NOT_AVAILABLE", "This package is not available.");
    case "P0049":
      return new DomainError("PACKAGE_ITEM_EXHAUSTED", "There are no more services of this kind left in the package.");
    case "P0050":
      return new DomainError("PACKAGE_EXPIRED", "The package is not valid for that date.");
    case "P0051":
      return new DomainError("PACKAGE_FORBIDDEN", "Only the business owner can do this.");
    case "P0052":
      return new DomainError("PACKAGE_REQUEST_DUPLICATE", "You already requested this package.");
    case "P0054":
      return new DomainError("APPOINTMENT_PRICE_REQUIRED", "Set the agreed price first.");
    case "P0055":
      return new DomainError("APPOINTMENT_DURATION_UNAVAILABLE", "That length does not fit the agenda.");
    case "P0056":
      return new DomainError("SERVICE_PRICE_LOCKED", "This service is in a plan or package and cannot have its price on request.");
    case "P0053":
      return new DomainError("BOOKING_WINDOW_CLOSED", "This date is not open for booking yet.");
    case "P0073":
      return new DomainError("SELF_BOOKING_NOT_ALLOWED", "Nobody books with themself.");
    case "P0057":
      return new DomainError("SELF_BOOKING_OFF", "The business makes the bookings.");
    case "P0060":
      return new DomainError("TEAM_OTHER_BUSINESS", "This person already belongs to another business.");
    case "P0066":
      return new DomainError("PHONE_TAKEN", "That number is already on another account.");
    case "P0067":
      return new DomainError("ACCOUNT_OWNED", "The customer changes this on their Zenc account.");
    case "P0068":
      return new DomainError("LINK_UNCONFIRMED", "The business booked this. Talk to them to change it.");
    case "P0069":
      return new DomainError("PHONE_CHANGE_LIMIT", "Phone change limit reached.");
    case "P0070":
      return new DomainError("LOOKUP_REQUIRED", "Search the number before saving.");
    case "P0071":
      return new PhoneOwnerError("CUSTOMER_PHONE_IN_USE", error.details?.trim() || null, "This number already belongs to another customer of this business.");
    case "P0072":
      return new PhoneOwnerError("PHONE_ZENC_ACCOUNT", error.details?.trim() || null, "This number belongs to a Zenc account.");
    case "23505":
      if (error.message?.includes("customers_shop_phone_key")) {
        return new PhoneOwnerError("CUSTOMER_PHONE_IN_USE", null, "This number already belongs to another customer of this business.");
      }
      return new DomainError("BOOKING_REQUEST_FAILED", "Unable to create the appointment.");
    case "P0061":
      return new DomainError("TEAM_ALREADY_MEMBER", "This person is already on the team.");
    case "P0062":
      return new DomainError("TEAM_INVITE_INVALID", "This invite is no longer valid.");
    case "P0063":
      return new DomainError("TEAM_INVITE_RATE_LIMITED", "Too many invites right now.");
    case "P0064":
      return new DomainError("TEAM_LAST_PARTNER", "The business needs at least one partner.");
    case "P0029":
      return new DomainError("REPORT_FORBIDDEN", "Only the business owner can see this report.");
    default:
      return new DomainError("BOOKING_REQUEST_FAILED", "Unable to create the appointment.");
  }
}
