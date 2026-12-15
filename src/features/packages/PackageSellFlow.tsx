import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";

import { EmptyState } from "../../components/domain/EmptyState";
import { RadioBlock } from "../../components/domain/RadioBlock";
import { ScreenHeader } from "../../components/domain/ScreenHeader";
import { formatPriceBRL } from "../../components/domain/ServiceCard";
import { SkeletonBlock } from "../../components/domain/SkeletonLoader";
import { Button } from "../../components/ui/Button";
import { Screen } from "../../components/ui/Screen";
import { errorMessage } from "../../i18n/errors";
import { useBack } from "../../lib/navigation/use-back";
import { useStepBack } from "../../lib/navigation/use-step-back";
import { useFreshOnFocus } from "../../lib/navigation/use-fresh-on-focus";
import { useSupabaseSession } from "../../providers/AppProviders";
import { fitsBefore } from "../booking-type/presets";
import type { CustomerNameMatch } from "../customers/api";
import { CustomerPicker } from "../customers/CustomerPicker";
import type { PickedCustomer } from "../customers/CustomerPicker";
import type { NewCustomer } from "../customers/NewCustomerForm";
import { sellPackage } from "./api";
import { PackageBookingSteps } from "./BookingSteps";
import { StepBar } from "../../components/domain/StepBar";
import type { BookingChoice } from "./rules";
import { sellSteps } from "./sell-steps";
import type { Package } from "./types";

type Phase = "customer" | "package" | "booking";
const PHASE_STEP = { customer: "customer", package: "package" } as const;
export type SellCustomer = { email?: string | null; fullName: string; id: string };

// "Vender pacote": customer > package > the first booking (service, professional, date, time, review). The sale and the first appointment are
// one transaction (sell_package). With `fixedCustomer` (a professional selling from the client's screen) the customer step is skipped.
export function PackageSellFlow(props: PackageSellFlowProps) {
  const { generation, restart } = useFreshOnFocus();

  return <SellSteps {...props} key={generation} onDone={restart} />;
}

type PackageSellFlowProps = {
  choices: BookingChoice[];
  // Saves a customer typed in "Novo cliente" (the owner's or the professional's); the form looks them up by name first.
  createCustomer: (input: NewCustomer) => Promise<PickedCustomer>;
  customers: SellCustomer[];
  detailPath: string;
  error?: unknown;
  findCustomersByName?: (name: string) => Promise<CustomerNameMatch[]>;
  fixedCustomer?: SellCustomer;
  loading: boolean;
  // The professional chose a free slot beforehand: the first item is booked at `startsAt`, and only a service that ends before `until` (the next
  // appointment, null if none) can be the first item. `onChooseAnotherTime` is offered when none does.
  onChooseAnotherTime?: () => void;
  // Server-side customer search (a professional's customers): the list passed in is already the result, so it is not filtered again here.
  onSearch?: (term: string) => void;
  packages: Package[];
  preset?: { startsAt: string; until: string | null };
};

