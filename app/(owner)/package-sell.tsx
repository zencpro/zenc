import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";

import { EmptyState } from "../../src/components/domain/EmptyState";
import { RadioBlock } from "../../src/components/domain/RadioBlock";
import { ScreenHeader } from "../../src/components/domain/ScreenHeader";
import { formatPriceBRL } from "../../src/components/domain/ServiceCard";
import { SkeletonBlock } from "../../src/components/domain/SkeletonLoader";
import { Input } from "../../src/components/ui/Input";
import { Screen } from "../../src/components/ui/Screen";
import { listOwnerCustomers } from "../../src/features/customers/api";
import { listPackages, sellPackage } from "../../src/features/packages/api";
import { PackageBookingSteps } from "../../src/features/packages/BookingSteps";
import { useOwnerBookingChoices } from "../../src/features/packages/use-booking-choices";
import { useOwnerShopId } from "../../src/features/shops/use-owner-shop-id";
import { errorMessage } from "../../src/i18n/errors";
import { useBack } from "../../src/lib/navigation/use-back";
import { useSupabaseSession } from "../../src/providers/AppProviders";

type Phase = "customer" | "package" | "booking";

// "Vender pacote": customer > package > the first booking (service, professional, date, time, review). The sale and the first appointment
// are one transaction (sell_package).
export default function PackageSellScreen() {
  const { t } = useTranslation();
  const back = useBack();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { supabase } = useSupabaseSession();
  const shop = useOwnerShopId();
  const shopId = shop.data ?? null;
  const [phase, setPhase] = useState<Phase>("customer");
  const [search, setSearch] = useState("");
  const [customerId, setCustomerId] = useState<string | null>(null);
  const [packageId, setPackageId] = useState<string | null>(null);
  const customers = useQuery({ enabled: shopId !== null, queryFn: () => listOwnerCustomers(supabase, shopId ?? ""), queryKey: ["owner-customers-for-sale", shopId] });
  const catalogue = useQuery({ enabled: shopId !== null, queryFn: () => listPackages(supabase, shopId ?? ""), queryKey: ["owner-packages", shopId] });
  const { choices, error: choicesError, isLoading: choicesLoading } = useOwnerBookingChoices();
  const active = (catalogue.data ?? []).filter((pkg) => pkg.active);
  const customer = (customers.data ?? []).find((candidate) => candidate.id === customerId) ?? null;
  const chosen = active.find((pkg) => pkg.id === packageId) ?? null;
  const term = search.trim().toLowerCase();
  const visibleCustomers = (customers.data ?? []).filter((candidate) => candidate.active && (!term || candidate.fullName.toLowerCase().includes(term) || (candidate.email ?? "").toLowerCase().includes(term)));
  const firstChoices = useMemo(() => (chosen ? choices.filter((choice) => chosen.items.some((item) => item.serviceId === choice.serviceId)) : []), [choices, chosen]);
  const loadError = shop.error ?? customers.error ?? catalogue.error ?? choicesError;
  const loading = shop.isLoading || customers.isLoading || catalogue.isLoading || choicesLoading;

  return (
    <Screen className="flex-1 bg-canvas" edges={["top", "left", "right"]}>
      <KeyboardAwareScrollView bottomOffset={24} className="flex-1" keyboardShouldPersistTaps="handled">
        <View className="items-center p-5">
          <View className="w-full max-w-[420px] gap-4">
            {phase !== "booking" ? <ScreenHeader backLabel={t("common.back")} onBack={phase === "package" ? () => setPhase("customer") : back} title={t(`owner.packages.sellTitles.${phase}`)} /> : null}
            {loading ? <SkeletonBlock height={96} width={320} /> : null}
            {loadError ? <Text className="text-sm font-sans text-danger-500">{errorMessage(loadError, t, t("owner.packages.sellError"))}</Text> : null}

            {phase === "customer" ? (
              <>
                <Input label={t("owner.appointmentForm.searchCustomer")} onChangeText={setSearch} placeholder={t("examples.search")} testID="sell-customer-search" value={search} />
                <RadioBlock
                  items={visibleCustomers.map((candidate) => ({ key: candidate.id, label: candidate.fullName, onPress: () => { setCustomerId(candidate.id); setPhase("package"); }, selected: candidate.id === customerId }))}
                  testID="sell-customer-list"
                />
              </>
            ) : null}

            {phase === "package" ? (
              <>
                {!catalogue.isLoading && active.length === 0 ? <EmptyState title={t("owner.packages.sellNoPackages")} /> : null}
                <RadioBlock
                  items={active.map((pkg) => ({ key: pkg.id, label: `${pkg.name} · ${formatPriceBRL(pkg.priceCents)}`, onPress: () => { setPackageId(pkg.id); setPhase("booking"); }, selected: pkg.id === packageId }))}
                  testID="sell-package-list"
                />
              </>
            ) : null}

            {phase === "booking" && customer && chosen ? (
              <PackageBookingSteps
                choices={firstChoices}
                confirmLabel={t("owner.packages.sellCreate")}
                errorFallback={t("owner.packages.sellError")}
                onConfirm={async (booking) => {
                  const sold = await sellPackage(supabase, { customerId: customer.id, notes: booking.notes, packageId: chosen.id, professionalServiceId: booking.professionalServiceId, startsAt: booking.startsAt });

                  void queryClient.invalidateQueries({ queryKey: ["owner-sold-packages"] });
                  void queryClient.invalidateQueries({ queryKey: ["available-slots"] });
                  void queryClient.invalidateQueries({ queryKey: ["owner-agenda"] });
                  router.replace({ params: { id: sold.id }, pathname: "/package-detail" });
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
