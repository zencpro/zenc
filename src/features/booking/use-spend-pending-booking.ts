import { useEffect } from "react";

import { useSupabaseSession } from "../../providers/AppProviders";
import { clearPendingBooking } from "./pending-booking";

/** Clears saved booking progress once a signed-in customer arrives on a step before the review. */
export function useSpendPendingBooking() {
  const { profile } = useSupabaseSession();

  useEffect(() => {
    if (profile?.role === "customer") clearPendingBooking();
  }, [profile?.role]);
}
