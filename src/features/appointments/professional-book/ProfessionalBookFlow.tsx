import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";

import { EmptyState } from "../../../components/domain/EmptyState";
import { RadioBlock } from "../../../components/domain/RadioBlock";
import { ScreenHeader } from "../../../components/domain/ScreenHeader";
import { StepBar } from "../../../components/domain/StepBar";
import { SkeletonBlock } from "../../../components/domain/SkeletonLoader";
import { StepError } from "../../../components/domain/StepError";
import { Button } from "../../../components/ui/Button";
import { Screen } from "../../../components/ui/Screen";
import { errorMessage } from "../../../i18n/errors";
import { useLanguage } from "../../../i18n/use-language";
import { formatInstantInShopTime } from "../../../lib/dates/shop-time";
import { formatDateNumeric } from "../../../lib/i18n/format";
import { useBack } from "../../../lib/navigation/use-back";
import { useFreshOnFocus } from "../../../lib/navigation/use-fresh-on-focus";
import { useStepBack } from "../../../lib/navigation/use-step-back";
import { useSupabaseSession } from "../../../providers/AppProviders";
import { OverrideDialog } from "../../availability/OverrideDialog";
import { DateStep, TimeStep } from "../../availability/steps";
import { BookingConfirmationError } from "../../../lib/errors/domain-errors";
import { fitsBefore, parsePresets } from "../../booking-type/presets";
import { getMyClient } from "../../clients/api";
import { findCustomersByName } from "../../customers/api";
import { getMyProfessionalProfile, listMyProfessionalServices } from "../../professionals/api";
import { CategoryCards } from "../../services/CategoryCards";
import { categoryCards, servicesIn } from "../../services/category-step";
import { priceText } from "../../services/price-text";
import { useServiceCategories } from "../../services/use-service-categories";
import { AgreedPriceFields } from "../AgreedPriceFields";
import { confirmationCovers, parseAgreedPrice } from "../agreed-price";
import { CustomerPicker } from "../../customers/CustomerPicker";
import type { PickedCustomer } from "../../customers/CustomerPicker";
import { bookAsProfessional, professionalFindOrCreateCustomer, searchMyCustomers } from "../professional-booking";
import { bookSteps } from "./flow";
import type { BookStep } from "./flow";

// The professional's "Serviço comum": customer > category > service > date > time > review, on their own calendar (no professional step).
// The category is part of the "service" step (it only exists when some service on offer is in one), kept in `categoryId`.
export function ProfessionalBookFlow() {
  const { generation, restart } = useFreshOnFocus();

  return <BookSteps key={generation} onDone={restart} />;
}

