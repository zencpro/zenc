import { useMutation } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Text } from "react-native";

import { RadioBlock } from "../../components/domain/RadioBlock";
import { Button } from "../../components/ui/Button";
import { Input } from "../../components/ui/Input";
import { errorMessage } from "../../i18n/errors";
import type { CustomerNameMatch } from "./api";
import { NewCustomerForm } from "./NewCustomerForm";
import type { NewCustomer } from "./NewCustomerForm";

export type PickedCustomer = { id: string; name: string };

type TestIDs = { add: string; back: string; form: string; list: string; search: string };

// THE Customer step of every booking flow: search, a "Novo cliente" button that opens the form, and the list. The parent owns `adding`, so its own
// Back (the arrow and Android's) closes only the form. A saved customer is handed to `onPick` like one chosen from the list.
export function CustomerPicker({ adding, create, customers, findByName, onAddingChange, onPick, onSearch, search, selectedId, testIDs }: {
  adding: boolean;
  create: (input: NewCustomer) => Promise<PickedCustomer>;
  customers: PickedCustomer[];
  findByName?: (name: string) => Promise<CustomerNameMatch[]>;
  onAddingChange: (adding: boolean) => void;
  onPick: (customer: PickedCustomer) => void;
  onSearch: (term: string) => void;
  search: string;
  selectedId?: string | null;
  testIDs: TestIDs;
}) {
  const { t } = useTranslation();
  const save = useMutation({ mutationFn: create, onSuccess: (created) => { onAddingChange(false); onPick(created); } });
  const pick = (customer: PickedCustomer) => { save.reset(); onAddingChange(false); onPick(customer); };

  if (adding) {
    return (
      <>
        <NewCustomerForm busy={save.isPending} findByName={findByName} onCreate={(input) => save.mutate(input)} onUse={(match) => pick({ id: match.id, name: match.fullName })} testIDPrefix={testIDs.form} />
        {save.error ? <Text className="text-sm font-sans text-danger-500">{errorMessage(save.error, t, t("owner.appointmentForm.newCustomerError"))}</Text> : null}
        <Button label={t("owner.appointmentForm.pickFromList")} onPress={() => { save.reset(); onAddingChange(false); }} testID={testIDs.back} variant="ghost" />
      </>
    );
  }

  return (
    <>
      <Input label={t("owner.appointmentForm.searchCustomer")} onChangeText={onSearch} placeholder={t("examples.search")} testID={testIDs.search} value={search} />
      {/* Above the list: the list is every customer of the business and can be many screens long. */}
      <Button label={t("owner.appointmentForm.newCustomer")} onPress={() => onAddingChange(true)} testID={testIDs.add} variant="outline" />
      <RadioBlock items={customers.map((candidate) => ({ key: candidate.id, label: candidate.name, onPress: () => pick(candidate), selected: candidate.id === selectedId }))} testID={testIDs.list} />
    </>
  );
}
