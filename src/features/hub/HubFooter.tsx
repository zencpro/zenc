import { useTranslation } from "react-i18next";
import { Linking, View } from "react-native";

import { Button } from "../../components/ui/Button";
import { LegalFooter } from "../legal/LegalLinks";

const CONTACT_MAILTO = "mailto:contato@zencpro.com.br";

export function HubFooter() {
  const { t } = useTranslation();

  return (
    <View className="items-center gap-3 border-t border-neutral-200 px-5 py-6" testID="hub-footer">
      <Button label={t("hub.businessLink")} onPress={() => void Linking.openURL(CONTACT_MAILTO)} size="sm" testID="hub-business-link" variant="ghost" />
      <LegalFooter />
    </View>
  );
}
