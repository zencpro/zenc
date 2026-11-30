import { BOOKING_DAYS_AHEAD } from "../../lib/dates/month-calendar";
import { useOptionalCurrentShop } from "../shops/CurrentShopProvider";

// How many days ahead the business is open: the shop's own value, or the old 30 while it is not loaded.
export const resolveWindowDays = (shop: { bookingWindowDays?: number } | null | undefined) => shop?.bookingWindowDays ?? BOOKING_DAYS_AHEAD;

export function useBookingWindowDays() {
  return resolveWindowDays(useOptionalCurrentShop()?.shop);
}
