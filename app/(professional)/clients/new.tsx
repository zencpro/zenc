import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";

import { ConfirmDialog } from "../../../src/components/domain/ConfirmDialog";
import { ScreenHeader } from "../../../src/components/domain/ScreenHeader";
import { Card } from "../../../src/components/ui/Card";
import { Screen } from "../../../src/components/ui/Screen";
import { professionalFindOrCreateCustomer } from "../../../src/features/appointments/professional-booking";
import { getMyClient } from "../../../src/features/clients/api";
import { findCustomersByName } from "../../../src/features/customers/api";
import { clearNewCustomerPrefill, peekNewCustomerPrefill } from "../../../src/features/customers/new-customer-prefill";
import { NewCustomerForm } from "../../../src/features/customers/NewCustomerForm";
import type { NewCustomer } from "../../../src/features/customers/NewCustomerForm";
import { errorMessage } from "../../../src/i18n/errors";
import { DomainError, isPhoneRefusal } from "../../../src/lib/errors/domain-errors";
import { useBack } from "../../../src/lib/navigation/use-back";
import { useSupabaseSession } from "../../../src/providers/AppProviders";

export default function NewClientScreen() {
  const { t } = useTranslation();
  const back = useBack();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { supabase } = useSupabaseSession();
  const [prefill] = useState<NewCustomer | null>(() => peekNewCustomerPrefill());
  const submitting = useRef(false);

  // Handed over in memory from the list; cleared on a microtask so StrictMode double render still sees it.
  useEffect(() => {
    if (!prefill) return;
    let active = true;
    queueMicrotask(() => {
      if (active) clearNewCustomerPrefill(prefill);
    });
    return () => { active = false; };
  }, [prefill]);

  // The name and contact lookups cover the whole business, but a record opens only for the professional's own customers: for the others, offer to book.
  const [notMine, setNotMine] = useState<{ id: string; name: string } | null>(null);
  // Only a clear refusal counts: when the check itself fails, the record opens and offers its own retry.
  const isNotMine = (id: string) => getMyClient(supabase, id).then(() => false, (error: unknown) => error instanceof DomainError && error.code === "CUSTOMER_UNAVAILABLE");
  const existing = useMutation({
    mutationFn: (customer: { id: string; name: string }) => isNotMine(customer.id),
    onSuccess: (refused, customer) => (refused ? setNotMine(customer) : router.push(`/clients/${customer.id}`)),
  });
  const openExisting = (customer: { id: string; name: string }) => {
    if (!existing.isPending) existing.mutate(customer);
  };
  const book = (customer: { id: string; name: string }) => {
    // The booking cannot read the name of somebody who is not a client yet: handed over in memory, never in the address.
    queryClient.setQueryData(["picked-customer-name", customer.id], customer.name);
    setNotMine(null);
    router.push({ params: { customerId: customer.id, from: "new-client" }, pathname: "/professional-book" });
  };
  const create = useMutation({
    mutationFn: (input: NewCustomer) => professionalFindOrCreateCustomer(supabase, input),
    onError: () => {
      submitting.current = false;
    },
    onSuccess: (created) => {
      void queryClient.invalidateQueries({ queryKey: ["my-clients"] });
      router.replace(`/clients/${created.id}`);
    },
  });
  const submit = (input: NewCustomer) => {
    if (submitting.current) return;
    submitting.current = true;
    create.mutate(input);
  };

  return (
    <Screen className="flex-1 bg-canvas" edges={["top", "left", "right"]}>
      <KeyboardAwareScrollView bottomOffset={24} className="flex-1" keyboardShouldPersistTaps="handled">
        <View className="items-center p-5">
          <View className="w-full max-w-[420px] gap-4">
            <ScreenHeader backLabel={t("common.back")} onBack={back} title={t("customers.add")} />
            <Card>
              <View className="gap-3">
                <NewCustomerForm
                  busy={create.isPending || existing.isPending}
                  findByName={async (name) => Promise.all((await findCustomersByName(supabase, name)).map(async (match) => ({ ...match, bookOnly: await isNotMine(match.id) })))}
                  initial={prefill ?? undefined}
                  onCreate={submit}
                  onUse={(match) => (match.bookOnly ? book({ id: match.id, name: match.fullName }) : router.push(`/clients/${match.id}`))}
                  onUseContact={openExisting}
                  shopId={null}
                  showHeading={false}
                  testIDPrefix="client-new"
                />
                {create.error ? (
                  <>
                    <Text className="text-sm font-sans text-danger-500" testID="client-new-error">
                      {errorMessage(create.error, t, t("owner.appointmentForm.newCustomerError"))}
                    </Text>
                    {isPhoneRefusal(create.error) ? (
                      <Text className="text-sm font-sans text-neutral-600" testID="client-new-shared-phone">{t("staffField.sharedPhone")}</Text>
                    ) : null}
                  </>
                ) : null}
              </View>
            </Card>
          </View>
        </View>
      </KeyboardAwareScrollView>
      <ConfirmDialog
        body={t("customers.notMineBody")}
        cancelLabel={t("common.cancel")}
        confirmLabel={t("professional.clients.book")}
        confirmVariant="dark"
        onCancel={() => setNotMine(null)}
        onConfirm={() => { if (notMine) book(notMine); }}
        title={t("customers.notMineTitle", { name: notMine?.name ?? "" })}
        visible={notMine !== null}
      />
    </Screen>
  );
}