function SellSteps({ choices, createCustomer, customers, detailPath, findCustomersByName, error, fixedCustomer, loading, onChooseAnotherTime, onDone, onSearch, packages, preset }: PackageSellFlowProps & { onDone: () => void }) {
  const { t } = useTranslation();
  const back = useBack();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { supabase } = useSupabaseSession();
  const [chosenPhase, setPhase] = useState<Phase | null>(null);
  const phase = chosenPhase ?? (fixedCustomer ? "package" : "customer");
  const [search, setSearch] = useState("");
  const [customerId, setCustomerId] = useState<string | null>(null);
  // A customer just saved is not in the list yet: keep the pick itself.
  const [picked, setPicked] = useState<PickedCustomer | null>(null);
  const [addingCustomer, setAddingCustomer] = useState(false);
  const [packageId, setPackageId] = useState<string | null>(null);
  const customer = fixedCustomer ?? customers.find((candidate) => candidate.id === customerId) ?? (picked?.id === customerId ? { fullName: picked.name, id: picked.id } : null);
  const chosen = packages.find((pkg) => pkg.id === packageId) ?? null;
  const term = search.trim().toLowerCase();
  const visibleCustomers = onSearch ? customers : customers.filter((candidate) => !term || candidate.fullName.toLowerCase().includes(term) || (candidate.email ?? "").toLowerCase().includes(term));
  const firstChoices = useMemo(
    () => (chosen ? choices.filter((choice) => chosen.items.some((item) => item.serviceId === choice.serviceId) && (!preset || choice.durationMinutes === undefined || fitsBefore(preset.startsAt, preset.until, choice.durationMinutes))) : []),
    [choices, chosen, preset],
  );
  // The bar of the whole sale, the same on every screen of it.
  const all = sellSteps({ fixedCustomer: Boolean(fixedCustomer), slotPreset: Boolean(preset) });
  const leading = all.slice(0, all.indexOf("service"));
  const backFromPackage = fixedCustomer ? back : () => setPhase("customer");
  // Android Back: the booking steps (a child, asked first) pop their own steps; this walks the phases back (booking > package > customer) and lets the
  // press through on the first one.
  // The new-customer form is part of the customer step: Back closes only it.
  const closeForm = () => setAddingCustomer(false);
  useStepBack(addingCustomer || phase === "booking" || (phase === "package" && !fixedCustomer), () => {
    if (addingCustomer) closeForm();
    else setPhase(phase === "booking" ? "package" : "customer");
  });

  return (
    <Screen className="flex-1 bg-canvas" edges={["top", "left", "right"]}>
      <KeyboardAwareScrollView bottomOffset={24} className="flex-1" keyboardShouldPersistTaps="handled">
        <View className="items-center p-5">
          <View className="w-full max-w-[420px] gap-4">
            {phase !== "booking" ? <ScreenHeader backLabel={t("common.back")} onBack={phase === "package" ? backFromPackage : addingCustomer ? closeForm : back} title={t(`owner.packages.sellTitles.${phase}`)} /> : null}
            {phase !== "booking" ? (
              <StepBar
                canSelect={(key) => key === "customer"}
                currentKey={phase}
                label={t("book.stepOf", { current: all.indexOf(PHASE_STEP[phase]) + 1, name: t(`owner.packages.sellSteps.${phase}`), total: all.length })}
                onSelect={(key) => key === "customer" && setPhase("customer")}
                steps={all.map((key) => ({ key, label: t(`owner.packages.sellSteps.${key}`) }))}
              />
            ) : null}
            {loading ? <SkeletonBlock height={96} width={320} /> : null}
            {error ? <Text className="text-sm font-sans text-danger-500">{errorMessage(error, t, t("owner.packages.sellError"))}</Text> : null}

            {phase === "customer" ? (
              <CustomerPicker
                  adding={addingCustomer}
                  create={createCustomer}
                  customers={visibleCustomers.map((candidate) => ({ id: candidate.id, name: candidate.fullName }))}
                  findByName={findCustomersByName}
                  onAddingChange={setAddingCustomer}
                  onPick={(next) => { setPicked(next); setCustomerId(next.id); setPhase("package"); }}
                  onSearch={(value) => { setSearch(value); onSearch?.(value); }}
                  search={search}
                  selectedId={customerId}
                  testIDs={{ add: "sell-new-customer", back: "sell-new-customer-back", form: "sell-new-customer", list: "sell-customer-list", search: "sell-customer-search" }}
              />
            ) : null}

            {phase === "package" ? (
              <>
                {!loading && packages.length === 0 ? <EmptyState title={t("owner.packages.sellNoPackages")} /> : null}
                <RadioBlock
                  items={packages.map((pkg) => ({ key: pkg.id, label: `${pkg.name} · ${formatPriceBRL(pkg.priceCents)}`, onPress: () => { setPackageId(pkg.id); setPhase("booking"); }, selected: pkg.id === packageId }))}
                  testID="sell-package-list"
                />
              </>
            ) : null}

            {phase === "booking" && customer && chosen && preset && firstChoices.length === 0 ? (
              <>
                <ScreenHeader backLabel={t("common.back")} onBack={() => setPhase("package")} title={t("owner.packages.sellTitles.package")} />
                <EmptyState title={t("bookingType.noFit")} />
                {onChooseAnotherTime ? <Button label={t("bookingType.chooseOtherTime")} onPress={onChooseAnotherTime} testID="sell-choose-other-time" /> : null}
              </>
            ) : null}

            {phase === "booking" && customer && chosen && (!preset || firstChoices.length > 0) ? (
              <PackageBookingSteps
                choices={firstChoices}
                leading={leading}
                onLeadingSelect={(key) => setPhase(key === "customer" ? "customer" : "package")}
                presetStartsAt={preset?.startsAt}
                staff
                confirmLabel={t("owner.packages.sellCreate")}
                errorFallback={t("owner.packages.sellError")}
                onConfirm={async (booking) => {
                  const sold = await sellPackage(supabase, { customerId: customer.id, notes: booking.notes, packageId: chosen.id, override: booking.override, professionalServiceId: booking.professionalServiceId, startsAt: booking.startsAt });

                  void queryClient.invalidateQueries({ queryKey: ["owner-sold-packages"] });
                  void queryClient.invalidateQueries({ queryKey: ["client-packages"] });
                  void queryClient.invalidateQueries({ queryKey: ["available-slots"] });
                  void queryClient.invalidateQueries({ queryKey: ["owner-agenda"] });
                  void queryClient.invalidateQueries({ queryKey: ["my-agenda"] });
                  onDone();
                  router.replace({ params: { id: sold.id }, pathname: detailPath as never });
                }}
                onExit={() => setPhase("package")}
                summary={[[t("owner.packages.customerLabel"), customer.fullName], [t("packages.summaryPackage"), chosen.name], [t("owner.packages.sellTotal"), formatPriceBRL(chosen.priceCents)]]}
                testIDPrefix="package-sell"
              />
            ) : null}
          </View>
        </View>
      </KeyboardAwareScrollView>
    </Screen>
  );
}
