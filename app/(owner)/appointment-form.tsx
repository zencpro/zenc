import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";

import { RadioBlock } from "../../src/components/domain/RadioBlock";
import { ScreenHeader } from "../../src/components/domain/ScreenHeader";
import { SkeletonBlock } from "../../src/components/domain/SkeletonLoader";
import { StepBar } from "../../src/components/domain/StepBar";
import { Toast } from "../../src/components/domain/Toast";
import { Button } from "../../src/components/ui/Button";
import { Input } from "../../src/components/ui/Input";
import { Screen } from "../../src/components/ui/Screen";
import { AgreedPriceFields } from "../../src/features/appointments/AgreedPriceFields";
import { parseAgreedPrice } from "../../src/features/appointments/agreed-price";
import { bookOwnerAppointment } from "../../src/features/appointments/owner-api";
import { DateStep, TimeStep } from "../../src/features/availability/steps";
import { listOwnerProfessionals } from "../../src/features/professionals/api";
import type { OwnerProfessional } from "../../src/features/professionals/types";
import { listOwnerCustomers } from "../../src/features/customers/api";
import { listOwnerProfessionalServices, listOwnerServices } from "../../src/features/services/api";
import { useOwnerShopId } from "../../src/features/shops/use-owner-shop-id";
import { errorMessage } from "../../src/i18n/errors";
import { useLanguage } from "../../src/i18n/use-language";
import { formatInstantInShopTime } from "../../src/lib/dates/shop-time";
import { formatDateNumeric } from "../../src/lib/i18n/format";
import { useBack } from "../../src/lib/navigation/use-back";
import { useStepBack } from "../../src/lib/navigation/use-step-back";
import { useSupabaseSession } from "../../src/providers/AppProviders";


type Step = "customer" | "date" | "professional" | "review" | "service" | "time";
const FLOW = ["customer", "service", "professional", "date", "time", "review", "confirm"] as const;

