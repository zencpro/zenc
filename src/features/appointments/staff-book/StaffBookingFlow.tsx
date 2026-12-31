import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";

import { EmptyState } from "../../../components/domain/EmptyState";
import { ErrorRetry } from "../../../components/domain/ErrorRetry";
import { RadioBlock } from "../../../components/domain/RadioBlock";
import { ScreenHeader } from "../../../components/domain/ScreenHeader";
import { SkeletonBlock } from "../../../components/domain/SkeletonLoader";
import { StepBar } from "../../../components/domain/StepBar";
import { StepError } from "../../../components/domain/StepError";
import { Button } from "../../../components/ui/Button";
import { Card } from "../../../components/ui/Card";
import { Input } from "../../../components/ui/Input";
import { Screen } from "../../../components/ui/Screen";
import { errorMessage } from "../../../i18n/errors";
import { useLanguage } from "../../../i18n/use-language";
import { formatInstantInShopTime } from "../../../lib/dates/shop-time";
import { BookingConfirmationError } from "../../../lib/errors/domain-errors";
import { formatDateNumeric } from "../../../lib/i18n/format";
import { useBack } from "../../../lib/navigation/use-back";
import { useStepBack } from "../../../lib/navigation/use-step-back";
import { OverrideDialog } from "../../availability/OverrideDialog";
import { DateStep, TimeStep } from "../../availability/steps";
import { fitsBefore } from "../../booking-type/presets";
import type { BookingPresets } from "../../booking-type/presets";
import { CustomerPicker } from "../../customers/CustomerPicker";
import type { PickedCustomer } from "../../customers/CustomerPicker";
import { CategoryCards } from "../../services/CategoryCards";
import { categoryCards, servicesIn } from "../../services/category-step";
import { priceText } from "../../services/price-text";
import { invalidateAgendaEffects } from "../agenda-query-keys";
import { AgreedPriceFields } from "../AgreedPriceFields";
import { confirmationCovers, parseAgreedPrice } from "../agreed-price";
import { staffBookSteps, visibleFlow } from "./flow";
import { MAX_BOOKING_NOTES_LENGTH, STAFF_BOOK_TEST_IDS } from "./types";
import type { StaffBookingAdapter, StaffBookingOption, StaffBookingStep } from "./types";

type Props = {
  adapter: StaffBookingAdapter;
  onDone: () => void;
  presets: BookingPresets;
};

