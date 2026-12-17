import { useRouter } from "expo-router";

import { ProfessionalManualPlan } from "../../../src/features/recurrence/ProfessionalManualPlan";

// Perfil > Planos > add a plan by hand: customer › plan › day › time › review (see ManualRecurrenceFlow).
export default function ProfessionalRecurrenceManualScreen() {
  const router = useRouter();

  return <ProfessionalManualPlan onCreated={() => router.navigate({ params: { created: "1" }, pathname: "/my-profile/recurrence" })} onExit={() => router.navigate("/my-profile/recurrence")} />;
}
