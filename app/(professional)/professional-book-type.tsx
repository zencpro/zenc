import { useLocalSearchParams, useRouter } from "expo-router";

import { BookingTypeStep } from "../../src/features/booking-type/BookingTypeStep";
import type { BookingType } from "../../src/features/booking-type/BookingTypeStep";
import { parsePresets, presetParams } from "../../src/features/booking-type/presets";
import { useBack } from "../../src/lib/navigation/use-back";

const FLOW: Partial<Record<BookingType, string>> = { package: "/professional-package-sell", plan: "/professional-recurrence-manual", service: "/professional-book" };

// "Agendar" on the professional's agenda (or a tapped free slot): what to book, then the flow, with the slot passed along. 
export default function ProfessionalBookTypeScreen() {
  const router = useRouter();
  const back = useBack();
  const slot = { ...parsePresets(useLocalSearchParams()), customerId: null };

  return (
    <BookingTypeStep
      onBack={back}
      onChoose={(type) => FLOW[type] && router.push({ params: presetParams(slot, { from: "type" }), pathname: FLOW[type] } as never)}
      role="professional"
    />
  );
}
