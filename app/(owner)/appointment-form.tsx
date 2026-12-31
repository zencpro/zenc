import { useLocalSearchParams } from "expo-router";

import { StaffBookingFlow } from "../../src/features/appointments/staff-book/StaffBookingFlow";
import { useOwnerBookingAdapter } from "../../src/features/appointments/staff-book/use-owner-booking-adapter";
import { parsePresets } from "../../src/features/booking-type/presets";
import type { BookingPresets } from "../../src/features/booking-type/presets";
import { useFreshOnFocus } from "../../src/lib/navigation/use-fresh-on-focus";

export default function OwnerAppointmentFormScreen() {
  const { generation, restart } = useFreshOnFocus();
  const presets = parsePresets(useLocalSearchParams());

  return <OwnerAppointmentForm key={`${generation}-${presets.customerId ?? ""}`} onDone={restart} presets={presets} />;
}

function OwnerAppointmentForm({ onDone, presets }: { onDone: () => void; presets: BookingPresets }) {
  const adapter = useOwnerBookingAdapter(presets.customerId);

  return <StaffBookingFlow adapter={adapter} onDone={onDone} presets={presets} />;
}
