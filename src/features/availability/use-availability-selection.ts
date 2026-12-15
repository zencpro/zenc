import { useState } from "react";

import { useUnavailableDates } from "./use-unavailable-dates";

// The selection of a booking calendar and whether Continue is allowed, for every flow. If the day the step opens on (today, usually)
// turns out to be one the professional cannot work, nothing is selected and Continue waits until the person taps a free day: the app
// never picks another day for them. While the unavailable days load, the opening day stays selected (no flash); a day the person
// picked is never cleared again, whatever the data does.
export function useAvailabilitySelection(professionalId: string | undefined, localDate: string, onChange: (date: string) => void, staff = false) {
  const [month, setMonth] = useState(localDate.slice(0, 7));
  const [picked, setPicked] = useState(false);
  // The blocked decision reads the month the step OPENED on (same query keys as the opening window, so no extra request and it stays
  // cached while swiping); the dimming reads the month in view. Swiping two months away must not "unblock" an unavailable opening day.
  const opening = useUnavailableDates(professionalId ?? "", localDate.slice(0, 7));
  const unavailableDates = useUnavailableDates(professionalId ?? "", month);
  // The staff may book any day (a closed or blocked one asks for a confirmation later): nothing is dimmed, nothing blocks Continue.
  const blocked = !staff && !picked && opening.includes(localDate);

  return {
    calendar: {
      onSelectDate: (date: string) => {
        setPicked(true);
        onChange(date);
      },
      onVisibleMonthChange: setMonth,
      selectedDate: blocked ? "" : localDate,
      ...(staff ? { markedDates: unavailableDates, unavailableDates: [] as string[] } : { unavailableDates }),
    },
    canContinue: !blocked,
  };
}
