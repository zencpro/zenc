import { useState } from "react";
import { useTranslation } from "react-i18next";

import { RadioBlock } from "../../../components/domain/RadioBlock";
import { Input } from "../../../components/ui/Input";
import type { CustomerNameMatch } from "../../customers/api";
import { NewCustomerForm } from "../../customers/NewCustomerForm";
import type { ProfessionalCustomer } from "../professional-booking";

export type CustomerChoice = { id: string; name: string } | { email: string; name: string; phone: string };

// The professional's customer: search or pick one of their customers, or type a new one right here (name, e-mail and phone are optional but the name).
export function CustomerStep({ customers, findByName, onPick, onSearch }: {
  customers: ProfessionalCustomer[];
  findByName?: (name: string) => Promise<CustomerNameMatch[]>;
  onPick: (customer: CustomerChoice) => void;
  onSearch: (term: string) => void;
}) {
  const { t } = useTranslation();
  const [search, setSearch] = useState("");

  return (
    <>
      <Input label={t("professionalBook.searchCustomer")} onChangeText={(value) => { setSearch(value); onSearch(value); }} placeholder={t("examples.search")} testID="professional-book-search" value={search} />
      {customers.length > 0 ? (
        <RadioBlock items={customers.map((customer) => ({ key: customer.id, label: customer.fullName, onPress: () => onPick({ id: customer.id, name: customer.fullName }), selected: false }))} testID="professional-book-customers" />
      ) : null}
      <NewCustomerForm findByName={findByName} onCreate={onPick} onUse={(match) => onPick({ id: match.id, name: match.fullName })} testIDPrefix="professional-book" />
    </>
  );
}
