import { useMutation } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import type { Href } from "expo-router";
import { KeyRound, LogOut, MonitorSmartphone } from "lucide-react-native";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ScrollView, View } from "react-native";

import { ConfirmDialog } from "../../components/domain/ConfirmDialog";
import { MenuBlock } from "../../components/domain/MenuBlock";
import { ScreenHeader } from "../../components/domain/ScreenHeader";
import { Toast } from "../../components/domain/Toast";
import { Screen } from "../../components/ui/Screen";
import { useBack } from "../../lib/navigation/use-back";
import { useSupabaseSession } from "../../providers/AppProviders";
import { endOtherSessions, signOut } from "../auth/api";

// Security is the same for every role; only the address of the password screen changes.
export function SecurityScreen({ passwordHref }: { passwordHref: Href }) {
  const { t } = useTranslation();
  const router = useRouter();
  const back = useBack();
  const { supabase } = useSupabaseSession();
  const [asking, setAsking] = useState<"all" | "others" | null>(null);
  const [feedback, setFeedback] = useState<{ message: string; variant: "error" | "success" } | null>(null);
  const end = useMutation({
    mutationFn: (which: "all" | "others") => (which === "all" ? signOut(supabase, "global") : endOtherSessions(supabase)),
    onError: () => setFeedback({ message: t("profile.security.endError"), variant: "error" }),
    onSettled: () => setAsking(null),
    // After "all" the app leaves for the signed-out screens by itself.
    onSuccess: (_result, which) => which === "others" && setFeedback({ message: t("profile.security.endOthersDone"), variant: "success" }),
  });

  return (
    <Screen className="flex-1 bg-canvas" edges={["top", "left", "right"]}>
      <ScrollView className="flex-1">
        <View className="items-center p-5">
          <View className="w-full max-w-[420px] gap-4">
            <ScreenHeader backLabel={t("common.back")} onBack={back} title={t("profile.security.title")} />
            <MenuBlock items={[{ icon: KeyRound, key: "password", label: t("profile.security.passwordItem"), onPress: () => router.push(passwordHref) }]} />
            <MenuBlock
              items={[
                { icon: MonitorSmartphone, key: "end-others", label: t("profile.security.endOthers"), onPress: () => setAsking("others") },
                { icon: LogOut, key: "end-all", label: t("profile.security.endAll"), onPress: () => setAsking("all") },
              ]}
            />
            <Toast message={feedback?.message ?? ""} onDismiss={() => setFeedback(null)} variant={feedback?.variant ?? "info"} visible={feedback !== null} />
          </View>
        </View>
      </ScrollView>
      <ConfirmDialog
        body={t(asking === "all" ? "profile.security.endAllBody" : "profile.security.endOthersBody")}
        busy={end.isPending}
        cancelLabel={t("common.cancel")}
        confirmLabel={t("profile.security.endConfirm")}
        onCancel={() => setAsking(null)}
        onConfirm={() => asking && end.mutate(asking)}
        title={t(asking === "all" ? "profile.security.endAll" : "profile.security.endOthers")}
        visible={asking !== null}
      />
    </Screen>
  );
}
