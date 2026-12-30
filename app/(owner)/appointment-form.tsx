import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";

import { EmptyState } from "../../src/components/domain/EmptyState";
import { ErrorRetry } from "../../src/components/domain/ErrorRetry";
import { RadioBlock } from "../../src/components/domain/RadioBlock";
import { ScreenHeader } from "../../src/components/domain/ScreenHeader";
import { SkeletonBlock } from "../../src/components/domain/SkeletonLoader";
import { StepBar } from "../../src/components/domain/StepBar";
import { Toast } from "../../src/components/domain/Toast";
import { Button } from "../../src/components/ui/Button";
import { Input } from "../../src/components/ui/Input";
import { Screen } from "../../src/components/ui/Screen";
import { AgreedPriceFields } from "../../src/features/appointments/AgreedPriceFields";
import { confirmationCovers, parseAgreedPrice } from "../../src/features/appointments/agreed-price";
import { bookOwnerAppointment } from "../../src/features/appointments/owner-api";
import { OverrideDialog } from "../../src/features/availability/OverrideDialog";
import { DateStep, TimeStep } from "../../src/features/availability/steps";
import { BookingConfirmationError } from "../../src/lib/errors/domain-errors";
import { listOwnerProfessionals } from "../../src/features/professionals/api";
import type { OwnerProfessional } from "../../src/features/professionals/types";
import { findCustomersByName, listOwnerCustomers, ownerFindOrCreateCustomer } from "../../src/features/customers/api";
import { CustomerPicker } from "../../src/features/customers/CustomerPicker";
import type { PickedCustomer } from "../../src/features/customers/CustomerPicker";
import type { NewCustomer } from "../../src/features/customers/NewCustomerForm";
import { listOwnerProfessionalServices, listOwnerServices } from "../../src/features/services/api";
import { CategoryCards } from "../../src/features/services/CategoryCards";
import { categoryCards, servicesIn } from "../../src/features/services/category-step";
import { useServiceCategories } from "../../src/features/services/use-service-categories";
import { useOwnerShopId } from "../../src/features/shops/use-owner-shop-id";
import { errorMessage } from "../../src/i18n/errors";
import { useLanguage } from "../../src/i18n/use-language";
import { formatInstantInShopTime } from "../../src/lib/dates/shop-time";
import { formatDateNumeric } from "../../src/lib/i18n/format";
import { useBack } from "../../src/lib/navigation/use-back";
import { useFreshOnFocus } from "../../src/lib/navigation/use-fresh-on-focus";
import { useStepBack } from "../../src/lib/navigation/use-step-back";
import { useSupabaseSession } from "../../src/providers/AppProviders";


type Step = "customer" | "date" | "professional" | "review" | "service" | "time";
const FLOW = ["customer", "service", "professional", "date", "time", "review", "confirm"] as const;

// The owner books for a customer with the same steps as every booking: customer › category › service › professional › date › time › review ›
// create. The category is part of the "service" step (it only exists when some service is in one), kept in `categoryId`.
export default function OwnerAppointmentFormScreen() {
  const { generation } = useFreshOnFocus();
  const { customerId: raw } = useLocalSearchParams<{ customerId?: string }>();
  const customerId = typeof raw === "string" && raw.trim() !== "" ? raw.trim() : undefined;

  return <AppointmentForm customerId={customerId} key={`${generation}-${customerId ?? ""}`} />;
}

