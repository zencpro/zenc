import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { TFunction } from "i18next";
import { useState } from "react";

import { errorMessage } from "../../i18n/errors";
import { useSupabaseSession } from "../../providers/AppProviders";
import { setAppointmentPrice } from "./price-on-request";
import type { PricePromptAppointment } from "./PricePrompt";

// The state behind "Definir valor e confirmar" / "Corrigir valor" on an agenda: which appointment is being priced, whether the save also confirms,
// the call, and what to reload afterwards. `queryKeys` are the agenda queries of the screen.
export function usePriceAgreement(t: TFunction, queryKeys: string[][], onDone?: () => void) {
  const { supabase } = useSupabaseSession();
  const queryClient = useQueryClient();
  const [target, setTarget] = useState<{ appointment: PricePromptAppointment; confirm: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: (input: { durationMinutes: number | null; priceCents: number }) =>
      setAppointmentPrice(supabase, { appointmentId: target?.appointment.id ?? "", confirm: target?.confirm ?? false, durationMinutes: input.durationMinutes, priceCents: input.priceCents }),
    onError: (caught) => setError(errorMessage(caught, t, t("owner.agenda.updateError"))),
    onSuccess: () => {
      setTarget(null);
      for (const queryKey of queryKeys) void queryClient.invalidateQueries({ queryKey });
      onDone?.();
    },
  });

  return {
    busy: save.isPending,
    close: () => { setTarget(null); setError(null); },
    error,
    open: (appointment: PricePromptAppointment, confirm: boolean) => { setError(null); setTarget({ appointment, confirm }); },
    submit: (input: { durationMinutes: number | null; priceCents: number }) => save.mutate(input),
    target,
  };
}
