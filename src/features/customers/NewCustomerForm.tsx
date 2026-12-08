import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";

import { Button } from "../../components/ui/Button";
import { Input, useFieldChain } from "../../components/ui/Input";
import { PhoneInput } from "../../components/ui/MaskedInputs";
import type { CustomerNameMatch } from "./api";
import { DuplicateCustomerDialog } from "./DuplicateCustomerDialog";

export type NewCustomer = { email: string; name: string; phone: string };

// "Novo cliente" typed right inside a booking (only the name is required), with the warning about a second customer of the same name.
export function NewCustomerForm({ busy = false, findByName, onCreate, onUse, testIDPrefix }: {
  busy?: boolean;
  // Customers of the shop with the same name: asked before creating one without an e-mail.
  findByName?: (name: string) => Promise<CustomerNameMatch[]>;
  onCreate: (customer: NewCustomer) => void;
  onUse: (match: CustomerNameMatch) => void;
  testIDPrefix: string;
}) {
  const { t } = useTranslation();
  const field = useFieldChain(3);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [matches, setMatches] = useState<CustomerNameMatch[]>([]);
  // A ref, not state: two taps in the same frame must not ask twice (and create twice).
  const checking = useRef(false);
  const createNew = () => {
    setMatches([]);
    onCreate({ email, name, phone });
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
      <Text accessibilityRole="header" className="text-lg font-display-semibold text-ink">{t("professionalBook.newCustomer")}</Text>
      <View className="gap-3">
        <Input {...field(0)} label={t("professional.agenda.bookCustomerName")} onChangeText={setName} placeholder={t("examples.fullName")} testID={`${testIDPrefix}-name`} value={name} />
        <Input {...field(1)} autoCapitalize="none" keyboardType="email-address" label={t("professional.agenda.bookEmail")} onChangeText={setEmail} placeholder={t("examples.email")} testID={`${testIDPrefix}-email`} value={email} />
        <PhoneInput {...field(2)} label={t("professional.agenda.bookPhone")} onChangeValue={setPhone} testID={`${testIDPrefix}-phone`} value={phone} />
        {name.trim() !== "" && email.trim() === "" ? <Text className="text-sm font-sans text-neutral-600" testID={`${testIDPrefix}-no-email`}>{t("professional.agenda.bookNoEmailHint")}</Text> : null}
        <Button disabled={busy || name.trim() === ""} label={t("book.continue")} onPress={() => void next()} testID={`${testIDPrefix}-customer-continue`} />
      </View>
      <DuplicateCustomerDialog matches={matches} onClose={() => setMatches([])} onCreate={createNew} onUse={(match) => { setMatches([]); onUse(match); }} />
    </>
  );
}
