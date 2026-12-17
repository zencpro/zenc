import { useLocalSearchParams, useRouter } from "expo-router";

import { parsePresets, presetParams } from "../../src/features/booking-type/presets";
import { ProfessionalManualPlan } from "../../src/features/recurrence/ProfessionalManualPlan";

// "Agendar" > Plano: the same manual plan flow as Perfil > Planos, but on a route of its own beside professional-book (the Perfil tab's stack is never touched).
// Back on its first step returns to "O que agendar?" with the free slot it came with; finishing returns to the agenda.
export default function ProfessionalPlanScreen() {
  const router = useRouter();
  const presets = parsePresets(useLocalSearchParams());

  return (
    <ProfessionalManualPlan
      onCreated={() => router.navigate("/my-agenda")}
      onExit={() => router.navigate({ params: presetParams({ ...presets, customerId: null }), pathname: "/professional-book-type" } as never)}
    />
  );
}
