import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { TFunction } from "i18next";
import { useState } from "react";

import { errorMessage } from "../../i18n/errors";
import { useSupabaseSession } from "../../providers/AppProviders";
import { BookingConfirmationError } from "../../lib/errors/domain-errors";
import { invalidateAgendaEffects } from "./agenda-query-keys";
import { setAppointmentPrice } from "./price-on-request";
import type { PricePromptAppointment } from "./PricePrompt";

// The state behind "Definir valor e confirmar" / "Corrigir valor" on an agenda: which appointment is being priced, whether the save also confirms,
// the call, and what to reload afterwards. `queryKeys` are the agenda queries of the screen.
export function usePriceAgreement(t: TFunction, queryKeys: string[][], onDone?: () => void) {
  const { supabase } = useSupabaseSession();
  const queryClient = useQueryClient();
  const [target, setTarget] = useState<{ appointment: PricePromptAppointment; confirm: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  // A longer appointment that would run into the next one (or out of the hours) waits for the staff's confirmation.
  const [needs, setNeeds] = useState<{ input: { durationMinutes: number | null; priceCents: number }; reasons: string[] } | null>(null);
  const save = useMutation({
    mutationFn: (input: { durationMinutes: number | null; override?: boolean; priceCents: number }) =>
      setAppointmentPrice(supabase, { appointmentId: target?.appointment.id ?? "", confirm: target?.confirm ?? false, durationMinutes: input.durationMinutes, override: input.override, priceCents: input.priceCents }),
    onError: (caught, input) => {
      if (caught instanceof BookingConfirmationError) setNeeds({ input, reasons: caught.reasons });
      else setError(errorMessage(caught, t, t("owner.agenda.updateError")));
    },
    onSuccess: () => {
      setTarget(null);
      for (const queryKey of queryKeys) void queryClient.invalidateQueries({ queryKey });
      invalidateAgendaEffects(queryClient); // a longer or shorter appointment also changes the free times and the reports
      onDone?.();
    },
  });

  return {
    busy: save.isPending,
    confirmation: needs?.reasons ?? null,
    confirmOverride: () => {
      if (!needs) return;
      const { input } = needs;

      setNeeds(null);
      save.mutate({ ...input, override: true });
    },
    dismissConfirmation: () => setNeeds(null),
    close: () => { setTarget(null); setError(null); },
    error,
    open: (appointment: PricePromptAppointment, confirm: boolean) => { setError(null); setTarget({ appointment, confirm }); },
    submit: (input: { durationMinutes: number | null; priceCents: number }) => save.mutate(input),
    target,
  };
}
