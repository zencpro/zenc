import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";

import { ShopContactButtons } from "../../components/domain/ShopInfoCard";
import { formatShopAddress } from "./address";
import type { ShopAddressColumns } from "./address";

export type BusinessContactInfo = Partial<ShopAddressColumns> & { phone: string | null; whatsapp: string | null };

// "Falar com a loja", where the account cannot change what the business booked: WhatsApp, else the phone, else the address.
export function BusinessContact({ contact }: { contact: BusinessContactInfo }) {
  const { t } = useTranslation();
  const address = formatShopAddress(contact);

  return (
    <View className="gap-2" testID="business-contact">
      <Text className="text-sm font-sans text-neutral-600">{t("links.lockedBody")}</Text>
      {contact.whatsapp || contact.phone ? <ShopContactButtons phone={contact.whatsapp ? null : contact.phone} whatsapp={contact.whatsapp} /> : (
        <Text className="text-sm font-sans text-neutral-700" testID="business-address">{address ? `${address}. ${t("links.talkToThem")}` : t("links.talkToThem")}</Text>
      )}
    </View>
  );
}
