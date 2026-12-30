import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";

import { ScreenHeader } from "../../../src/components/domain/ScreenHeader";
import { Toast } from "../../../src/components/domain/Toast";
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
  const [error, setError] = useState<string | null>(null);

  // Handed over in memory from the list; cleared on a microtask so StrictMode double render still sees it.
  useEffect(() => {
    if (!prefill) return;
    let active = true;
    queueMicrotask(() => {
      if (active) clearNewCustomerPrefill(prefill);
    });
    return () => { active = false; };
  }, [prefill]);

  const open = (customer: { id: string }) => router.replace(`/clients/${customer.id}`);
  const create = useMutation({
    mutationFn: (input: NewCustomer) => professionalFindOrCreateCustomer(supabase, input),
    onError: (caught) => setError(errorMessage(caught, t, t("owner.appointmentForm.newCustomerError"))),
    onSuccess: (created) => {
      void queryClient.invalidateQueries({ queryKey: ["my-clients"] });
      open(created);
    },
  });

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
                  onCreate={(input) => { setError(null); create.mutate(input); }}
                  onUse={open}
                  onUseContact={open}
                  shopId={null}
                  testIDPrefix="client-new"
                />
                {isPhoneRefusal(create.error) ? (
                  <Text className="text-sm font-sans text-neutral-600" testID="client-new-shared-phone">{t("staffField.sharedPhone")}</Text>
                ) : null}
              </View>
            </Card>
            <Toast message={error ?? ""} onDismiss={() => setError(null)} variant="error" visible={error !== null} />
          </View>
        </View>
      </KeyboardAwareScrollView>
    </Screen>
  );
}