function BookSteps({ onDone }: { onDone: () => void }) {
  const { t } = useTranslation();
  const language = useLanguage();
  const router = useRouter();
  const back = useBack();
  const queryClient = useQueryClient();
  const { profile, supabase } = useSupabaseSession();
  // A free slot tapped on the agenda fixes date and time; the client screen fixes the customer (see the route contract in the plan).
  const presets = parsePresets(useLocalSearchParams());
  const [reschedule, setReschedule] = useState(false);
  const slotPreset = presets.startsAt !== null && !reschedule;
  const steps = bookSteps({ customerKnown: presets.customerId !== null, slotPreset });
  const [trail, setTrail] = useState<BookStep[]>([steps[0]]);
  const step = trail[trail.length - 1];
  const today = formatInstantInShopTime(new Date()).localDate;
  const [term, setTerm] = useState("");
  const [addingCustomer, setAddingCustomer] = useState(false);
  const [customer, setCustomer] = useState<PickedCustomer | null>(presets.customerId ? { id: presets.customerId, name: "" } : null);
  const [professionalServiceId, setProfessionalServiceId] = useState<string | null>(null);
  const [localDate, setLocalDate] = useState(presets.localDate ?? today);
  const [startsAt, setStartsAt] = useState<string | null>(presets.startsAt);
  const [agreedPrice, setAgreedPrice] = useState("");
  const [agreedDuration, setAgreedDuration] = useState("");
  const [error, setError] = useState<string | null>(null);
  // A ref, not state: two taps in the same frame both see the stale "pending" and each would book.
  const inFlight = useRef(false);
  // The instant the staff confirmed (a time that is not free): it only counts while it is still the chosen one.
  const [confirmedAt, setConfirmedAt] = useState<string | null>(null);
  const [needsConfirmation, setNeedsConfirmation] = useState<string[] | null>(null);
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const go = (next: BookStep) => setTrail((existing) => [...existing, next]);

  const professional = useQuery({ queryFn: () => getMyProfessionalProfile(supabase), queryKey: ["my-professional-profile", profile?.userId] });
  const services = useQuery({ queryFn: () => listMyProfessionalServices(supabase), queryKey: ["my-professional-services"] });
  const categories = useServiceCategories(professional.data?.shopId);
  const customers = useQuery({ queryFn: () => searchMyCustomers(supabase, term), queryKey: ["professional-customers", term] });
  const client = useQuery({ enabled: presets.customerId !== null, queryFn: () => getMyClient(supabase, presets.customerId ?? ""), queryKey: ["my-client", presets.customerId] });
  // At a tapped slot only the services that end before the next appointment are offered.
  const assigned = (services.data ?? []).filter((service) => service.active);
  const activeServices = assigned.filter((service) => !slotPreset || !presets.startsAt || fitsBefore(presets.startsAt, presets.until, service.durationMinutes));
  const service = activeServices.find((candidate) => candidate.professionalServiceId === professionalServiceId) ?? null;
  const onRequest = service !== null && service.priceCents === null;
  const agreed = onRequest && service ? parseAgreedPrice(agreedPrice, agreedDuration, service.durationMinutes) : null;
  const chosen = startsAt ? formatInstantInShopTime(new Date(startsAt)) : null;

  // Cards and lists are of what is on offer now: at a tapped slot, only what fits there.
  const cards = categoryCards(activeServices, (option) => option.serviceId, categories.data ?? []);
  const listIn = (id: string | null) => servicesIn(activeServices, (option) => option.serviceId, (option) => option.serviceName, categories.data ?? [], id);
  const loadingCategories = professional.isLoading || categories.pending;
  const view = step === "service" && cards.length > 0 && categoryId === null ? "category" : step;
  const flow: readonly (BookStep | "category")[] = cards.length > 0 ? steps.flatMap((key) => (key === "service" ? (["category", key] as const) : [key])) : steps;
  // Back from a category's services returns to the cards before it leaves the step.
  const inCategory = step === "service" && cards.length > 0 && categoryId !== null;
  const goBack = () => {
    // The new-customer form is part of the customer step: Back closes only it.
    if (addingCustomer) setAddingCustomer(false);
    else if (inCategory) setCategoryId(null);
    else if (trail.length > 1) setTrail((existing) => existing.slice(0, -1));
    else back();
  };
  useStepBack(addingCustomer || inCategory || trail.length > 1, goBack);
  const chooseCategory = (id: string) => {
    setCategoryId(id);
    if (listIn(id).some((option) => option.professionalServiceId === professionalServiceId)) return;
    setProfessionalServiceId(null);
    if (!slotPreset) setStartsAt(null);
  };

  const book = useMutation({
    mutationFn: ({ confirmed }: { confirmed: boolean }) => {
      if (!customer || !professionalServiceId || !startsAt) throw new Error("INCOMPLETE");

      return bookAsProfessional(supabase, {
        customer: { id: customer.id },
        professionalServiceId,
        override: confirmed,
        startsAt,
        ...(agreed ? { agreedPriceCents: agreed.agreedPriceCents, durationMinutes: agreed.durationMinutes } : {}),
      });
    },
    onError: (error) => {
      inFlight.current = false;
      // The time stopped being free while the professional was deciding: ask, keeping the choice.
      if (error instanceof BookingConfirmationError) {
        setNeedsConfirmation(error.reasons);

        return;
      }
      void queryClient.invalidateQueries({ queryKey: ["professional-slots"] });
      void queryClient.invalidateQueries({ queryKey: ["available-slots"] });
      // The time may have been taken: back to the times (the tapped slot: to the date step), and say why.
      setStartsAt(null);
      if (slotPreset) {
        setReschedule(true);
        setTrail((existing) => [...existing.slice(0, existing.indexOf("service") + 1), "date"]);
      } else setTrail((existing) => existing.slice(0, existing.indexOf("time") + 1));
      setError(errorMessage(error, t, t("professional.agenda.bookError")));
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["professional-agenda"] });
      void queryClient.invalidateQueries({ queryKey: ["professional-slots"] });
      void queryClient.invalidateQueries({ queryKey: ["professional-customers"] });
      void queryClient.invalidateQueries({ queryKey: ["available-slots"] });
      onDone();
      router.navigate({ params: { booked: "1", date: chosen?.localDate ?? localDate }, pathname: "/my-agenda" } as never);
    },
  });
  const confirm = (confirmed = confirmationCovers(confirmedAt !== null && confirmedAt === startsAt, agreed)) => {
    if (!startsAt || inFlight.current || book.isPending || (onRequest && agreed === null)) return;
    inFlight.current = true;
    book.mutate({ confirmed });
  };

  const customerName = customer?.name || client.data?.customer.fullName || "";

  // Nothing to book at all: say it before asking for anything.
  if (services.data && assigned.length === 0) {
    return (
      <Screen className="flex-1 bg-canvas" edges={["top", "left", "right"]}>
        <View className="items-center p-5">
          <View className="w-full max-w-[420px] gap-4">
            <ScreenHeader backLabel={t("common.back")} onBack={back} title={t("professional.agenda.book")} />
            <EmptyState title={t("professionalBook.noServices")} />
            <Text className="text-center text-sm font-sans text-neutral-600">{t("professionalBook.askForServices")}</Text>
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
            <ScreenHeader backLabel={t("common.back")} onBack={goBack} title={t(`professionalBook.titles.${view}`)} />
            <StepBar
              canSelect={(key) => trail.includes(key === "category" ? "service" : (key as BookStep))}
              currentKey={view}
              label={t("book.stepOf", { current: flow.indexOf(view) + 1, name: t(`professionalBook.steps.${view}`), total: flow.length })}
              onSelect={(key) => {
                if (key === "category") setCategoryId(null);
                setTrail((existing) => existing.slice(0, existing.indexOf(key === "category" ? "service" : (key as BookStep)) + 1));
              }}
              steps={flow.map((key) => ({ key, label: t(`professionalBook.steps.${key}`) }))}
            />
            <StepError message={error} testID="professional-book-error" />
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

            {step === "customer" ? (
              <CustomerPicker
                adding={addingCustomer}
                create={async (input) => {
                  const created = await professionalFindOrCreateCustomer(supabase, input);

                  void queryClient.invalidateQueries({ queryKey: ["professional-customers"] });

                  return { id: created.id, name: created.fullName };
                }}
                customers={(customers.data ?? []).map((candidate) => ({ id: candidate.id, name: candidate.fullName }))}
                findByName={(name) => findCustomersByName(supabase, name)}
                onAddingChange={setAddingCustomer}
                onPick={(picked) => { setCustomer(picked); setCategoryId(null); go("service"); }}
                onSearch={setTerm}
                search={term}
                selectedId={customer?.id}
                testIDs={{ add: "professional-book-new-customer", back: "professional-book-new-customer-back", form: "professional-book", list: "professional-book-customers", search: "professional-book-search" }}
              />
            ) : null}

            {step === "service" && slotPreset && services.data && activeServices.length === 0 ? (
              <>
                <EmptyState title={t("professionalBook.noFit")} />
                {/* Without the tapped slot every service is offered again, followed by the date and time steps. */}
                <Button label={t("bookingType.chooseOtherTime")} onPress={() => { setReschedule(true); setStartsAt(null); }} testID="professional-book-other-time" />
              </>
            ) : null}

            {step === "service" && loadingCategories ? <SkeletonBlock height={96} width={320} /> : null}
            {view === "category" ? <CategoryCards cards={cards} onChoose={chooseCategory} /> : null}
            {view === "service" && !loadingCategories && activeServices.length > 0 ? (
              <RadioBlock
                items={listIn(categoryId).map((option) => ({
                  key: option.professionalServiceId,
                  label: `${option.serviceName} · ${option.durationMinutes} min · ${priceText(t, option.priceCents)}`,
                  onPress: () => {
                    setProfessionalServiceId(option.professionalServiceId);
                    if (!slotPreset) setStartsAt(null);
                    setAgreedPrice("");
                    setAgreedDuration(String(option.durationMinutes));
                    go(slotPreset ? "review" : "date");
                  },
                  selected: option.professionalServiceId === professionalServiceId,
                }))}
                testID="professional-book-services"
              />
            ) : null}

            {step === "date" ? <DateStep localDate={localDate} onChange={(date) => { setLocalDate(date); setStartsAt(null); }} onContinue={() => go("time")} professionalId={professional.data?.id} staff testID="professional-book-continue-date" today={today} /> : null}

            {step === "time" && professional.data && professionalServiceId ? (
              <TimeStep localDate={localDate} onContinue={() => go("review")} onSelect={(value, confirmed) => { setError(null); setStartsAt(value); setConfirmedAt(confirmed ? value : null); }} staff professionalId={professional.data.id} professionalServiceId={professionalServiceId} startsAt={startsAt} testID="professional-book-continue-time" />
            ) : null}

            {step === "review" ? (
              <>
                <View className="gap-2 rounded-[20px] bg-neutral-50 p-4" testID="professional-book-summary">
                  {[
                    [t("common.customer"), customerName],
                    [t("book.summary.service"), service?.serviceName ?? ""],
                    [t("book.summary.date"), chosen ? formatDateNumeric(chosen.localDate, language) : ""],
                    [t("book.summary.time"), chosen?.localTime ?? ""],
                    [t("professionalBook.price"), priceText(t, service?.priceCents)],
                  ].map(([label, value]) => (
                    <View className="flex-row justify-between gap-3" key={label}>
                      <Text className="text-sm font-sans text-neutral-600">{label}</Text>
                      <Text className="flex-shrink text-right text-sm font-sans-semibold text-ink">{value}</Text>
                    </View>
                  ))}
                </View>
                {slotPreset ? (
                  <Button
                    label={t("professionalBook.changeTime")}
                    onPress={() => { setReschedule(true); setStartsAt(null); go("date"); }}
                    testID="professional-book-change-time"
                    variant="outline"
                  />
                ) : null}
                {onRequest ? <AgreedPriceFields duration={agreedDuration} onDuration={setAgreedDuration} onPrice={setAgreedPrice} price={agreedPrice} testPrefix="professional-book" /> : null}
                <Button disabled={!startsAt || book.isPending || (onRequest && agreed === null)} label={t("professional.agenda.bookConfirm")} onPress={() => confirm()} size="lg" testID="professional-book-confirm" />
              </>
            ) : null}
          </View>
        </View>
      </KeyboardAwareScrollView>
    </Screen>
  );
}
