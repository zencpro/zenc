import { useMutation, useQueries, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";

import { ProfessionalCard } from "../../components/domain/ProfessionalCard";
import { ScreenHeader } from "../../components/domain/ScreenHeader";
import { formatPriceBRL } from "../../components/domain/ServiceCard";
import { SkeletonBlock } from "../../components/domain/SkeletonLoader";
import { StepBar } from "../../components/domain/StepBar";
import { Toast } from "../../components/domain/Toast";
import { Button } from "../../components/ui/Button";
import { Card } from "../../components/ui/Card";
import { Screen } from "../../components/ui/Screen";
import { errorMessage } from "../../i18n/errors";
import { useLanguage } from "../../i18n/use-language";
import { formatInstantInShopTime } from "../../lib/dates/shop-time";
import { formatDateNumeric } from "../../lib/i18n/format";
import { useStepBack } from "../../lib/navigation/use-step-back";
import { useSupabaseSession } from "../../providers/AppProviders";
import { useWeekdaySlots } from "./customer-flow/use-weekday-slots";
import { WeekdayList } from "./customer-flow/WeekdayList";
import { PlanCard } from "./PlanCard";
import { buildPlanOffers } from "./plan-offers";
import type { PlanOffer, PlanOfferProfessional } from "./plan-offers";
import { listPlansForProfessional } from "./plans-api";
import { recurrenceLabel } from "./pricing";
import { planValue } from "./price-text";
import { PlanSummary } from "./PlanSummary";
import type { CustomerNameMatch } from "../customers/api";
import { CustomerPicker } from "../customers/CustomerPicker";
import type { PickedCustomer } from "../customers/CustomerPicker";
import type { NewCustomer } from "../customers/NewCustomerForm";
import { OverrideDialog } from "../availability/OverrideDialog";
import { TimeStep } from "../availability/steps";
import { BookingConfirmationError } from "../../lib/errors/domain-errors";
import { createRecurrenceForCustomer } from "./requests-api";

type Props = {
  // Owner: the active professionals; professional: just themself. With more than one, the flow has a Professional step.
  professionals: { avatarUrl: string | null; id: string; name: string }[];
  customers: { id: string; name: string }[];
  // Saves a customer typed in "Novo cliente" (the owner's or the professional's), and the form looks them up by name first.
  createCustomer: (input: NewCustomer) => Promise<PickedCustomer>;
  findCustomersByName?: (name: string) => Promise<CustomerNameMatch[]>;
  // The series was created: refresh and leave.
  onCreated: () => void;
  // Back on the first step.
  onExit: () => void;
  // Server-side customer search (the professional's customers); the owner's list is filtered locally.
  onSearch?: (term: string) => void;
  today: string;
};

type Step = "professional" | "customer" | "plan" | "review" | "time" | "weekday";
const WEEKDAY_KEYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"] as const;

// Staff create a recurring plan for a customer (no account needed) with the same steps as every booking:
// customer › plan › [professional] › weekday › time › review › create. Plans and prices come from the professionals' plans.
export function ManualRecurrenceFlow({ professionals, customers, createCustomer, findCustomersByName, onCreated, onExit, onSearch, today }: Props) {
  const { t } = useTranslation();
  const language = useLanguage();
  const queryClient = useQueryClient();
  const { supabase } = useSupabaseSession();
  const withProfessionalStep = professionals.length > 1;
  const flow: string[] = ["customer", "plan", ...(withProfessionalStep ? ["professional"] : []), "weekday", "time", "review", "send"];
  const [trail, setTrail] = useState<Step[]>(["customer"]);
  const step = trail[trail.length - 1];
  const [search, setSearch] = useState("");
  const [customerId, setCustomerId] = useState<string | null>(null);
  // A customer just saved is not in the list yet: keep the pick itself.
  const [picked, setPicked] = useState<PickedCustomer | null>(null);
  const [addingCustomer, setAddingCustomer] = useState(false);
  const [offer, setOffer] = useState<PlanOffer | null>(null);
  const [professional, setProfessional] = useState<PlanOfferProfessional | null>(null);
  const [weekday, setWeekday] = useState<number | null>(null);
  const [startsAt, setStartsAt] = useState<string | null>(null);
  // The instant the staff confirmed (a time that is not free): the series is then marked so its later occurrences never become conflicts.
  const [confirmedAt, setConfirmedAt] = useState<string | null>(null);
  const [needsConfirmation, setNeedsConfirmation] = useState<string[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const go = (next: Step) => setTrail((existing) => [...existing, next]);
  // The new-customer form is part of step 1: Back closes only it.
  const goBack = () => {
    if (addingCustomer) setAddingCustomer(false);
    else if (trail.length > 1) setTrail((existing) => existing.slice(0, -1));
    else onExit();
  };
  useStepBack(addingCustomer || trail.length > 1, goBack);

  const planQueries = useQueries({
    queries: professionals.map((item) => ({ queryFn: () => listPlansForProfessional(supabase, item.id), queryKey: ["professional-plans", item.id] })),
  });
  const plansLoading = planQueries.some((query) => query.isLoading);
  const offers = buildPlanOffers(professionals, Object.fromEntries(professionals.map((item, index) => [item.id, planQueries[index]?.data ?? []])));

  // Staff can start a plan on any weekday (a closed one is confirmed with the first time), so only the dates are needed here.
  const { dates } = useWeekdaySlots({ professionalId: professional?.professionalId ?? "", professionalServiceId: professional?.professionalServiceId ?? "", enabled: false, today });
  const chosen = startsAt ? formatInstantInShopTime(new Date(startsAt)) : null;
  const customer = customers.find((candidate) => candidate.id === customerId) ?? (picked?.id === customerId ? picked : null);
  const term = search.trim().toLowerCase();
  const shownCustomers = customers.filter((candidate) => !term || candidate.name.toLowerCase().includes(term));
  const weekdayName = weekday ? t(`owner.schedule.weekdays.${WEEKDAY_KEYS[weekday - 1]}`) : "";

  const choosePlan = (candidate: PlanOffer) => {
    setOffer(candidate);
    setWeekday(null);
    setStartsAt(null);
    // One professional offers it (or the professional role): no choice to make, the Professional step lists only those who offer it.
    if (withProfessionalStep) {
      setProfessional(null);
      go("professional");
    } else {
      setProfessional(candidate.professionals[0] ?? null);
      go("weekday");
    }
  };

  const create = useMutation({
    mutationFn: ({ confirmed }: { confirmed: boolean }) => createRecurrenceForCustomer(supabase, { override: confirmed, professionalServiceId: professional?.professionalServiceId ?? "", customerId: customerId ?? "", startDate: chosen?.localDate ?? "", startTime: chosen?.localTime ?? "", weeks: offer?.weeks ?? 1 }),
    onError: (caught) => {
      // The first time stopped being free while the staff were deciding: ask, keeping the choice.
      if (caught instanceof BookingConfirmationError) {
        setNeedsConfirmation(caught.reasons);

        return;
      }
      setError(errorMessage(caught, t, t("recurrence.sendError")));
      // The time may have just been taken: drop the stale choice, go back to the times and reload them.
      setStartsAt(null);
      setTrail((existing) => existing.slice(0, existing.indexOf("time") + 1));
      void queryClient.invalidateQueries({ queryKey: ["available-slots"] });
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["owner-recurring"] });
      void queryClient.invalidateQueries({ queryKey: ["professional-agenda"] });
      void queryClient.invalidateQueries({ queryKey: ["owner-agenda"] });
      onCreated();
    },
  });

  const value = offer ? planValue(t, offer.priceCents, offer.weeks) : null;

  return (
    <Screen className="flex-1 bg-canvas" edges={["top", "left", "right"]}>
      <KeyboardAwareScrollView bottomOffset={24} className="flex-1" keyboardShouldPersistTaps="handled">
        <View className="items-center p-5">
          <View className="w-full max-w-[420px] gap-4">
            <ScreenHeader backLabel={t("common.back")} onBack={goBack} title={t(`recurrence.manual.${step}Title`)} />
            <StepBar
              canSelect={(key) => trail.includes(key as Step)}
              currentKey={step}
              label={t("book.stepOf", { current: flow.indexOf(step) + 1, name: t(`recurrence.manual.steps.${step}`), total: flow.length })}
              onSelect={(key) => setTrail((existing) => existing.slice(0, existing.indexOf(key as Step) + 1))}
              steps={flow.map((key) => ({ key, label: t(`recurrence.manual.steps.${key as Step | "send"}`) }))}
            />

            {step === "customer" ? (
              <CustomerPicker
                adding={addingCustomer}
                create={createCustomer}
                customers={shownCustomers}
                findByName={findCustomersByName}
                onAddingChange={setAddingCustomer}
                onPick={(next) => { setPicked(next); setCustomerId(next.id); go("plan"); }}
                onSearch={(next) => { setSearch(next); onSearch?.(next); }}
                search={search}
                selectedId={customerId}
                testIDs={{ add: "manual-new-customer", back: "manual-new-customer-back", form: "manual-new-customer", list: "manual-customer-list", search: "manual-customer-search" }}
              />
            ) : null}

            {step === "plan" ? (
              <>
                {plansLoading ? <SkeletonBlock height={72} width={320} /> : null}
                {!plansLoading && offers.length === 0 ? <Text className="text-sm font-sans text-neutral-600">{t("recurrence.noPlansShop")}</Text> : null}
                {offers.map((candidate) => {
                  const amount = planValue(t, candidate.priceCents, candidate.weeks);

                  return (
                    <PlanCard
                      amountText={formatPriceBRL(amount.amountCents)}
                      caption={amount.caption}
                      key={candidate.planId}
                      normalText={t("recurrence.normalPrice", { price: formatPriceBRL(candidate.normalCents) })}
                      onPress={() => choosePlan(candidate)}
                      periodicity={recurrenceLabel(t, candidate.weeks)}
                      testID={`offer-${candidate.planId}`}
                      title={candidate.name}
                    />
                  );
                })}
              </>
            ) : null}

            {step === "professional" && offer ? (
              offer.professionals.map((item) => (
                <ProfessionalCard avatarUrl={item.avatarUrl} key={item.professionalId} name={item.professionalName} onPress={() => { setProfessional(item); setWeekday(null); setStartsAt(null); go("weekday"); }} testID={`offer-professional-${item.professionalId}`} />
              ))
            ) : null}

            {step === "weekday" ? (
              <WeekdayList dates={dates} disabledDays={[]} onSelect={(day) => { setWeekday(day); setStartsAt(null); go("time"); }} selectedDay={weekday} />
            ) : null}

            {step === "time" && weekday && professional ? (
              <>
                <Text className="text-sm font-sans text-neutral-600">{t("recurrence.everyWeekday", { weekday: weekdayName })} · {t("recurrence.startsOn", { date: formatDateNumeric(dates[weekday], language) })}</Text>
                <TimeStep localDate={dates[weekday]} onContinue={() => go("review")} onSelect={(value, confirmed) => { setStartsAt(value); setConfirmedAt(confirmed ? value : null); }} professionalId={professional.professionalId} professionalServiceId={professional.professionalServiceId} staff startsAt={startsAt} testID="manual-continue" />
              </>
            ) : null}

            {step === "review" && offer && professional && chosen && value ? (
              <>
                <Card testID="manual-summary">
                  <View className="gap-2">
                    <PlanSummary amountText={formatPriceBRL(value.amountCents)} caption={value.caption} normalText={t("recurrence.normalPrice", { price: formatPriceBRL(offer.normalCents) })} periodicity={recurrenceLabel(t, offer.weeks)} title={offer.name} />
                    <Text className="text-sm font-sans text-neutral-700">{customer?.name}</Text>
                    <Text className="text-sm font-sans text-neutral-700">{professional.professionalName}</Text>
                    <Text className="text-sm font-sans text-neutral-700">{t("recurrence.everyWeekday", { weekday: weekdayName })}</Text>
                    <Text className="text-sm font-sans text-neutral-700" style={{ fontVariant: ["tabular-nums"] }}>{t("recurrence.startsOn", { date: formatDateNumeric(chosen.localDate, language) })} · {chosen.localTime}</Text>
                  </View>
                </Card>
                <Button disabled={create.isPending} label={t("owner.recurring.create")} onPress={() => create.mutate({ confirmed: confirmedAt !== null && confirmedAt === startsAt })} size="lg" testID="manual-recurrence-save" />
              </>
            ) : null}
            <OverrideDialog
              busy={create.isPending}
              onCancel={() => setNeedsConfirmation(null)}
              onConfirm={() => {
                setNeedsConfirmation(null);
                if (startsAt) setConfirmedAt(startsAt);
                create.mutate({ confirmed: true });
              }}
              reasons={needsConfirmation ?? []}
              visible={needsConfirmation !== null}
            />
            <Toast message={error ?? ""} onDismiss={() => setError(null)} variant="error" visible={error !== null} />
          </View>
        </View>
      </KeyboardAwareScrollView>
    </Screen>
  );
}
