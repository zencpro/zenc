import { queryOptions } from "@tanstack/react-query";
import type { SupabaseClient } from "@supabase/supabase-js";

import { futureSlots, getAvailableSlots } from "./api";
import type { AvailableSlot, AvailableSlotsInput } from "./types";

export function getAvailableSlotsQueryOptions(
  supabase: Pick<SupabaseClient, "rpc">,
  input: AvailableSlotsInput,
) {
  return queryOptions({
    // The cache keeps the past times too (a second observer can tell "the times have passed" from "no times"); what screens read is only what is ahead.
    queryFn: () => getAvailableSlots(supabase, input, { includePast: true }),
    select: futureSlots<AvailableSlot>,
    queryKey: [
      "available-slots",
      input.professionalId,
      input.localDate,
      input.professionalServiceId,
    ],
  });
}
