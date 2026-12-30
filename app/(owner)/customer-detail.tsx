import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { View } from "react-native";

import { ConfirmDialog } from "../../src/components/domain/ConfirmDialog";
import { Toast } from "../../src/components/domain/Toast";
import { Button } from "../../src/components/ui/Button";
import { getOwnerClient } from "../../src/features/clients/api";
import { setCustomerActive } from "../../src/features/customers/api";
import { CustomerRecordView } from "../../src/features/customers/CustomerRecordView";
import { errorMessage } from "../../src/i18n/errors";
import { DomainError } from "../../src/lib/errors/domain-errors";
import { useSupabaseSession } from "../../src/providers/AppProviders";

export default function OwnerCustomerDetailScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const customerId = (Array.isArray(id) ? id[0] : id) ?? "";

  return <OwnerCustomerDetailBody customerId={customerId} key={customerId} />;
}

function OwnerCustomerDetailBody({ customerId }: { customerId: string }) {
  const { t } = useTranslation();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { supabase } = useSupabaseSession();
  const { saved } = useLocalSearchParams<{ saved?: string }>();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [feedback, setFeedback] = useState<{ message: string; variant: "error" | "success" } | null>(null);

  const client = useQuery({
    enabled: Boolean(customerId),
    queryFn: () => getOwnerClient(supabase, customerId),
    queryKey: ["owner-customer", customerId],
  });

  // Hidden tab stays mounted: refresh on return from edit, booking, or package sale.
  const focusedOnce = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (!focusedOnce.current) {
        focusedOnce.current = true;
        return;
      }
      if (customerId) void queryClient.invalidateQueries({ queryKey: ["owner-customer", customerId] });
    }, [customerId, queryClient]),
  );

  const handledSaved = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!saved) {
      handledSaved.current = undefined;
      return;
    }
    if (handledSaved.current === saved) return;
    handledSaved.current = saved;
    setFeedback({ message: t("owner.customers.saved"), variant: "success" });
    if (customerId) void queryClient.invalidateQueries({ queryKey: ["owner-customer", customerId] });
    void queryClient.invalidateQueries({ queryKey: ["owner-customers"] });
    router.setParams({ saved: undefined });
  }, [customerId, queryClient, router, saved, t]);

  const data = client.data;
  const anonymized = Boolean(data?.customer.anonymizedAt);
  const archived = data?.customer.active === false && !anonymized;
  const canEdit = Boolean(data) && !anonymized && !(archived && Boolean(data?.customer.confirmedAt));
  const missingIdError = customerId ? undefined : new DomainError("CUSTOMER_UNAVAILABLE", "Customer not found.");

  const toggle = useMutation({
    mutationFn: (nextActive: boolean) => setCustomerActive(supabase, customerId, nextActive),
    onError: (caught) => {
      setConfirmOpen(false);
      setFeedback({ message: errorMessage(caught, t, t("owner.customers.updateError")), variant: "error" });
    },
    onSuccess: (_result, nextActive) => {
      setConfirmOpen(false);
      setFeedback({ message: t(nextActive ? "owner.customers.activated" : "owner.customers.deactivated"), variant: "success" });
      void queryClient.invalidateQueries({ queryKey: ["owner-customer", customerId] });
      void queryClient.invalidateQueries({ queryKey: ["owner-customers"] });
    },
  });

  const ownerActions = data && !anonymized ? (
    <View className="gap-2">
      {canEdit ? (
        <Button
          label={t("common.edit")}
          onPress={() => router.push({ params: { from: "detail", id: customerId }, pathname: "/customer-form" } as never)}
          testID="customer-edit"
          variant="outline"
        />
      ) : null}
      <Button
        disabled={toggle.isPending}
        label={data.customer.active ? t("common.deactivate") : t("common.activate")}
        onPress={() => setConfirmOpen(true)}
        testID="customer-toggle"
        variant={data.customer.active ? "danger" : "outline"}
      />
      <ConfirmDialog
        body={t(data.customer.active ? "customers.deactivateBody" : "customers.activateBody")}
        busy={toggle.isPending}
        cancelLabel={t("common.cancel")}
        confirmLabel={t(data.customer.active ? "common.deactivate" : "common.activate")}
        confirmVariant={data.customer.active ? "danger" : "dark"}
        onCancel={() => setConfirmOpen(false)}
        onConfirm={() => toggle.mutate(!data.customer.active)}
        title={t(data.customer.active ? "customers.deactivateTitle" : "customers.activateTitle")}
        visible={confirmOpen}
      />
    </View>
  ) : undefined;

  return (
    <>
      <CustomerRecordView
        bookHref={data && !archived && !anonymized ? ({ params: { customerId }, pathname: "/appointment-form" } as never) : undefined}
        customer={data?.customer ?? null}
        error={missingIdError ?? client.error}
        history={data?.history ?? []}
        isLoading={client.isLoading}
        onRetry={() => void client.refetch()}
        ownerActions={ownerActions}
        packageLinks={{
          canSell: !archived && !anonymized,
          detailPath: "/package-detail",
          sellPath: "/package-sell",
        }}
        role="owner"
        stats={data?.stats ?? null}
      />
      <Toast message={feedback?.message ?? ""} onDismiss={() => setFeedback(null)} variant={feedback?.variant ?? "info"} visible={feedback !== null} />
    </>
  );
}
