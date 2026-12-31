import type { ReactNode } from "react";
import type { CustomerNameMatch } from "../../customers/api";
import type { NewCustomer } from "../../customers/NewCustomerForm";
import type { ServiceCategory } from "../../services/categories";

// Shared with app/(customer)/(tabs)/book/review.tsx.
export const MAX_BOOKING_NOTES_LENGTH = 500;
export type StaffBookingStep = "customer" | "service" | "professional" | "date" | "time" | "review";
export type StaffBookingView = StaffBookingStep | "category";

export type StaffBookingOption = {
  baseDurationMinutes: number; // Owner service step uses base values; pro equals durationMinutes.
  basePriceCents: number | null;
  basePriceOnRequest: boolean;
  durationMinutes: number;     // Effective duration (with override if set).
  priceCents: number | null;   // Effective price (null when priceOnRequest).
  priceOnRequest: boolean;
  professionalId: string;
  professionalName: string;
  professionalServiceId: string;
  serviceId: string;
  serviceName: string;
};

export type PresetCustomerState = {
  customer: { fullName: string; id: string } | null;
  error: unknown;
  isLoading: boolean;
  notFound: boolean;
};

export type StaffBookingTestIDs = {
  assignServices: string;
  changeTime: string;
  confirm: string;
  continueDate: string;
  continueTime: string;
  error: string;
  loading: string;
  notes: string;
  otherTime: string;
  picker: { add: string; back: string; form: string; list: string; search: string };
  presetNotFound: string;
  pricePrefix: string;
  professionals: string;
  retry: string;
  services: string;
  summary: string;
};

export const STAFF_BOOK_TEST_IDS: Record<"owner" | "professional", StaffBookingTestIDs> = {
  owner: {
    assignServices: "owner-assign-services",
    changeTime: "owner-change-time",
    confirm: "owner-form-create",
    continueDate: "owner-continue",
    continueTime: "owner-continue",
    error: "owner-book-error",
    loading: "appointment-form-loading",
    notes: "owner-form-notes",
    otherTime: "owner-other-time",
    picker: { add: "owner-new-customer", back: "owner-new-customer-back", form: "owner-new-customer", list: "owner-customer-list", search: "owner-customer-search" },
    presetNotFound: "appointment-customer-not-found",
    pricePrefix: "owner-form",
    professionals: "owner-professional-list",
    retry: "appointment-form-retry",
    services: "owner-service-list",
    summary: "owner-summary",
  },
  professional: {
    assignServices: "professional-assign-services",
    changeTime: "professional-book-change-time",
    confirm: "professional-book-confirm",
    continueDate: "professional-book-continue-date",
    continueTime: "professional-book-continue-time",
    error: "professional-book-error",
    loading: "professional-book-loading",
    notes: "professional-book-notes",
    otherTime: "professional-book-other-time",
    picker: { add: "professional-book-new-customer", back: "professional-book-new-customer-back", form: "professional-book", list: "professional-book-customers", search: "professional-book-search" },
    presetNotFound: "professional-book-customer-not-found",
    pricePrefix: "professional-book",
    professionals: "professional-book-professionals",
    retry: "professional-book-retry",
    services: "professional-book-services",
    summary: "professional-book-summary",
  },
};

export type StaffBookingAdapter = {
  agendaPath: "/agenda" | "/my-agenda";
  book: (input: {
    agreedPriceCents?: number;
    customerId: string;
    durationMinutes?: number | null;
    notes: string | null;
    override: boolean;
    professionalServiceId: string;
    startsAt: string;
  }) => Promise<unknown>;
  categories: ServiceCategory[]; // Passed by adapter because pro shopId is null for CustomerPicker.
  choices: StaffBookingOption[];
  createCustomer: (input: NewCustomer) => Promise<{ id: string; name: string }>;
  emptyState: ReactNode | null;
  extraInvalidationKeys: readonly (readonly string[])[];
  findCustomersByName: (name: string) => Promise<CustomerNameMatch[]>;
  hasProfessionalStep: boolean;
  isLoading: boolean;
  loadError: unknown;
  loadingCategories: boolean;
  noShop: boolean;
  onRetry: () => void;
  presetCustomer: PresetCustomerState;
  shopId: string | null | undefined;
  testPrefix: "owner" | "professional";
};
