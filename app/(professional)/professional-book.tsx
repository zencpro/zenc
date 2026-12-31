import { useLocalSearchParams } from "expo-router";

import { StaffBookingFlow } from "../../src/features/appointments/staff-book/StaffBookingFlow";
import { useProfessionalBookingAdapter } from "../../src/features/appointments/staff-book/use-professional-booking-adapter";
import { parsePresets } from "../../src/features/booking-type/presets";
import type { BookingPresets } from "../../src/features/booking-type/presets";
import { useFreshOnFocus } from "../../src/lib/navigation/use-fresh-on-focus";

export default function ProfessionalBookScreen() {
  const { generation, restart } = useFreshOnFocus();
  const params = useLocalSearchParams();
  const presets = parsePresets(params);
  const fromNewClient = params.from === "new-client";

  return <ProfessionalBook key={`${generation}-${presets.customerId ?? ""}-${fromNewClient}`} fromNewClient={fromNewClient} onDone={restart} presets={presets} />;
}

function ProfessionalBook({ fromNewClient, onDone, presets }: { fromNewClient: boolean; onDone: () => void; presets: BookingPresets }) {
  const adapter = useProfessionalBookingAdapter(presets.customerId, fromNewClient);

  return <StaffBookingFlow adapter={adapter} onDone={onDone} presets={presets} />;
}
