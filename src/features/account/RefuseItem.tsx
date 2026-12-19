import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, Text } from "react-native";

import { ConfirmDialog } from "../../components/domain/ConfirmDialog";
import { errorMessage } from "../../i18n/errors";
import { useSupabaseSession } from "../../providers/AppProviders";
import { refuseItem } from "./api";

// "Não reconheço": discreet, on what a business booked or sold to a record joined to this account. The business is not told.
export function RefuseItem({ appointmentId, onDone, packageId }: { appointmentId?: string; onDone?: () => void; packageId?: string }) {
  const { t } = useTranslation();
  const { supabase } = useSupabaseSession();
  const queryClient = useQueryClient();
  const [asking, setAsking] = useState(false);
  const refuse = useMutation({
    mutationFn: () => refuseItem(supabase, appointmentId ? { p_appointment_id: appointmentId } : { p_package_id: packageId ?? "" }),
    onSuccess: () => {
      setAsking(false);
      for (const key of ["my-appointments", "my-packages", "package-detail", "my-customers", "notifications", "notifications-unread"]) {
        void queryClient.invalidateQueries({ queryKey: [key] });
      }
      onDone?.();
    },
  });

  return (
    <>
      <Pressable accessibilityRole="button" className="min-h-11 items-center justify-center" onPress={() => setAsking(true)} testID={`refuse-${appointmentId ?? packageId}`}>
        <Text className="text-sm font-sans text-neutral-600 underline">{t("links.refuse")}</Text>
      </Pressable>
      <ConfirmDialog
        body={refuse.error ? errorMessage(refuse.error, t, t("links.refuseError")) : t(appointmentId ? "links.refuseAppointmentBody" : "links.refusePackageBody")}
        busy={refuse.isPending}
        cancelLabel={t("common.cancel")}
        confirmLabel={t("links.refuse")}
        onCancel={() => {
          refuse.reset();
          setAsking(false);
        }}
        onConfirm={() => refuse.mutate()}
        title={t("links.refuseTitle")}
        visible={asking}
      />
    </>
  );
}
