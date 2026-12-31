export type BookingPresets = { customerId: string | null; localDate: string | null; localTime: string | null; startsAt: string | null; until: string | null };
type Params = Record<string, string | string[] | undefined>;

const text = (value: string | string[] | undefined) => {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();

  return trimmed === "" ? null : trimmed;
};

// What the type step passes on to the flow it opens (and takes back on "Voltar"): the tapped free slot and a customer already known.
export const parsePresets = (params: Params): BookingPresets => ({
  customerId: text(params.customerId), localDate: text(params.localDate), localTime: text(params.localTime), startsAt: text(params.startsAt), until: text(params.until),
});

export function presetParams(presets: Partial<BookingPresets>, extra: Record<string, string> = {}): Record<string, string> {
  const out: Record<string, string> = { ...extra };

  for (const [key, value] of Object.entries(presets)) if (value) out[key] = value;

  return out;
}

// Does a service of `minutes` starting at `startsAt` end before the next appointment (`until`)? With no next appointment it fits.
export function fitsBefore(startsAt: string, until: string | null, minutes: number) {
  return until === null || new Date(startsAt).getTime() + minutes * 60_000 <= new Date(until).getTime();
}
