import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";

import { ScreenHeader } from "../../../src/components/domain/ScreenHeader";
import { Card } from "../../../src/components/ui/Card";
import { Screen } from "../../../src/components/ui/Screen";
import { professionalFindOrCreateCustomer } from "../../../src/features/appointments/professional-booking";
import { findCustomersByName } from "../../../src/features/customers/api";
import { clearNewCustomerPrefill, peekNewCustomerPrefill } from "../../../src/features/customers/new-customer-prefill";
import { NewCustomerForm } from "../../../src/features/customers/NewCustomerForm";
import type { NewCustomer } from "../../../src/features/customers/NewCustomerForm";
import { errorMessage } from "../../../src/i18n/errors";
import { isPhoneRefusal } from "../../../src/lib/errors/domain-errors";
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

  const openExisting = (customer: { id: string }) => router.push(`/clients/${customer.id}`);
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
                  busy={create.isPending}
                  findByName={(name) => findCustomersByName(supabase, name)}
                  initial={prefill ?? undefined}
                  onCreate={submit}
                  onUse={openExisting}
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
    </Screen>
  );
}
