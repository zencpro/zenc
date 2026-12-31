import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Text } from "react-native";

import { ErrorRetry } from "../../components/domain/ErrorRetry";
import { ConfirmDialog } from "../../components/domain/ConfirmDialog";
import { RadioBlock } from "../../components/domain/RadioBlock";
import { Button } from "../../components/ui/Button";
import { SearchInput } from "../../components/ui/SearchInput";
import { errorMessage } from "../../i18n/errors";
import { isPhoneRefusal } from "../../lib/errors/domain-errors";
import { useSupabaseSession } from "../../providers/AppProviders";
import type { CustomerNameMatch } from "./api";
import { fullContact, prefillFrom } from "./contact";
import { ContactLookupResult } from "./ContactLookupResult";
import { NewCustomerForm } from "./NewCustomerForm";
import type { NewCustomer } from "./NewCustomerForm";
import { previewRecord, searchShopCustomers } from "./staff-api";
import type { StaffCustomer } from "./staff-api";
import { useContactLookup, useSettled } from "./use-contact-lookup";

export type PickedCustomer = { id: string; name: string };

type TestIDs = { add: string; back: string; form: string; list: string; search: string };
type Checked = { accountName: string | null; customer: PickedCustomer; limited: boolean };

// THE Customer step of every booking flow: one field (phone first; a name or e-mail too), the business's own matches, what Zenc knows about a
// whole number, and "Novo cliente". The parent owns `adding`, so its own Back (the arrow and Android's) closes only the form. A saved or found
// customer is handed to `onPick`. `shopId`: the owner's business; null for a professional; undefined while it loads.
export function CustomerPicker({ adding, create, findByName, onAddingChange, onPick, selectedId, shopId, testIDs }: {
  adding: boolean;
  create: (input: NewCustomer) => Promise<PickedCustomer>;
  findByName?: (name: string) => Promise<CustomerNameMatch[]>;
  onAddingChange: (adding: boolean) => void;
  onPick: (customer: PickedCustomer) => void;
  selectedId?: string | null;
  shopId: string | null | undefined;
  testIDs: TestIDs;
}) {
  const { t } = useTranslation();
  const { supabase } = useSupabaseSession();
  const [term, setTerm] = useState("");
  const [checked, setChecked] = useState<Checked | null>(null);
  const settled = useSettled(term.trim(), 300);
  const list = useQuery({
    enabled: shopId !== undefined,
    placeholderData: (previous) => previous,
    queryFn: () => searchShopCustomers(supabase, shopId ?? null, settled),
    queryKey: ["staff-customers", shopId, settled],
  });
  const { contact, lookup } = useContactLookup(shopId, term);
  const save = useMutation({ mutationFn: create, onSuccess: (created) => { onAddingChange(false); onPick(created); } });
  const pick = (customer: PickedCustomer) => { save.reset(); setChecked(null); onAddingChange(false); onPick(customer); };
  // A record without account whose number or e-mail is an account's: whose it is is shown before it is booked.
  const preview = useMutation({
    mutationFn: async (candidate: StaffCustomer) => ({ ...(await previewRecord(supabase, candidate.id)), customer: { id: candidate.id, name: candidate.fullName } }),
    onError: (_, candidate) => pick({ id: candidate.id, name: candidate.fullName }), // Only advice: a failure never stops a booking.
    onSuccess: (result) => (result.accountName || result.limited ? setChecked(result) : pick(result.customer)),
  });
  const choose = (candidate: StaffCustomer) => {
    if (preview.isPending) return;
    if (candidate.hasAccount || !(candidate.phone || candidate.email)) return pick({ id: candidate.id, name: candidate.fullName });
    preview.mutate(candidate);
  };

  if (adding) {
    return (
      <>
        <NewCustomerForm busy={save.isPending} findByName={findByName} initial={prefillFrom(term)} onCreate={(input) => save.mutate(input)} onUse={(match) => pick({ id: match.id, name: match.fullName })} onUseContact={pick} shopId={shopId} testIDPrefix={testIDs.form} />
        {save.error ? (
          <>
            <Text className="text-sm font-sans text-danger-500">{errorMessage(save.error, t, t("owner.appointmentForm.newCustomerError"))}</Text>
            {isPhoneRefusal(save.error) ? <Text className="text-sm font-sans text-neutral-600" testID={`${testIDs.form}-shared-phone`}>{t("staffField.sharedPhone")}</Text> : null}
          </>
        ) : null}
        <Button key={testIDs.back} label={t("owner.appointmentForm.pickFromList")} lock={false} onPress={() => { save.reset(); onAddingChange(false); }} testID={testIDs.back} variant="ghost" />
      </>
    );
  }

  const found = lookup && (lookup.status === "record" || lookup.status === "limited") ? lookup.record?.id : undefined;
  const customers = (list.data ?? []).filter((candidate) => candidate.id !== found);
  // A whole number or e-mail has its own answer from the lookup.
  const noMatch = settled !== "" && settled === term.trim() && fullContact(term) === null && list.isSuccess && !list.isFetching && customers.length === 0;

  return (
    <>
      <SearchInput label={t("staffField.label")} onChangeText={setTerm} placeholder={t("staffField.placeholder")} showLabel testID={testIDs.search} value={term} />
      <ContactLookupResult contact={contact} lookup={lookup} onPick={pick} shopId={shopId} />
      {/* Above the list: the list can be longer than the screen. */}
      <Button key={testIDs.add} label={t("owner.appointmentForm.newCustomer")} lock={false} onPress={() => onAddingChange(true)} testID={testIDs.add} variant="outline" />
      {list.error ? <ErrorRetry message={errorMessage(list.error, t, t("owner.customers.loadError"))} testID="customer-picker-retry" /> : null}
      {noMatch ? <Text className="text-sm font-sans text-neutral-600" testID={`${testIDs.list}-empty`}>{t("common.noCustomerMatch")}</Text> : null}
      <RadioBlock items={customers.map((candidate) => ({ key: candidate.id, label: candidate.fullName, onPress: () => choose(candidate), selected: candidate.id === selectedId }))} testID={testIDs.list} />
      <ConfirmDialog
        body={checked?.limited ? t("staffField.limitPicked") : t("staffField.previewBody")}
        cancelLabel={t("common.back")}
        confirmLabel={t("book.continue")}
        confirmVariant="dark"
        onCancel={() => setChecked(null)}
        onConfirm={() => checked && pick(checked.customer)}
        title={checked?.limited ? t("staffField.limitTitle") : t("links.accountRecord", { name: checked?.accountName ?? "" })}
        visible={checked !== null}
      />
    </>
  );
}
