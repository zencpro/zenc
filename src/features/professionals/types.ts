import type { PayoutSchedule, PayoutScheduleConfig } from "../payouts/types";

export type PublicProfessional = {
  active: boolean;
  archivedAt: string | null;
  avatarUrl: string | null;
  id: string;
  name: string;
  shopId: string;
};

export type ProfessionalCompensation =
  | { commissionPercent: number; type: "commission" }
  | { amountCents: number; frequency: ChairRentalFrequency; type: "chair_rental" }
  // The schedule is the professional's payout schedule. commissionPercent (0 or more) is paid on top.
  | { amountCents: number; commissionPercent: number; config: PayoutScheduleConfig; type: "salary" };

export type ChairRentalFrequency = "weekly" | "monthly";

export type OwnerProfessional = PublicProfessional & {
  bio: string | null;
  compensation: ProfessionalCompensation;
  invitedAt: string | null;
  payout: { config: PayoutScheduleConfig; trackingStart: string | null };
  userId: string | null;
};

export type MyProfessionalProfile = {
  avatarUrl: string | null;
  bio: string | null;
  compensation: ProfessionalCompensation;
  id: string;
  name: string;
  shopId: string;
};

export type MyProfessionalService = {
  active: boolean;
  professionalServiceId: string;
  durationMinutes: number;
  // null: a price on request (agreed with each customer).
  priceCents: number | null;
  serviceId: string;
  serviceName: string;
};

export type MyServiceOption = {
  description: string | null;
  durationMinutes: number;
  enabled: boolean;
  isStandard: boolean;
  priceCents: number | null;
  serviceId: string;
  serviceName: string;
};

export type CompensationRow = {
  chair_rental_amount_cents?: number | null;
  chair_rental_frequency?: ChairRentalFrequency | null;
  commission_percent?: number | string | null;
  compensation_type?: "commission" | "chair_rental" | "salary";
  // The own profile has the period only, not the pay days.
  payout_day_1?: number | null;
  payout_day_2?: number | null;
  payout_schedule?: PayoutSchedule;
  salary_amount_cents?: number | null;
};

export type ProfessionalInput = {
  name: string;
  shopId: string;
  userId?: string | null;
};

export type PublicProfessionalRow = {
  active: boolean;
  archived_at: string | null;
  avatar_url?: string | null;
  id: string;
  name: string;
  shop_id: string;
};

export type OwnerProfessionalRow = PublicProfessionalRow &
  CompensationRow & {
    bio?: string | null;
    invited_at?: string | null;
    payout_tracking_start?: string | null;
    user_id: string | null;
  };
