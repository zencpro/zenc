import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";

import { ConfirmDialog } from "../../components/domain/ConfirmDialog";
import { Button } from "../../components/ui/Button";
import { Card } from "../../components/ui/Card";
import { errorMessage } from "../../i18n/errors";
import { useSupabaseSession } from "../../providers/AppProviders";
import { listShopPartners, promoteToPartner, removeStaffAccess } from "./api";

// What the owner can do with a professional who has signed in: make them partner, or take their access away (which also deactivates
// them, so `onRemoved` leaves the screen as "Desativar" does).
export function TeamAccess({ onRemoved, professionalId, userId }: { onRemoved: () => void; professionalId: string; userId: string }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { supabase } = useSupabaseSession();
  const partners = useQuery({ queryFn: () => listShopPartners(supabase), queryKey: ["shop-partners"] });
  const [asking, setAsking] = useState<"promote" | "removeAccess" | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const act = useMutation({
    mutationFn: (what: "promote" | "removeAccess") => (what === "promote" ? promoteToPartner : removeStaffAccess)(supabase, professionalId),
    onError: (error) => setProblem(errorMessage(error, t, t("team.partners.error"))),
    onSettled: () => setAsking(null),
    onSuccess: (_data, what) => {
      void queryClient.invalidateQueries({ queryKey: ["shop-partners"] });
      void queryClient.invalidateQueries({ queryKey: ["owner-professionals"] });
      if (what === "removeAccess") onRemoved();
    },
  });

  if (!partners.data) return null;
  const isPartner = partners.data.some((partner) => partner.userId === userId);

  return (
    <Card variant="outlined">
      <View className="gap-3">
        <Text accessibilityRole="header" className="text-lg font-display-semibold text-ink">{t("owner.professionals.accessTitle")}</Text>
        {isPartner ? (
          <Text className="text-sm font-sans text-neutral-600" testID="access-is-partner">{t("team.access.isPartner")}</Text>
        ) : (
          <>
            <Button label={t("team.access.promote")} onPress={() => { setProblem(null); setAsking("promote"); }} size="sm" testID="access-promote" variant="outline" />
            <Button label={t("team.access.removeAccess")} onPress={() => { setProblem(null); setAsking("removeAccess"); }} size="sm" testID="access-remove" variant="danger" />
          </>
        )}
        {problem ? <Text accessibilityRole="alert" className="text-sm font-sans text-danger-500">{problem}</Text> : null}
      </View>
      <ConfirmDialog
        body={asking ? t(`team.access.confirm.${asking}.body`) : ""}
        busy={act.isPending}
        cancelLabel={t("common.cancel")}
        confirmLabel={asking ? t(`team.access.${asking}`) : ""}
        confirmVariant={asking === "promote" ? "dark" : "danger"}
        onCancel={() => setAsking(null)}
        onConfirm={() => asking && act.mutate(asking)}
        title={asking ? t(`team.access.confirm.${asking}.title`) : ""}
        visible={asking !== null}
      />
    </Card>
  );
}
