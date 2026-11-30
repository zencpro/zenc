import type { SupabaseClient } from "@supabase/supabase-js";
import { useEffect, useState } from "react";

import { countAppointmentsBeyondWindow } from "./api";
import { shouldWarn } from "./booking-window";

export type WindowWarning = { count: number; cutoff: string; days: number };

// The owner's choice of the booking window and the check before saving it: lowering asks the server how many active appointments lie beyond the
// new window; only when there are some does the warning show (the appointments stay booked either way).
export function useBookingWindow(supabase: Pick<SupabaseClient, "rpc">, shopId: string, saved: number) {
  const [value, setValue] = useState<number | null>(saved);
  const [warning, setWarning] = useState<WindowWarning | null>(null);

  useEffect(() => setValue(saved), [saved]);

  // "ok": save now. "warn": the warning is showing, save when the owner confirms. "invalid": the number is not valid.
  const check = async (): Promise<"invalid" | "ok" | "warn"> => {
    if (value === null) return "invalid";
    if (!shouldWarn(saved, value)) return "ok";

    const { count, cutoff } = await countAppointmentsBeyondWindow(supabase, shopId, value);

    if (count === 0) return "ok";
    setWarning({ count, cutoff, days: value });

    return "warn";
  };

  // "Voltar": drop the warning and the unsaved choice; the saved window stays as it was.
  const reset = () => {
    setWarning(null);
    setValue(saved);
  };

  return { check, dismiss: () => setWarning(null), reset, setValue, value, warning };
}
