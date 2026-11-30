export type EffectiveServiceFieldsInput = {
  durationOverrideMinutes: number | null;
  priceOverrideCents: number | null;
  durationMinutes: number;
  priceCents: number | null;
  // Price on request: there is no price, and the professional's own price is ignored.
  priceOnRequest?: boolean;
};

export type EffectiveServiceFields = {
  durationMinutes: number;
  priceCents: number | null;
};

export function resolveEffectiveServiceFields(
  input: EffectiveServiceFieldsInput,
): EffectiveServiceFields {
  return {
    durationMinutes: input.durationOverrideMinutes ?? input.durationMinutes,
    priceCents: input.priceOnRequest ? null : (input.priceOverrideCents ?? input.priceCents),
  };
}
