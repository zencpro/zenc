import { z } from "zod";

import type { ProfessionalServiceInput, ServiceInput } from "./types";

const serviceSchema = z.object({
  categoryId: z.string().guid().nullable().default(null),
  description: z.string().trim().min(1).max(500, "Description must be at most 500 characters.").nullable().optional(),
  durationMinutes: z.number().int().positive("Duration must be positive."),
  name: z.string().trim().min(1, "Name is required.").max(80, "Name must be at most 80 characters."),
  priceCents: z.number().int().min(0, "Price cannot be negative.").nullable(),
  priceOnRequest: z.boolean().default(false),
  shopId: z.string().guid("Shop id must be a UUID."),
}).refine((service) => service.priceOnRequest || service.priceCents !== null, { message: "Price is required.", path: ["priceCents"] });

const professionalServiceSchema = z.object({
  professionalId: z.string().guid("Professional id must be a UUID."),
  durationOverrideMinutes: z
    .number()
    .int()
    .positive("Duration override must be positive.")
    .nullable()
    .optional(),
  priceOverrideCents: z
    .number()
    .int()
    .min(0, "Price override cannot be negative.")
    .nullable()
    .optional(),
  serviceId: z.string().guid("Service id must be a UUID."),
  shopId: z.string().guid("Shop id must be a UUID."),
});

const integerInputPattern = /^-?\d+$/;

export function parseIntegerInput(value: string, label: string) {
  const trimmed = value.trim();

  if (!integerInputPattern.test(trimmed)) {
    throw new Error(`${label} must be a whole number.`);
  }

  return Number.parseInt(trimmed, 10);
}

export function isIntegerInput(value: string) {
  return integerInputPattern.test(value.trim());
}

export function parseServiceInput(input: ServiceInput) {
  const parsed = serviceSchema.parse(input);

  return {
    categoryId: parsed.categoryId,
    description: parsed.description ?? null,
    durationMinutes: parsed.durationMinutes,
    name: parsed.name,
    // A price on request has no price, whatever was typed before the switch was turned on.
    priceCents: parsed.priceOnRequest ? null : parsed.priceCents,
    priceOnRequest: parsed.priceOnRequest,
    shopId: parsed.shopId,
  };
}

export function parseProfessionalServiceInput(input: ProfessionalServiceInput) {
  const parsed = professionalServiceSchema.parse(input);

  return {
    professionalId: parsed.professionalId,
    durationOverrideMinutes: parsed.durationOverrideMinutes ?? null,
    priceOverrideCents: parsed.priceOverrideCents ?? null,
    serviceId: parsed.serviceId,
    shopId: parsed.shopId,
  };
}
