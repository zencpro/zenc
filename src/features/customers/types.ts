export type Customer = {
  active: boolean;
  anonymizedAt?: string | null;
  archivedAt: string | null;
  // Set once the customer booked there or a visit was completed: name, e-mail and phone are then the account's.
  // The account\'s photo; only on confirmed records.
  avatarPath?: string;
  confirmedAt?: string | null;
  email: string | null;
  fullName: string;
  id: string;
  phone: string | null;
  shopId: string;
  userId: string | null;
};

export type CustomerInput = {
  email?: string | null;
  fullName: string;
  phone?: string | null;
  shopId: string;
  userId?: string | null;
};

export type CustomerRow = {
  active: boolean;
  anonymized_at?: string | null;
  archived_at: string | null;
  avatar_path?: string | null;
  confirmed_at?: string | null;
  email: string | null;
  full_name: string;
  id: string;
  phone: string | null;
  shop_id: string;
  user_id: string | null;
};
