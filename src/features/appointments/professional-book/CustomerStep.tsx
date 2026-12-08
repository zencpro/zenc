import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";

import { RadioBlock } from "../../../components/domain/RadioBlock";
import { Button } from "../../../components/ui/Button";
import { Input, useFieldChain } from "../../../components/ui/Input";
import { PhoneInput } from "../../../components/ui/MaskedInputs";
import type { CustomerNameMatch } from "../../customers/api";
import { DuplicateCustomerDialog } from "../../customers/DuplicateCustomerDialog";
import type { ProfessionalCustomer } from "../professional-booking";

export type CustomerChoice = { id: string; name: string } | { email: string; name: string; phone: string };

// The professional's customer: search or pick one of their customers, or type a new one right here (name, e-mail and phone are optional but the name).
export function CustomerStep({ customers, findByName, onPick, onSearch }: {
  customers: ProfessionalCustomer[];
  // Customers of the shop with the same name: asked before creating one without an e-mail.
  findByName?: (name: string) => Promise<CustomerNameMatch[]>;
  onPick: (customer: CustomerChoice) => void;
  onSearch: (term: string) => void;
}) {
  const { t } = useTranslation();
  const field = useFieldChain(3);
  const [search, setSearch] = useState("");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [matches, setMatches] = useState<CustomerNameMatch[]>([]);
  // A ref, not state: two taps in the same frame must not ask twice (and pick twice).
  const checking = useRef(false);
  const createNew = () => {
    setMatches([]);
    onPick({ email, name, phone });
  };
  const next = async () => {
    // With an e-mail the database matches the person by it; without one, only the name can warn about a second row for the same person.
    if (email.trim() !== "" || !findByName) return createNew();
    if (checking.current) return;
    checking.current = true;
    try {
      const found = await findByName(name);

      if (found.length > 0) setMatches(found);
      else createNew();
    } catch {
      createNew(); // The warning is only advice: a failed lookup must not stop the booking.
    } finally {
      checking.current = false;
    }
  };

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
        <Button disabled={name.trim() === ""} label={t("book.continue")} onPress={() => void next()} testID="professional-book-customer-continue" />
      </View>
      <DuplicateCustomerDialog matches={matches} onClose={() => setMatches([])} onCreate={createNew} onUse={(match) => { setMatches([]); onPick({ id: match.id, name: match.fullName }); }} />
    </>
  );
}
