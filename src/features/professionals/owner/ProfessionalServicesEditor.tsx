import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { priceText } from "../../services/price-text";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";

import { Button } from "../../../components/ui/Button";
import { Card } from "../../../components/ui/Card";
import { IntegerInput, MoneyInput } from "../../../components/ui/MaskedInputs";
import { errorMessage } from "../../../i18n/errors";
import { centsToReaisInput, parseReaisToCents } from "../../../lib/money";
import { useSupabaseSession } from "../../../providers/AppProviders";
import { createProfessionalService, listOwnerProfessionalServices, listOwnerServices, setProfessionalServiceActive, updateProfessionalService } from "../../services/api";
import { CategorySections } from "../../services/CategorySections";
import { CategoryTags } from "../../services/CategoryTags";
import { groupByCategory } from "../../services/group-by-category";
import type { ProfessionalService, Service } from "../../services/types";
import { useServiceCategories } from "../../services/use-service-categories";
import { isIntegerInput, parseIntegerInput } from "../../services/validation";
import type { OwnerProfessional } from "../types";

// The services this professional offers, with the owner's per-professional price and duration overrides (one professional x many services).
export function ProfessionalServicesEditor({ professional, onFeedback }: { professional: OwnerProfessional; onFeedback: (message: string, variant: "error" | "success") => void }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { supabase } = useSupabaseSession();
  const [overrideId, setOverrideId] = useState<string | null>(null);
  const [overridePrice, setOverridePrice] = useState("");
  const [overrideDuration, setOverrideDuration] = useState("");
  const categories = useServiceCategories(professional.shopId);

  const catalog = useQuery({
    queryFn: async () => {
      const [services, professionalServices] = await Promise.all([listOwnerServices(supabase, professional.shopId), listOwnerProfessionalServices(supabase, professional.shopId)]);

      return { professionalServices: professionalServices.filter((item) => item.professionalId === professional.id), services: services.filter((service) => service.active) };
    },
    queryKey: ["owner-professional-services", professional.id],
  });
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ["owner-professional-services"] });
    void queryClient.invalidateQueries({ queryKey: ["owner-services"] });
  };
  const fail = (error: unknown) => onFeedback(errorMessage(error, t, t("owner.services.updateError")), "error");

  const change = useMutation({ mutationFn: (job: () => Promise<unknown>) => job(), onError: fail, onSuccess: refresh });
  const saveOverride = useMutation({
    mutationFn: () => {
      const price = overridePrice.trim() === "" ? null : parseReaisToCents(overridePrice);
      if (overridePrice.trim() !== "" && price === null) throw new Error("invalid price");
      if (overrideDuration.trim() !== "" && !isIntegerInput(overrideDuration)) throw new Error("invalid duration");

      return updateProfessionalService(supabase, overrideId ?? "", {
        durationOverrideMinutes: overrideDuration.trim() === "" ? null : parseIntegerInput(overrideDuration, "Duration"),
        priceOverrideCents: price,
      });
    },
    onError: fail,
    onSuccess: () => {
      setOverrideId(null);
      onFeedback(t("owner.services.overrideSaved"), "success");
      refresh();
    },
  });

  const startOverride = (assignment: ProfessionalService) => {
    setOverrideId(assignment.id);
    setOverridePrice(assignment.priceOverrideCents === null ? "" : centsToReaisInput(assignment.priceOverrideCents));
    setOverrideDuration(assignment.durationOverrideMinutes === null ? "" : String(assignment.durationOverrideMinutes));
  };

  const busy = change.isPending || saveOverride.isPending;
  const services = catalog.data?.services ?? [];
  const assignmentOf = (service: Service) => catalog.data?.professionalServices.find((item) => item.serviceId === service.id) ?? null;
  const offeredList = services.filter((service) => assignmentOf(service)?.active);
  const notOfferedList = services.filter((service) => !assignmentOf(service)?.active);

  const card = (service: Service) => {
    const assignment = assignmentOf(service);
    const offered = assignment?.active ?? false;

    return (
      <Card key={service.id} testID={`professional-service-${service.id}`} variant="outlined">
        <View className="gap-2">
          <Text className="text-base font-sans-semibold text-ink">{service.name}</Text>
          <CategoryTags categories={categories.data ?? []} serviceId={service.id} />
          {offered ? (
            <Text className="text-sm font-sans text-neutral-600">
              {t("owner.services.assignmentSummary", { minutes: assignment?.durationOverrideMinutes ?? service.durationMinutes, price: priceText(t, assignment?.priceOverrideCents ?? service.priceCents, service.priceOnRequest) })}
            </Text>
          ) : null}
          <View className="flex-row flex-wrap gap-2">
            {offered && assignment ? (
              <>
                <Button disabled={busy} label={t("owner.services.overrideEdit")} onPress={() => startOverride(assignment)} size="sm" testID={`professional-override-edit-${service.id}`} variant="outline" />
                <Button disabled={busy} label={t("owner.services.unassign")} onPress={() => change.mutate(() => setProfessionalServiceActive(supabase, assignment.id, false))} size="sm" testID={`professional-unassign-${service.id}`} variant="outline" />
              </>
            ) : (
              <Button
                disabled={busy}
                label={t("owner.services.assign")}
                onPress={() => change.mutate(() => (assignment ? setProfessionalServiceActive(supabase, assignment.id, true) : createProfessionalService(supabase, { professionalId: professional.id, serviceId: service.id, shopId: professional.shopId })))}
                size="sm"
                testID={`professional-assign-${service.id}`}
              />
            )}
          </View>
          {overrideId !== null && overrideId === assignment?.id ? (
            <View className="gap-2">
              {service.priceOnRequest ? null : <MoneyInput label={t("owner.services.overridePrice")} onChangeValue={setOverridePrice} testID="professional-override-price" value={overridePrice} />}
              <IntegerInput label={t("owner.services.overrideDuration")} maxDigits={4} onChangeValue={setOverrideDuration} placeholder={t("examples.minutes")} testID="professional-override-duration" value={overrideDuration} />
              <Text className="text-xs font-sans text-neutral-500">{t("owner.services.overrideHint")}</Text>
              <View className="flex-row gap-2">
                <Button disabled={busy} label={t("owner.services.overrideSave")} onPress={() => saveOverride.mutate()} size="sm" testID="professional-override-save" />
                <Button label={t("common.cancel")} onPress={() => setOverrideId(null)} size="sm" variant="outline" />
              </View>
            </View>
          ) : null}
        </View>
      </Card>
    );
  };
  const part = (testID: string, title: string, list: Service[]) => (
    <View className="gap-3" testID={testID}>
      <Text accessibilityRole="header" className="text-base font-sans-semibold text-ink">{title}</Text>
      {list.length === 0 ? <Text className="text-sm font-sans text-neutral-600">{t("owner.professionals.offersNothing")}</Text> : null}
      <CategorySections groups={groupByCategory(list, (service) => service.id, categories.data ?? [], t("categories.other"), { once: true })}>
        {(items) => items.map(card)}
      </CategorySections>
    </View>
  );

  return (
    <View className="gap-3" testID="professional-services-editor">
      <Text accessibilityRole="header" className="text-lg font-display-semibold text-ink">{t("owner.professionals.servicesTitle")}</Text>
      {catalog.data && services.length === 0 ? <Text className="text-sm font-sans text-neutral-600">{t("owner.professionals.noServices")}</Text> : null}
      {catalog.data && services.length > 0 ? (
        <>
          {part("professional-offers", t("owner.professionals.offers"), offeredList)}
          {notOfferedList.length > 0 ? part("professional-not-offers", t("owner.professionals.doesNotOffer"), notOfferedList) : null}
        </>
      ) : null}
    </View>
  );
}
