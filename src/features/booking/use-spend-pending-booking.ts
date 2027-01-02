import { useEffect } from "react";

import { useSupabaseSession } from "../../providers/AppProviders";
import { clearPendingBooking } from "./pending-booking";

/** Clears saved booking progress once a signed-in user arrives on a step before the review. */
export function useSpendPendingBooking() {
  const { profile } = useSupabaseSession();

  useEffect(() => {
    if (profile) clearPendingBooking();
  }, [profile]);
}
