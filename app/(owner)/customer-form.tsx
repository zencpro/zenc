import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";

import { Avatar } from "../../src/components/domain/Avatar";
import { EmptyState } from "../../src/components/domain/EmptyState";
import { ErrorRetry } from "../../src/components/domain/ErrorRetry";
import { ScreenHeader } from "../../src/components/domain/ScreenHeader";
import { SkeletonBlock } from "../../src/components/domain/SkeletonLoader";
import { StepError } from "../../src/components/domain/StepError";
import { WarningMark } from "../../src/components/domain/WarningMark";
import { Toast } from "../../src/components/domain/Toast";
import { Button } from "../../src/components/ui/Button";
import { Card } from "../../src/components/ui/Card";
import { Input, useFieldChain } from "../../src/components/ui/Input";
import { useLinkMarks } from "../../src/features/customers/use-link-marks";
import { PhoneInput } from "../../src/components/ui/MaskedInputs";
import { Screen } from "../../src/components/ui/Screen";
import { avatarUrl } from "../../src/features/account/avatar";
import { phoneDigits, normalizeBrPhone } from "../../src/features/account/phone";
import { createCustomer, findCustomersByName, listOwnerCustomers, updateCustomer } from "../../src/features/customers/api";
import type { CustomerNameMatch } from "../../src/features/customers/api";
import { DuplicateCustomerDialog } from "../../src/features/customers/DuplicateCustomerDialog";
import { clearNewCustomerPrefill, peekNewCustomerPrefill } from "../../src/features/customers/new-customer-prefill";
import { ContactLookupResult } from "../../src/features/customers/ContactLookupResult";
import { lookupContact } from "../../src/features/customers/staff-api";
import { useContactLookup } from "../../src/features/customers/use-contact-lookup";
import { canSubmitCustomerForm } from "../../src/features/customers/validation";
import { useOwnerShopId } from "../../src/features/shops/use-owner-shop-id";
import { errorMessage } from "../../src/i18n/errors";
import { isPhoneRefusal } from "../../src/lib/errors/domain-errors";
import { useBack } from "../../src/lib/navigation/use-back";
import { useFreshOnFocus } from "../../src/lib/navigation/use-fresh-on-focus";
import { useSupabaseSession } from "../../src/providers/AppProviders";

// Create (no `id`) or edit (`?id=`) a customer.
export default function OwnerCustomerFormScreen() {
  // A hidden tab stays mounted: without this the next "new customer" would open with the last one's typing.
  const { generation } = useFreshOnFocus();

  return <CustomerForm key={generation} />;
}