// Shared stepped booking flow for owner and professional. Routes pass a role adapter and remount via `key` on focus or preset change.
export function StaffBookingFlow({ adapter, onDone, presets }: Props) {
  const { t } = useTranslation();
  const language = useLanguage();
  const router = useRouter();
  const back = useBack();
  const queryClient = useQueryClient();
  const testIDs = STAFF_BOOK_TEST_IDS[adapter.testPrefix];
  const today = formatInstantInShopTime(new Date()).localDate;

  const [reschedule, setReschedule] = useState(false);
  const slotPreset = presets.startsAt !== null && !reschedule;
  const steps = staffBookSteps({
    customerKnown: presets.customerId !== null,
    hasProfessional: adapter.hasProfessionalStep,
    slotPreset,
  });
  const [trail, setTrail] = useState<StaffBookingStep[]>([steps[0]]);
  const step = trail[trail.length - 1];
  const [addingCustomer, setAddingCustomer] = useState(false);
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [selectedCustomer, setSelectedCustomer] = useState<PickedCustomer | null>(null);
  const [selectedServiceId, setSelectedServiceId] = useState<string | null>(null);
  const [selectedProfessionalServiceId, setSelectedProfessionalServiceId] = useState<string | null>(null);
  const [localDate, setLocalDate] = useState(presets.localDate ?? today);
  const [startsAt, setStartsAt] = useState<string | null>(presets.startsAt);
  // The instant the staff confirmed (not free): only counts while it is still the chosen one.
  const [confirmedAt, setConfirmedAt] = useState<string | null>(null);
  const [needsConfirmation, setNeedsConfirmation] = useState<string[] | null>(null);
  const [notes, setNotes] = useState("");
  const [agreedPrice, setAgreedPrice] = useState("");
  const [agreedDuration, setAgreedDuration] = useState("");
  const [error, setError] = useState<string | null>(null);
  // A ref, not state: two taps in the same frame both see stale "pending" and would each book.
  const inFlight = useRef(false);
  const go = (next: StaffBookingStep) => setTrail((existing) => [...existing, next]);
  const reopenDate = (existing: StaffBookingStep[]): StaffBookingStep[] => {
    const reviewIndex = existing.indexOf("review");

    return [...(reviewIndex >= 0 ? existing.slice(0, reviewIndex) : existing), "date"];
  };

  // Preset never writes selectedCustomer: one source of truth for booking, refresh, and summary name.
  const bookedCustomerId = presets.customerId ?? selectedCustomer?.id ?? null;
  const customerName = presets.customerId !== null
    ? (adapter.presetCustomer.customer?.fullName ?? "")
    : (selectedCustomer?.name ?? "");

  const activeChoices = useMemo(
    () =>
      adapter.choices.filter(
        (option) => !slotPreset || !presets.startsAt || fitsBefore(presets.startsAt, presets.until, option.durationMinutes),
      ),
    [adapter.choices, presets.startsAt, presets.until, slotPreset],
  );
  // Each service once, preserving catalogue order (owner uses base service metadata).
  const serviceOptions = useMemo(() => {
    const seen = new Map<string, StaffBookingOption>();

    for (const option of activeChoices) {
      if (!seen.has(option.serviceId)) seen.set(option.serviceId, option);
    }

    return [...seen.values()];
  }, [activeChoices]);
  const professionalOptions = activeChoices.filter((option) => option.serviceId === selectedServiceId);
  const choice = activeChoices.find((option) => option.professionalServiceId === selectedProfessionalServiceId) ?? null;
  const onRequest = choice ? choice.priceOnRequest || choice.priceCents === null : false;
  const agreed = onRequest && choice ? parseAgreedPrice(agreedPrice, agreedDuration, choice.durationMinutes) : null;
  const trimmedNotes = notes.trim();
  const notesTooLong = trimmedNotes.length > MAX_BOOKING_NOTES_LENGTH;
  const chosen = startsAt ? formatInstantInShopTime(new Date(startsAt)) : null;

  const cards = categoryCards(serviceOptions, (option) => option.serviceId, adapter.categories);
  const listIn = (id: string | null) =>
    servicesIn(serviceOptions, (option) => option.serviceId, (option) => option.serviceName, adapter.categories, id);
  const inCategory = step === "service" && cards.length > 0 && categoryId !== null;
  const view = step === "service" && cards.length > 0 && categoryId === null ? "category" : step;
  const flow = visibleFlow(steps, cards.length > 0);
  // A failed refresh never throws away already-loaded choices: it blocks only while choices are empty.
  const blockingError = Boolean(adapter.loadError) && adapter.choices.length === 0;

  const presetGuard = Boolean(presets.customerId && !adapter.presetCustomer.customer);
  const stepsVisible = !presetGuard && adapter.emptyState === null;

  const goBack = () => {
    if (addingCustomer) setAddingCustomer(false);
    else if (inCategory) setCategoryId(null);
    else if (trail.length > 1) setTrail((existing) => existing.slice(0, -1));
    else back();
  };
  useStepBack(stepsVisible && (addingCustomer || inCategory || trail.length > 1), goBack);

  const chooseCategory = (id: string) => {
    setCategoryId(id);
    if (listIn(id).some((option) => option.serviceId === selectedServiceId)) return;
    setSelectedServiceId(null);
    setSelectedProfessionalServiceId(null);
    if (!slotPreset) setStartsAt(null);
  };

  const selectOption = (option: StaffBookingOption) => {
    setSelectedServiceId(option.serviceId);
    setSelectedProfessionalServiceId(option.professionalServiceId);
    if (option.professionalServiceId !== selectedProfessionalServiceId) {
      setAgreedPrice("");
      setAgreedDuration(String(option.durationMinutes));
    }
    if (!slotPreset) setStartsAt(null);
    setError(null);
    go(slotPreset ? "review" : "date");
  };

  const book = useMutation({
    mutationFn: ({ confirmed }: { confirmed: boolean }) => {
      if (!selectedProfessionalServiceId || !bookedCustomerId || !startsAt) throw new Error("INCOMPLETE");

      return adapter.book({
        customerId: bookedCustomerId,
        notes: trimmedNotes || null,
        override: confirmed,
        professionalServiceId: selectedProfessionalServiceId,
        startsAt,
        ...(agreed ? { agreedPriceCents: agreed.agreedPriceCents, durationMinutes: agreed.durationMinutes } : {}),
      });
    },
    onError: (err) => {
      inFlight.current = false;
      if (err instanceof BookingConfirmationError) {
        setNeedsConfirmation(err.reasons);

        return;
      }
      void queryClient.invalidateQueries({ queryKey: ["available-slots"] });
      void queryClient.invalidateQueries({ queryKey: ["professional-slots"] });
      setStartsAt(null);
      if (slotPreset) {
        setReschedule(true);
        setTrail(reopenDate);
      } else {
        setTrail((existing) => existing.slice(0, existing.indexOf("time") + 1));
      }
      setError(errorMessage(err, t, t("staffBook.bookError")));
    },
    onSuccess: () => {
      // Keep inFlight locked until this instance unmounts on restart.
      invalidateAgendaEffects(queryClient, bookedCustomerId);
      for (const queryKey of adapter.extraInvalidationKeys) {
        void queryClient.invalidateQueries({ queryKey: [...queryKey] });
      }
      onDone();
      router.navigate({
        params: { booked: "1", date: chosen?.localDate ?? localDate },
        pathname: adapter.agendaPath,
      });
    },
  });

  // A background refresh can drop the chosen service (deactivated or no longer fits the slot).
  useEffect(() => {
    if (adapter.isLoading || adapter.loadError || adapter.noShop || adapter.emptyState !== null) return;
    if (inFlight.current || book.isPending || book.isSuccess) return;
    if (step !== "date" && step !== "time" && step !== "review") return;
    if (selectedProfessionalServiceId === null || choice !== null) return;
    setSelectedServiceId(null);
    setSelectedProfessionalServiceId(null);
    setConfirmedAt(null);
    if (!slotPreset) setStartsAt(null);
    setTrail((existing) => {
      const index = existing.indexOf("service");

      return index >= 0 ? existing.slice(0, index + 1) : existing;
    });
    setError(t("staffBook.serviceGone"));
  }, [adapter.emptyState, adapter.isLoading, adapter.loadError, adapter.noShop, book.isPending, book.isSuccess, choice, selectedProfessionalServiceId, slotPreset, step, t]);

  const confirm = (confirmed = confirmationCovers(confirmedAt !== null && confirmedAt === startsAt, agreed)) => {
    if (!choice || !startsAt || !bookedCustomerId || !selectedProfessionalServiceId || inFlight.current || book.isPending || notesTooLong || (onRequest && agreed === null)) return;
    inFlight.current = true;
    book.mutate({ confirmed });
  };

  if (presetGuard) {
    return (
      <Screen className="flex-1 bg-canvas" edges={["top", "left", "right"]}>
        <View className="items-center p-5">
          <View className="w-full max-w-[420px] gap-4">
            <ScreenHeader backLabel={t("common.back")} onBack={back} title={t("staffBook.confirm")} />
            {adapter.presetCustomer.isLoading ? (
              <View testID={testIDs.loading}>
                <SkeletonBlock height={96} width={320} />
              </View>
            ) : adapter.presetCustomer.error ? (
              <ErrorRetry
                message={errorMessage(adapter.presetCustomer.error, t, t("staffBook.loadError"))}
                onRetry={adapter.onRetry}
                testID={testIDs.retry}
              />
            ) : adapter.noShop ? (
              <EmptyState title={t("common.noShop")} />
            ) : adapter.presetCustomer.notFound ? (
              <EmptyState testID={testIDs.presetNotFound} title={t("customers.notFound")} />
            ) : null}
          </View>
        </View>
      </Screen>
    );
  }

  if (adapter.emptyState !== null) {
    return (
      <Screen className="flex-1 bg-canvas" edges={["top", "left", "right"]}>
        <View className="items-center p-5">
          <View className="w-full max-w-[420px] gap-4">
            <ScreenHeader backLabel={t("common.back")} onBack={back} title={t("staffBook.confirm")} />
            {adapter.emptyState}
          </View>
        </View>
      </Screen>
    );
  }

  const serviceRowLabel = (option: StaffBookingOption) =>
    `${option.serviceName} · ${option.baseDurationMinutes} min · ${priceText(t, option.basePriceCents, option.basePriceOnRequest)}`;

  const professionalRowLabel = (option: StaffBookingOption) => {
    const differs =
      option.durationMinutes !== option.baseDurationMinutes ||
      option.priceCents !== option.basePriceCents ||
      option.priceOnRequest !== option.basePriceOnRequest;

    return differs
      ? `${option.professionalName} · ${option.durationMinutes} min · ${priceText(t, option.priceCents, option.priceOnRequest)}`
      : option.professionalName;
  };

  const reviewRows = [
    [t("common.customer"), customerName],
    ...(adapter.hasProfessionalStep ? [[t("book.summary.professional"), choice?.professionalName ?? ""]] : []),
    [t("book.summary.service"), choice?.serviceName ?? ""],
    [t("book.summary.duration"), choice ? `${choice.durationMinutes} min` : ""],
    [t("book.summary.price"), priceText(t, choice?.priceCents, choice?.priceOnRequest)],
    [t("book.summary.date"), chosen ? formatDateNumeric(chosen.localDate, language) : ""],
    [t("book.summary.time"), chosen?.localTime ?? ""],
  ];

  return (
    <Screen className="flex-1 bg-canvas" edges={["top", "left", "right"]}>
      <KeyboardAwareScrollView bottomOffset={24} className="flex-1" keyboardShouldPersistTaps="handled">
        <View className="items-center p-5">
          <View className="w-full max-w-[420px] gap-4">
            <ScreenHeader backLabel={t("common.back")} onBack={goBack} title={t(`staffBook.titles.${view}`)} />
            <StepBar
              canSelect={(key) => trail.includes(key === "category" ? "service" : (key as StaffBookingStep))}
              currentKey={view}
              label={t("book.stepOf", { current: flow.indexOf(view) + 1, name: t(`staffBook.steps.${view}`), total: flow.length })}
              onSelect={(key) => {
                if (key === "category") setCategoryId(null);
                setTrail((existing) => existing.slice(0, existing.indexOf(key === "category" ? "service" : (key as StaffBookingStep)) + 1));
              }}
              steps={flow.map((key) => ({ key, label: t(`staffBook.steps.${key}`) }))}
            />
            <StepError message={error} testID={testIDs.error} />
            {adapter.isLoading ? <SkeletonBlock height={96} width={320} /> : null}
            {adapter.loadError ? (
              <ErrorRetry
                message={errorMessage(adapter.loadError, t, t("staffBook.loadError"))}
                onRetry={adapter.onRetry}
                testID={testIDs.retry}
              />
            ) : null}
            {!adapter.isLoading && !adapter.loadError && adapter.noShop ? <EmptyState title={t("common.noShop")} /> : null}
            <OverrideDialog
              busy={book.isPending}
              onCancel={() => setNeedsConfirmation(null)}
              onConfirm={() => {
                setNeedsConfirmation(null);
                if (startsAt) setConfirmedAt(startsAt);
                confirm(true);
              }}
              reasons={needsConfirmation ?? []}
              visible={needsConfirmation !== null}
            />

            {!blockingError && !adapter.noShop ? (
              <>
                {step === "customer" ? (
                  <CustomerPicker
                    adding={addingCustomer}
                    create={adapter.createCustomer}
                    findByName={adapter.findCustomersByName}
                    onAddingChange={setAddingCustomer}
                    onPick={(picked) => {
                      if (picked.id !== selectedCustomer?.id) {
                        setNotes("");
                        setError(null);
                      }
                      setSelectedCustomer(picked);
                      setAddingCustomer(false);
                      setCategoryId(null);
                      go("service");
                    }}
                    selectedId={bookedCustomerId}
                    shopId={adapter.shopId}
                    testIDs={testIDs.picker}
                  />
                ) : null}

                {step === "service" && slotPreset && !adapter.isLoading && !adapter.loadingCategories && adapter.choices.length > 0 && activeChoices.length === 0 ? (
                  <>
                    <EmptyState title={t("staffBook.noFit")} />
                    <Button
                      label={t("bookingType.chooseOtherTime")}
                      onPress={() => { setReschedule(true); setStartsAt(null); setError(null); }}
                      testID={testIDs.otherTime}
                    />
                  </>
                ) : null}

                {step === "service" && adapter.loadingCategories ? <SkeletonBlock height={96} width={320} /> : null}
                {view === "category" ? <CategoryCards cards={cards} onChoose={chooseCategory} /> : null}
                {view === "service" && !adapter.loadingCategories && activeChoices.length > 0 ? (
                  <RadioBlock
                    items={listIn(categoryId).map((option) => ({
                      key: adapter.hasProfessionalStep ? option.serviceId : option.professionalServiceId,
                      label: serviceRowLabel(option),
                      onPress: () => {
                        if (adapter.hasProfessionalStep) {
                          if (option.serviceId !== selectedServiceId) setSelectedProfessionalServiceId(null);
                          setSelectedServiceId(option.serviceId);
                          if (!slotPreset) setStartsAt(null);
                          setError(null);
                          go("professional");
                        } else {
                          selectOption(option);
                        }
                      },
                      selected: adapter.hasProfessionalStep
                        ? option.serviceId === selectedServiceId
                        : option.professionalServiceId === selectedProfessionalServiceId,
                    }))}
                    testID={testIDs.services}
                  />
                ) : null}

                {step === "professional" ? (
                  <RadioBlock
                    items={professionalOptions.map((option) => ({
                      key: option.professionalServiceId,
                      label: professionalRowLabel(option),
                      onPress: () => selectOption(option),
                      selected: option.professionalServiceId === selectedProfessionalServiceId,
                    }))}
                    testID={testIDs.professionals}
                  />
                ) : null}

                {step === "date" ? (
                  <DateStep
                    localDate={localDate}
                    onChange={(date) => { setLocalDate(date); setStartsAt(null); setError(null); }}
                    onContinue={() => go("time")}
                    professionalId={choice?.professionalId || undefined}
                    staff
                    testID={testIDs.continueDate}
                    today={today}
                  />
                ) : null}

                {step === "time" && choice ? (
                  <TimeStep
                    localDate={localDate}
                    onContinue={() => go("review")}
                    onSelect={(value, confirmed) => { setError(null); setStartsAt(value); setConfirmedAt(confirmed ? value : null); }}
                    professionalId={choice.professionalId}
                    professionalServiceId={choice.professionalServiceId}
                    staff
                    startsAt={startsAt}
                    testID={testIDs.continueTime}
                  />
                ) : null}

                {step === "review" ? (
                  <>
                    <Card testID={testIDs.summary} variant="flat">
                      <View className="gap-2">
                        {reviewRows.map(([label, value]) => (
                          <View className="flex-row justify-between gap-3" key={label}>
                            <Text className="text-sm font-sans text-neutral-600">{label}</Text>
                            <Text className="flex-shrink text-right text-sm font-sans-semibold text-ink">{value}</Text>
                          </View>
                        ))}
                      </View>
                    </Card>
                    {slotPreset ? (
                      <Button
                        label={t("staffBook.changeTime")}
                        onPress={() => { setReschedule(true); setStartsAt(null); setError(null); setTrail(reopenDate); }}
                        testID={testIDs.changeTime}
                        variant="outline"
                      />
                    ) : null}
                    {onRequest ? (
                      <AgreedPriceFields
                        duration={agreedDuration}
                        onDuration={setAgreedDuration}
                        onPrice={setAgreedPrice}
                        price={agreedPrice}
                        testPrefix={testIDs.pricePrefix}
                      />
                    ) : null}
                    <Input
                      error={notesTooLong ? t("book.notesTooLong") : undefined}
                      label={t("book.notes")}
                      multiline
                      onChangeText={setNotes}
                      placeholder={t("examples.notes")}
                      testID={testIDs.notes}
                      value={notes}
                    />
                    <Button
                      disabled={!choice || !startsAt || book.isPending || notesTooLong || (onRequest && agreed === null)}
                      label={t("staffBook.confirm")}
                      onPress={() => confirm()}
                      size="lg"
                      testID={testIDs.confirm}
                    />
                  </>
                ) : null}
              </>
            ) : null}
          </View>
        </View>
      </KeyboardAwareScrollView>
    </Screen>
  );
}
