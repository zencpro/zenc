import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useTranslation } from "react-i18next";

import { ConfirmDialog } from "../../components/domain/ConfirmDialog";
import { useSupabaseSession } from "../../providers/AppProviders";
import { listNotifications, markRead } from "./inbox-api";

// "Encontramos agendamentos para você", once: the database writes the notice when records join at sign-in or on a new number.
export function RecordsFoundNotice({ target = "/appointments" }: { target?: string } = {}) {
  const { t } = useTranslation();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { profile, supabase } = useSupabaseSession();
  const items = useQuery({
    enabled: Boolean(profile),
    queryFn: () => listNotifications(supabase, null, 50, "personal"),
    queryKey: ["notifications", profile?.userId, "personal", null],
  });
  const notice = items.data?.find((item) => item.kind === "records_found" && !item.readAt);
  const read = useMutation({
    mutationFn: (id: string) => markRead(supabase, [id], undefined, "personal"),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["notifications"] });
      void queryClient.invalidateQueries({ queryKey: ["notifications-unread"] });
    },
  });

  return (
    <ConfirmDialog
      body={t("notifications.records_found.body")}
      cancelLabel={t("links.notNow")}
      confirmLabel={t("links.seeAgenda")}
      confirmVariant="dark"
      onCancel={() => notice && read.mutate(notice.id)}
      onConfirm={() => {
        if (notice) read.mutate(notice.id);
        router.push(target as never);
      }}
      title={t("notifications.records_found.title")}
      visible={Boolean(notice) && !read.isPending && !read.isSuccess}
    />
  );
}
