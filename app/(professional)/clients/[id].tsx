import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";

import { Toast } from "../../../src/components/domain/Toast";
import { Button } from "../../../src/components/ui/Button";
import { Input } from "../../../src/components/ui/Input";
import { getMyClient, setMyClientNote } from "../../../src/features/clients/api";
import { CustomerRecordView } from "../../../src/features/customers/CustomerRecordView";
import { errorMessage } from "../../../src/i18n/errors";
import { DomainError } from "../../../src/lib/errors/domain-errors";
import { useSupabaseSession } from "../../../src/providers/AppProviders";

export default function ClientDetailScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const customerId = (Array.isArray(id) ? id[0] : id) ?? "";

  return <ClientDetailBody customerId={customerId} key={customerId} />;
}

function ClientDetailBody({ customerId }: { customerId: string }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { supabase } = useSupabaseSession();
  const [note, setNote] = useState("");
  const [feedback, setFeedback] = useState<{ message: string; variant: "error" | "success" } | null>(null);
  const client = useQuery({
    enabled: Boolean(customerId),
    queryFn: () => getMyClient(supabase, customerId),
    queryKey: ["my-client", customerId],
  });

  useEffect(() => setNote(client.data?.note ?? ""), [client.data?.note]);

  const save = useMutation({
    mutationFn: () => setMyClientNote(supabase, customerId, note),
    onError: (caught) => setFeedback({ message: errorMessage(caught, t, t("professional.clients.noteError")), variant: "error" }),
    onSuccess: () => {
      setFeedback({ message: t("professional.clients.noteSaved"), variant: "success" });
      void queryClient.invalidateQueries({ queryKey: ["my-client", customerId] });
    },
  });

  const data = client.data;
  const missingIdError = customerId ? undefined : new DomainError("CUSTOMER_UNAVAILABLE", "Customer not found.");

  const noteSlot = (
    <View className="gap-2">
      <Text accessibilityRole="header" className="text-lg font-display-semibold text-ink">{t("professional.clients.noteTitle")}</Text>
      <Input label={t("professional.clients.noteTitle")} multiline onChangeText={setNote} placeholder={t("professional.clients.notePlaceholder")} testID="client-note" value={note} />
      <Text className="text-xs font-sans text-neutral-500">{t("professional.clients.noteHint")}</Text>
      <Button disabled={save.isPending} label={t("professional.clients.noteSave")} onPress={() => save.mutate()} testID="client-note-save" />
    </View>
  );

  return (
    <>
      <CustomerRecordView
        bookHref={{ params: { customerId }, pathname: "/professional-book" } as never}
        customer={data?.customer ?? null}
        error={missingIdError ?? client.error}
        history={data?.history ?? []}
        isLoading={client.isLoading}
        noteSlot={noteSlot}
        onRetry={() => void client.refetch()}
        packageLinks={{
          canSell: true,
          detailPath: "/professional-package-detail",
          sellPath: "/professional-package-sell",
        }}
        role="professional"
        stats={data?.stats ?? null}
      />
      <Toast message={feedback?.message ?? ""} onDismiss={() => setFeedback(null)} variant={feedback?.variant ?? "info"} visible={feedback !== null} />
    </>
  );
}
