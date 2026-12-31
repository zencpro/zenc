import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { AppointmentCard } from "../../src/components/domain/AppointmentCard";
import { WorkConflictNotice } from "../../src/components/domain/WorkConflictNotice";
import { useWorkConflict } from "../../src/features/account/use-work-conflict";
import { listMyAppointments, rescheduleAppointment } from "../../src/features/appointments/lifecycle";
import { RescheduleFlow } from "../../src/features/appointments/RescheduleFlow";
import { useAppointmentCards } from "../../src/features/appointments/use-appointment-cards";
import { formatInstantInShopTime } from "../../src/lib/dates/shop-time";
import { useBack } from "../../src/lib/navigation/use-back";
import { useSupabaseSession } from "../../src/providers/AppProviders";
import { useCurrentShop } from "../../src/features/shops/CurrentShopProvider";
import { SelfBookingGate } from "../../src/features/shops/SelfBookingOff";

function param(value: string | string[] | undefined) {
  return typeof value === "string" ? value : "";
}

// The customer's reschedule: date › time › review, with the step bar on top (see RescheduleFlow).
export default function RescheduleRoute() {
  return (
    <SelfBookingGate>
      <RescheduleScreen />
    </SelfBookingGate>
  );
}

function RescheduleScreen() {
  const params = useLocalSearchParams<{ appointmentId?: string; professionalId?: string; professionalServiceId?: string }>();
  const appointmentId = param(params.appointmentId);
  const router = useRouter();
  const back = useBack();
  const queryClient = useQueryClient();
  const { t } = useTranslation();
  const { supabase } = useSupabaseSession();

  const shopId = useCurrentShop().shop?.id ?? "";
  const upcoming = useQuery({ enabled: Boolean(shopId), queryFn: () => listMyAppointments(supabase, shopId), queryKey: ["my-appointments", shopId, "upcoming"] });
  const current = upcoming.data?.find((appointment) => appointment.id === appointmentId);
  const toCardProps = useAppointmentCards();
  const cardProps = current ? toCardProps(current) : null;
  const currentSlot = current ? formatInstantInShopTime(new Date(current.startsAt)) : null;

  const [pickedStartsAt, setPickedStartsAt] = useState<string | null>(null);
  const workConflict = useWorkConflict(pickedStartsAt, current?.serviceDurationMinutesSnapshot ?? null);

  return (
    <RescheduleFlow
      professionalId={param(params.professionalId)}
      professionalServiceId={param(params.professionalServiceId)}
      current={currentSlot}
      currentCard={cardProps ? <AppointmentCard {...cardProps} testID="reschedule-current" /> : null}
      onExit={back}
      onMoved={async () => {
        await queryClient.invalidateQueries({ queryKey: ["my-appointments"] });
        // dismissTo pops back to the tabs already underneath; replace would mount a second tab navigator.
        router.dismissTo({ params: { rescheduled: "1" }, pathname: "/appointments" } as never);
      }}
      onSelectStartsAt={setPickedStartsAt}
      submit={(startsAt) => rescheduleAppointment(supabase, appointmentId, startsAt, false, true)}
      summaryRows={[
        [t("book.summary.service"), cardProps?.serviceName ?? ""],
        [t("book.summary.professional"), cardProps?.professionalName ?? ""],
      ]}
      testPrefix="reschedule"
      warning={workConflict.data?.hasConflict ? <WorkConflictNotice endsAt={workConflict.data.endsAt} /> : null}
    />
  );
}
