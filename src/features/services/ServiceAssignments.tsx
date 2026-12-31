import { useMutation, useQueryClient } from "@tanstack/react-query";
import { priceText } from "./price-text";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";

import { Button } from "../../components/ui/Button";
import { Card } from "../../components/ui/Card";
import { IntegerInput, MoneyInput } from "../../components/ui/MaskedInputs";
import { errorMessage } from "../../i18n/errors";
import { centsToReaisInput, parseReaisToCents } from "../../lib/money";
import { useSupabaseSession } from "../../providers/AppProviders";
import type { OwnerProfessional } from "../professionals/types";
import { createProfessionalService, setProfessionalServiceActive, updateProfessionalService } from "./api";
import type { ProfessionalService, Service } from "./types";
import { isIntegerInput, parseIntegerInput } from "./validation";

type Props = {
  professionalServices: ProfessionalService[];
  professionals: OwnerProfessional[];
  onFeedback: (message: string, variant: "error" | "success") => void;
  service: Service;
  shopId: string;
};

// Which professionals offer this service, with the owner's per-professional price and duration overrides (one service x many professionals).
export function ServiceAssignments({ professionalServices, professionals, onFeedback, service, shopId }: Props) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { supabase } = useSupabaseSession();
  const [overrideId, setOverrideId] = useState<string | null>(null);
  const [overridePrice, setOverridePrice] = useState("");
  const [overrideDuration, setOverrideDuration] = useState("");
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["owner-services"] });
  const fail = (error: unknown) => onFeedback(errorMessage(error, t, t("owner.services.updateError")), "error");

  const change = useMutation({ mutationFn: (job: () => Promise<unknown>) => job(), onError: fail, onSuccess: () => void refresh() });
  const saveOverride = useMutation({
    mutationFn: () => {
      const priceOverride = overridePrice.trim() === "" ? null : parseReaisToCents(overridePrice);
      if (overridePrice.trim() !== "" && priceOverride === null) throw new Error("invalid price");
      if (overrideDuration.trim() !== "" && !isIntegerInput(overrideDuration)) throw new Error("invalid duration");

      return updateProfessionalService(supabase, overrideId ?? "", {
        durationOverrideMinutes: overrideDuration.trim() === "" ? null : parseIntegerInput(overrideDuration, "Duration"),
        priceOverrideCents: priceOverride,
      });
    },
    onError: fail,
    onSuccess: () => {
      setOverrideId(null);
      onFeedback(t("owner.services.overrideSaved"), "success");
      void refresh();
    },
  });

  const startOverride = (assignment: ProfessionalService) => {
    setOverrideId(assignment.id);
    setOverridePrice(assignment.priceOverrideCents === null ? "" : centsToReaisInput(assignment.priceOverrideCents));
    setOverrideDuration(assignment.durationOverrideMinutes === null ? "" : String(assignment.durationOverrideMinutes));
  };

  const busy = change.isPending || saveOverride.isPending;

  return (
    <View className="gap-2" testID={`professionals-${service.id}`}>
      {professionals.map((professional) => {
        const assignment = professionalServices.find((item) => item.professionalId === professional.id && item.serviceId === service.id) ?? null;
        const offered = assignment?.active ?? false;
        const effectivePrice = priceText(t, assignment?.priceOverrideCents ?? service.priceCents, service.priceOnRequest);
        const effectiveMinutes = assignment?.durationOverrideMinutes ?? service.durationMinutes;

        return (
          <Card key={professional.id} testID={`assignment-${service.id}-${professional.id}`} variant="outlined">
            <View className="gap-2">
              <Text className="text-base font-sans-semibold text-ink">{professional.name}</Text>
              <Text className="text-sm font-sans text-neutral-600">
                {offered ? t("owner.services.assignmentSummary", { minutes: effectiveMinutes, price: effectivePrice }) : t("owner.services.notOffered")}
              </Text>
              <View className="flex-row flex-wrap gap-2">
                {offered && assignment ? (
                  <>
                    <Button disabled={busy} label={t("owner.services.overrideEdit")} onPress={() => startOverride(assignment)} size="sm" testID={`override-edit-${service.id}-${professional.id}`} variant="outline" />
                    <Button disabled={busy} label={t("owner.services.unassign")} onPress={() => change.mutate(() => setProfessionalServiceActive(supabase, assignment.id, false))} size="sm" testID={`unassign-${service.id}-${professional.id}`} variant="outline" />
                  </>
                ) : (
                  <Button
                    disabled={busy}
                    label={t("owner.services.assign")}
                    onPress={() => change.mutateAsync(() => (assignment ? setProfessionalServiceActive(supabase, assignment.id, true) : createProfessionalService(supabase, { professionalId: professional.id, serviceId: service.id, shopId }))).catch(() => undefined)}
                    size="sm"
                    testID={`assign-${service.id}-${professional.id}`}
                  />
                )}
              </View>
              {overrideId !== null && overrideId === assignment?.id ? (
                <View className="gap-2">
                  {service.priceOnRequest ? null : <MoneyInput label={t("owner.services.overridePrice")} onChangeValue={setOverridePrice} testID="override-price" value={overridePrice} />}
                  <IntegerInput label={t("owner.services.overrideDuration")} maxDigits={4} onChangeValue={setOverrideDuration} placeholder={t("examples.minutes")} testID="override-duration" value={overrideDuration} />
                  <Text className="text-xs font-sans text-neutral-500">{t("owner.services.overrideHint")}</Text>
                  <View className="flex-row gap-2">
                    <Button disabled={busy} label={t("owner.services.overrideSave")} onPress={() => saveOverride.mutate()} size="sm" testID="override-save" />
                    <Button label={t("common.cancel")} onPress={() => setOverrideId(null)} size="sm" variant="outline" />
                  </View>
                </View>
              ) : null}
            </View>
          </Card>
        );
      })}
    </View>
  );
}
