import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";

import { AppointmentCard } from "../../../src/components/domain/AppointmentCard";
import { EmptyState } from "../../../src/components/domain/EmptyState";
import { ErrorRetry } from "../../../src/components/domain/ErrorRetry";
import { SkeletonBlock } from "../../../src/components/domain/SkeletonLoader";
import { ShopInfoCard } from "../../../src/components/domain/ShopInfoCard";
import { Toast } from "../../../src/components/domain/Toast";
import { Button } from "../../../src/components/ui/Button";
import { listMyAppointments } from "../../../src/features/appointments/lifecycle";
import { useAppointmentCards } from "../../../src/features/appointments/use-appointment-cards";
import { useMyProfile } from "../../../src/features/account/use-my-profile";
import { PhoneTakenNotice } from "../../../src/features/account/PhoneTakenNotice";
import { RecordsFoundNotice } from "../../../src/features/notifications/RecordsFoundNotice";
import { HomePackageCard } from "../../../src/features/packages/customer/HomePackageCard";
import { isCurrentPackage } from "../../../src/features/packages/customer/summary";
import { useMyPackages } from "../../../src/features/packages/customer/use-my-packages";
import { SelfBookingOffNotice, useSelfBookingOff } from "../../../src/features/shops/SelfBookingOff";
import { ShopHubBand } from "../../../src/features/shops/ShopHubBand";
import { ShopProfileView } from "../../../src/features/shops/ShopProfileView";
import { InviteCard } from "../../../src/features/team/InviteCard";
import { useShopInfo } from "../../../src/features/shops/use-shop-info";
import { listMyCustomers } from "../../../src/features/customers/api";
import { useRefresh } from "../../../src/lib/use-refresh";
import { useSupabaseSession } from "../../../src/providers/AppProviders";
import { Screen } from "../../../src/components/ui/Screen";
import { RefreshableScrollView } from "../../../src/components/ui/RefreshableScrollView";
import { useCurrentShop } from "../../../src/features/shops/CurrentShopProvider";

export default function CustomerHomeScreen() {
  const { session } = useSupabaseSession();

  if (!session) return <ShopProfileView mode="visitor" />;

  return <SignedInCustomerHome />;
}

function SignedInCustomerHome() {
  const router = useRouter();
  const { t } = useTranslation();
  const { booked } = useLocalSearchParams<{ booked?: string }>();
  const [confirmed, setConfirmed] = useState(false);
  const { supabase } = useSupabaseSession();

  // `booked` is a fresh timestamp after each confirmed booking, so every booking shows the message once.
  useEffect(() => {
    if (booked) setConfirmed(true);
  }, [booked]);
  const shopId = useCurrentShop().shop?.id ?? "";
  const customers = useQuery({ enabled: Boolean(shopId), queryFn: () => listMyCustomers(supabase, shopId), queryKey: ["my-customers", shopId] });
  // The next appointment of any business; the card below the button is the business of this address.
  const upcoming = useQuery({ queryFn: () => listMyAppointments(supabase, null), queryKey: ["my-appointments", "all", "upcoming"] });
  const toCardProps = useAppointmentCards();
  const packages = useMyPackages();
  const currentPackages = (packages.data ?? []).filter(isCurrentPackage);
  const next = upcoming.data?.[0];
  const bookingOff = useSelfBookingOff();
  const profile = useMyProfile();
  const { hours, shop } = useShopInfo();
  const queryClient = useQueryClient();
  // The invite card is optional: a pull reads it again but does not keep the spinner waiting for it.
  const refresh = useRefresh([upcoming.refetch, customers.refetch, packages.refetch, async () => void queryClient.invalidateQueries({ queryKey: ["my-team-invites"] })]);
  const firstName = profile.data?.nickname || (profile.data?.fullName || customers.data?.[0]?.fullName)?.split(" ")[0];

  return (
    <Screen edges={["left", "right"]} className="flex-1 bg-canvas">
      <ShopHubBand mode="customer" />
      <RefreshableScrollView className="flex-1" onRefresh={refresh.onRefresh} refreshing={refresh.refreshing}>
        <View className="items-center gap-4 p-5">
          <Text accessibilityRole="header" className="w-full max-w-[420px] text-3xl leading-[44px] font-display-bold text-ink">{firstName ? t("home.greeting", { name: firstName }) : t("home.welcome")}</Text>
          <View className="w-full max-w-[420px] gap-3">
            <InviteCard />
            <PhoneTakenNotice />
            <RecordsFoundNotice />
            <Text className="text-sm font-sans-medium text-neutral-600">{t("home.nextAppointment")}</Text>
            {upcoming.isLoading ? <SkeletonBlock height={120} width={320} /> : null}
            {upcoming.error ? <ErrorRetry message={t("home.loadError")} onRetry={() => void upcoming.refetch()} testID="home-retry" /> : null}
            {!upcoming.isLoading && !upcoming.error && !next ? <EmptyState title={t("home.empty")} /> : null}
            {next ? <AppointmentCard {...toCardProps(next)} onPress={() => router.push("/appointments")} testID="home-next-appointment" /> : null}
            {currentPackages.map((sold) => <HomePackageCard key={sold.id} onPress={() => router.push(`/me/package?id=${sold.id}` as never)} sold={sold} />)}
            {bookingOff ? <SelfBookingOffNotice /> : <Button label={t("home.bookCta")} onPress={() => router.push("/book")} size="lg" />}
            {shop ? <ShopInfoCard hideContact={bookingOff} hours={hours} shop={shop} /> : null}
            {shop ? <Button label={t("visitor.seeBusiness")} onPress={() => router.push("/business" as never)} size="sm" testID="home-see-business" variant="ghost" /> : null}
          </View>
          <Toast message={t("home.bookingScheduled")} onDismiss={() => setConfirmed(false)} variant="success" visible={confirmed} />
        </View>
      </RefreshableScrollView>
    </Screen>
  );
}
