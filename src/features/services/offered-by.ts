import type { ProfessionalService } from "./types";

// Who really does a service: the booking offers it only where the assignment is on, standard or not.
export function offeredBy<P extends { id: string }>(serviceId: string, professionals: P[], assignments: ProfessionalService[]): P[] {
  return professionals.filter((professional) =>
    assignments.some((assignment) => assignment.active && assignment.serviceId === serviceId && assignment.professionalId === professional.id),
  );
}
