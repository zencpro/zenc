import { z } from "zod";

import type { CustomerInput } from "./types";

const optionalTrimmedText = z
  .string()
  .trim()
  .min(1)
  .nullable()
  .optional();

const customerFields = {
  email: optionalTrimmedText.refine(
    (value) => value === null || value === undefined || z.email().safeParse(value).success,
    "Email must be valid.",
  ).refine((value) => !value || value.length <= 254, "Email must be at most 254 characters."),
  fullName: z.string().trim().min(1, "Full name is required.").max(100, "Full name must be at most 100 characters."),
  phone: optionalTrimmedText.refine((value) => !value || value.length <= 30, "Phone must be at most 30 characters."),
  shopId: z.string().guid("Shop id must be a UUID."),
  userId: z
    .string()
    .trim()
    .guid("User id must be a UUID.")
    .nullable()
    .optional(),
};

// A customer may be just a name (a walk-in): account, e-mail and phone are all optional.
const customerSchema = z.object({ ...customerFields });

const customerUpdateSchema = z
  .object({
    email: customerFields.email,
    fullName: customerFields.fullName,
    phone: customerFields.phone,
    userId: customerFields.userId,
  });

export function parseCustomerInput(input: CustomerInput) {
  const parsed = customerSchema.parse(input);

  return {
    email: parsed.email ?? null,
    fullName: parsed.fullName,
    phone: parsed.phone ?? null,
    shopId: parsed.shopId,
    userId: parsed.userId ?? null,
  };
}

export function parseCustomerUpdateInput(input: Omit<CustomerInput, "shopId">) {
  const parsed = customerUpdateSchema.parse(input);
  const includesEmail = Object.prototype.hasOwnProperty.call(input, "email");
  const includesPhone = Object.prototype.hasOwnProperty.call(input, "phone");
  const includesUserId = Object.prototype.hasOwnProperty.call(input, "userId");

  return {
    fullName: parsed.fullName,
    ...(includesEmail ? { email: parsed.email ?? null } : {}),
    ...(includesPhone ? { phone: parsed.phone ?? null } : {}),
    ...(includesUserId ? { userId: parsed.userId ?? null } : {}),
  };
}

type CustomerFormEligibilityInput = {
  fullName: string;
  isLoading: boolean;
  isSaving: boolean;
  shopId: string | null;
};

export function canSubmitCustomerForm({ fullName, isLoading, isSaving, shopId }: CustomerFormEligibilityInput) {
  return fullName.trim().length > 0 && !isLoading && !isSaving && Boolean(shopId);
}
