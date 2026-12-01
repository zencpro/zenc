import { useRouter } from "expo-router";

import { BookingTypeStep } from "../../src/features/booking-type/BookingTypeStep";
import type { BookingType } from "../../src/features/booking-type/BookingTypeStep";
import { useBack } from "../../src/lib/navigation/use-back";

const FLOW: Record<BookingType, string> = { package: "/package-sell", plan: "/recurrence-manual", service: "/appointment-form" };

// "Agendar" on the owner's agenda: what to book, then the flow that already exists for it. `from=type` makes Back on that flow's first step come here.
export default function OwnerBookTypeScreen() {
  const router = useRouter();
  const back = useBack();

  return <BookingTypeStep onBack={back} onChoose={(type) => router.push({ params: { from: "type" }, pathname: FLOW[type] } as never)} role="owner" />;
}
