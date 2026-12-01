import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";

import { RadioBlock } from "../../../components/domain/RadioBlock";
import { Button } from "../../../components/ui/Button";
import { Input, useFieldChain } from "../../../components/ui/Input";
import { PhoneInput } from "../../../components/ui/MaskedInputs";
import type { ProfessionalCustomer } from "../professional-booking";

export type CustomerChoice = { id: string; name: string } | { email: string; name: string; phone: string };

// The professional's customer: search or pick one of their customers, or type a new one right here (name, e-mail and phone are optional but the name).
export function CustomerStep({ customers, onPick, onSearch }: { customers: ProfessionalCustomer[]; onPick: (customer: CustomerChoice) => void; onSearch: (term: string) => void }) {
  const { t } = useTranslation();
  const field = useFieldChain(3);
  const [search, setSearch] = useState("");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");

  return (
    <>
      <Input label={t("professionalBook.searchCustomer")} onChangeText={(value) => { setSearch(value); onSearch(value); }} placeholder={t("examples.search")} testID="professional-book-search" value={search} />
      {customers.length > 0 ? (
        <RadioBlock items={customers.map((customer) => ({ key: customer.id, label: customer.fullName, onPress: () => onPick({ id: customer.id, name: customer.fullName }), selected: false }))} testID="professional-book-customers" />
      ) : null}
      <Text accessibilityRole="header" className="text-lg font-display-semibold text-ink">{t("professionalBook.newCustomer")}</Text>
      <View className="gap-3">
        <Input {...field(0)} label={t("professional.agenda.bookCustomerName")} onChangeText={setName} placeholder={t("examples.fullName")} testID="professional-book-name" value={name} />
        <Input {...field(1)} autoCapitalize="none" keyboardType="email-address" label={t("professional.agenda.bookEmail")} onChangeText={setEmail} placeholder={t("examples.email")} testID="professional-book-email" value={email} />
        <PhoneInput {...field(2)} label={t("professional.agenda.bookPhone")} onChangeValue={setPhone} testID="professional-book-phone" value={phone} />
        {name.trim() !== "" && email.trim() === "" ? <Text className="text-sm font-sans text-neutral-600" testID="professional-book-no-email">{t("professional.agenda.bookNoEmailHint")}</Text> : null}
        <Button disabled={name.trim() === ""} label={t("book.continue")} onPress={() => onPick({ email, name, phone })} testID="professional-book-customer-continue" />
      </View>
    </>
  );
}