function AppointmentForm({ customerId }: { customerId?: string }) {
  const { t } = useTranslation();
  const language = useLanguage();
  const router = useRouter();
  const queryClient = useQueryClient();
  const back = useBack();
  const { supabase } = useSupabaseSession();
  const shop = useOwnerShopId();
  const shopId = shop.data ?? null;
  const categories = useServiceCategories(shopId);
  const today = formatInstantInShopTime(new Date()).localDate;
  const [trail, setTrail] = useState<Step[]>(customerId ? ["service"] : ["customer"]);
  const step = trail[trail.length - 1];
  const [feedback, setFeedback] = useState<{ message: string; variant: "error" | "success" } | null>(null);
  const [localDate, setLocalDate] = useState(today);
  const [notes, setNotes] = useState("");
  const [agreedPrice, setAgreedPrice] = useState("");
  const [agreedDuration, setAgreedDuration] = useState("");
  const [addingCustomer, setAddingCustomer] = useState(false);
  const [selectedServiceId, setSelectedServiceId] = useState<string | null>(null);
  const [selectedProfessionalServiceId, setSelectedProfessionalServiceId] = useState<string | null>(null);
  const [selectedCustomerId, setSelectedCustomerId] = useState<string | null>(customerId ?? null);
  const [selectedStartsAt, setSelectedStartsAt] = useState<string | null>(null);
  // A customer just saved or found may not be in the catalogue yet: the pick itself names them meanwhile.
  const [pickedCustomer, setPickedCustomer] = useState<PickedCustomer | null>(null);
  const [lockedPreset, setLockedPreset] = useState<{ fullName: string; id: string; phone: string | null } | null>(null);
  // The instant the staff confirmed (occupied, off hours, closed day, block): it only counts while it is still the chosen one.
  const [confirmedAt, setConfirmedAt] = useState<string | null>(null);
  const [needsConfirmation, setNeedsConfirmation] = useState<string[] | null>(null);
  const override = confirmedAt !== null && confirmedAt === selectedStartsAt;
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const go = (next: Step) => setTrail((existing) => [...existing, next]);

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
        customers: customers.filter((customer) => customer.active && !customer.anonymizedAt),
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

  // Nobody offers anything: say so at the start, instead of an empty service step after the customer was chosen.
  const nothingToBook = catalog.data !== undefined && choices.length === 0;

  // Each service once (a service several professionals offer is one entry), in the order the catalogue lists them.
  const serviceOptions = useMemo(() => {
    const seen = new Map<string, string>();

    for (const { service } of choices) if (service && !seen.has(service.id)) seen.set(service.id, service.name);

    return [...seen].map(([id, name]) => ({ id, name }));
  }, [choices]);
  const professionalOptions = choices.filter(({ service }) => service?.id === selectedServiceId);

  const cards = categoryCards(serviceOptions, (option) => option.id, categories.data ?? []);
  const listIn = (id: string | null) => servicesIn(serviceOptions, (option) => option.id, (option) => option.name, categories.data ?? [], id);
  const view = step === "service" && cards.length > 0 && categoryId === null ? "category" : step;
  const flow: readonly ((typeof FLOW)[number] | "category")[] = cards.length > 0 ? FLOW.flatMap((key) => (key === "service" ? (["category", key] as const) : [key])) : FLOW;
  // Back from a category's services returns to the cards before it leaves the step.
  const inCategory = step === "service" && cards.length > 0 && categoryId !== null;
  const goBack = () => {
    // The new-customer form is part of step 1: Back closes only it, back to the customer list.
    if (addingCustomer) setAddingCustomer(false);
    else if (inCategory) setCategoryId(null);
    else if (trail.length > 1) setTrail((existing) => existing.slice(0, -1));
    else back();
  };
  useStepBack(addingCustomer || inCategory || trail.length > 1, goBack);
  const chooseCategory = (id: string) => {
    setCategoryId(id);
    if (listIn(id).some((option) => option.id === selectedServiceId)) return;
    setSelectedServiceId(null);
    setSelectedProfessionalServiceId(null);
    setSelectedStartsAt(null);
  };

  const foundPreset = customerId ? catalog.data?.customers.find((candidate) => candidate.id === customerId) ?? null : null;
  useEffect(() => {
    if (!lockedPreset && foundPreset) setLockedPreset({ fullName: foundPreset.fullName, id: foundPreset.id, phone: foundPreset.phone });
  }, [foundPreset, lockedPreset]);
  const presetCustomer = lockedPreset ?? foundPreset;
  const customer = presetCustomer ?? catalog.data?.customers.find((candidate) => candidate.id === selectedCustomerId) ?? (pickedCustomer?.id === selectedCustomerId && pickedCustomer ? { fullName: pickedCustomer.name, id: pickedCustomer.id, phone: null } : null);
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
    mutationFn: ({ confirmed }: { confirmed: boolean }) => {
      if (!selectedProfessionalServiceId || !selectedCustomerId || !selectedStartsAt) throw new Error("INCOMPLETE");

      return bookOwnerAppointment(supabase, { professionalServiceId: selectedProfessionalServiceId, customerId: selectedCustomerId, notes: notes.trim() || null, startsAt: selectedStartsAt, override: confirmed, ...(agreed ? { agreedPriceCents: agreed.agreedPriceCents, durationMinutes: agreed.durationMinutes } : {}) });
    },
    onError: (error) => {
      // The time stopped being free while the owner was deciding: ask, keeping the choice.
      if (error instanceof BookingConfirmationError) {
        setNeedsConfirmation(error.reasons);

        return;
      }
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

  const chooseCustomer = (id: string) => {
    setSelectedCustomerId(id);
    setAddingCustomer(false);
    setCategoryId(null);
    go("service");
  };
  const createCustomer = async (input: NewCustomer) => {
    const created = await ownerFindOrCreateCustomer(supabase, { ...input, shopId: shopId ?? "" });

    void queryClient.invalidateQueries({ queryKey: ["owner-customers"] });
    await catalog.refetch(); // The review reads the customer's name from the catalogue.

    return { id: created.id, name: created.fullName };
  };

  const title = t(`owner.appointmentForm.${view}Title`);

  if (customerId && !presetCustomer) {
    return (
      <Screen className="flex-1 bg-canvas" edges={["top", "left", "right"]}>
        <View className="items-center p-5">
          <View className="w-full max-w-[420px] gap-4">
            <ScreenHeader backLabel={t("common.back")} onBack={back} title={t("owner.agenda.newAppointment")} />
            {shop.isLoading || catalog.isLoading ? (
              <View testID="appointment-form-loading">
                <SkeletonBlock height={96} width={320} />
              </View>
            ) : shop.error || catalog.error ? (
              <ErrorRetry
                message={errorMessage(shop.error ?? catalog.error, t, t("owner.appointmentForm.loadError"))}
                onRetry={() => {
                  if (shop.error) void shop.refetch();
                  else void catalog.refetch();
                }}
                testID="appointment-form-retry"
              />
            ) : shop.data === null ? (
              <EmptyState title={t("common.noShop")} />
            ) : catalog.data ? (
              <EmptyState testID="appointment-customer-not-found" title={t("customers.notFound")} />
            ) : null}
          </View>
        </View>
      </Screen>
    );
  }

  if (nothingToBook) {
    return (
      <Screen className="flex-1 bg-canvas" edges={["top", "left", "right"]}>
        <View className="items-center p-5">
          <View className="w-full max-w-[420px] gap-4">
            <ScreenHeader backLabel={t("common.back")} onBack={back} title={t("owner.agenda.newAppointment")} />
            <EmptyState title={t("owner.appointmentForm.noServices")} />
            <Button label={t("owner.appointmentForm.assignServices")} onPress={() => router.push("/professionals")} testID="owner-assign-services" />
          </View>
        </View>
      </Screen>
    );
  }

  return (
    <Screen className="flex-1 bg-canvas" edges={["top", "left", "right"]}>
      <KeyboardAwareScrollView bottomOffset={24} className="flex-1" keyboardShouldPersistTaps="handled">
        <View className="items-center p-5">
          <View className="w-full max-w-[420px] gap-4">
            <ScreenHeader backLabel={t("common.back")} onBack={goBack} title={title} />
            <StepBar
              canSelect={(key) => trail.includes(key === "category" ? "service" : (key as Step))}
              currentKey={view}
              label={t("book.stepOf", { current: flow.indexOf(view) + 1, name: t(`owner.appointmentForm.steps.${view}`), total: flow.length })}
              onSelect={(key) => {
                if (key === "category") setCategoryId(null);
                setTrail((existing) => existing.slice(0, existing.indexOf(key === "category" ? "service" : (key as Step)) + 1));
              }}
              steps={flow.map((key) => ({ key, label: t(`owner.appointmentForm.steps.${key}`) }))}
            />
            {shop.isLoading || catalog.isLoading ? <SkeletonBlock height={96} width={320} /> : null}
            {shop.error || catalog.error ? <Text className="text-sm font-sans text-danger-500">{errorMessage(shop.error ?? catalog.error, t, t("owner.appointmentForm.loadError"))}</Text> : null}
            {shop.data === null ? <Text className="text-sm font-sans text-neutral-600">{t("common.noShop")}</Text> : null}

            {step === "customer" ? (
              <CustomerPicker
                adding={addingCustomer}
                create={createCustomer}
                findByName={(name) => findCustomersByName(supabase, name)}
                onAddingChange={setAddingCustomer}
                onPick={(picked) => { setPickedCustomer(picked); chooseCustomer(picked.id); }}
                selectedId={selectedCustomerId}
                shopId={shopId ?? undefined}
                testIDs={{ add: "owner-new-customer", back: "owner-new-customer-back", form: "owner-new-customer", list: "owner-customer-list", search: "owner-customer-search" }}
              />
            ) : null}

            {step === "service" && categories.pending ? <SkeletonBlock height={96} width={320} /> : null}
            {view === "category" ? <CategoryCards cards={cards} onChoose={chooseCategory} /> : null}
            {view === "service" && !categories.pending ? (
              <RadioBlock
                items={listIn(categoryId).map((option) => ({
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
              <DateStep localDate={localDate} onChange={(date) => { setLocalDate(date); setSelectedStartsAt(null); }} onContinue={() => go("time")} staff professionalId={choice?.professionalService.professionalId} testID="owner-continue" today={today} />
            ) : null}

            {step === "time" && choice ? (
              <TimeStep professionalId={choice.professionalService.professionalId} professionalServiceId={choice.professionalService.id} localDate={localDate} onContinue={() => go("review")} onSelect={(value, confirmed) => { setSelectedStartsAt(value); setConfirmedAt(confirmed ? value : null); }} staff startsAt={selectedStartsAt} testID="owner-continue" />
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
                <Button disabled={!selectedStartsAt || create.isPending || (onRequest && agreed === null)} label={t("owner.appointmentForm.create")} onPress={() => create.mutateAsync({ confirmed: confirmationCovers(override, agreed) }).catch(() => undefined)} size="lg" testID="owner-form-create" />
              </>
            ) : null}
            <OverrideDialog
              busy={create.isPending}
              onCancel={() => setNeedsConfirmation(null)}
              onConfirm={() => {
                setNeedsConfirmation(null);
                if (selectedStartsAt) {
                  setConfirmedAt(selectedStartsAt);
                  create.mutate({ confirmed: true });
                }
              }}
              reasons={needsConfirmation ?? []}
              visible={needsConfirmation !== null}
            />
            <Toast message={feedback?.message ?? ""} onDismiss={() => setFeedback(null)} variant={feedback?.variant ?? "info"} visible={feedback !== null} />
          </View>
        </View>
      </KeyboardAwareScrollView>
    </Screen>
  );
}