// The owner books for a customer with the same steps as every booking: customer › service › professional › date › time › review › create.
export default function OwnerAppointmentFormScreen() {
  const { t } = useTranslation();
  const language = useLanguage();
  const router = useRouter();
  const queryClient = useQueryClient();
  const back = useBack();
  const { supabase } = useSupabaseSession();
  const shop = useOwnerShopId();
  const shopId = shop.data ?? null;
  const today = formatInstantInShopTime(new Date()).localDate;
  const [trail, setTrail] = useState<Step[]>(["customer"]);
  const step = trail[trail.length - 1];
  const [feedback, setFeedback] = useState<{ message: string; variant: "error" | "success" } | null>(null);
  const [localDate, setLocalDate] = useState(today);
  const [notes, setNotes] = useState("");
  const [agreedPrice, setAgreedPrice] = useState("");
  const [agreedDuration, setAgreedDuration] = useState("");
  const [search, setSearch] = useState("");
  const [selectedServiceId, setSelectedServiceId] = useState<string | null>(null);
  const [selectedProfessionalServiceId, setSelectedProfessionalServiceId] = useState<string | null>(null);
  const [selectedCustomerId, setSelectedCustomerId] = useState<string | null>(null);
  const [selectedStartsAt, setSelectedStartsAt] = useState<string | null>(null);
  const go = (next: Step) => setTrail((existing) => [...existing, next]);
  const goBack = () => (trail.length > 1 ? setTrail((existing) => existing.slice(0, -1)) : back());
  useStepBack(trail.length > 1, goBack);

  // The owner Tabs navigator keeps this screen mounted when the user leaves it, so the form must forget itself: every open starts at
  // step 1 with nothing chosen. The cleanup of a focus effect runs when the screen loses focus (tab switch, or leaving after booking).
  useFocusEffect(
    useCallback(
      () => () => {
        setTrail(["customer"]);
        setFeedback(null);
        setLocalDate(formatInstantInShopTime(new Date()).localDate);
        setNotes("");
        setSearch("");
        setSelectedServiceId(null);
        setSelectedProfessionalServiceId(null);
        setSelectedCustomerId(null);
        setSelectedStartsAt(null);
      },
      [],
    ),
  );

  const catalog = useQuery({
    enabled: shopId !== null,
    queryFn: async () => {
      const id = shopId ?? "";
      const [professionals, professionalServices, customers, services] = await Promise.all([
        listOwnerProfessionals(supabase, id),
        listOwnerProfessionalServices(supabase, id),
        listOwnerCustomers(supabase, id),
        listOwnerServices(supabase, id),
      ]);

      return {
        professionalServices: professionalServices.filter((item) => item.active),
        professionals: professionals.filter((professional: OwnerProfessional) => professional.active),
        customers: customers.filter((customer) => customer.active),
        services: services.filter((service) => service.active),
      };
    },
    queryKey: ["owner-appointment-form", shopId],
  });

  const choices = useMemo(() => {
    const data = catalog.data;
    if (!data) return [];

    return data.professionalServices
      .map((professionalService) => ({
        professional: data.professionals.find((professional: OwnerProfessional) => professional.id === professionalService.professionalId),
        professionalService,
        service: data.services.find((service) => service.id === professionalService.serviceId),
      }))
      .filter((choice) => choice.professional && choice.service);
  }, [catalog.data]);

  // Each service once (a service several professionals offer is one entry), in the order the catalogue lists them.
  const serviceOptions = useMemo(() => {
    const seen = new Map<string, string>();

    for (const { service } of choices) if (service && !seen.has(service.id)) seen.set(service.id, service.name);

    return [...seen].map(([id, name]) => ({ id, name }));
  }, [choices]);
  const professionalOptions = choices.filter(({ service }) => service?.id === selectedServiceId);

  const term = search.trim().toLowerCase();
  const customers = (catalog.data?.customers ?? []).filter((customer) => !term || customer.fullName.toLowerCase().includes(term) || (customer.email ?? "").toLowerCase().includes(term));
  const customer = catalog.data?.customers.find((candidate) => candidate.id === selectedCustomerId) ?? null;
  const choice = choices.find((candidate) => candidate.professionalService.id === selectedProfessionalServiceId) ?? null;
  const onRequest = choice?.service?.priceOnRequest ?? false;
  const estimate = choice?.professionalService.durationOverrideMinutes ?? choice?.service?.durationMinutes ?? 30;
  // A price-on-request service takes the agreed price (and a duration, starting as the estimate) right here: the business is already talking to the customer.
  const agreed = onRequest ? parseAgreedPrice(agreedPrice, agreedDuration, estimate) : null;
  useEffect(() => {
    setAgreedPrice("");
    setAgreedDuration(String(estimate));
  }, [selectedProfessionalServiceId]);
  const chosen = selectedStartsAt ? formatInstantInShopTime(new Date(selectedStartsAt)) : null;

  const create = useMutation({
    mutationFn: () => {
      if (!selectedProfessionalServiceId || !selectedCustomerId || !selectedStartsAt) throw new Error("INCOMPLETE");

      return bookOwnerAppointment(supabase, { professionalServiceId: selectedProfessionalServiceId, customerId: selectedCustomerId, notes: notes.trim() || null, startsAt: selectedStartsAt, ...(agreed ? { agreedPriceCents: agreed.agreedPriceCents, durationMinutes: agreed.durationMinutes } : {}) });
    },
    onError: (error) => {
      // The time may have been taken: go back to the times so the next pick is valid, then show why it failed.
      setSelectedStartsAt(null);
      setTrail((existing) => existing.slice(0, existing.indexOf("time") + 1));
      void queryClient.invalidateQueries({ queryKey: ["available-slots"] });
      setFeedback({ message: errorMessage(error, t, t("owner.appointmentForm.createError")), variant: "error" });
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["available-slots"] });
      void queryClient.invalidateQueries({ queryKey: ["owner-agenda"] });
      router.navigate({ params: { created: "1" }, pathname: "/agenda" });
    },
  });

  const title = t(`owner.appointmentForm.${step}Title`);

  return (
    <Screen className="flex-1 bg-canvas" edges={["top", "left", "right"]}>
      <KeyboardAwareScrollView bottomOffset={24} className="flex-1" keyboardShouldPersistTaps="handled">
        <View className="items-center p-5">
          <View className="w-full max-w-[420px] gap-4">
            <ScreenHeader backLabel={t("common.back")} onBack={goBack} title={title} />
            <StepBar
              canSelect={(key) => trail.includes(key as Step)}
              currentKey={step}
              label={t("book.stepOf", { current: FLOW.indexOf(step) + 1, name: t(`owner.appointmentForm.steps.${step}`), total: FLOW.length })}
              onSelect={(key) => setTrail((existing) => existing.slice(0, existing.indexOf(key as Step) + 1))}
              steps={FLOW.map((key) => ({ key, label: t(`owner.appointmentForm.steps.${key}`) }))}
            />
            {shop.isLoading || catalog.isLoading ? <SkeletonBlock height={96} width={320} /> : null}
            {shop.error || catalog.error ? <Text className="text-sm font-sans text-danger-500">{errorMessage(shop.error ?? catalog.error, t, t("owner.appointmentForm.loadError"))}</Text> : null}
            {shop.data === null ? <Text className="text-sm font-sans text-neutral-600">{t("common.noShop")}</Text> : null}

            {step === "customer" ? (
              <>
                <Input label={t("owner.appointmentForm.searchCustomer")} onChangeText={setSearch} placeholder={t("examples.search")} testID="owner-customer-search" value={search} />
                <RadioBlock
                  items={customers.map((candidate) => ({ key: candidate.id, label: candidate.fullName, onPress: () => { setSelectedCustomerId(candidate.id); go("service"); }, selected: candidate.id === selectedCustomerId }))}
                  testID="owner-customer-list"
                />
              </>
            ) : null}

            {step === "service" ? (
              <RadioBlock
                items={serviceOptions.map((option) => ({
                  key: option.id,
                  label: option.name,
                  onPress: () => {
                    setSelectedServiceId(option.id);
                    setSelectedProfessionalServiceId(null);
                    setSelectedStartsAt(null);
                    go("professional");
                  },
                  selected: option.id === selectedServiceId,
                }))}
                testID="owner-service-list"
              />
            ) : null}

            {step === "professional" ? (
              <RadioBlock
                items={professionalOptions.map(({ professional, professionalService }) => ({
                  key: professionalService.id,
                  label: professional?.name ?? "",
                  onPress: () => {
                    setSelectedProfessionalServiceId(professionalService.id);
                    setSelectedStartsAt(null);
                    go("date");
                  },
                  selected: professionalService.id === selectedProfessionalServiceId,
                }))}
                testID="owner-professional-list"
              />
            ) : null}

            {step === "date" ? (
              <DateStep localDate={localDate} onChange={(date) => { setLocalDate(date); setSelectedStartsAt(null); }} onContinue={() => go("time")} professionalId={choice?.professionalService.professionalId} testID="owner-continue" today={today} />
            ) : null}

            {step === "time" && choice ? (
              <TimeStep professionalId={choice.professionalService.professionalId} professionalServiceId={choice.professionalService.id} localDate={localDate} onContinue={() => go("review")} onSelect={setSelectedStartsAt} startsAt={selectedStartsAt} testID="owner-continue" />
            ) : null}

            {step === "review" ? (
              <>
                <View className="gap-2 rounded-[20px] bg-neutral-50 p-4" testID="owner-summary">
                  {[
                    [t("common.customer"), customer?.fullName ?? ""],
                    [t("book.summary.professional"), choice?.professional?.name ?? ""],
                    [t("book.summary.service"), choice?.service?.name ?? ""],
                    [t("book.summary.date"), chosen ? formatDateNumeric(chosen.localDate, language) : ""],
                    [t("book.summary.time"), chosen?.localTime ?? ""],
                  ].map(([label, value]) => (
                    <View className="flex-row justify-between gap-3" key={label}>
                      <Text className="text-sm font-sans text-neutral-600">{label}</Text>
                      <Text className="flex-shrink text-right text-sm font-sans-semibold text-ink">{value}</Text>
                    </View>
                  ))}
                </View>
                {onRequest ? <AgreedPriceFields duration={agreedDuration} onDuration={setAgreedDuration} onPrice={setAgreedPrice} price={agreedPrice} testPrefix="owner-form" /> : null}
                <Input label={t("book.notes")} multiline onChangeText={setNotes} placeholder={t("examples.notes")} testID="owner-form-notes" value={notes} />
                <Button disabled={!selectedStartsAt || create.isPending || (onRequest && agreed === null)} label={t("owner.appointmentForm.create")} onPress={() => create.mutate()} size="lg" testID="owner-form-create" />
              </>
            ) : null}
            <Toast message={feedback?.message ?? ""} onDismiss={() => setFeedback(null)} variant={feedback?.variant ?? "info"} visible={feedback !== null} />
          </View>
        </View>
      </KeyboardAwareScrollView>
    </Screen>
  );
}