function CustomerForm() {
  const { t } = useTranslation();
  const back = useBack();
  const router = useRouter();
  const field = useFieldChain(3);
  const queryClient = useQueryClient();
  const { supabase } = useSupabaseSession();
  const { from, id } = useLocalSearchParams<{ from?: string; id?: string }>();
  const shop = useOwnerShopId();
  const shopId = shop.data ?? null;
  const customers = useQuery({
    enabled: shopId !== null,
    queryFn: () => listOwnerCustomers(supabase, shopId ?? ""),
    queryKey: ["owner-customers", shopId],
  });
  const customer = id ? customers.data?.find((candidate) => candidate.id === id) ?? null : null;
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  // Editing: why the new number cannot be saved. Never whose it is: that does not help while editing someone else.
  const [editRefusal, setEditRefusal] = useState<"taken" | "limited" | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Filled once per customer: the list read again (another device, coming back to the app) never overwrites what is being typed.
  const filled = useRef<string | null>(null);

  useEffect(() => {
    if (!customer || filled.current === customer.id) return;
    filled.current = customer.id;
    setFullName(customer.fullName);
    setEmail(customer.email ?? "");
    setPhone(phoneDigits(customer.phone ?? ""));
    setEditRefusal(null);
  }, [customer]);

  // Handed over in memory from the list; cleared on a microtask so StrictMode / useFreshOnFocus remounts still see it.
  useEffect(() => {
    if (id) return;
    const prefill = peekNewCustomerPrefill();
    if (!prefill) return;
    let active = true;
    setFullName(prefill.name);
    setEmail(prefill.email);
    setPhone(prefill.phone);
    queueMicrotask(() => {
      if (active) clearNewCustomerPrefill(prefill);
    });
    return () => { active = false; };
  }, [id]);

  const save = useMutation({
    mutationFn: () => {
      const payload = { email: email.trim() || null, fullName, phone: phone.trim() || null };

      return id ? updateCustomer(supabase, id, payload) : createCustomer(supabase, { ...payload, shopId: shopId ?? "" });
    },
    onError: (caught) => (id && isPhoneRefusal(caught) ? setEditRefusal("taken") : setError(errorMessage(caught, t, t("owner.customers.saveError")))),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["owner-customers"] });
      if (id) void queryClient.invalidateQueries({ queryKey: ["owner-customer", id] });
      if (id && from === "detail") router.navigate({ params: { id, saved: "1" }, pathname: "/customer-detail" });
      else router.navigate({ params: { saved: "1" }, pathname: "/customers" });
    },
  });

  const loading = shop.isLoading || customers.isLoading;
  const loadError = shop.error ?? customers.error;
  // A new customer starts by the number (else the e-mail): whose it is is shown before anybody is registered over it.
  const { contact, lookup } = useContactLookup(id ? undefined : shopId ?? undefined, phone || email);
  const blockedByLookup = !id && (lookup?.status === "record" || lookup?.status === "account");
  // A confirmed customer's name, e-mail and phone are their account's: the server refuses a change, so the fields only show them.
  const owned = Boolean(customer?.confirmedAt);
  const anonymized = Boolean(customer?.anonymizedAt);
  const readOnly = owned || anonymized;
  const marks = useLinkMarks();
  // The record being edited: its fields are name (0), e-mail (1), phone (2).
  const warning = id ? marks.recordWarning(id) : null;
  const [matches, setMatches] = useState<CustomerNameMatch[]>([]);
  // A ref, not state: two taps in the same frame must not ask (or create) twice.
  const checking = useRef(false);
  const create = () => {
    setMatches([]);
    save.mutate();
  };
  const submit = async () => {
    if (id) {
      const nextNorm = normalizeBrPhone(phone);
      const oldNorm = normalizeBrPhone(customer?.phone ?? "");

      if (!owned && nextNorm !== null && nextNorm !== oldNorm) {
        if (checking.current) return;
        checking.current = true;
        try {
          const result = await lookupContact(supabase, shopId, nextNorm);

          if (result.status === "record" || result.status === "account" || result.status === "limited") {
            setEditRefusal(result.status === "limited" ? "limited" : "taken");
            return;
          }
          setEditRefusal(null);
        } catch (caught) {
          setError(errorMessage(caught, t, t("owner.customers.saveError")));
          return;
        } finally {
          checking.current = false;
        }
      }

      return save.mutate();
    }
    // A new customer without an e-mail: the name is all that can warn about a second row for the same person.
    if (email.trim() !== "") return save.mutate();
    if (checking.current) return;
    checking.current = true;
    try {
      const found = await findCustomersByName(supabase, fullName);

      if (found.length > 0) setMatches(found);
      else create();
    } catch {
      create(); // The warning is only advice: a failed lookup must not stop the save.
    } finally {
      checking.current = false;
    }
  };

  return (
    <Screen className="flex-1 bg-canvas" edges={["top", "left", "right"]}>
      <KeyboardAwareScrollView bottomOffset={24} className="flex-1" keyboardShouldPersistTaps="handled">
        <View className="items-center p-5">
          <View className="w-full max-w-[420px] gap-4">
            <ScreenHeader backLabel={t("common.back")} onBack={back} title={id ? t("owner.customers.editTitle") : t("owner.customers.newTitle")} />
            {loading ? <SkeletonBlock height={96} width={320} /> : null}
            {loadError ? (
              <ErrorRetry
                message={errorMessage(loadError, t, t("owner.customers.loadError"))}
                onRetry={() => {
                  if (shop.error) void shop.refetch();
                  else void customers.refetch();
                }}
                testID="customer-form-retry"
              />
            ) : null}
            {id && customers.data && !customer ? <EmptyState title={t("customers.notFound")} /> : null}
            {!id || customer ? (
              <Card>
                <View className="gap-3">
                  {customer?.avatarPath ? <View className="items-center"><Avatar name={customer.fullName} size={72} testID="customer-photo" uri={avatarUrl(supabase, customer.avatarPath)} /></View> : null}
                  {warning ? <WarningMark action={warning.hint} onAction={() => field(warning.by === "email" ? 1 : 2).inputRef?.current?.focus()} testID="link-warning" text={warning.text} /> : null}
                  {marks.record(id) ? <Text className="text-sm font-sans text-neutral-700" testID="link-mark">{marks.record(id)}</Text> : null}
                  {owned ? <Text className="text-sm font-sans text-neutral-700" testID="customer-account-owned">{t("errors.codes.ACCOUNT_OWNED")}</Text> : null}
                  {anonymized ? <Text className="text-sm font-sans text-neutral-700" testID="customer-removed">{t("customers.removed")}</Text> : null}
                  {id ? null : (
                    <>
                      <PhoneInput {...field(0)} label={t("common.phoneOptional")} onChangeValue={setPhone} testID="customer-phone" value={phone} />
                      <ContactLookupResult contact={contact} explain lookup={lookup} onPick={(found) => router.setParams({ id: found.id })} shopId={shopId ?? undefined} />
                    </>
                  )}
                  <Input {...field(id ? 0 : 1)} editable={!readOnly} label={t("owner.customers.nameLabel")} onChangeText={setFullName} placeholder={t("examples.fullName")} testID="customer-name" value={fullName} />
                  <Input {...field(id ? 1 : 2)} autoCapitalize="none" autoComplete="email" editable={!readOnly} keyboardType="email-address" label={t("owner.customers.emailLabel")} onChangeText={setEmail} placeholder={t("examples.email")} testID="customer-email" value={email} />
                  {id ? (
                    <>
                      <PhoneInput {...field(2)} editable={!readOnly} label={t("common.phoneOptional")} onChangeValue={(value) => { setPhone(value); setEditRefusal(null); }} testID="customer-phone" value={phone} />
                      <StepError message={editRefusal ? t(editRefusal === "taken" ? "staffField.numberTaken" : "staffField.limit") : null} testID="customer-phone-refused" />
                    </>
                  ) : null}
                  {readOnly ? null : (
                    <>
                  {fullName.trim() !== "" && email.trim() === "" ? <Text className="text-sm font-sans text-neutral-600" testID="customer-no-email">{t("customers.noEmailHint")}</Text> : null}
                  <Button
                    disabled={blockedByLookup || !canSubmitCustomerForm({ fullName, isLoading: loading, isSaving: save.isPending, shopId })}
                    label={id ? t("owner.customers.save") : t("owner.customers.add")}
                    onPress={submit}
                    testID="customer-save"
                  />
                  {!id && isPhoneRefusal(save.error) ? (
                    <Text className="text-sm font-sans text-neutral-600" testID="customer-shared-phone">{t("staffField.sharedPhone")}</Text>
                  ) : null}
                    </>
                  )}
                </View>
              </Card>
            ) : null}
            {/* "Usar este cliente" opens the existing one instead of creating another. */}
            <DuplicateCustomerDialog matches={matches} onClose={() => setMatches([])} onCreate={create} onUse={(match) => { setMatches([]); router.setParams({ id: match.id }); }} />
            <Toast message={error ?? ""} onDismiss={() => setError(null)} variant="error" visible={error !== null} />
          </View>
        </View>
      </KeyboardAwareScrollView>
    </Screen>
  );
}
